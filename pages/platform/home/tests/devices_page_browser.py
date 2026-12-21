"""APPFORGE_MULTIUSER_NEXT2 #14 #16 #21 #22 in a REAL browser (headless Chromium): the AppUI Devices page served by a
running host (default http://127.0.0.1:8910) with the shared-frontend gateway's JSON endpoints answered by fixtures
(page.route): the member renames and rotates his PC, cancels an open enrollment code, sees each device's update
history; the admin section shows the paused release and the last update per device.

    py -3 pylon-client/pages/platform/home/tests/devices_page_browser.py [--base http://127.0.0.1:8910]
"""
import json
import sys

BASE = sys.argv[sys.argv.index('--base') + 1] if '--base' in sys.argv else 'http://127.0.0.1:8910'
EP = 'managed-win-emp01-pc1'
STATE = {'label': None, 'codes': [{'id': 'abcdef012345', 'expires_in': 1500}], 'posts': []}


def devices():
    return {'ok': True, 'user': 'emp01', 'limit': 5, 'codes': STATE['codes'],
            'devices': [{'endpoint': EP, 'platform': 'windows', 'active': True, 'owner': 'emp01', 'label': STATE['label'],
                         'offer': {'build': 'b-old', 'latest': 'b-new', 'canary': False, 'all_at': 1796200000},
                         'updates': [{'result': 'updated', 'build': 'b-old', 'at': 1796000000},
                                     {'result': 'rolled_back', 'build': 'b-new', 'at': 1796100000}]}]}


ADMIN = {'ok': True, 'users': [{'user': 'emp01', 'role': 'member', 'active': True, 'source': 'store', 'devices': 1,
                                'calls': 3, 'errors': 0, 'p95_ms': 40, 'inflight': 0}],
         'devices': [{'endpoint': EP, 'owner': 'emp01', 'active': True, 'online': True, 'connects': 2,
                      'update': {'result': 'rolled_back', 'build': 'b-new', 'at': 1796100000}}],
         'member_apps': ['ai/llm_server'], 'quota': {'rpm': 120, 'inflight': 16},
         'release': {'build': 'b-new', 'rollbacks': 2, 'paused': True, 'pause_after': 2}}


def main():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print('SKIP: playwright not installed')
        return 0
    fails = []

    def handle(route, request):
        url = request.url.split('?')[0]
        if url.endswith('/_pylon/users') and request.method == 'POST':
            body = json.loads(request.post_data or '{}')
            STATE['posts'].append(body)
            if body.get('action') == 'release':        # NEXT3 #11: the admin resumes the paused release
                ADMIN['release'] = dict(ADMIN['release'], paused=body.get('state') == 'pause',
                                        override=None if body.get('state') == 'auto' else body.get('state'))
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True}))
        if url.endswith('/_pylon/devices') and request.method == 'POST':
            body = json.loads(request.post_data or '{}')
            STATE['posts'].append(body)
            if body.get('action') == 'rename':
                STATE['label'] = body.get('label') or None
                out = {'ok': True, 'endpoint': EP, 'label': STATE['label']}
            elif body.get('action') == 'rotate':
                out = {'ok': True, 'endpoint': EP, 'rotating': True}
            elif body.get('action') == 'cancel_code':
                STATE['codes'] = [c for c in STATE['codes'] if c['id'] != body.get('id')]
                out = {'ok': True, 'codes': STATE['codes']}
            else:
                out = {'ok': False, 'error': 'unexpected'}
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(out))
        if url.endswith('/_pylon/devices'):
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(devices()))
        if url.endswith('/_pylon/admin/data'):
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(ADMIN))
        if url.endswith('/_pylon/audit'):
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'rows': []}))
        if url.endswith('/v1/apps'):
            return route.fulfill(status=200, content_type='application/json',
                                 body=json.dumps({'devices': [{'endpoint': EP, 'online': True, 'release': True}]}))
        return route.continue_()

    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page(viewport={'width': 1200, 'height': 900})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.route('**/_pylon/**', handle)
        page.route('**/v1/apps', handle)
        page.on('dialog', lambda d: d.accept('Office desktop') if d.type == 'prompt' else d.accept())
        page.goto(BASE + '/apps/platform/home/devices.htm')
        page.wait_for_selector('.dv-rename', timeout=30000)
        txt = page.inner_text('#dv-devices')
        if 'rolled back b-new' not in txt or 'updated b-old' not in txt:
            fails.append('update history missing: %r' % txt[:300])
        if 'staged rollout: b-new reaches this PC' not in txt or 'offered now: b-old' not in txt:   # NEXT3 #14
            fails.append('release offer missing: %r' % txt[:400])
        if 'abcdef012345' not in page.inner_text('#dv-codes'):
            fails.append('open code not listed')
        page.click('.dv-rename')
        page.wait_for_function("document.querySelector('#dv-devices').innerText.includes('Office desktop')", timeout=10000)
        page.click('.dv-rotate')
        page.wait_for_timeout(500)
        if not any(x.get('action') == 'rotate' and x.get('endpoint') == EP for x in STATE['posts']):
            fails.append('rotate not posted')
        page.click('.dv-cancel')
        page.wait_for_function("!document.querySelector('#dv-codes').innerText.includes('abcdef012345')", timeout=10000)
        page.wait_for_selector('#dv-admin:not([style*="display: none"])', timeout=10000)
        rel = page.inner_text('#dv-release')
        if 'PAUSED' not in rel or '2 devices' not in rel:
            fails.append('paused release not shown: %r' % rel)
        page.click('.dv-rel[data-s="resume"]')                       # NEXT3 #11: the admin resumes it
        page.wait_for_function("document.querySelector('#dv-release').innerText.includes('resumed by the admin')",
                               timeout=10000)
        if not any(x.get('action') == 'release' and x.get('state') == 'resume' for x in STATE['posts']):
            fails.append('resume not posted')
        if not page.is_visible('.dv-rel[data-s="auto"]'):
            fails.append('no Automatic button after a resume')
        if 'rolled back b-new' not in page.inner_text('#dv-health'):
            fails.append('device health lacks the last update')
        if errors:
            fails.append('page errors: %s' % errors[:3])
        page.set_viewport_size({'width': 420, 'height': 900})      # narrow: still usable (UI-002)
        page.wait_for_timeout(200)
        if not page.is_visible('.dv-rename'):
            fails.append('rename button hidden on a narrow viewport')
        # #21: the home launchpad shows the Devices button only where the gateway answers /_pylon/devices
        for shared in (True, False):
            hp = b.new_page()
            if shared:
                hp.route('**/_pylon/devices', lambda r, q: r.fulfill(status=200, content_type='application/json',
                                                                    body=json.dumps(devices())))
            else:
                hp.route('**/_pylon/devices', lambda r, q: r.fulfill(status=404, content_type='application/json', body='{}'))
            hp.goto(BASE + '/apps/platform/home/')
            hp.wait_for_selector('#hp-devices', state='attached', timeout=30000)
            hp.wait_for_timeout(1500)
            if hp.is_visible('#hp-devices') != shared:
                fails.append('home Devices button visible=%s on a %s host' % (not shared, 'shared' if shared else 'local'))
            hp.close()
        b.close()
    print('PASS devices page: rename, rotate, history, cancel code, paused release' if not fails else 'FAIL ' + '; '.join(fails))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
