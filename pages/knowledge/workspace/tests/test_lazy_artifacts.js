// test_lazy_artifacts — assert the #12 lazy feature artifacts are genuinely
// DEFERRED, not eagerly loaded (WORKSPACE_IMPROVEMENTS_NEXT #6).
//
// The code-split moved three dialog clusters to lazy ES-module artifacts loaded
// ON FIRST OPEN via AppUILazyFeature (dynamic import()), with thin entry stubs
// staying eager in src/. This codifies the CDP-by-hand checks from the finalize
// session so a future EAGER-regression (someone adding a <script src> for one,
// or breaking its factory export) fails a gate instead of silently re-bloating
// the initial page parse.
//
// Two assertions per artifact:
//   1. index.html does NOT reference it as an eager <script src="..."> — so it
//      only enters the page via a dynamic import() at use time.
//   2. the artifact is a VALID ES module whose public factory export
//      (create<Name>Dialogs) is a function — so the AppUILazyFeature
//      initialize() can actually build it after the dynamic import resolves.
//
//   node apps/knowledge/workspace/page/tests/test_lazy_artifacts.js
//
// Pure Node (fs + a dynamic import() of each artifact as ESM). No browser/host.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");

const PAGE = path.resolve(__dirname, "..");
const INDEX = path.join(PAGE, "index.html");

// artifact file -> its expected public factory export name
const ARTIFACTS = {
  "credentials-dialogs.js": "createCredentialsDialogs",
  "source-links-dialogs.js": "createSourceLinksDialogs",
  "source-pickers-dialogs.js": "createSourcePickersDialogs",
  "fpt-view.js": "createFptView",
  "code-services.js": "createCodeServices",
};

let fails = 0;
function check(name, cond) {
  console.log((cond ? "  PASS " : "  FAIL ") + name);
  if (!cond) fails++;
}

async function main() {
  const indexHtml = fs.readFileSync(INDEX, "utf-8");
  // Every eager <script src="..."> in index.html (the ones that parse at load).
  const eagerSrcs = [];
  const re = /<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(indexHtml)) !== null) {
    eagerSrcs.push(m[1].split("?")[0].split("/").pop());
  }

  for (const [file, factory] of Object.entries(ARTIFACTS)) {
    const fp = path.join(PAGE, file);
    check(file + " exists", fs.existsSync(fp));
    if (!fs.existsSync(fp)) continue;

    // 1) NOT an eager <script src> in index.html → genuinely deferred.
    check(file + " not eagerly <script>-loaded in index.html",
          !eagerSrcs.includes(file));

    // 2) valid ES module exposing its factory. Dynamic-import a temp .mjs copy
    //    (node treats .js as CJS by default; the artifact is authored as ESM).
    const src = fs.readFileSync(fp, "utf-8");
    check(file + " declares `export function " + factory + "`",
          new RegExp("export\\s+function\\s+" + factory + "\\b").test(src));

    const tmp = path.join(os.tmpdir(),
      "lazyart_" + Date.now() + "_" + Math.random().toString(36).slice(2) + ".mjs");
    let mod = null, importErr = null;
    try {
      fs.writeFileSync(tmp, src);
      mod = await import("file://" + tmp.replace(/\\/g, "/"));
    } catch (e) {
      importErr = e;
    } finally {
      try { fs.unlinkSync(tmp); } catch (_e) { /* ignore */ }
    }
    check(file + " is a loadable ES module (no import-time error)",
          importErr === null);
    check(file + " exports " + factory + "() as a function",
          !!mod && typeof mod[factory] === "function");
  }

  // Sanity: the entry stubs that WIRE the lazy features stay eager in src/ (the
  // AppUILazyFeature.create({src:"<artifact>?v=N"}) registration). Assert each
  // artifact is referenced by a lazy-feature `src:` somewhere in src/ — so the
  // deferral is actually hooked up (not orphaned).
  const srcDir = path.join(PAGE, "src");
  const srcBlob = fs.readdirSync(srcDir)
    .filter((f) => f.endsWith(".js"))
    .map((f) => fs.readFileSync(path.join(srcDir, f), "utf-8"))
    .join("\n");
  for (const file of Object.keys(ARTIFACTS)) {
    check(file + " is wired via an AppUILazyFeature src: in src/",
          srcBlob.includes(file));
  }

  console.log("\n" + (fails === 0 ? "ALL PASS" : "FAILURES (" + fails + ")"));
  process.exit(fails === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
