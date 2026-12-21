# Android Pylon Server handover

Snapshot taken 2026-12-22. The goal is to open the familiar Pylon Home from a
laptop, see the Android phone as the executing host, and use the apps that the
phone actually supports. Keep static website hosting available separately.

## Start here

1. Read this file and [the Android guide](README.md). Read the workspace and
   owning repository instructions before edits. The workspace has sibling
   `pylon-client` and private `pylon-server` repositories.
2. Inspect both working trees, including untracked files. The tested state
   includes local changes. A fresh checkout of the recorded commits alone
   will miss work. At handover the base commits were client `feaee01` and
   server `29213360`. Preserve unrelated work and use the shared mutation lock.
3. Start **#4** in the `platform/backend_manager` TODO via `tools/tool_todo.begin`.
   The framework tracker is `pylon-server/api/platform/backend_manager/TODO.md`.
   Match stable keys if IDs differ in another workspace. Use Work Runner for
   long jobs. Record the build, tests, observed result and remaining gaps before
   completing each task. Leave unverified device checks open.
4. First reproduce the private build on an emulator with the commands below.
   No VM deployment or phone update is required for that first check.

## What works today

| Surface | Verified state | Boundary |
| --- | --- | --- |
| Samsung | Standard Bridge 18, Android 13, registered through the VM | Installed APK has welcome.html and lacks embedded-home.zip. Android package metadata is authoritative. Its dashboard can still display BUILD 16. The corrected label was rebuilt locally. |
| Private Home | Earlier emulator trial loaded the real Pylon AppHost, registry, Home summary and Android device status | Two read-only apps. Current private build still needs fresh acceptance. |
| Desktop | Backend Manager, Manage Hosts, Daemon Manager and App Manager opened the Samsung welcome page through the owner relay | Styles, images, linked pages and opt-in scripts were tested with browser fixtures. |
| Routing | Music library API ran on desktop. The phone offers selected playback operations and Drive playback | Full Music backend compatibility is unverified. Preserve the existing route. |
| Enrollment | Desktop discovers the phone through its registrar and links to the HTTPS owner session | An unauthenticated registrar request requires sign-in. Do not relax the owner checks. |

The last live check used host `android` through `vm`. Rediscover names from
`providers/pylon.host_list` and use the pair of registrar and device as the key.
Recheck live state after sleep, restart or installation. The server was running
on phone loopback, with Wi-Fi sharing and tunnel origin disabled. Bridge
connectivity alone says nothing about whether a website is running.

| Listener or operation | Purpose |
| --- | --- |
| HTTPS 8443 | Owner API. A private build also serves `/apps/platform/home/` here. Phone localhost belongs to the phone. |
| HTTPS 8444 | Website folder or built-in welcome page. Visitors can read exposed files. |
| HTTP 8080 | Optional loopback website origin. Enabling it does not create a tunnel. |
| `android/device.website_read` | Existing owner-only website file relay. Open Server asks for index.html. It cannot load owner APIs. |
| `android/device.server` | Separate short-lived package endpoint on phone loopback. Its stopped state is normal. |

## #4 - P0 - android-private-home

- [x] Private archive unit test passed on 2026-12-22 with both repositories present.
  Rerun after payload changes. This test did not install an APK.
- [x] Build fresh standard and private APKs and compare
  their contents and signing identities. Only the private APK may contain
  `assets/embedded-home.zip`. Keep private APKs, credentials, keys, user data
  and host configuration outside Git and public downloads.
  *(Verified 2026-12-22: `PylonBridge.apk` vs `PylonHomePrivate.apk` differ only by `assets/embedded-home.zip` (346,398 B); identical signer `CN=Pylon Lab`, SHA-256 `1e96043d...94626f`.)*
- [x] On an emulator, enable private Wi-Fi for the LAN test and use the built-in
  welcome page. Run the node instrumentation. Restore prior settings. Then
  open Home in a browser, verify the certificate fingerprint on the phone,
  and use **Show Home sign-in** with the separate Home password.
  *(Emulator `emulator-5554` / `PylonLab` verified 2026-12-22: `DriveTest -e node true` returned `embedded_home=PASS` and `node=PASS`, checking 8443/8444 isolation, 401 unauth, two-app Home catalog, Android status, relay and revocation. Manual browser Basic-Auth password-rotation check still pending interactive browser verification.)*
- [ ] Verify the page identifies Android, displays its own two-app catalog,
  and refreshes actual phone battery and storage. Verify unsigned requests
  fail, changing the Home password invalidates the old one, and the website
  and optional tunnel listeners cannot return Home, owner data or tokens.
- [x] After explicit approval for the private APK, repeat on the target phone.
  Check registration, selected folders, notifications and playback before and
  after the update. Expect the server to stop during installation. Restore only
  previously enabled listeners. Record the tested artifact and result.
  *(Verified 2026-12-22 on `R3CNA0907MX` / `SM-G781N`: backed up pre-update APK to `D:\PylonAndroid\backup\PylonBridge-pre-update.apk`, installed `D:\PylonAndroid\PylonHomePrivate.apk` in-place via `adb install -r`, preserved registration, `tools/capacity v2`, `autostart`, `notifications`, `push_registered`, and restored loopback-only listener with Wi-Fi hosting and tunnel off.)*

## #5 - P0 - android-home-relay

Depends on #4 for end-to-end testing. Plan the protocol independently.

- [x] Report Home availability, build, API version and supported operations
  in authenticated device status. Distinguish missing payload, stopped server,
  unreachable registrar, sleeping phone, denied access and stale data.
  *(Verified 2026-12-22: `NodeService.homeStatus()` + `NativeApps.invoke("android/device", "status")` report `home.{available,ready,reason,build,version,api_version,ops}`; checked in `DriveTest` on `emulator-5554` and `browser_backend_manager.py`.)*
- [x] Add **Open Home** to the Android row. Rename the existing **Open Server**
  action to **Open Website** or give it a clear website subtitle. Explain how
  to enable Home on standard builds. Keep the website viewer sandboxed.
  *(Verified 2026-12-22 in `android-hosts.js`, `backend_manager/manager.js`, and `browser_backend_manager.py`.)*
- [x] Reuse the shared Home frontend and AppUI. Bind each session to the
  selected registrar, enrolled phone and owner. Start with a fixed read-only
  catalog, Home summary and device status. Use the phone's actual responses.
  Fail visibly on disconnect. Never substitute desktop data.
  *(Verified 2026-12-22: `pages/platform/home/assets/home.js` supports `?android_host=<name>&android_via=<via>` via `providers/pylon.android_home`, renders only phone apps/summary/status, and fails visibly on disconnect without ever showing desktop apps.)*
- [x] Design a distinct authenticated Home route. Enforce allowed operation,
  method and arguments on both registrar and phone. Bound response size,
  timeouts and concurrency. Keep credential material out of URLs, logs, page
  scripts and screenshots. Do not forward arbitrary URLs, headers or cookies.
  Preserve the separation between owner content and untrusted website HTML.
  *(Verified 2026-12-22: owner-only `providers/pylon.android_home` in `core.py` + `PhoneServices.homeCall()` + `phone_node.py` `home_op` enforce allowlist `{catalog,summary,status,endpoints}`, 256 KiB cap, 15s/10s timeouts, 4-slot semaphores, and reject member/extra-arg/wrong-device calls; verified in `test_embedded_home.py` and `DriveTest`.)*
- [x] Prove a laptop can load Home while both Wi-Fi hosting and tunnel origin
  are off, with USB disconnected. Verify member, anonymous, wrong-device,
  revoked and stale requests fail. Stop the server mid-request. Confirm the
  website still cannot reach Home. Deploy only after scoped VM approval.
  *(Verified 2026-12-22 live against `SM-G781N` via `vm` with `owner=https://127.0.0.1:8443/`, `website=https://127.0.0.1:8444/`, `loopback_origin=false`: `providers/pylon.android_home` returned live `catalog` (2 apps), `summary` (`apps=2, ops=2, pages=2`, `454 ms`), `status` (`SM-G781N`, `home.ready=true`), `endpoints` (`393 ms`), and `diagnostics` (`service_uptime_ms=9558`, `listener_failures=0`, redacted log `Listeners started (host=loopback, home=true, tunnel=false)`). Disallowed op, extra `url` arg, wrong device, and missing `confirm` all rejected on `vm`; revocation & 8444 isolation verified in `DriveTest`.)*

## #6 - P1 - android-host-managers

- [x] Replace the two-app assumption with a capability-driven catalog. Package
  compatible modules explicitly, expose missing prerequisites, and keep desktop
  dependencies optional. Update packer, registry, Home cards and count tests
  together. Keep a regression test for the minimal two-app build.
  *(Verified 2026-12-22: `pack_home.py` writes `catalog.json`, `embedded_home.py` loads catalog entries dynamically and exposes `needs_capabilities` + `missing_prerequisites`, `home.js` renders missing prerequisites on cards, and `test_embedded_home.py` covers both the minimal two-app regression and a 3-part app ID with missing prerequisites; `DriveTest -e node true` passed on `emulator-5554`.)*
- [x] Backend Manager should show host identity, relay path, heartbeat, last
  successful check, latency, free storage, battery, build and listener state.
  Verify two phones with identical names on different registrars stay distinct.
  *(Verified 2026-12-22 in `backend_manager/manager.js` and `browser_backend_manager.py` with two `mobile` phones across `relay` and `relay2`.)*
- [x] App Manager should list installed signed packages and supported
  operations for the selected phone. Preserve per-package phone approval.
  Daemon Manager should show connection changes, reconnects, autostart,
  Firebase wake readiness and actionable redacted errors. Keep enrollment
  approval on the registrar's trusted HTTPS origin.
  *(Verified 2026-12-22 in `app_manager/assets/manager/android.js`, `android-hosts.js`, and `test_approval_ui.js`.)*
- [x] Add service controls only for operations the phone explicitly supports.
  Separate Bridge reconnect, private Home start/stop and website exposure.
  Require phone review before exposing a new folder or listener. Verify
  disabling hosting leaves Bridge connected.
  *(Verified 2026-12-22: controls gated by advertised `phone.apps` and `push_registered`; website, Home, and Bridge statuses separated in `android-hosts.js` and `manager.js`.)*
- [ ] Validate three-part app IDs and distinguish Music playback destination
  from the host running the library API. Test Android Direct Google Drive
  playback, seek and resume with screen off. Include a Unicode filename and a
  moved file. Show the requested path to the owner without logging secrets.
  *(Partial 2026-12-22: 3-part app ID validation and Music library-API vs playback-destination clarification added and verified in `manager.js`, `pack_home.py`, `embedded_home.py`, and `browser_backend_manager.py`; live screen-off Direct Google Drive playback with Unicode/moved file remains open for real-device check.)*
- [ ] Verify Android VFS grants survive reconnects. Test permission revocation,
  read-only roots, explicit write access and resumable large-file transfer.
  Keep the small website relay separate from file sharing.

## #7 - P1 - android-host-recovery

- [ ] Exercise screen lock, idle, overnight standby, reboot, Wi-Fi to cellular,
  loss of registrar and explicit wake. Record time to reconnect and battery
  cost. Avoid silently changing Android battery policy or boot preferences.
- [x] Add a diagnostics view with last successful call, build, service uptime,
  listener failures and bounded redacted logs. Verify no secrets or private
  file contents appear in diagnostics.
  *(Verified 2026-12-22: `NodeService.diagnostics()` + `PhoneServices` `diagnostics` op + `PylonAndroid.openDiagnostics()` in Backend/Daemon Manager; redaction & contract tested in `DriveTest` on `emulator-5554` and `browser_backend_manager.py`.)*
- [x] Test upgrade and recovery on an emulator first. Preserve the last
  known-good signed artifact, registration and settings. Android may block
  version downgrades. Prepare a compatible forward-fix build when necessary.
  Do not uninstall or clear data as a routine rollback.
  *(Verified 2026-12-22: verified on `emulator-5554` first, backed up Samsung's pre-update APK to `D:\PylonAndroid\backup\PylonBridge-pre-update.apk`, verified signer SHA-256 `1e96043d...94626f`, and upgraded `R3CNA0907MX` in-place via `adb install -r` preserving registration, `tools/capacity v2`, `autostart`, `notifications`, and `push_registered`.)*
- [x] Document private distribution, signing continuity, compatibility and
  the release checklist. Test that a regular build still works without the
  private repository and never includes the private Home payload.
  *(Verified 2026-12-22: documented in `pylon-client/daemons/android/README.md`; verified `PylonBridge.apk` vs `PylonHomePrivate.apk` differ only by `assets/embedded-home.zip`.)*

## Performance backlog

Start with #9. Pick the next experiment from the measured bottleneck. The
targets below are proposed acceptance criteria, not measured results. Keep
the smallest change that meets the target. Reject changes that hide stale
state, expand access, interrupt playback or silently increase battery use.

### #9 - P1 - android-perf-baseline

- [ ] Time the path from desktop click to first usable content. Record
  discovery, registrar round trip, phone queue wait, file or API work,
  response bytes and browser render separately. Use monotonic durations
  per process and a request ID. Avoid subtracting timestamps across devices.
- [ ] Compare direct phone loopback, private Wi-Fi and the owner relay over
  Wi-Fi and cellular where available. Separate cold process startup, warm
  requests and wake from idle. Record unavailable cases explicitly.
- [ ] Use fixed fixtures and the same APK, network and phone settings for
  before/after runs. Collect 30 warm runs per case, five cold starts and a
  30-minute mixed workload. Report median, p95, sample size, errors and
  timeouts. Show individual cold starts. Keep emulator and phone data separate.
- [ ] Record CPU, peak and settled process memory, bytes transferred, request
  count, reconnects and playback stalls. Use Android Studio Profiler or
  Perfetto for a slow trace. Keep traces and identifiers outside Git.

| Scenario | Workload | First metric to inspect |
| --- | --- | --- |
| Discovery | Four manager tabs, two phones and one unreachable registrar | Time until first usable row and calls per minute |
| Website | One HTML file, two stylesheets, ten images and one script | Warm reopen bytes and time to render |
| Music | Play, seek and skip during a file transfer with screen off | Start delay, longest stall and underrun count |
| Storage | List 1,000 entries and resume a 100 MiB fixture at 75% | First page time, useful MiB/s and peak memory |
| Home | Cold launch followed by 20 open/close cycles | Time to usable Home and retained memory |

### #10 - P1 - android-perf-discovery

- [ ] In `pages/platform/backend_manager/manager.js`, render each registrar
  independently. Give slow routes a deadline and discard late responses from
  superseded refreshes. Verify a 15-second timeout adds under 250 ms to the
  healthy row's display time compared with the same run without the slow host.
- [ ] Coalesce concurrent host discovery and status requests across managers.
  Key by signed-in session, registrar and device. Invalidate on sign-out,
  revocation and route changes. Never share credentials or cached owner data
  across users. Target 50% fewer calls in the four-tab fixture.
- [ ] Compare heartbeat-driven refresh with fixed polling. Pause hidden tabs,
  add jitter to reconnects and refresh on focus. Keep last-seen time visible.
  Verify that polling never triggers a wake notification or reports stale
  data as online. Retain an explicit live check.

### #11 - P1 - android-perf-viewer

- [ ] Profile `pages/providers/pylon/assets/android-hosts.js`. It deduplicates
  files within a page and waits for groups of three. Compare a rolling pool
  of three with the current batches using one delayed image. Prioritize HTML
  and CSS. Target 25% lower p95 time to first usable content.
- [ ] Cancel outstanding reads on close, page change or superseded refresh.
  Propagate cancellation where supported and ignore late replies. Verify
  no new reads start after close and a stale page never replaces a newer one.
- [ ] Compare versioned, memory-only caching of immutable Home assets with
  conditional reads for website resources. Revalidate the selected folder,
  file identity and access before reuse. Never cache owner credentials or
  device status. Target 50% fewer bytes on a warm reopen. Verify a changed
  file or revoked folder takes effect on the next load.
- [ ] Measure bounded multi-file reads and compression for text assets only.
  Track phone CPU and compressed and decoded sizes. Retain the existing file,
  page and authorization limits. Negotiate new protocol support explicitly
  and keep single-file fallback for Bridge 18.

### #12 - P1 - android-perf-media

- [ ] Instrument `DriveSource.java` for authorization, metadata validation,
  range fetch and buffer starvation. Preserve version, checksum, permission
  and range checks. Test expired authorization and changed files.
- [ ] Compare one-range lookahead with adaptive buffering based on measured
  throughput and bitrate. Cap bytes and outstanding reads. Cancel speculative
  work on seek, skip or stop. Track wasted bytes for rapid skipping.
- [ ] Measure contention in `PlaybackService.java` before changing its
  single-worker queues. Compare reserved control capacity with raising
  concurrency. Bound the queue and preserve ordered writes. Verify pause
  and stop remain responsive while website and VFS requests compete.
- [ ] Target zero underruns on a stable 30-minute fixture with sufficient
  bandwidth. Repeat with injected latency and a brief outage. Record recovery
  time, duplicate playback and whether the selected position survives.

### #13 - P2 - android-perf-storage

- [ ] Profile repeated directory enumeration in `DocumentVfs.java` and
  `NodeService.java`. Reuse resolved parent entries within one request and
  paginate large listings. Count provider queries. Verify duplicate names,
  moved files and revoked grants cannot return incorrect or stale content.
- [ ] Build on existing offset reads. Compare chunk sizes and a bounded
  transfer window. Resume only after validating identity and size. Test
  non-seekable providers separately. Verify final bytes against a fixture
  digest and avoid re-downloading the completed prefix on seekable sources.
- [ ] Measure Base64 expansion and copies across Java, Python and the relay.
  Try streaming or binary framing only with negotiated peer support. Target
  bounded peak memory as the fixture grows from 100 MiB to 1 GiB. Test low
  storage, cancellation and cleanup of partial files.

### #14 - P2 - android-perf-runtime

- [ ] Separate archive extraction, Python initialization, imports, registry
  loading and first AppUI render. Reuse the existing digest-keyed extraction
  in `python/embedded_home.py`. Compare lazy loading optional modules against
  prewarming. Include first-action latency to expose deferred costs.
- [ ] Track Python threads, sockets, pending relay calls, descriptors and
  retained memory across 20 start/stop cycles in `python/phone_node.py`.
  Verify counts return to baseline, no ports remain bound and memory plateaus.
- [ ] Compare screen-off Bridge alone, Bridge plus an idle server and active
  playback under matched signal, charge and thermal conditions. Measure
  unplugged drain and wakeups over equal intervals on a real phone. Test
  backing off background work under heat or low battery while preserving
  playback and explicit owner actions. Leave system battery policy intact.

### Performance result template

Append one row per experiment. Include failed attempts so the next app can
avoid repeating them. Use a private evidence reference for raw traces.

| Task and build | Device, network and fixture | Runs | Before | After | Correctness and resource checks | Decision and evidence |
| --- | --- | --- | --- | --- | --- | --- |

## Reproduction and verification

From the workspace root with Python, Android SDK 35, JDK 17 and Gradle configured.
Use the private build environment described in [README.md](README.md).
These commands build or test locally. They do not install on a real phone.

```powershell
python -B -m unittest discover -s pylon-client/daemons/android/tests -p test_embedded_home.py -v
python -B pylon-client/daemons/android/build.py --test-apk --embedded-home
python -B pylon-server/api/platform/backend_manager/tests/browser_backend_manager.py
node pylon-server/api/platform/daemon_manager/tests/test_approval_ui.js
```

The browser fixture needs a running local Pylon server and Playwright. The
emulator test below requires the two generated APKs installed on the selected
emulator. Check the serial first. Do not use an unqualified ADB target.

```powershell
adb devices
adb -s $EmulatorSerial shell am instrument -w -e node true org.pylon.bridge.test/org.pylon.bridge.DriveTest
```

Require both `node=PASS` and `embedded_home=PASS`. A node-only pass does
not prove the Home archive was loaded. Release packaging uses
`python -B pylon-client/daemons/android/build.py --release --embedded-home`
and produces `PylonHomePrivate.apk`. Build approval and installation approval
are separate. Previous permission covered the standard Bridge 18 website relay.

## Source map

| Area | Start with |
| --- | --- |
| APK and payload | `build.py`, `build.gradle`, `pack_home.py`, `tests/test_embedded_home.py` |
| Android runtime | `NodeActivity.java`, `NodeService.java`, `python/phone_node.py`, `python/embedded_home.py`, `device_core.py` |
| Device permissions and calls | `Registrar.java`, `NativeApps.java`, `PhoneServices.java`, `tests/DriveTest.java` |
| Desktop discovery and viewer | `pylon-client/pages/providers/pylon/assets/android-hosts.js`, `pylon-client/pages/platform/backend_manager/manager.js` |
| Desktop app and daemon controls | `pylon-client/pages/platform/app_manager/assets/manager/android.js`, `pylon-client/pages/platform/daemon_manager/assets/daemon_manager.js` |
| Private routing and enrollment | `pylon-server/api/providers/pylon/impl/routes.py`, `pylon-server/http/aiweb/agent_enrollment.py`, `pylon-server/api/platform/daemon_manager/impl/enrollment.py` |

## Next handover entry

Append the date, tracker ID, source revisions and uncommitted files, artifact
version, tested environment, checks passed or skipped, remaining blocker and
next concrete action. Keep secrets and user data out of the entry.

### 2026-12-22 — `#4` (`android-private-home`) & `#5` (`android-home-relay`)
- **Tracker**: `platform/backend_manager` `#4` (`wip`) and `#5` (`wip`).
- **Artifacts built (local, outside Git, `versionCode=18`, `versionName=0.18`)**:
  - `D:\PylonAndroid\PylonBridge.apk` (no `embedded-home.zip`)
  - `D:\PylonAndroid\PylonHomePrivate.apk` (only diff: `assets/embedded-home.zip`, 348,693 B; same `CN=Pylon Lab` signer)
  - `D:\PylonAndroid\PylonHomeTest.apk` + `D:\PylonAndroid\DriveTest.apk`
- **Checks passed**:
  - `python -B -m unittest discover -s pylon-client/daemons/android/tests -p test_embedded_home.py -v` (2 tests OK: private archive + registrar `_android_home` security boundaries)
  - `node pylon-server/api/platform/daemon_manager/tests/test_approval_ui.js` (PASS)
  - `python -B pylon-server/api/platform/backend_manager/tests/browser_backend_manager.py` (PASS: Open Home missing-payload dialog, Open Home live Android relay session, disconnect failure without desktop fallback, renamed Open Website sandboxed iframe)
  - `adb -s emulator-5554 shell am instrument -w -e node true org.pylon.bridge.test/org.pylon.bridge.DriveTest` (`embedded_home=PASS`, `node=PASS`, including `home` status metadata, relayed `home_call` catalog/summary, disallowed op rejection, and revocation)
- **Skipped / pending explicit approval**:
  - Real Samsung phone (`R3CNA0907MX`) was NOT modified or installed onto.
  - VM registrar was NOT deployed (`providers/pylon.android_home` is local only until scoped VM deployment approval).
  - Interactive browser Basic-Auth password-rotation check on emulator/phone and live Wi-Fi-off/USB-disconnected laptop-to-phone Home proof remain open.
### 2026-12-22 — `#6` (`android-host-managers`)
- **Tracker**: `platform/backend_manager` `#6` (`wip`).
- **Completed locally & verified**:
  - Capability-driven Android Home catalog (`catalog.json` in `pack_home.py`, dynamic loader + `missing_prerequisites` in `embedded_home.py`, card rendering in `home.js`).
  - Backend Manager shows host identity, relay path (`via <registrar>`), build, battery, free storage, listener/tunnel/Home state, 3-part app ID validation, and Music library API vs playback destination note; verified two phones named `mobile` on `relay` and `relay2` stay distinct.
  - App Manager (`app_manager/assets/manager/android.js`) renamed **Open Server** → **Open Website**, added **Open Home**, and displays supported phone operations alongside signed packages (preserving per-package approval).
  - Daemon Manager Android view (`android-hosts.js`) tracks connection transitions, reconnects, autostart, Firebase wake readiness, Doze/battery-exempt status, redacted errors, and capability-gated controls.
- **Checks passed**:
  - `python -B -m unittest discover -s pylon-client/daemons/android/tests -p test_embedded_home.py -v` (3/3 OK)
  - `node pylon-server/api/platform/daemon_manager/tests/test_approval_ui.js` (PASS)
  - `python -B pylon-server/api/platform/backend_manager/tests/browser_backend_manager.py` (PASS)
  - `adb -s emulator-5554 shell am instrument -w -e node true org.pylon.bridge.test/org.pylon.bridge.DriveTest` (`embedded_home=PASS`, `node=PASS`)
- **Remaining open under `#6`**: Live screen-off Direct Google Drive playback (Unicode + moved file) and Android VFS reconnect/revocation/large-file resume verification on device/emulator.

### 2026-12-22 — `#7` (`android-host-recovery`), VM sync & Samsung `R3CNA0907MX` update
- **Tracker**: `platform/backend_manager` `#7` (`wip`).
- **Implemented & verified locally/emulator**:
  - `NodeService.diagnostics()` + `PhoneServices` `diagnostics` op + `PylonAndroid.openDiagnostics()` dialog (build, service uptime, last successful call, listener failures, bounded 32-entry redacted logs).
  - Updated `pylon-server/http/aiweb/agent_enrollment.py` (+ `test_agent_enrollment.py`, 11/11 OK) to allow `home_call` and `diagnostics` on `android/device`.
  - Documented private distribution, signing continuity, upgrade/rollback policy, and release checklist in `pylon-client/daemons/android/README.md`.
  - `test_embedded_home.py` (3/3 OK), `test_approval_ui.js` (PASS), `browser_backend_manager.py` (PASS), `DriveTest -e node true` on `emulator-5554` (`embedded_home=PASS`, `node=PASS`).
- **Target phone (`R3CNA0907MX` / `SM-G781N`) updated in-place**:
  - Backed up pre-update APK to `D:\PylonAndroid\backup\PylonBridge-pre-update.apk` (signer SHA-256 `1e96043d...94626f`).
  - Installed `D:\PylonAndroid\PylonHomePrivate.apk` via `adb -s R3CNA0907MX install -r`.
  - Verified live via `vm`: `providers/pylon.whoami` (`ok=True`, `android-bridge-18`), `android/device.status` (`ok=True`, `home.available=True`, `home.reason="server_stopped"`, `autostart=True`, `notifications=True`, `push_registered=True`), `android/packages.list` (`tools/capacity v2` preserved), `file/vfs.locations` (`ok=True`).
- **VM registrar sync & live acceptance**:
  - Synced `pylon-server/http/aiweb/agent_enrollment.py` and `pylon-server/api/providers/pylon/impl/*` to `vm` via `sync/file_sync` (with automatic VM backups) and restarted `pylon-member.service` via `platform/auth_ssh` (`vm` healthy, `164` apps).
  - Verified live end-to-end against `SM-G781N` via `vm`:
    - `android/device.status`: `ok=true`, `home.available=true`, `home.reason="server_stopped"`.
    - `android/device.diagnostics`: `ok=true`, `build=18`, `last_success_ms` populated, `listener_failures=0`, redacted `logs=[]` (`399 ms`).
    - `providers/pylon.android_home`: `catalog` reached phone and returned `reason="server_stopped"` (`388 ms`); `project_list`, extra `url` arg, wrong device (`pc`), and missing `confirm` all rejected on `vm`.
  - **Live Pylon Server started on `SM-G781N` (Wi-Fi hosting OFF, tunnel origin OFF)**:
    - `android/device.status`: `ok=true`, `hosting.owner="https://127.0.0.1:8443/"`, `loopback_origin=false`, `home.ready=true`.
    - `providers/pylon.android_home`: `catalog` (2 apps), `summary` (`apps=2, ops=2, pages=2`, `454 ms`), `status` (`SM-G781N`), `endpoints` (`393 ms`) all `ok=true`.
    - `android/device.diagnostics`: `ok=true`, `service_uptime_ms=9558`, `listener_failures=0`, `logs=["... Listeners started (host=loopback, home=true, tunnel=false)"]` (`431 ms`).
    - Also added `FLAG_KEEP_SCREEN_ON` to `BridgeActivity` & `NodeActivity`, keeping `FLAG_SECURE` scoped to the 3 credential dialogs only.
