# daemons — endpoint daemons (per OS)

Copied from ai-pylon2 (`daemons/`, HEAD 3bf3a292, no local changes there) with
two pylon-server additions: `serve_mode.py` (passive runner or bootstrap of a
local server, and the agent-token header) wired into `linux/agent.py` and
`windows/agent.py`. See `framework/aiweb/README.md` "Daemons" for the modes,
the agent token and which machine runs what.

    python3 daemons/linux/agent.py                    # passive: PYLON2_FRAMEWORK_URL + PYLON2_AGENT_TOKEN
    PYLON2_DAEMON_MODE=server python3 daemons/linux/agent.py   # bootstrap of this checkout
    py -3 daemons\windows\agent.py                     # config.json: "mode": "server" | "passive"
    daemons\windows\run-server.cmd                     # Windows default: server mode on :8910 (log: data\pylon-daemon.log)

Windows server mode: the daemon starts the server first, then its tray icon
points at it ("Open pylon-server", "Sign in", "WebSSH", "Server status"). The
tray helper's sidecar files and its single-instance sweep are scoped to the
install (`PYLON2_TRAY_PORT_FILE`, same framework URL), so a pylon-server tray
and an ai-pylon2 tray coexist on one desktop. The server runs in a Job Object
that kills its whole tree when the daemon exits (Linux: PR_SET_PDEATHSIG).

Local patches to the copied Windows caps: `caps/system_tray.py` (port file and
framework URL read when used) and `caps/_tray_host.py` (per-install files and
sweep).

Tests: `cd daemons && python3 -m unittest -q test_serve_mode test_tray_scope`.

## Windows document OCR
`caps/document_ocr.py` advertises `cap:document.ocr` / `tesseract`.
Install Tesseract with kor and eng language data and Pillow on the authorized
Windows endpoint. The enrollment owner explicitly grants this capability;
DriveManager additionally requires a host-local device pin. Only fixed
bounded raster OCR and a local executable-availability probe are implemented.
See apps/file/drive_manager/docs/DESKTOP_WORKER_STATUS.md for setup and tests.

Windows packages report a source fingerprint and support the existing local
`daemon_update.py` supervisor. Its opt-in session holds new calls, drains
in-flight work, and exits without reconnecting when maintenance stops the child.
Use reviewed immutable packages and retain the current source for rollback;
the supervisor controls only its own passive child, never an unrelated running
daemon. Native Windows OCR/update/rollback acceptance is recorded in Drive
Manager's `docs/ACCEPTANCE_2026-11-30.md`; production enrollment and device pins
remain separate owner choices.
