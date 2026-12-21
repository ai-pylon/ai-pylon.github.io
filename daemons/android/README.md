# Pylon Bridge Lab for Android

[Android Pylon Server handover and open tasks](TODO.md)

## Private distribution, signing continuity, compatibility & release checklist

- **Standard vs. private artifacts**: `python build.py --release` builds `PylonBridge.apk` using only `pylon-client` and never embeds `assets/embedded-home.zip`. `python build.py --release --embedded-home` builds `PylonHomePrivate.apk`, whose only file difference is `assets/embedded-home.zip`. Keep private APKs, `lab.keystore`, credentials, and user data outside Git and public downloads.
- **Signing continuity**: Both APKs use the same `org.pylon.bridge` application ID and signing certificate (`lab.keystore`). Verify signing continuity before every install with `apksigner verify --print-certs` and confirm the SHA-256 certificate digest matches the installed package.
- **Upgrade & rollback policy**: Preserve a backup of the last known-good signed APK outside Git (for example `D:\PylonAndroid\backup\`) before installing an update. Always update in place with `adb -s <SERIAL> install -r <APK>` so registration, folder grants, and preferences survive. Do **not** uninstall or clear app data as a routine rollback. Because Android blocks `versionCode` downgrades, prepare a compatible forward-fix build when rolling back a released version.
- **Pre-update & post-update checklist**:
  1. Run unit tests (`test_embedded_home.py`, `test_approval_ui.js`), Playwright (`browser_backend_manager.py`), and emulator instrumentation (`DriveTest -e node true`) on `PylonLab` first.
  2. Verify standard vs. private APK diff (`assets/embedded-home.zip` only) and signer digest.
  3. Record current phone registration, folder grants, notification state, and enabled listeners before installing.
  4. Expect `NodeService` to stop during APK installation; restart it and restore only previously enabled listeners (keep private Wi-Fi hosting and tunnel origin off unless explicitly needed).
  5. Verify `android/device.status`, `android/device.diagnostics`, and `providers/pylon.android_home` after update.

## Website relay (build 18)

Start Pylon Server on the phone. Open Server on the desktop reads index.html
from the active website over the owner-only registrar connection. The website
can remain on phone loopback. The viewer accepts relative HTML filenames up to
512 KiB per file. It loads local CSS, images and linked HTML pages. Use
Run scripts only for trusted sites. Script permission resets on navigation.
This does not expose the owner API. Stop Pylon
Server to stop website reads. Treat the selected website folder as shared with
the registrar owner, even when private Wi-Fi hosting is off.

## Backend Manager (build 17)

Open Backend Manager on desktop Home and choose Hosting for the phone. The
owner-only device status includes active HTTPS addresses and whether the
loopback tunnel origin is enabled. This does not verify public connectivity.
Manage the website folder, listener and tunnel origin on the phone. The
temporary Python package endpoint has independent status and lifetime.

## Private embedded Home trial (build 17)

From a checkout containing both repositories, use `python build.py --release --embedded-home`.
This produces **PylonHomePrivate.apk**. It includes Python source from the private server
repository. Keep it on trusted devices and out of public distribution. The regular build
omits this archive. The private build uses the existing Bridge application ID and
certificate, so installation updates an existing Bridge on the same phone.

1. Open Pylon Server from the first screen or the paired dashboard. Start the server.
   Use private Wi-Fi only when you want other devices on that network to connect.
2. Follow the Home address on the server screen, for example
   `https://127.0.0.1:8443/apps/platform/home/` on the phone. From a laptop, use
   the displayed Wi-Fi address. Verify the certificate against the fingerprint shown
   by the app before entering credentials.
3. Tap **Show Home sign-in**. Use the username **owner** and the separate Home
   password in the browser prompt. The Pylon account password and owner API token
   are not browser passwords. **Replace Home password** invalidates the old password
   for subsequent requests.
4. Open Device status, refresh it, or view the Home summary. Both pages are private.
   The public website on 8444 and optional tunnel origin on 8080 cannot serve them.

The app loads the original Pylon AppHost, registry and platform/home backend
from a package of explicitly selected files. It exposes the read-only Home summary
and Android device status. The app catalog covers these two apps. Desktop management,
projects, GitHub sync, AI chat and other server apps are outside this trial.
The Android packaging step adjusts Home shortcuts and loads the existing AppUI
shell without desktop session probes. It does not edit the desktop Home sources.

The browser uses authenticated GET requests for the catalog, endpoint list,
`/v1/apps/platform/home/summary` and `/v1/apps/android/device/status`.
Bearer-authenticated clients can POST the Home summary on the owner API.
For emulator tests use `python build.py --test-apk --embedded-home`, install
PylonHomeTest.apk and DriveTest.apk, then run the node tests below with
private Wi-Fi enabled and the built-in welcome page selected. The optional
archive test runs with standard Python unittest discovery in tests/.

## Pylon Server (build 15)

A phone can run independently without a Pylon account. On the first screen,
choose **Run Pylon Server on this phone**. On a paired phone, choose **Pylon Server**
under Files and music. The server and outbound bridge have independent stop controls.

1. Enable **Serve HTTPS on private Wi-Fi** on a trusted network. Reserve the phone's
   IP address on the router before pairing other phones. With this switch off,
   only the phone's loopback interface is used.
2. Leave the welcome page selected for a first test. To host a static site, choose
   a dedicated public folder with an index.html. Keep personal data, backups and
   private keys outside it. Subfolders are included. File size limit is 4 MiB
   per asset. Dotfiles, directory listings and path traversal are blocked.
3. Optionally enable the website-only HTTP origin and start the server. The
   foreground notification can stop it. Start after reboot is opt-in and applies
   only if the server was running. Android may delay background work.
4. Open the website URL displayed by the server. The phone makes its own TLS
   certificate. Export the public certificate, verify its SHA-256 fingerprint
   against the phone display, and trust it for this connection. Never distribute
   the owner token with the public certificate.

| Listener | Purpose |
|---|---|
| https://PHONE-IP:8444/ | Website, no login |
| https://PHONE-IP:8443/health | Health probe |
| https://PHONE-IP:8443/v1/apps/ | Private owner API |
| wss://PHONE-IP:8443/agent | Registered phone sessions |
| http://127.0.0.1:8080/ | Optional website origin for a tunnel on the phone |

The HTTP origin is reachable by other apps on the phone. No tunnel, DNS changes,
public port forwarding or external hosting account is created. Only forward the
website-only origin if you intend to make the selected site public. Stop the
server before changing the website folder or address settings.

For example, with the exported certificate on a laptop and the phone's IPv4
address substituted for PHONE-IP, test TLS with these commands.

```sh
curl --cacert pylon-server.pem https://PHONE-IP:8444/
curl --cacert pylon-server.pem https://PHONE-IP:8443/health
```

For owner calls send a JSON POST to /v1/apps/APP/OP with Authorization set to
Bearer followed by the owner token from the server screen. Keep it in a private
credential store. Replace the token with the server stopped. The owner API
supports providers/pylon whoami, host_list and call, android/device status and
storage, android/packages list and call, and optionally read-only file/vfs.
Package calls use installed Pylon Python packages. This server is a subset
of the desktop gateway. It does not host the full desktop AppUI or accept
Windows and Linux bridge enrollment.

### Pair another Android phone locally

On the server, choose **Pair another phone**. On a fresh client, enter a device
name, scan the server QR with **Scan pairing QR**, verify the address and
confirm. Do not enter an owner password for local QR enrollment. The invitation
includes the server's public certificate and a secret valid for five minutes
or one successful claim. Enroll only on trusted phones. The server can request
identity, device status, and read files in folders explicitly connected on the
client. Revoke a client on the server screen. The QR enrolls one outbound
registrar per phone. A change to the server address or certificate requires
fresh enrollment. Keep a stable Wi-Fi address. The self-signed certificate
lasts one year and is replaced on startup when less than a day remains.

### Emulator checks

On a private emulator, select a website folder containing index.html with
the text PYLON_NODE_OK. Enable private Wi-Fi hosting and stop the server.
Run the instrumentation suite with `-e node true`. It checks the pinned TLS
connection, site isolation, owner authorization, single-use invitation,
an Android WebSocket agent, an authenticated relay and revocation. The
test enrolls a temporary device and revokes it in cleanup.

## Standalone registration (build 14)

Install PylonBridge.apk and open Pylon Bridge Lab. Enter an unused lowercase device
name such as android-2, the existing Pylon owner ID and password, and select apps.
Tap **Sign in and register**. The phone signs in to ai-pylon.duckdns.org over HTTPS
and creates its own credential and matching agent host. The app keeps its device
credential in private storage. It does not save the password or owner session.
Retry an interrupted sign-in with the same device name. Devices already enrolled
keep their identity when updated. Leave the owner credentials out of support logs.

On the phone, enable notifications for requests. Enable start after reboot if
desired. Under Connect folder, select only the folders to expose. All files below
a connected folder are readable. Allow creation only for destinations you trust.
The original QR and code flow below is still available.

## Phone operations

Use the authenticated owner route to android/device. From this directory run
`python phone.py --host android service OPERATION` with an optional JSON object
argument. The CLI adds confirm=true. Use the device's own host name.
The following examples show operation names and JSON arguments.

| Operation | Example |
|---|---|
| request | `{"kind":"sensors"}` |
| result | `{"id":"request-id"}` |
| storage | `{"action":"put","key":"note","value":"example"}` |
| storage | `{"key":"note"}` |
| backup | `{"source":"vfs:///Camera/","destination":"vfs:///Backup/"}` |
| tasks | `{"action":"schedule","type":"backup","source":"vfs:///Camera/","destination":"vfs:///Backup/","minutes":60}` |
| tasks | `{"action":"status"}` or `{"action":"cancel"}` |
| server | `{"action":"start"}` or `{"action":"stop"}` |
| link | `{"url":"vfs:///Music/song.m4a"}` or `{"action":"stop"}` |

Requests expire after three minutes and require review on the phone. Poll result
with the returned ID. Hardware availability, Android permissions and installed
handler apps affect which requests succeed.

* photo returns a camera preview. audio uses the installed sound recorder. Both
  use the android/files shared slot (1 MiB maximum), which stays available until
  cleared or replaced. speech requests offline recognition where available.
* location requests a single fix. sensors, rotation, light and pressure request
  one reading. bluetooth lists paired device names. contact shares one chosen
  name and number. calendar opens the system event editor.
* ocr reads Latin-script text on the device from a selected image.

Storage is a private SQLite key-value store. Backups copy new files in one
folder, skipping subdirectories and existing names. Each batch stops after 32
files or after reaching 64 MiB between files. Check more and repeat as needed.
A single periodic job runs backup or status. Android controls the actual run
time with a minimum interval of 15 minutes. Cancel it from the app or CLI.
Choose a separate physical destination if you need protection from device loss.

The Python HTTP server runs on phone loopback for up to ten minutes. POST JSON
with package, operation and params to the returned URL using the returned token
as a Bearer credential. Only installed package calls are routed. Protect the token.

Before requesting a download link, enable Temporary Wi-Fi sharing on the phone.
The link is a bearer secret for one file. It uses unencrypted HTTP on trusted
local Wi-Fi and expires ten minutes after enabling sharing, including active
transfers. Stop sharing to revoke it. No public internet relay is provided.

## Optional laptop pairing

Build with Python 3.10+ and `python build.py --release` using the established private
signing keystore and Firebase configuration. The non-debuggable PylonBridge.apk
uses the same lab signing identity for update and OAuth continuity. Keep the
keystore private and distribute the APK only to your own trusted devices.
Android 9 or newer, arm64-v8a or x86_64, is required.

Install the APK on a new phone. From this directory on the owner laptop run
`python pair.py tablet` with the local gateway and VM deploy target available.
Optional Python dependency qrcode enables the local QR display. Keep the code private.
Enter the same name and scan the QR or type its code, then tap Pair this phone.
Close the code window and confirm the name on the laptop. Use
`python pair.py tablet --connect-only` if enrollment succeeded but the host is missing.
Use `--apps android/device file/vfs` to restrict the host routing list.
The registrar enforces its Android operation list separately.
Check with `python phone.py --host tablet status`. Folder grants are per phone.
Removing a host alias alone does not revoke the underlying enrollment.

## Native Android VFS

Under Files and music, choose Connect folder and select a local folder in Android's picker.
Give it a unique name. Access is read-only unless you enable creation of files and folders.
Disconnect the folder on the phone to revoke the grant. Existing files cannot be replaced or deleted.

On the registrar, list `pylon://android/vfs:///` and open e.g. `pylon://android/vfs:///Music/`.
From a laptop using a registrar named vm, use `pylon://vm/pylon://android/vfs:///`.
The owner connection must be online. No public link is created.
Use read_bytes with offset starting at zero, following next_offset until eof (256 KiB maximum per call).
New files are limited to 1 MiB. Directories have a 20,000-entry scan limit and 500 entries per page.

For the optional emulator instrumentation test, connect a writable PylonTest folder,
create a sparse large.bin of 2147483656 zero bytes there, and pass `-e vfs true`.
The test creates a uniquely named text file.

## Phone dashboard

Build 14 shows the current registrar session and the age of the most recent
incoming WebSocket response. Reconnect refreshes the control connection.
Open Bridge controls and View connection history for the last eight events
in this service session. No file names, command payloads or credentials are
recorded there. Last wake shows the most recent notification received since
this version was installed. Ready means local push registration, alerts and
automatic startup are enabled. It does not guarantee delivery in deep idle.

Pending signed packages appear near the top with a countdown. Refresh
packages lists the installed versions and operations. The player appears only
when a track is loaded. Disconnect stops playback, clears file sharing and
disables automatic startup.

## Registered Android worker

Start Pylon Bridge Lab on the enrolled Samsung. The foreground service connects
outbound to the registrar and retries a lost connection even with no music playing.
Enable notifications for messages and launcher prompts. Select Start bridge after
reboot to opt into boot startup. Disconnect ends the service, clears the file
share and disables boot startup. Reopen manually after Android force-stop.

Run these from the AI Pylon workspace on the authenticated laptop.

```powershell
$phone = 'pylon-client/daemons/android/phone.py'
python $phone apps
python $phone status
python $phone notify "Your import finished"
python $phone vibrate 200
python $phone open com.android.settings
python $phone files
python $phone get D:\Downloads\from-phone.bin
```

The launcher command posts a prompt. Tap it on the phone to launch an installed
app. For file transfer, tap Share one file and choose a document up to 1 MiB.
The bridge holds a read-only snapshot in memory. Stop sharing invalidates the ID.
The laptop reads 32 KiB chunks via the VM and refuses to overwrite a destination.
Only share material you intend to send through your authenticated registrar.

The CLI routes providers/pylon.call through vm to host android. Use
providers/pylon.whoami to discover installed operations. android/device exposes
status, notify (message), vibrate (ms), and open_app (package). Pass confirm=true
inside the arguments for the latter three. android/files exposes list and read
(id, offset). Add new native handlers to NativeApps, declare them in registration
and discovery, test them, and update both the registrar operation policy and
provider app list. The Android bridge does not execute uploaded Python or shell
commands. It runs its packaged handlers without a laptop process.

## Wake a sleeping phone

Use Wake phone in App Manager under Android packages, or run
`python pylon-client/daemons/android/phone.py wake`. This is a separate
owner-only request to providers/pylon.android_wake on the VM. It does not
depend on the phone's WebSocket connection. An accepted reply means FCM
accepted delivery. Refresh to verify the bridge is back online.

Build 10 uses google-services.json in PYLON_ANDROID_OUT when available.
Keep the file outside source control. The authenticated enrollment passes
the push token privately to the registrar. The sender uses a dedicated
service identity with cloudmessaging.messages.create and its private key in
the VM's host-config/android-wake directory. Renew the service account key
before its certificate expires. The sender limits requests to one per minute
per endpoint per process. A wake message expires in 60 seconds and contains
only the wake signal. No operation or arguments are forwarded through FCM.

Enable notifications, allow the Pylon wake requests channel and select Start
bridge after reboot for automatic service starts. Android may delay delivery
or require tapping the notification. After force-stop, reopen the app manually.
A normal connection automatically retries failed connections, checks for a
silent socket and reconnects after a default network change.

## Wireless delivery with on-device approval

Build 8 accepts signed requests through App Manager. Build 7 remains compatible
with list and call. The VM must grant android/packages.stage to the owner.
The registrar cannot approve or activate an update. Only reviewed Python code
belongs in this bridge. Signing proves origin and does not isolate the app.

On the trusted build machine install Python cryptography and run the following
before building the APK. Keep the signing key outside source control. This
creates or reuses data/host-config/android-lab/package-key.sealed (DPAPI on
Windows) and includes only the public key in the APK. Without a pinned key
the phone refuses all wireless offers. Rotating keys requires rebuilding.

```powershell
$app = 'pylon-client/daemons/android'
python "$app/package_sign.py" init "$env:PYLON_ANDROID_OUT/package-public.der"
python "$app/package_sign.py" sign "$app/examples/capacity" "$env:PYLON_ANDROID_OUT/capacity.pylon-request"
```

Choose a new output name for each version. Increase the manifest version before
signing. Open App Manager, Android packages, Send a signed update. Choose the
request and send it for review. The VM relays a copy of the signed package.
On the phone open Pylon Bridge, select Review and compare the SHA-256 to the
local signing output. Tap Install only if the digest, app ID and version match.
Reject clears the request. One pending offer stays in memory for up to ten
minutes or until the bridge process exits. Refresh packages to see the active
version. A pending request never replaces the installed app. The 48 KiB limit
applies to the package before base64 encoding. Keep the existing USB rollback
path available in case a trusted update is faulty.

## Independent Python packages

Build 7 adds the owner-only android/packages.list and android/packages.call
operations. For local installation, use the debug build over authorized ADB.
A package is trusted Python code with the bridge's full process permissions,
including its credentials. The read_only manifest describes the operation.
It is not a sandbox. Install only reviewed code you trust as much as the bridge.
USB verification checks the transferred bytes against your local artifact.
The network cannot install an update without on-device approval.

From the workspace root, with adb on PATH, run

```powershell
$app = 'pylon-client/daemons/android'
adb devices
$serial = 'YOUR_DEVICE_SERIAL'
python "$app/package_usb.py" --serial $serial install "$app/examples/capacity"
python "$app/phone.py" packages
python "$app/phone.py" call tools/capacity estimate
```

Use the same install command for a changed package. The installer saves the
previous distinct build and swaps the current artifact atomically. Calls read
the current artifact on each invocation. Use rollback with an app ID to restore
the last saved version. Remove deletes the installed package and its rollback copy.

```powershell
python "$app/package_usb.py" --serial $serial rollback tools/capacity
python "$app/package_usb.py" --serial $serial remove tools/capacity
```

An app directory contains manifest.json and impl/core.py. See examples/capacity.
Use a two- or three-part ID with lowercase letters, digits and underscores, a
positive integer version, and up to 32 read-only operations. Match the operation
names in register(ops). The handler receives a JSON parameter object and
ctx["device"]. It returns a JSON object including ok. Only the core module is
packaged. Use the bundled Python standard library and avoid blocking work.
The limits are 256 KiB per package, 32 KiB of request text and 64 KiB for the
serialized reply. The list shows up to 64 packages. Parameters are passed with
--params as a JSON object or via the Pylon call arguments package, operation
and params. Each successful call reports its package version and SHA-256.

## Embedded Python

Build 6 bundles CPython 3.14 via Chaquopy for arm64-v8a and x86_64.
Use Python 3.14 on the build host. The phone needs no separate Python install.
The existing android/device.status route now runs python/device_app.py with
a fresh native device snapshot. The reply includes runtime, free_pct and
warnings. To test a custom warning threshold on the laptop, run

```powershell
python pylon-client/daemons/android/phone.py status --low-storage-pct 30
```

The adapter in python/pylon_runtime.py implements the read-only in-process
subset of register(ops). It accepts sync and async handlers with JSON arguments
and a device context. The runtime has no desktop framework services or pip
installer. Register only reviewed modules shipped with the APK. Python runs
under the bridge app's Android permissions. Keep imports independent of user
input and route each new operation explicitly through Registrar and the host
policy. The single worker queues up to four calls and discards replies from
a previous connection. Run tests/test_runtime.py and the instrumentation test
after changing a handler.

## Registered Samsung player

Open Pylon Bridge Lab on the enrolled Samsung. In the laptop Music sidebar,
choose Connection, then Android / Direct Google Drive. Authorize Google Drive
on the phone with the account that can open the selected file. Select a
standalone track. The active track can finish if the tab is closed. Keep the
tab open for queue advancement and laptop controls. Choose Android / Pylon
relay explicitly to use the laptop and registrar as the audio path instead.

Direct playback requires a Google Cloud Android OAuth client registered for
org.pylon.bridge and the installed signing certificate SHA-1. Use the Pylon
project with Drive API enabled. The Google authorization prompt grants
drive.readonly. Google Play services manages the account on Android.
No client secret goes in the APK. No Google credential goes to the registrar.

The phone connects to wss://ai-pylon.duckdns.org/agent. The owner-managed
host is android on the vm provider. The app verifies gateway attestation
and accepts the explicitly registered native, discovery and playback operations.
In direct mode the phone receives the title, file ID, size, version and MD5,
then requests bounded Drive ranges with permission/version checks before
and after each read. No audio travels through the laptop or registrar.
The APK is debug-signed. Revoke the enrollment before retiring the device.

## Local fixtures

This debug app plays a generated loop, a local file or a Pylon music stream.
The demo.py fixture hosts a local stand-in for the /agent endpoint. It checks a
temporary bearer token, accepts registration and invokes cap:android.media
with play, pause or status. The Android app returns playing and position_ms.
A foreground media service keeps playing after Home or screen sleep.
Use the app or media notification to play, pause or disconnect. The selected
track loops until paused or disconnected. Disconnect releases the player.

## Run on Windows

Install Gradle 8.10.2, JDK 17, Android SDK platform 35, build-tools 35.0.0, platform-tools,
an emulator with API 28 or newer, Python 3.11+ and websockets 15. The network lab also uses Python cryptography.
Set ANDROID_HOME and put java, keytool, gradle.bat and adb on PATH. GRADLE_BIN can point to gradle.bat.
Run in this directory with an emulator already booted.

```powershell
$env:PYLON_ANDROID_OUT = Join-Path $HOME '.pylon-android'
python build.py
adb devices
adb -s emulator-5554 install -r "$env:PYLON_ANDROID_OUT\PylonBridgeLab.apk"
python demo.py --serial emulator-5554
python demo.py --serial emulator-5554 --manual
```

Use the actual emulator serial. Gradle builds in a temporary folder and
the debug key stays in the output folder. Reuse that key for upgrades.
Run python build.py --test-apk for the separate DriveTest.apk. Install both
APKs on an emulator and run adb shell am instrument -w
org.pylon.bridge.test/org.pylon.bridge.DriveTest. This exercises Media3
with simulated Drive responses, not a live account.

The demo uses ADB reverse on loopback port
18765 and run-as to provision a fresh lab token. It removes the mapping
and token on normal exit. Use quit to end manual mode.

## Local Pylon integration

The companion server script at pylon-server/dev/daemons/android_lab.py runs
a temporary loopback gateway and framework agent route. It enrolls the lab
APK, discovers capabilities, grants only Android media, then reconnects.
From the workspace root with the environment above, run

```powershell
python pylon-server/dev/daemons/android_lab.py --serial emulator-5554 --network --manual --music
```

Enter an album query or VFS folder, choose the album and track, then enter
play, pause, status or quit. This uses the running local personal/library/music
app and requires its local API credential and Drive access. Only linked,
accessible files with Android-supported codecs can play. Catalog paths can
be stale. CUE segments are excluded. Startup may take several seconds.

The laptop owns the prepare/release session. Android requests bounded ranges
with its temporary lab credential and buffers one 512 KiB block.
The Pylon API credential and Drive session receipt stay on the laptop.
The separate --track option copies a standalone local file to the emulator
for the session. Never use that option for Drive library playback.

## Direct emulator network

With --network, the lab generates a temporary TLS certificate for 10.0.2.2
and uses ADB to provision the public certificate and session configuration.
The emulator connects to the laptop loopback listener via its virtual network
using WSS for commands and HTTPS for media. ADB is still required for setup,
cleanup and automated checks. Without --network the lab uses ADB reverse.
The demo.py fixture always uses ADB reverse.

Run the following from the workspace root to check screen sleep, remote
pause/resume and Android media keys on the dedicated Android 11 emulator.

```powershell
python pylon-server/dev/daemons/android_lab.py --serial emulator-5554 --network --screen-off
```

## Physical Android phone via USB

Use one authorized USB phone with debugging enabled. Keep it connected
and unlocked during setup. Install the matching lab APK, then start the
controller from the workspace root with adb on PATH.

```powershell
adb -d install --no-streaming "$env:PYLON_ANDROID_OUT\PylonBridgeLab.apk"
python pylon-server/dev/daemons/android_lab.py --usb --manual --music
```

The phone uses TLS over ADB reverse on port 18765. The laptop provisions
a short-lived session through run-as. Launch from the laptop each time.
Use quit or Disconnect to end playback. A USB interruption breaks the
session. Reconnect and rerun the controller to refresh temporary files.
USB mode excludes the automated screen sleep test and local file transfer.

## Limits

The APK is debug-signed and debuggable. Keep the authorized debugging host
trusted. The standalone emulator fixture uses cleartext on emulator loopback.
The --pair and --wifi options are private-network tests, separate from
the registered Samsung. A local lab-token overrides registrar-token, which
in turn takes precedence over a private lab pairing. CUE segments and remote seeking are unavailable on Android.
