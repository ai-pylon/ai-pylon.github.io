# AppUI source and portable distributions

Read the repository AGENTS.md first. `appui-shim.js` is generated from ordered
`ui/portable-shim/*.js` sources declared in `artifacts.json`. The account
distributions use `ui/account/` common parts plus auth or claimed-ID policy
parts. `artifacts.json` also declares the generated SysDoc Viewer account mirror;
the same builder updates and checks it when that optional app is installed. It must not recreate a retired app solely to write a mirror. Do not edit any generated
distribution directly. The parts retain its original closures, so some are
not individually executable scripts.

After source changes, run from the workspace root (source files live in pylon-client):

```
py -3 pylon-client/appui/dev/build_artifacts.py
py -3 pylon-client/appui/dev/build_artifacts.py --check
py -3 pylon-client/appui/dev/check_bundles.py
node --test pylon-client/appui/tests/test_runtime.js
node --test pylon-client/appui/tests/test_services.js
node --test pylon-client/appui/tests/test_networking.js
py -3 pylon-client/appui/tests/test_browser.py
py -3 pylon-client/appui/tests/test_browser.py --minify
node --check pylon-client/appui/appui-shim.js
node --check pylon-client/appui/account.js
node --check pylon-client/appui/account-claimed.js
```

The framework serves declared distributions through the existing asset builder
in a worker, with source-driven caching, content ETags and revalidation. Default
shim output stays unminified for compatibility; `?minify=1` opts in. Hosted
building does not write the distribution. The on-disk file stays self-contained
for publishing/mirroring; the builder's `--check` rejects drift from its maintained parts.

The portable shim and full runtime have compatibility differences. Refactoring
must preserve each deployment's public API/behavior and be checked in a browser.
Do not add an independent copy of a general helper to a page.

## Management UI
- UI-001: Framework management pages use shared AppUI loader, shell or documented shell-less entry, API/dialog/clipboard/theme tokens. Consult AppUI Guide; security-sensitive public OAuth consent may remain standalone with restrictive CSP.
- UI-002: Verify real browser load, assets, editing, confirm/cancel and responsive layout.

- UI-003: Use existing AppUIUrlFields.link/read/prefill with an explicit field schema for cross-app form links; never route secrets or operations through URL parameters. Preserve manual review and confirmation. Verify links through login as well as an already authenticated page.
- UI-004: Navigation trees and item-browsing AppUI apps must enable right-click context menus (`AppUIContextMenu`) and URL route synchronization (`history.pushState` + `popstate` restore, e.g. `AppUIFeedTree` default `syncUrl: true`) by default so selections are shareable and Back/Forward navigation works out of the box.
- Charts take UTC times as strings (F-022); register AppUIHostHooks after AppUIReady (F-023).
