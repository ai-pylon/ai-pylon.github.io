"""Hermetic tests for cap:media.youtube (daemons/youtube_capture): engine, jobs, chunked reads, prerequisites."""
import base64
from io import BytesIO
import json
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

DAEMON = Path(os.environ.get('PYLON_TEST_DAEMON', str(Path(__file__).resolve().parents[3] / 'daemons/linux')))
sys.path.insert(0, str(DAEMON))
sys.path.insert(1, str(DAEMON.parent))
import agent  # noqa: E402
from caps import youtube as cap_module  # noqa: E402
from youtube_capture import cap as youtube  # noqa: E402
from youtube_capture import engine, jobs  # noqa: E402

VID = 'jNQXAC9IVRw'


class Sandbox(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        env = patch.dict(os.environ, PYLON_YOUTUBE_HOME=str(self.root / 'home'),
                         PYLON_YOUTUBE_DATA=str(self.root / 'data'))
        env.start()
        self.addCleanup(env.stop)


class EngineTests(Sandbox):
    def test_url_forms_and_host_validation(self):
        for url in ['https://youtu.be/%s?t=1' % VID, 'https://www.youtube.com/watch?v=' + VID,
                    'https://youtube.com/shorts/' + VID, 'https://m.youtube.com/live/' + VID, VID]:
            self.assertEqual(engine.video_id(url), VID)
        for url in ['https://youtube.com.evil.test/watch?v=' + VID, 'https://evil.test', 'file:///tmp/file',
                    'https://youtube.com/playlist?list=123', 'https://user:pw@youtube.com/watch?v=' + VID]:
            with self.assertRaises(ValueError):
                engine.video_id(url)

    def test_partial_refresh_preserves_transcripts_and_materializes_markdown(self):
        data = self.root / 'data'
        meta = {'title': 'Real metadata fixture', 'author_name': 'Author'}

        def extracted(bundle, limit):
            bundle['captions'] = [{'language': 'en', 'automatic': False, 'text': 'Saved words'}]
        with patch.object(engine, 'request', side_effect=lambda url: BytesIO(json.dumps(meta).encode())), \
                patch.object(engine, '_http', side_effect=extracted):
            first = engine.capture('https://youtu.be/' + VID, data, backend='http')
        self.assertTrue(first['ok'])
        self.assertEqual(first['caption_tracks'], 1)
        with patch.object(engine, 'request', side_effect=lambda url: BytesIO(json.dumps(meta).encode())), \
                patch.object(engine, '_http', side_effect=RuntimeError('blocked')):
            second = engine.capture(VID, data, backend='http')
        self.assertEqual(second['state'], 'partial')
        self.assertEqual(second['caption_tracks'], 1)
        self.assertEqual(second['components']['captions'], 'captured')
        self.assertIn('Saved words', (data / 'youtube' / VID / 'index.md').read_text(encoding='utf-8'))
        self.assertEqual([i['video_id'] for i in engine.list_captures(data)['items']], [VID])


class CapabilityTests(Sandbox):
    def test_declared_and_discovered(self):
        manifest = json.loads((DAEMON / 'manifest.json').read_text(encoding='utf-8'))
        self.assertIn(youtube.CAPABILITY, {c['name'] for c in manifest['provides_capabilities']})
        self.assertIs(cap_module.METHODS, youtube.METHODS)
        self.assertEqual(set(youtube.METHODS), {'capture', 'list', 'jobs', 'read', 'status', 'setup'})
        if sys.platform == 'linux':     # other caps (cdp) import POSIX-only modules
            self.assertIs(agent.discover()[youtube.CAPABILITY], cap_module)

    def test_capture_validates_then_queues_a_canonical_job(self):
        with patch.object(jobs, 'submit', return_value={'ok': True, 'job_id': 'a' * 32, 'status': 'queued'}) as sub:
            receipt = youtube.capture({'url': 'https://youtu.be/%s?t=9' % VID, 'max_comments': 0}, {})
        payload = sub.call_args.args[0]
        self.assertEqual(payload['url'], 'https://www.youtube.com/watch?v=' + VID)
        self.assertEqual((payload['kind'], payload['max_comments'], payload['backend']), ('youtube', 0, 'auto'))
        self.assertEqual(payload['data_root'], str(self.root / 'data'))
        self.assertEqual((receipt['video_id'], receipt['path']), (VID, 'data/youtube/%s/capture.json' % VID))
        for bad in [{'url': 'https://evil.test/'}, {'url': VID, 'backend': 'shell'}, {'url': VID, 'max_comments': -1},
                    {'url': VID, 'max_comments': True}]:
            with self.assertRaises(ValueError):
                youtube.capture(bad, {})

    def test_chunked_read_reassembles_and_rejects_other_files(self):
        folder = self.root / 'data' / 'youtube' / VID
        folder.mkdir(parents=True)
        body = os.urandom(youtube.CHUNK + 1234)
        (folder / 'thumbnail.jpg').write_bytes(body)
        got, offset, versions = b'', 0, set()
        while True:
            part = youtube.read({'video_id': VID, 'file': 'thumbnail.jpg', 'offset': offset}, {})
            got += base64.b64decode(part['content_b64'])
            versions.add(part['version'])
            offset = part['next_offset']
            if part['eof']:
                break
        self.assertEqual((got, len(versions)), (body, 1))
        self.assertFalse(youtube.read({'video_id': VID}, {})['ok'])        # no capture.json yet
        for bad in [{'video_id': VID, 'file': '../../etc/passwd'}, {'video_id': '../x'},
                    {'video_id': VID, 'length': youtube.CHUNK + 1}]:
            with self.assertRaises(ValueError):
                youtube.read(bad, {})

    def test_job_states(self):
        self.assertEqual(youtube.job_states({'job_ids': ['f' * 32]}, {})['items'][0]['status'], 'unavailable')
        with self.assertRaises(ValueError):
            youtube.job_states({'job_ids': ['../x']}, {})
        with self.assertRaises(ValueError):
            youtube.job_states({'job_ids': ['f' * 32] * (youtube.MAX_JOB_IDS + 1)}, {})

    def test_setup_needs_declared_prerequisites_and_confirm(self):
        with self.assertRaises(ValueError):
            youtube.setup({}, {})
        preview = youtube.setup({'prerequisites': [{'pip': 'yt-dlp[default]'}, {'playwright_browser': 'chromium'}]}, {})
        self.assertEqual((preview['dry_run'], preview['install']), (True, ['yt-dlp[default]', 'chromium']))

    def test_status_reports_declared_prerequisites(self):
        result = youtube.status({'prerequisites': [{'pip': 'surely-not-installed-pkg'},
                                                   {'binary': 'surely-not-a-binary', 'optional': True}]}, {})
        self.assertFalse(result['ready'])
        self.assertEqual([i['state'] for i in result['prerequisites']['items']], ['missing', 'missing'])


class JobTests(Sandbox):
    def _job(self, payload, state='queued', **extra):
        path = jobs.jobs_root() / (jobs.PREFIX + 'b' * 32)
        path.mkdir(parents=True)
        jobs.publish(path / 'input.json', payload)
        jobs.publish(path / 'status.json', dict({'job_id': 'b' * 32, 'status': state, 'submitted': time.time()}, **extra))
        return path

    def test_worker_records_capture_summary(self):
        path = self._job({'kind': 'youtube', 'url': VID, 'data_root': str(self.root / 'data')})
        with patch.object(engine, 'capture', return_value={'ok': True, 'video_id': VID, 'state': 'complete',
                                                           'sha256': 'abc'}):
            jobs.worker(path)
        state = jobs.status('b' * 32)
        self.assertEqual((state['status'], state['video_id'], state['sha256'], state['pid']),
                         ('done', VID, 'abc', os.getpid()))

    def test_worker_failure_is_terminal(self):
        path = self._job({'kind': 'youtube', 'url': VID, 'data_root': str(self.root / 'data')})
        with patch.object(engine, 'capture', side_effect=RuntimeError('blocked')):
            jobs.worker(path)
        self.assertEqual(jobs.status('b' * 32)['status'], 'failed')
        self.assertFalse(json.loads((path / 'result.json').read_text(encoding='utf-8'))['ok'])

    def test_stale_queue_and_dead_worker_read_as_interrupted(self):
        self._job({'kind': 'youtube'}, submitted=time.time() - jobs.START_GRACE_S - 5)
        self.assertEqual(jobs.status('b' * 32)['status'], 'interrupted')
        jobs.publish(jobs.jobs_root() / (jobs.PREFIX + 'b' * 32) / 'status.json',
                     {'job_id': 'b' * 32, 'status': 'running', 'pid': 4242})
        with patch.object(jobs, '_alive', return_value=False):
            self.assertEqual(jobs.status('b' * 32)['status'], 'interrupted')

    def test_detached_worker_runs_from_the_daemon_directory(self):
        with patch.object(jobs.shutil, 'which', return_value=None):
            receipt = jobs.submit({'kind': 'nothing-known'}, interpreter=sys.executable)
        deadline = time.time() + 60
        while jobs.status(receipt['job_id'])['status'] in ('queued', 'running') and time.time() < deadline:
            time.sleep(0.2)
        state = jobs.status(receipt['job_id'])
        self.assertEqual(state['status'], 'failed')
        self.assertIn('Unknown job kind', state['error'])

    def test_interpreter_preference(self):
        self.assertEqual(jobs.python(), sys.executable)
        target = jobs.venv_python()
        target.parent.mkdir(parents=True)
        target.write_text('')
        self.assertEqual(jobs.python(), str(target))
        with patch.dict(os.environ, PYLON_YOUTUBE_PYTHON=str(self.root / 'chosen')):
            (self.root / 'chosen').write_text('')
            self.assertEqual(jobs.python(), str(self.root / 'chosen'))


if __name__ == '__main__':
    unittest.main()
