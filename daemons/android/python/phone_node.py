"""Phone-owned HTTPS node. Static hosting and the owner API have separate listeners."""
import base64
import asyncio
import hashlib
import hmac
import json
import mimetypes
import os
import re
import secrets
import sqlite3
import ssl
import threading
import time
from urllib.parse import unquote

import embedded_home
import h11
from wsproto import WSConnection, ConnectionType
from wsproto.events import AcceptConnection, CloseConnection, Ping, TextMessage

LIMIT = 1024 * 1024
HOME_LIMIT = 256 * 1024
HOME_OPS = {"catalog": "/v1/apps", "summary": embedded_home.SUMMARY,
            "status": embedded_home.STATUS, "endpoints": "/v1/endpoints"}
NAME = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
REMOTE = {"providers/pylon": {"whoami"}, "android/device": {"status", "home_call"},
          "file/vfs": {"locations", "stat", "list", "read", "read_bytes"}}


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def valid_name(name):
    return isinstance(name, str) and len(name) <= 24 and NAME.fullmatch(name)


def site_path(target):
    path = unquote(target.split("?", 1)[0], errors="strict")
    if not path.startswith("/") or len(path) > 2048:
        raise ValueError()
    if path.endswith("/"):
        path += "index.html"
    parts = path[1:].split("/")
    if len(parts) > 20 or any(not s or s.startswith(".") or len(s)>255 or
                              re.search(r"[\\:%?#\x00-\x1f]", s) for s in parts):
        raise ValueError()
    return "/".join(parts)


class Node:
    def __init__(self, root, backend):
        self.root, self.backend = root, backend
        self.servers, self.connections, self.peers, self.pending = [], set(), {}, {}
        self.home = embedded_home.load(backend,root)
        if self.home:
            backend.homePassword()
        self.invitation = None
        self.db = sqlite3.connect(os.path.join(root, "node.sqlite3"))
        self.db.execute("CREATE TABLE IF NOT EXISTS devices(name TEXT PRIMARY KEY, digest TEXT UNIQUE)")
        self.web_slots = asyncio.Semaphore(6)
        self.home_slots = asyncio.Semaphore(4)

    async def home_op(self, op):
        if self.home is None:
            return {"ok": False, "reason": "missing_payload",
                    "error": "Private Home is not installed on this phone."}
        path = HOME_OPS.get(op) if isinstance(op, str) else None
        if not path:
            return {"ok": False, "reason": "invalid_op", "error": "Unsupported Home operation"}
        async with self.home_slots:
            data, _mime = await asyncio.wait_for(self.home.read(path), 10)
        envelope = {"ok": True, "op": op, "api_version": 1, "data": data}
        if len(json.dumps(envelope).encode("utf-8")) > HOME_LIMIT:
            return {"ok": False, "reason": "too_large", "error": "Home response exceeds 256 KiB limit."}
        return envelope

    def loaded_home_apps(self):
        if self.home is None:
            return {}
        return self.home.loaded_apps()

    async def invoke_home_app(self, app_id, op, args=None):
        if self.home is None:
            return {"ok": False, "reason": "missing_payload",
                    "error": "Private Home is not installed on this phone."}
        async with self.home_slots:
            res = await asyncio.wait_for(self.home.invoke_app(app_id, op, args or {}), 20)
        if res is None:
            return {"ok": False, "error": "App not loaded on Android: " + str(app_id)}
        if len(json.dumps(res).encode("utf-8")) > 512 * 1024:
            return {"ok": False, "reason": "too_large", "error": "App response exceeds 512 KiB limit."}
        return res

    def admin(self, action, name=""):
        if action == "invite":
            code = secrets.token_urlsafe(24)
            self.invitation = (digest(code), time.monotonic()+300)
            return {"code": code}
        if action == "revoke":
            with self.db:
                self.db.execute("DELETE FROM devices WHERE name=?", (name,))
            peer = self.peers.pop(name, None)
            if peer:
                peer[0].close()
        if action == "cancel":
            self.invitation = None
        return {"devices": [{"name": row[0], "online": row[0] in self.peers}
                            for row in self.db.execute("SELECT name FROM devices ORDER BY name")]}

    def claim(self, args):
        name, key = args.get("name"), args.get("digest")
        if (not self.invitation or self.invitation[1] < time.monotonic() or
                not hmac.compare_digest(self.invitation[0], digest(str(args.get("code", "")))) or
                args.get("platform") != "android" or not valid_name(name) or
                not isinstance(key, str) or not re.fullmatch("[0-9a-f]{64}", key)):
            return None
        if self.db.execute("SELECT COUNT(*) FROM devices").fetchone()[0] >= 32:
            return None
        try:
            with self.db:
                self.db.execute("INSERT INTO devices VALUES (?,?)", (name, key))
        except sqlite3.IntegrityError:
            return None
        self.invitation = None
        return {"ok": True, "owner": "owner", "endpoint": "managed-android-owner-"+name}

    async def relay(self, args):
        name, app, op = args.get("host"), args.get("app"), args.get("op")
        params = args.get("args", {})
        if not valid_name(name) or op not in REMOTE.get(app, ()) or not isinstance(params, dict):
            return {"ok": False, "error": "Unsupported phone operation"}
        peer = self.peers.get(name)
        if not peer:
            return {"ok": False, "offline": True, "error": "Phone offline"}
        writer, ws, key = peer
        tag = secrets.token_hex(16)
        proof = hmac.digest(key.encode(), (tag+":owner:admin").encode(), "sha256").hex()
        msg = dict(type="invoke", id=tag, cap="cap:pylon.app", method="call",
                   ctx={"user":"owner","role":"admin"}, attest=proof,
                   args={"app":app,"op":op,"args":params})
        future = asyncio.get_running_loop().create_future()
        self.pending[tag] = (writer, future)
        try:
            writer.write(ws.send(TextMessage(data=json.dumps(msg))))
            result = await asyncio.wait_for(future, 20)
            value = result.get("result", {}).get("reply")
            if result.get("ok") and isinstance(value, dict):
                return value
        except (TimeoutError, ConnectionError):
            pass
        finally:
            self.pending.pop(tag, None)
        return {"ok":False,"error":"Phone request failed"}

    async def agent(self, reader, writer, request, token):
        key = digest(token)
        record = self.db.execute("SELECT name FROM devices WHERE digest=?", (key,)).fetchone()
        if not record:
            return
        name = record[0]
        ws = WSConnection(ConnectionType.SERVER)
        ws.initiate_upgrade_connection(list(request.headers), "/agent")
        list(ws.events())
        writer.write(ws.send(AcceptConnection()))
        registered = False
        endpoint = "managed-android-owner-"+name
        attached = None
        text = ""
        try:
            while True:
                data = await asyncio.wait_for(reader.read(32768), 60 if registered else 8)
                if not data:
                    break
                ws.receive_data(data)
                for event in ws.events():
                    if isinstance(event, CloseConnection):
                        return
                    if isinstance(event, Ping):
                        writer.write(ws.send(event.response()))
                    if not isinstance(event, TextMessage):
                        continue
                    text += event.data
                    if len(text) > 2*LIMIT:
                        return
                    if not event.message_finished:
                        continue
                    msg, text = json.loads(text), ""
                    if not registered:
                        if (msg.get("type") != "register" or msg.get("platform") != "android" or
                            msg.get("endpoint") != "managed-android-owner-"+name or
                            not self.db.execute("SELECT 1 FROM devices WHERE name=? AND digest=?",(name,key)).fetchone()):
                            return
                        old = self.peers.get(name)
                        if old:
                            old[0].close()
                        self.peers[name] = (writer, ws, key)
                        if self.home:
                            attached = await self.home.registry.attach(endpoint,"android",writer,
                                [{"name":"cap:pylon.app","variant":"android","attrs":{}}],{"owner":"owner"})
                        registered = True
                        writer.write(ws.send(TextMessage(data='{"type":"registered"}')))
                    elif msg.get("type") == "heartbeat" and attached:
                        self.home.registry.heartbeat(endpoint,connection=attached)
                    elif msg.get("type") == "result":
                        item = self.pending.get(msg.get("id"))
                        if item and item[0] is writer and not item[1].done():
                            item[1].set_result(msg)
                await writer.drain()
        finally:
            if attached:
                await self.home.registry.detach(endpoint, attached)
            if self.peers.get(name, (None,))[0] is writer:
                self.peers.pop(name)
            for owner, future in list(self.pending.values()):
                if owner is writer and not future.done():
                    future.set_exception(ConnectionError())

    async def serve(self, reader, writer, role):
        if len(self.connections) >= 48:
            writer.close()
            return
        self.connections.add(writer)
        conn = h11.Connection(h11.SERVER, max_incomplete_event_size=16384)
        try:
            async with asyncio.timeout(12):
                request = None
                body = bytearray()
                while True:
                    event = conn.next_event()
                    if event is h11.NEED_DATA:
                        chunk = await reader.read(16384)
                        if not chunk:
                            return
                        conn.receive_data(chunk)
                    elif isinstance(event, h11.Request):
                        request = event
                    elif isinstance(event, h11.Data):
                        body.extend(event.data)
                        if len(body)>LIMIT:
                            return
                    elif isinstance(event, h11.EndOfMessage):
                        break
                    else:
                        return
            target = request.target.decode("ascii")
            headers = dict(request.headers)
            head = request.method == b"HEAD"

            async def reply(status, obj, mime="application/json"):
                data = obj if isinstance(obj, bytes) else json.dumps(obj).encode()
                fields = [("Content-Length",str(len(data))),("Content-Type",mime),
                          ("Cache-Control","no-store"),("Connection","close"),
                          ("X-Content-Type-Options","nosniff"),("Referrer-Policy","no-referrer")]
                if status == 401 and self.home and request.method == b"GET":
                    fields.append(("WWW-Authenticate",'Basic realm="Pylon Home"'))
                if role == "api":
                    fields.append(("X-Frame-Options","DENY"))
                    fields.append(("Content-Security-Policy","default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'"))
                writer.write(conn.send(h11.Response(status_code=status, headers=fields)))
                if not head:
                    writer.write(conn.send(h11.Data(data=data)))
                writer.write(conn.send(h11.EndOfMessage()))
                await asyncio.wait_for(writer.drain(), 15)

            if role == "site":
                if request.method not in (b"GET", b"HEAD"):
                    return await reply(405, {})
                try:
                    path = site_path(target)
                    async with self.web_slots:
                        data = await asyncio.to_thread(self.backend.page, path)
                        if data is not None:
                            mime = mimetypes.guess_type(path)[0] or "application/octet-stream"
                            return await reply(200, base64.b64decode(str(data)), mime)
                except (ValueError, OSError):
                    pass
                return await reply(404, {"error":"Page not found"})
            if target == "/health" and request.method == b"GET":
                return await reply(200, {"ok":True,"platform":"android"})
            auth = headers.get(b"authorization",b"").decode("ascii")
            if target == "/agent" and request.method == b"GET" and auth.startswith("Bearer "):
                return await self.agent(reader,writer,request,auth[7:])
            if self.home and request.method == b"GET":
                path = target.partition("?")[0]
                if path not in self.home.files and path not in ("/v1/apps","/v1/endpoints",embedded_home.SUMMARY,embedded_home.STATUS):
                    return await reply(404, {})
                basic = "Basic "+base64.b64encode(("owner:"+str(self.backend.homePassword())).encode()).decode()
                if not (hmac.compare_digest(auth,basic) or hmac.compare_digest(auth,"Bearer "+self.token)):
                    return await reply(401,{"ok":False})
                content, mime = await self.home.read(path)
                return await reply(200,content,mime)
            if request.method != b"POST":
                return await reply(405,{})
            args = json.loads(body or b"{}")
            if not isinstance(args,dict):
                return await reply(400,{})
            if target == "/_pylon/devices/claim":
                result = self.claim(args)
                return await reply(200 if result else 403, result or {"ok":False})
            if not hmac.compare_digest(auth, "Bearer "+self.token):
                return await reply(401, {"ok":False,"error":"Owner token required"})
            if self.home and target == embedded_home.SUMMARY:
                result = await self.home.summary()
            elif self.home and target.startswith("/v1/apps/platform/home/"):
                return await reply(404,{"ok":False})
            elif target == "/v1/apps/providers/pylon/host_list":
                result = {"ok":True,"hosts":self.admin("list")["devices"]}
            elif target == "/v1/apps/providers/pylon/call":
                result = await self.relay(args)
            elif target.startswith("/v1/apps/"):
                rel = target[9:].partition("?")[0].strip("/")
                parts = rel.rsplit("/", 1)
                if self.home and len(parts) == 2 and parts[0] in self.home.loaded_apps():
                    result = await self.invoke_home_app(parts[0], parts[1], args)
                else:
                    result = json.loads(await asyncio.to_thread(self.backend.invoke, target[9:], json.dumps(args)))
            else:
                return await reply(404, {})
            await reply(200, result)
        except Exception:
            pass
        finally:
            self.connections.discard(writer)
            writer.close()

    async def start(self, address, token, pem, site, tunnel):
        self.token = token
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.minimum_version = ssl.TLSVersion.TLSv1_2
        tls.load_cert_chain(pem)
        async def bind(ip, port, role, context):
            server = await asyncio.start_server(lambda r,w:self.serve(r,w,role),ip,port,
                ssl=context,ssl_handshake_timeout=8 if context else None,backlog=24)
            self.servers.append(server)
        try:
            await bind(address,8443,"api",tls)
            if site:
                await bind(address,8444,"site",tls)
                if tunnel:
                    await bind("127.0.0.1",8080,"site",None)
        except BaseException:
            await self.close()
            raise

    async def close(self):
        for server in self.servers:
            server.close()
            await server.wait_closed()
        for writer in list(self.connections):
            writer.close()
        self.db.close()


class Runtime:
    def __init__(self,root,backend,address,token,pem,site,tunnel):
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self.run,daemon=True)
        self.thread.start()
        async def boot():
            self.node=Node(root,backend)
            await self.node.start(address,token,pem,site,tunnel)
        try:
            self.wait(boot())
        except BaseException:
            self.stop_loop()
            raise

    def run(self):
        asyncio.set_event_loop(self.loop)
        self.loop.run_forever()
        tasks=asyncio.all_tasks(self.loop)
        for task in tasks:
            task.cancel()
        self.loop.run_until_complete(asyncio.gather(*tasks,return_exceptions=True))
        self.loop.close()

    def wait(self,coro):
        return asyncio.run_coroutine_threadsafe(coro,self.loop).result(12)

    def admin(self,action,name):
        async def execute():
            return json.dumps(self.node.admin(action,name))
        return self.wait(execute())

    def home_op(self,op):
        async def execute():
            return json.dumps(await self.node.home_op(op))
        return self.wait(execute())

    def loaded_apps(self):
        async def execute():
            return json.dumps(self.node.loaded_home_apps())
        return self.wait(execute())

    def invoke_app(self, app_id, op, args_json="{}"):
        async def execute():
            args = json.loads(args_json) if isinstance(args_json, str) and args_json else {}
            return json.dumps(await self.node.invoke_home_app(app_id, op, args))
        return asyncio.run_coroutine_threadsafe(execute(), self.loop).result(25)

    def stop_loop(self):
        self.loop.call_soon_threadsafe(self.loop.stop)
        self.thread.join(3)

    def stop(self):
        try:
            self.wait(self.node.close())
        finally:
            self.stop_loop()
