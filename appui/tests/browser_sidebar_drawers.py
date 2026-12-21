"""AppUISidebarDrawers (appui/ui/shell/sidebar-drawers.js) in Chromium, Firefox and WebKit, against a running host.

With a status bar: ◧ ◨ toggles there at every width, shown per side with content, aria-pressed follows the sidebar.
Without one: a floating rail in narrow mode only, once a side has content; drawer opens, Esc and backdrop close it.
Usage: py -3 browser_sidebar_drawers.py [base_url]   (default http://127.0.0.1:8910)
"""
import sys

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8910").rstrip("/")
PAGE = """<!doctype html><html><head><meta name=viewport content="width=device-width"></head><body style="margin:0">
<div id=main style="position:relative;display:flex;height:100vh"><div id=L style="width:200px"></div><div id=C style="flex:1">content</div>
<div id=R style="width:200px"></div></div>%s
<script src="%s/appui/ui/shell/sidebar-drawers.js"></script>
<script>
  var toggled = [];
  window.ctl = AppUISidebarDrawers.create({main: main, left: L, right: R, statusHost: window.S || null,
    toggles: window.S ? {left: function () { L.classList.toggle('ai-app-hidden'); toggled.push('left'); }} : undefined});
</script></body></html>"""
STATE = """() => { const box = document.querySelector('.ai-status-sidebars') || document.querySelector('.ai-app-sidebar-rail');
  const bs = box ? [...box.querySelectorAll('button')] : [];
  return {kind: box ? box.className : null, shown: !!(box && !box.hidden && box.getBoundingClientRect().width > 0),
          buttons: bs.filter(b => !b.hidden).map(b => b.getAttribute('aria-label') + ':' + b.getAttribute('aria-pressed')),
          hasRail: document.body.classList.contains('ai-app-has-rail'),
          rightOpen: document.body.classList.contains('ai-app-compact-right-open'),
          backdrop: !!document.querySelector('.ai-app-sidebar-backdrop:not([hidden])')}; }"""


def check(cond, what):
    if not cond:
        raise AssertionError(what)


def main():
    with sync_playwright() as pw:
        for engine in ("chromium", "firefox", "webkit"):
            br = getattr(pw, engine).launch()
            for width in (390, 1366):
                narrow = width < 850
                # 1) no status bar -> floating rail
                pg = br.new_page(viewport={"width": width, "height": 800})
                errors = []
                pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(BASE + "/appui/")
                pg.set_content(PAGE % ("", BASE))
                pg.wait_for_function("() => window.ctl")
                s = pg.evaluate(STATE)
                check(not s["shown"] and not s["buttons"], f"{engine} {width}: rail hidden while sidebars are empty {s}")
                pg.evaluate("() => R.appendChild(document.createElement('div'))")
                pg.wait_for_timeout(150)
                s = pg.evaluate(STATE)
                check(s["shown"] == narrow and s["hasRail"] == narrow, f"{engine} {width}: rail only in narrow mode {s}")
                if narrow:
                    pg.click(".ai-app-sidebar-rail button:not([hidden])")
                    s = pg.evaluate(STATE)
                    check(s["rightOpen"] and s["backdrop"], f"{engine}: rail opens the drawer {s}")
                    pg.keyboard.press("Escape")
                    check(not pg.evaluate(STATE)["rightOpen"], f"{engine}: Esc closes the drawer")
                    pg.click(".ai-app-sidebar-rail button:not([hidden])")
                    pg.mouse.click(5, 400)   # the backdrop (left side has no drawer)
                    check(not pg.evaluate(STATE)["rightOpen"], f"{engine}: backdrop closes the drawer")
                check(not errors, f"{engine} {width}: page errors {errors}")
                pg.close()
                # 2) status bar -> toggles there at every width, host toggles called
                pg = br.new_page(viewport={"width": width, "height": 800})
                pg.goto(BASE + "/appui/")
                pg.set_content(PAGE % ("<div id=SB style='display:flex'><script>window.S = SB;</script></div>", BASE))
                pg.wait_for_function("() => window.ctl")
                pg.evaluate("() => L.appendChild(document.createElement('div'))")
                pg.wait_for_timeout(150)
                s = pg.evaluate(STATE)
                check(s["kind"] == "ai-status-sidebars" and s["shown"], f"{engine} {width}: toggles in the status bar {s}")
                want = "Left:false" if narrow else "Left:true"
                check(s["buttons"] == [want], f"{engine} {width}: only the side with content, pressed state {s}")
                pg.click(".ai-status-sidebars button:not([hidden])")
                check(pg.evaluate("() => toggled") == ["left"], f"{engine} {width}: host toggle called")
                if not narrow:
                    check(pg.evaluate(STATE)["buttons"] == ["Left:false"], f"{engine}: pressed follows a collapse")
                pg.close()
            br.close()
    print("PASS: sidebar drawers - status-bar toggles and floating rail fallback in chromium, firefox, webkit")


if __name__ == "__main__":
    main()
