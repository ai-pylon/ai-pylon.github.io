"""Refresh server tray controls only after the reverse capability channel is ready."""
import asyncio
import json
import os
from urllib.parse import urlsplit
import urllib.request


async def refresh_after_registration(framework_url, cfg):
    mode = (os.environ.get('PYLON2_DAEMON_MODE') or cfg.get('mode') or 'server').lower()
    if mode not in ('server', 'full') or cfg.get('tray_autostart') is False:
        return {'ok': True, 'skipped': True}
    parsed = urlsplit(framework_url)
    if parsed.scheme not in ('ws', 'wss', 'http', 'https') or parsed.hostname not in ('127.0.0.1', 'localhost', '::1') or parsed.username or parsed.password:
        return {'ok': True, 'skipped': True}
    # This is the supervised local gateway, not a remote connection target.
    base = ('https' if parsed.scheme in ('https','wss') else 'http') + '://' + parsed.netloc
    import serve_mode
    def refresh():
        token = serve_mode.local_api_token_path().read_text(encoding='utf-8').strip()
        if not token: raise ValueError('Local API credential unavailable')
        req = urllib.request.Request(base + '/v1/apps/system/tray/refresh', data=b'{"confirm":true}', headers={'Content-Type':'application/json', 'Authorization':'Bearer '+token})
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(req, timeout=20) as response:
            return json.load(response)
    for delay in (0, 1, 3, 6):
        if delay: await asyncio.sleep(delay)
        try:
            result = await asyncio.to_thread(refresh)
            if result.get('ok') and result.get('delivered'): return result
        except (OSError, ValueError):
            pass
    return {'ok': False, 'error': 'Tray refresh unavailable after endpoint registration'}
