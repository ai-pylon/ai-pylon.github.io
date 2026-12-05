"""A bundle that outlives the loader's 60 s pending cap must never be requested a second time.

Regression for the ISS-175 regression (2026-12-01 09:57, "Identifier 'AppUIStreamEvents' has already been declared"):
after a pending timeout the bundle was dropped from the loaded map, so the next AppUIAssets.load() injected a second
<script>; when the first finally arrived both executed. Now the bundle stays registered on its first element.
Takes ~80 s (it has to wait out the cap). Needs the host on :8910.
  py -3.10 framework/appui/tests/test_loader_pending_reload.py
"""
import sys

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8910"
PAGE = "/apps/platform/settings/"
BUNDLE = "textDiff"                    # a small bundle the page does not load itself


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        errors, hits = [], []
        page.on("pageerror", lambda e: errors.append(str(e)))

        def slow(route):
            hits.append(route.request.url)
            if len(hits) == 1:
                page.wait_for_timeout(65000)         # past the 10 s + 50 s pending cap
            route.continue_()

        page.goto(BASE + PAGE, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_function("window.AppUIAssets && AppUIAssets.loaded && AppUIAssets.loaded.has('foundationCore')", timeout=30000)
        if page.evaluate("AppUIAssets.loaded.has(%r)" % BUNDLE):
            print("SKIP: the page already loads", BUNDLE)
            return 0
        page.route("**/appui/bundle/%s.js*" % BUNDLE, slow)
        page.evaluate("window.__first = AppUIAssets.load(%r).then(() => 'ok', e => (e && e.pending) ? 'pending' : 'error:' + e)" % BUNDLE)
        first = page.evaluate("window.__first")             # resolves after ~60 s as 'pending'
        # the caller retries; it must WAIT for the first element, not inject a second one
        page.evaluate("window.__second = AppUIAssets.load(%r).then(() => 'ok', e => 'error:' + e)" % BUNDLE)
        page.wait_for_timeout(9000)                         # the held response is released ~5 s after the cap
        second = page.evaluate("window.__second")
        browser.close()
    dup = [e for e in errors if "already been declared" in e]
    print("first:", first, "| second:", second, "| requests:", len(hits), "| errors:", errors[:2])
    if first != "pending" or second != "ok" or len(hits) != 1 or dup:
        print("FAIL")
        return 1
    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
