"""APPFORGE_MULTIUSER_NEXT2 #22: the agent re-keys its bridge on the gateway's rekey frame - enroll again on the
bridge's OWN frontend with the one-time code and the device name it was sent."""
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

WIN = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WIN))
sys.path.insert(0, str(WIN.parent))
import agent  # noqa: E402
import bridge  # noqa: E402


class RekeyTests(unittest.TestCase):
    def test_rekey_enrolls_again_on_its_own_frontend(self):
        seen = []
        with patch.object(bridge, 'load_config', return_value={'frontend': 'https://af.example/p'}), \
                patch.object(bridge, 'enroll', side_effect=lambda f, c, n: seen.append((f, c, n)) or
                             {'ok': True, 'endpoint': 'managed-win-emp01-pc1'}):
            r = agent._rekey({'type': 'rekey', 'code': 'ABCDE-FGHJK', 'name': 'pc1', 'frontend': 'https://evil.example'})
        self.assertTrue(r['ok'])
        self.assertEqual(seen, [('https://af.example/p', 'ABCDE-FGHJK', 'pc1')])   # never a frontend from the frame

    def test_rekey_refused_without_a_self_enrolled_bridge(self):
        with patch.object(bridge, 'load_config', return_value={}), \
                patch.object(bridge, 'enroll', side_effect=AssertionError('no enrollment')):
            self.assertFalse(agent._rekey({'type': 'rekey', 'code': 'ABCDE-FGHJK', 'name': 'pc1'})['ok'])


class BridgeChannelRekeyTests(unittest.IsolatedAsyncioTestCase):
    async def test_the_bridge_channel_passes_the_rekey_frame_on(self):
        """NEXT3 #13: _serve_bridge (the channel a self-enrolled PC actually runs) dropped every non-invoke frame."""
        import asyncio
        import json
        done = asyncio.Event()

        class WS:
            def __init__(self):
                self.inbound = [json.dumps({'type': 'rekey', 'code': 'ABCDE-FGHJK', 'name': 'pc1'})]

            async def send(self, raw):
                pass

            async def recv(self):
                return json.dumps({'type': 'registered', 'heartbeat_interval': 30})

            def __aiter__(self):
                return self

            async def __anext__(self):
                if self.inbound:
                    return self.inbound.pop(0)
                for _ in range(60):                     # the rekey runs in a worker thread
                    if seen:
                        break
                    await asyncio.sleep(0.05)
                raise StopAsyncIteration
        seen = []
        with patch.object(agent, '_rekey', side_effect=lambda m: (seen.append(m), {'ok': True})[1]):
            await agent._serve_bridge(WS(), {'endpoint_id': 'managed-win-emp01-pc1'})
        self.assertEqual(seen[0]['code'], 'ABCDE-FGHJK')


if __name__ == '__main__':
    unittest.main()
