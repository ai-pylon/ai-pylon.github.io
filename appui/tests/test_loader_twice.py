"""A second evaluation of /appui/loader.js must not re-run bundles whose files already ran.

Regression for the ISS-175 regression (2026-12-01, "Identifier 'AppUIStreamEvents' has already been declared"): the
`loaded` bundle map was shared through window.AppUIAssets but the per-file registry was not, so a second loader copy
saw foundationCore as loaded but stream-events.js as not, and evaluated the streamEvents bundle a second time.
Needs the host on :8910.  py -3.10 framework/appui/tests/test_loader_twice.py
"""
import sys

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8910"
PAGE = "/apps/platform/settings/"       # a plain AppUI page that loads foundation through the loader


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(BASE + PAGE, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_function("window.AppUIAssets && window.AppUIAssets.loaded && window.AppUIAssets.loaded.has('foundationCore')",
                               timeout=30000)
        page.evaluate("AppUIAssets.loaded.get('foundationCore')")
        page.wait_for_timeout(1500)
        # evaluate the loader a SECOND time, then ask it for a bundle whose only file foundationCore already ran
        page.evaluate("""() => new Promise((res, rej) => {
            const s = document.createElement('script'); s.src = '/appui/loader.js?second=1';
            s.onload = res; s.onerror = rej; document.head.appendChild(s); })""")
        shared = page.evaluate("AppUIAssets._loadedFiles instanceof Set && AppUIAssets._loadedFiles.has('/appui/src/runtime/stream-events.js')")
        page.evaluate("AppUIAssets.load('streamEvents')")
        page.wait_for_timeout(2500)
        browser.close()
    dup = [e for e in errors if "already been declared" in e]
    print("shared file registry:", shared, "| errors:", errors[:3])
    if dup or not shared:
        print("FAIL")
        return 1
    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
