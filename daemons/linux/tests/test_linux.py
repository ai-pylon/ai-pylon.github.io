"""Hermetic daemon tests; POSIX-specific cases run on the deployed Linux host."""
import asyncio
import base64
import importlib.util
import json
import os
from pathlib import Path
import sys
import tempfile
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch

DAEMON = Path(os.environ.get('PYLON_TEST_DAEMON', str(Path(__file__).resolve().parents[3] / 'daemons/linux')))
sys.path.insert(0, str(DAEMON))
import agent
from caps import files


class FilesTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        env = patch.dict(os.environ, PYLON2_FILE_ROOT=str(self.root))
        env.start(); self.addCleanup(env.stop)

    def test_atomic_write_read_and_list(self):
        result = files.write({'path': 'folder/a.txt', 'content': 'endpoint test'}, {})
        self.assertEqual(result['size'], 13)
        self.assertEqual(base64.b64decode(files.read({'path': 'folder/a.txt'}, {})['content_b64']), b'endpoint test')
        self.assertEqual(files.listing({'path': 'folder'}, {})['entries'][0]['name'], 'a.txt')
        self.assertFalse(list((self.root/'folder').glob('.pylon-write-*')))

    def test_escape_and_size_rejected(self):
        with self.assertRaises(ValueError): files.path('../outside')
        with self.assertRaises(ValueError): files.write({'path': 'a', 'content': 'x' * (files.LIMIT + 1)}, {})

    @unittest.skipUnless(sys.platform == 'linux', 'POSIX symlinks')
    def test_symlink_escape(self):
        (self.root/'escape').symlink_to('/etc')
        with self.assertRaises(ValueError): files.read({'path': 'escape/passwd'}, {})


class ProtocolTests(unittest.IsolatedAsyncioTestCase):
    async def test_dispatch_and_error_correlation(self):
        module = SimpleNamespace(METHODS={'echo': lambda args, ctx: {'ok': True, 'value': args['x']}})
        result = await agent.dispatch({'id': '123', 'cap': 'test', 'method': 'echo', 'args': {'x': 42}}, {'test': module}, 'linux-test')
        self.assertEqual(result['id'], '123')
        self.assertEqual(result['result']['value'], 42)
        result = await agent.dispatch({'id': 'bad', 'cap': 'missing'}, {}, 'linux-test')
        self.assertFalse(result['ok'])
        self.assertEqual(result['id'], 'bad')

    async def test_rediscover_drops_removed_module_and_reregisters(self):
        gone = SimpleNamespace(__name__='caps.gone_fixture', METHODS={})
        providers = {'cap:test.gone': gone}
        calls = []
        with patch.object(agent.cap_rediscover, 'scan', return_value={'new': [], 'changed': [], 'removed': ['caps.gone_fixture'], 'errors': []}), \
                patch.dict(agent.REREGISTER, {'fn': lambda: calls.append(1)}), patch.dict(agent.LOADED_MTIME, {'caps.gone_fixture': 1.0}):
            result = await agent.dispatch({'id': 'r1', 'cap': 'cap:_daemon', 'method': 'rediscover'}, providers, 'linux-test')
        self.assertTrue(result['ok'])
        self.assertEqual((result['result']['removed'], result['result']['reregister']), (['cap:test.gone'], 'scheduled'))
        self.assertEqual((providers, calls), ({}, [1]))

    async def test_rediscover_without_changes_keeps_connection(self):
        calls = []
        with patch.object(agent.cap_rediscover, 'scan', return_value={'new': [], 'changed': [], 'removed': [], 'errors': []}), \
                patch.dict(agent.REREGISTER, {'fn': lambda: calls.append(1)}):
            result = await agent.dispatch({'id': 'r2', 'cap': 'cap:_daemon', 'method': 'rediscover'}, {}, 'linux-test')
        self.assertEqual((result['result']['reregister'], calls), ('unchanged', []))

    @unittest.skipUnless(sys.platform == 'linux', 'Linux capability discovery')
    async def test_manifest_matches_discovered_capabilities(self):
        providers = agent.discover()
        manifest = json.loads((DAEMON/'manifest.json').read_text())
        self.assertEqual(set(providers), {x['name'] for x in manifest['provides_capabilities']})
        registration = agent.registration('linux-test', providers)
        self.assertEqual(registration['platform'], 'linux')
        self.assertNotIn('cap:system.terminal', providers)


@unittest.skipUnless(sys.platform == 'linux', 'POSIX process groups and PTYs')
class TerminalTests(unittest.TestCase):
    def setUp(self):
        from caps import terminal
        self.terminal = terminal
        self.addCleanup(terminal.shutdown)

    def test_command_exit_split_and_limit(self):
        result = self.terminal.run({'cmd': 'printf stdout; printf stderr >&2; exit 7'}, {})
        self.assertEqual((result['stdout'], result['stderr'], result['exit_code']), ('stdout', 'stderr', 7))
        result = self.terminal.run({'cmd': 'python3 -c "print(\'x\'*1100000)"'}, {})
        self.assertTrue(result['truncated'])
        self.assertEqual(len(result['stdout']), self.terminal.LIMIT)

    def test_timeout(self):
        started = time.monotonic()
        result = self.terminal.run({'cmd': 'sleep 20', 'timeout': .1}, {})
        self.assertFalse(result['ok'])
        self.assertEqual(result['error_category'], 'timeout')
        self.assertLess(time.monotonic() - started, 3)

    def test_pty_controlling_terminal_resize_and_cleanup(self):
        self.terminal.create({'id': 'fixture'}, {})
        self.terminal.resize({'id': 'fixture', 'cols': 90, 'rows': 25}, {})
        self.terminal.write({'id': 'fixture', 'data': 'test -t 0 && echo PTY_OK; stty size\n'}, {})
        deadline, output = time.monotonic() + 5, ''
        while time.monotonic() < deadline and '25 90' not in output:
            time.sleep(.05)
            output += self.terminal.read({'id': 'fixture'}, {})['output']
        self.assertIn('PTY_OK', output)
        self.assertIn('25 90', output)
        self.assertNotIn('no job control', output)
        self.terminal.kill({'id': 'fixture'}, {})
        self.assertEqual(self.terminal.listing({}, {})['sessions'], [])


if __name__ == '__main__':
    unittest.main()
