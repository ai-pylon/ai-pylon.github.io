"""auto_update.py - keep an initiator-installed PC on the LATEST ai-pylon of its shared frontend (APPFORGE_MULTIUSER
#34 #56: members' servers are auto-updated, the frontend always runs the latest).

Only for an install the initiator made (<home>/release.json) whose bridge was enrolled with ``bridge.py enroll``
(bridge.json "frontend"). Every PYLON_AUTO_UPDATE_S (default 3600 s) it asks the frontend for its current release with
this PC's device token; when that differs from release.json and the PC has been idle for IDLE_S (no bridge call),
it starts the frontend's initiator DETACHED (it stops this daemon, installs the release, runs setup and starts the
server again). PYLON_AUTO_UPDATE=0 turns it off. The release is SHA-256 checked by the initiator.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

CHECK_S = int(os.environ.get('PYLON_AUTO_UPDATE_S', '3600') or 3600)
IDLE_S = int(os.environ.get('PYLON_AUTO_UPDATE_IDLE_S', '600') or 600)


def home():
    """The ai-pylon home (the folder holding pylon-server and pylon-client)."""
    root = os.environ.get('PYLON_SERVER_ROOT')
    if root:
        return Path(root).resolve().parent
    return Path(__file__).resolve().parents[3]


def installed_release(h=None):
    try:
        return json.loads((Path(h or home()) / 'release.json').read_text(encoding='utf-8-sig')).get('archive_sha256')
    except (OSError, ValueError, AttributeError):
        return None


def last_result(h=None):
    """The initiator's last update result (APPFORGE_MULTIUSER_NEXT #16 #19): {result: updated|rolled_back, build, at,
    error} or None."""
    try:
        r = json.loads((Path(h or home()) / 'data' / 'logs' / 'update-result.json').read_text(encoding='utf-8-sig'))
    except (OSError, ValueError):
        return None
    return r if isinstance(r, dict) and r.get('result') in ('updated', 'rolled_back') else None


_LAST_META = {}             # frontend -> (etag, meta) of the last answer (APPFORGE_MULTIUSER_NEXT2 #34)


def latest_release(frontend, token, opener=None):
    """The frontend's release meta for this PC. A conditional GET: an unchanged release answers 304 (no body) and the
    meta kept from the last check is used."""
    url = frontend.rstrip('/') + '/_pylon/release'
    hdrs = {'Authorization': 'Bearer ' + token}
    kept = _LAST_META.get(url)
    if kept:
        hdrs['If-None-Match'] = kept[0]
    req = urllib.request.Request(url, headers=hdrs)
    try:
        with (opener or urllib.request.urlopen)(req, timeout=30) as r:
            raw, etag = r.read(), (getattr(r, 'headers', None) or {}).get('ETag')
    except urllib.error.HTTPError as exc:
        if exc.code == 304 and kept:
            return kept[1]
        raise
    meta = json.loads(raw.decode('utf-8'))
    meta = meta if isinstance(meta, dict) and meta.get('ok') else None
    if meta and etag:
        _LAST_META[url] = (etag, meta)
    return meta


def due(cfg, status, have, latest, now=None):
    """Should the update start now? -> (bool, why)."""
    now = time.time() if now is None else now
    if os.environ.get('PYLON_AUTO_UPDATE', '1').strip() in ('0', 'off', 'no'):
        return False, 'off'
    if not cfg.get('frontend') or not have:
        return False, 'not an initiator install'
    if not latest or not latest.get('archive_sha256'):
        return False, 'no release on the frontend'
    if latest['archive_sha256'] == have:
        return False, 'up to date'
    last = (status or {}).get('last_call_at') or 0
    if now - last < IDLE_S:
        return False, 'in use (last call %d s ago)' % (now - last)
    return True, 'update %s -> %s' % (have[:12], latest['archive_sha256'][:12])


def start(frontend, h=None, popen=None):
    """Start the initiator detached (it outlives this daemon, which it stops). The INSTALLED copy runs when there is
    one (APPFORGE_MULTIUSER_NEXT #5: a frontend that is not to be trusted must not hand this PC the installer code),
    else the frontend's."""
    h = str(h or home())
    q = lambda v: v.replace("'", "''")
    local = Path(h) / 'pylon-server' / 'http' / 'aiweb' / 'init_template.ps1'
    if local.is_file():
        cmd = "& '%s' -Frontend '%s' -InstallDir '%s'" % (q(str(local)), q(frontend.rstrip('/')), q(h))
    else:
        cmd = ("& ([scriptblock]::Create((Invoke-RestMethod '%s/_pylon/init.ps1'))) -InstallDir '%s'"
               % (frontend.rstrip('/'), q(h)))
    port = os.environ.get('PYLON2_SERVER_PORT', '').strip()
    if port.isdigit() and 0 < int(port) < 65536:
        cmd += ' -Port %d' % int(port)            # restart where it ran (APPFORGE_MULTIUSER_NEXT #19)
    log = Path(h) / 'data' / 'logs' / 'auto-update.log'
    log.parent.mkdir(parents=True, exist_ok=True)
    # NEW_PROCESS_GROUP | NO_WINDOW | BREAKAWAY_FROM_JOB: outlives this daemon (whose Job Object kills its children)
    # with a hidden console - NOT DETACHED_PROCESS: without a console the initiator's Write-Host fails and it stops
    args = ['powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd]
    with open(log, 'a', encoding='utf-8') as out:
        try:
            return (popen or subprocess.Popen)(args, stdout=out, stderr=subprocess.STDOUT,
                                               creationflags=0x00000200 | 0x08000000 | 0x01000000, close_fds=True)
        except OSError:                           # a job that forbids breakaway: still a separate group
            return (popen or subprocess.Popen)(args, stdout=out, stderr=subprocess.STDOUT,
                                               creationflags=0x00000200 | 0x08000000, close_fds=True)


def check_once(log=print, opener=None, popen=None):
    """One check: -> (started, why)."""
    import bridge
    cfg = bridge.load_config()
    have = installed_release()
    if not cfg.get('frontend') or not have:
        return False, 'not an initiator install'
    try:
        tok = bridge.read_token()
        latest = latest_release(cfg['frontend'], tok, opener)
    except Exception as exc:  # noqa: BLE001 - offline / frontend down: try again later
        return False, 'check failed: %s' % str(exc)[:200]
    go, why = due(cfg, bridge.read_status(), have, latest)
    if go:
        # signed releases (#5 of NEXT): verified with the key pinned in the installed tree; refused otherwise
        import release_verify
        key = release_verify.pinned_key(home())
        if key is not None:
            ok, vwhy = release_verify.verify(latest, key)
            if not ok:
                log('[auto-update] REFUSED %s: %s' % (latest.get('build'), vwhy))
                return False, 'refused: ' + vwhy
        log('[auto-update] %s' % why)
        start(cfg['frontend'], popen=popen)
    return go, why


async def loop(log=print):
    import asyncio
    await asyncio.sleep(120)                       # never right at start
    while True:
        try:
            await asyncio.to_thread(check_once, log)
        except Exception as exc:  # noqa: BLE001
            log('[auto-update] %s' % exc)
        await asyncio.sleep(CHECK_S)


if __name__ == '__main__':
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    print(check_once())
