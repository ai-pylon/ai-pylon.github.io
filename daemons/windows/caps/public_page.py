"""Event-driven navigation of one explicitly leased public-fetch tab."""
import json,time,socket,ipaddress,threading
from urllib.parse import urlsplit
from . import _cdp_common as cdp

_DNS={}
_DNS_LOCK=threading.Lock()
def public_url(url):
    p=urlsplit(url)
    if p.scheme in ('data','blob','about'):return
    if p.scheme not in ('http','https','ws','wss') or not p.hostname or p.username or p.password:raise ValueError('Public request required')
    key=(p.hostname,p.port or (443 if p.scheme in ('https','wss') else 80))
    with _DNS_LOCK:
        hit=_DNS.get(key)
        if not hit or hit[0]<time.monotonic():
            addresses=[row[4][0] for row in socket.getaddrinfo(*key,type=socket.SOCK_STREAM)]
            if not addresses or any(not ipaddress.ip_address(a).is_global for a in addresses):raise ValueError('Private network request blocked')
            if len(_DNS)>=256:_DNS.clear()
            _DNS[key]=(time.monotonic()+60,addresses)


def fetch(args,ctx):
 import websocket
 url=str(args.get('url') or '');parsed=urlsplit(url)
 if args.get('confirm') is not True or parsed.scheme not in ('http','https') or not parsed.hostname or parsed.username or parsed.password:return {'ok':False,'error':'Confirmed HTTP(S) navigation required'}
 public_only=args.get('public_only') is True
 if public_only:
  try:public_url(url)
  except (ValueError,OSError):return {'ok':False,'error':'Public URL resolves to a private or unavailable destination'}
 tab=args.get('tab_id');target=cdp.target_by_id(tab)
 if not target:return {'ok':False,'error':'Owned tab no longer exists'}
 ws=cdp.connect_ws(target['webSocketDebuggerUrl']);started=time.monotonic();budget=min(30,max(2,float(args.get('timeout_s',20))))
 wait_mode=args.get('wait_for') or args.get('wait_until') or 'networkidle'
 try:
  cdp.ws_send_recv(ws,'Page.enable');cdp.ws_send_recv(ws,'Network.enable')
  if public_only:cdp.ws_send_recv(ws,'Fetch.enable',{'patterns':[{'urlPattern':'*','requestStage':'Request'}]})
  # Keep event consumption on this dedicated socket so command helpers cannot discard load events.
  ws.send(json.dumps({'id':1,'method':'Page.navigate','params':{'url':url}}))
  inflight=set();loaded=False;last=time.monotonic();status=0;command_id=1000
  while time.monotonic()-started<budget:
   if wait_mode=='load':
    if loaded and time.monotonic()-last>=.1:break
   elif loaded and not inflight and time.monotonic()-last>=.25:break
   ws.settimeout(.1)
   try:event=json.loads(ws.recv())
   except websocket.WebSocketTimeoutException:continue
   name=event.get('method');p=event.get('params',{})
   if name=='Fetch.requestPaused' and public_only:
    command_id+=1
    try:
     public_url(p.get('request',{}).get('url',''))
     method='Fetch.continueRequest';params={'requestId':p['requestId']}
    except (ValueError,OSError):method='Fetch.failRequest';params={'requestId':p['requestId'],'errorReason':'AccessDenied'}
    ws.send(json.dumps({'id':command_id,'method':method,'params':params}))
    if method=='Fetch.failRequest' and p.get('resourceType')=='Document':return {'ok':False,'error':'Private document destination blocked'}
    continue
   if event.get('id')==1 and event.get('result',{}).get('errorText'):raise ValueError('Browser navigation failed')
   if name=='Page.loadEventFired':loaded=True;last=time.monotonic()
   elif name=='Network.requestWillBeSent' and p.get('type') not in ('WebSocket','EventSource'):inflight.add(p['requestId']);last=time.monotonic()
   elif name in ('Network.loadingFinished','Network.loadingFailed'):inflight.discard(p.get('requestId'));last=time.monotonic()
   elif name=='Network.responseReceived' and p.get('type')=='Document':status=int(p.get('response',{}).get('status',0))
  else:return {'ok':False,'error':'Page did not reach load/network idle before timeout','status':status}
  ws.settimeout(5)
  result=cdp.ws_send_recv(ws,'Runtime.evaluate',{'expression':"({html:document.documentElement.outerHTML.slice(0,4194305),final_url:location.href,title:document.title})",'returnByValue':True},timeout=5)
  value=result.get('result',{}).get('value',{})
  if len(value.get('html','').encode('utf-8'))>4194304:return {'ok':False,'error':'Page exceeds 4 MiB limit'}
  return {'ok':status<400 if status else True,'tab_id':tab,'status':status,**value,'settled_by':'Page.loadEventFired + Network.loadingFinished','elapsed_s':round(time.monotonic()-started,3)}
 except Exception:return {'ok':False,'error':'Public page navigation failed'}
 finally:
  try:cdp.ws_send_recv(ws,'Page.stopLoading',timeout=2)
  except Exception:pass
  if public_only:
   try:
    cdp.ws_send_recv(ws,'Page.navigate',{'url':'about:blank'},timeout=2)
    cdp.ws_send_recv(ws,'Fetch.disable',timeout=2)
   except Exception:pass
  ws.close()
