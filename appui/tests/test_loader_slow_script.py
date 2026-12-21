"""A slow (not failed) bundle must not be loaded twice: the loader waits instead of retrying.

Regression for ISS-175 / ISS-176 ("Identifier 'AppUIChatView' has already been declared"):
a bundle slower than the 10 s timeout was re-requested, both copies executed.
Needs the host on :8910.  py -3.10 framework/appui/tests/test_loader_slow_script.py
"""
import sys
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:8910"
PAGES = ["/apps/office/meeting_video/", "/apps/knowledge/workspace/"]


def main():
    bad = []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for path in PAGES:
            page = browser.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))

            def slow(route):
                if "chatView" in route.request.url and "retry=" not in route.request.url:
                    page.wait_for_timeout(11500)
                route.continue_()

            page.route("**/appui/bundle/chatView.js*", slow)
            page.goto(BASE + path)
            page.wait_for_timeout(16000)
            dup = [e for e in errors if "already been declared" in e]
            print(path, "errors:", errors[:3])
            bad += dup
            page.close()
        browser.close()
    if bad:
        print("FAIL", bad)
        return 1
    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
