"""cap:pylon.app (Windows) - this PC's own pylon-server, offered to a framework the daemon BRIDGES to (AppForge).

BRIDGE_ONLY: the agent does not register this capability on its local connection (the local pylon is the PC itself);
it is offered only on the bridge connection (daemons/windows/bridge.py: a second outbound /agent channel to AppForge
with its own enrolled device token, managed-win-<pc>). Forwarding, policy and audit live in daemons/pylon_app_core.py.

Defaults on Windows: the local pylon is the one this daemon runs (PYLON2_FRAMEWORK_HTTP, else http://127.0.0.1:8910);
the gateway token is the daemon's per-machine <data>/framework/daemons/.local-api-token (its SHA-256 is what the
daemon hands the server as PYLON_DEPLOY_TOKEN_SHA256); PYLON_APP_ALLOW defaults to DEFAULT DENY except
ai/llm_server (local kiro chat), knowledge/workspace and ai/kiro_cli (this PC's kiro-cli install / sign-in).
"""
from __future__ import annotations

import os
import sys

_DAEMONS = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if _DAEMONS not in sys.path:
    sys.path.append(_DAEMONS)
import serve_mode  # noqa: E402
import pylon_app_core as core  # noqa: E402

CAPABILITY = core.CAPABILITY
BRIDGE_ONLY = True
VARIANT = 'windows'
ATTRS = {'windows': True}
# chat, workspace, this PC's kiro-cli state, and the home page's ops (a member's shared-frontend home runs them here)
DEFAULT_ALLOW = ['ai/llm_server', 'knowledge/workspace', 'ai/kiro_cli', 'platform/home']


def _base():
    return os.environ.get('PYLON2_FRAMEWORK_HTTP') or 'http://127.0.0.1:8910'


def _identity():
    """(owner, device token) of a SELF-ENROLLED bridge (bridge.py enroll recorded the owner), else None: then every
    invoke must carry the gateway's attest stamp for that owner (APPFORGE_MULTIUSER #11)."""
    win = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    if win not in sys.path:
        sys.path.append(win)
    import bridge
    cfg = bridge.load_config()
    if 'owner' not in cfg:
        return None
    tok = bridge.read_token()
    return cfg.get('owner'), tok


APP = core.PylonApp(lambda: serve_mode.local_api_token_path(), default_allow=DEFAULT_ALLOW, default_base=_base,
                    identity=_identity)

status = APP.status
call = APP.call
batch = APP.batch


def stream(args, ctx, emit=None):           # `emit` in the signature: the agent streams this method's frames
    return APP.stream(args, ctx, emit)


def sealed(args, ctx):                    # end-to-end sealed call from the member's browser (#33, prototype)
    import pylon_e2e
    return pylon_e2e.sealed(APP, args, ctx, APP.token_path().with_name('.e2e-key.pem'))


METHODS = {'status': status, 'call': call, 'batch': batch, 'stream': stream, 'sealed': sealed}
