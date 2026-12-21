"""cap:pylon.app - THIS host's own pylon-server, offered to the framework this daemon is connected to.

A thin wrapper: the forwarding, policy (loopback only, deny list, PYLON_APP_ALLOW), audit and keep-alive live in
daemons/pylon_app_core.py, shared with the Windows daemon. See that module for the methods (status, call, batch,
stream). The token is <data>/framework/daemons/.pylon-app-token (only its SHA-256 is in the pylon's
.deploy-token.sha256). Linux default allow-list: every non-denied app (PYLON_APP_ALLOW narrows it).
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parents[2]))
import serve_mode  # noqa: E402  (the daemon's data folder)
import pylon_app_core as core  # noqa: E402

CAPABILITY = core.CAPABILITY
DENY_APPS = core.DENY_APPS
def _identity():
    """A SELF-ENROLLED Linux host (its bridge.sh, APPFORGE_MULTIUSER_NEXT #18) serves only its owner: the owner comes
    by environment from the initiator's bridge script (PYLON2_DEVICE_OWNER), the device token from its 0600 file
    (PYLON2_AGENT_TOKEN_FILE; never the token itself in an environment, NEXT2 #13)."""
    import os
    owner, tok = os.environ.get('PYLON2_DEVICE_OWNER', '').strip(), serve_mode.env_token()
    return (owner, tok) if owner and tok.startswith('pylon-device-v1-') else None


APP = core.PylonApp(lambda: serve_mode._daemon_state_path('.pylon-app-token'), identity=_identity)

base = APP.base
token_path = APP.token_path
ensure_up = APP.ensure_up
status = APP.status
call = APP.call                             # (args, ctx, emit): a big reply streams as `chunk` frames
batch = APP.batch
warm = APP.warm                             # the agent runs it once after the first registration (a wake)
on_sleep = APP.stop_started                 # ... and this when it goes to sleep (PYLON_APP_STOP_ON_SLEEP)


def stream(args, ctx, emit=None):           # a named 3-parameter function: the agent hands it `emit`
    return APP.stream(args, ctx, emit)


METHODS = {'status': status, 'call': call, 'batch': batch, 'stream': stream}
