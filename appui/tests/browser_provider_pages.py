"""Run real provider pages with an isolated HTTP fixture and no model calls."""
import json
import threading
from http.server import ThreadingHTTPServer

from test_browser import Handler, find_browser
from playwright.sync_api import sync_playwright, expect


class ProviderFixture(Handler):
    minify = True

    def do_POST(self):
        args = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        response = {"ok": True}
        if self.path.endswith("/status"):
            response.update(installed=True, ready=True, detail="Signed in")
        if self.path.endswith("/generate"):
            self.server.calls.append((self.path, args))
            response.update(content="<b>literal response</b>", model="fixture")
        raw = json.dumps(response).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), ProviderFixture)
    server.calls = []
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=find_browser(), headless=True)
            page = browser.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.set_default_timeout(7000)
            for name in ("Codex", "Antigravity", "Kiro"):
                server.calls.clear()
                page.set_viewport_size({"width": 1120, "height": 750})
                app = "ai/" + name.lower()
                page.goto(f"http://127.0.0.1:{server.server_port}/apps/{app}/index.htm")
                expect(page.get_by_role("heading", name=name, exact=True)).to_be_visible()
                expect(page.locator(".pp-state")).to_have_text("Connected")
                assert page.evaluate("AppUI.pages.names().includes('provider')")
                assert page.evaluate("Object.keys(AppUI.template.mount().regions).length") == 9
                send = page.get_by_role("button", name="Send to " + name)
                expect(send).to_be_disabled()
                page.get_by_label("Prompt", exact=True).fill("Hello")
                page.get_by_label("Model", exact=True).fill("test")
                send.click()
                page.get_by_role("button", name="Cancel", exact=True).click()
                expect(send).to_be_enabled()
                assert not server.calls
                send.click()
                page.get_by_role("button", name="OK", exact=True).click()
                expect(page.locator(".pp-grid pre")).to_have_text("<b>literal response</b>")
                assert not page.locator(".pp-grid pre b").count()
                assert server.calls == [(f"/v1/apps/{app}/generate",
                                         {"prompt": "Hello", "model": "test", "confirm": True})], server.calls
                page.get_by_role("button", name="Clear", exact=True).click()
                expect(send).to_be_disabled()
                page.set_viewport_size({"width": 375, "height": 760})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
                assert page.locator(".provider-page").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
                print("PASS", app, "template, confirmation, generation, literal text, mobile")
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
