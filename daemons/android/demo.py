"""Local Pylon protocol fixture. Only targets a named emulator."""
import argparse
import asyncio
import json
import secrets
import subprocess

from websockets.asyncio.client import connect
from websockets.asyncio.server import serve

PACKAGE = 'org.pylon.bridge'
PORT = 'tcp:18765'


async def exercise(ws, manual):
    async def read():
        return json.loads(await asyncio.wait_for(ws.recv(), 10))

    reg = await read()
    assert reg['type'] == 'register' and reg['platform'] == 'android'
    assert [c['name'] for c in reg['capabilities']] == ['cap:android.media']
    await ws.send(json.dumps(dict(type='registered', heartbeat_interval=5)))

    async def invoke(method, cap='cap:android.media', allowed=True):
        rid = secrets.token_hex(8)
        await ws.send(json.dumps(dict(type='invoke', id=rid, cap=cap, method=method, args={})))
        reply = await read()
        while reply['type'] == 'heartbeat':
            reply = await read()
        assert reply['type'] == 'result' and reply['id'] == rid and reply['ok'] == allowed, reply
        print(method, reply.get('result', reply.get('error')), flush=True)
        return reply.get('result')

    if manual:
        while True:
            command = await asyncio.to_thread(input, 'play / pause / status / quit > ')
            if command == 'quit':
                return
            if command in ('play', 'pause', 'status'):
                await invoke(command)
    else:
        await invoke('unknown', allowed=False)
        await invoke('play', 'cap:other', False)
        assert not (await invoke('status'))['playing']
        assert (await invoke('play'))['playing']
        await asyncio.sleep(1.2)
        assert (await invoke('status'))['position_ms'] > 400
        paused = await invoke('pause')
        assert not paused['playing']
        await asyncio.sleep(.7)
        assert abs((await invoke('status'))['position_ms'] - paused['position_ms']) < 100
        await invoke('play')
        await asyncio.sleep(1)
        assert (await invoke('status'))['position_ms'] > paused['position_ms'] + 400
        await invoke('pause')
        heartbeat = await read()
        assert heartbeat['type'] == 'heartbeat' and heartbeat['endpoint'] == reg['endpoint']
        print('Heartbeat received')


async def main(args):
    def adb(*cmd, data=None):
        return subprocess.check_output(['adb', '-s', args.serial, *cmd], input=data).decode().strip()

    if not args.serial.startswith('emulator-') or adb('shell', 'getprop', 'ro.kernel.qemu') != '1':
        raise RuntimeError('Expected an Android emulator')
    token = 'pylon-device-v1-' + secrets.token_hex(32)
    done = asyncio.get_running_loop().create_future()

    async def session(ws):
        if ws.request.path != '/agent' or ws.request.headers.get('Authorization') != 'Bearer ' + token:
            await ws.close(1008)
            return
        try:
            await exercise(ws, args.manual)
            done.set_result(None)
        except Exception as exc:
            done.set_exception(exc)

    async with serve(session, '127.0.0.1', 18765):
        async with connect('ws://127.0.0.1:18765/agent', proxy=None) as rejected:
            await asyncio.wait_for(rejected.wait_closed(), 3)
            assert rejected.close_code == 1008
            print('Unauthenticated connection rejected')
        adb('reverse', '--no-rebind', PORT, PORT)
        try:
            adb('shell', 'am', 'force-stop', PACKAGE)
            adb('shell', 'run-as', PACKAGE, 'mkdir', '-p', 'files')
            adb('shell', 'run-as', PACKAGE, 'sh', '-c', "'cat > files/lab-token'", data=token.encode())
            adb('shell', 'am', 'start', '-n', PACKAGE + '/.BridgeActivity')
            await asyncio.wait_for(done, None if args.manual else 35)
        finally:
            adb('reverse', '--remove', PORT)
            adb('shell', 'run-as', PACKAGE, 'rm', '-f', 'files/lab-token')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--serial', required=True)
    parser.add_argument('--manual', action='store_true')
    asyncio.run(main(parser.parse_args()))
