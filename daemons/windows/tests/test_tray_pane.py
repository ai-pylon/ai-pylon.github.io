"""Pane IO stays off Tk; one private child process is reused between clicks."""
import io
import json
import queue
import threading
import unittest
from unittest.mock import Mock, patch

from daemons.windows.caps._tray_host import TrayHost
from daemons.windows.caps._tray_pane import ApiWorker


class PaneTests(unittest.TestCase):
    def test_slow_api_never_blocks_submit_and_runs_on_worker(self):
        entered, release = threading.Event(), threading.Event()
        owner = threading.get_ident()
        threads = []
        def api(fw, path, args):
            threads.append(threading.get_ident())
            entered.set()
            release.wait(timeout=2)
            return {'ok': True, 'notifications': []}
        worker = ApiWorker('http://fixture', api=api)
        try:
            worker.submit(1)
            self.assertTrue(entered.wait(timeout=1))
            with self.assertRaises(queue.Empty):
                worker.results.get_nowait()
            self.assertNotEqual(threads[0], owner)
            release.set()
            token, result = worker.results.get(timeout=2)
            self.assertEqual(token, 1)
            self.assertTrue(result['ok'])
        finally:
            release.set()
            worker.close()

    def test_mutation_refreshes_snapshot_only_after_success(self):
        calls = []
        def api(fw, path, args):
            calls.append((path, args))
            return {'ok': True, 'notifications': []}
        worker = ApiWorker('http://fixture', api=api)
        try:
            worker.submit(1, 'read', {'ids': '*', 'confirm': True})
            self.assertTrue(worker.results.get(timeout=2)[1]['ok'])
            self.assertEqual([path.rsplit('/', 1)[-1] for path, _ in calls], ['read', 'list'])
            self.assertTrue(calls[0][1]['confirm'])
        finally:
            worker.close()

    def test_failure_is_not_disguised_as_empty_notifications(self):
        worker = ApiWorker('http://fixture', api=lambda *_: {'ok': False, 'error': 'offline'})
        try:
            worker.submit(1)
            result = worker.results.get(timeout=2)[1]
            self.assertFalse(result['ok'])
            self.assertEqual(result['error'], 'offline')
        finally:
            worker.close()

    def test_warm_pane_is_reused_and_close_releases_pipe(self):
        with patch.object(TrayHost, '_restore_state'):
            host = TrayHost('http://fixture')
        proc = Mock()
        proc.poll.return_value = None
        proc.stdin = io.StringIO()
        with patch('subprocess.Popen', return_value=proc) as spawn:
            self.assertTrue(host._ensure_pane(hidden=True))
            self.assertTrue(host._ensure_pane())
            self.assertTrue(host._ensure_pane())
            self.assertEqual(spawn.call_count, 1)
            self.assertIn('--hidden', spawn.call_args.args[0])
            commands = [json.loads(line) for line in proc.stdin.getvalue().splitlines()]
            self.assertEqual(commands, [{'cmd': 'show'}, {'cmd': 'show'}])
            proc.terminate.assert_not_called()
            host._stop_pane()
            self.assertTrue(proc.stdin.closed)
            self.assertIsNone(host._pane_proc)


if __name__ == '__main__':
    unittest.main()
