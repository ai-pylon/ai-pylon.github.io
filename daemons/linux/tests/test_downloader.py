"""Exercise the real HTTP downloader using isolated local HTTP sources."""
import asyncio
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
import warnings
from unittest.mock import AsyncMock, patch
from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

DAEMON = Path(os.environ.get('PYLON_TEST_DAEMON', str(Path(__file__).resolve().parents[3] / 'daemons/linux')))
spec = importlib.util.spec_from_file_location('downloader', DAEMON/'downloader.py')
downloader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(downloader)


class DownloadTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        asyncio.get_running_loop().set_debug(False)
        warnings.simplefilter('ignore', web.NotAppKeyWarning)
        # The VM's /tmp is a small tmpfs. Fixture downloads do not reserve the
        # production 512 MiB; the reserve is exercised explicitly below.
        reserve = patch.object(downloader, 'FREE_RESERVE', 0)
        reserve.start()
        self.addCleanup(reserve.stop)
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.received = []
        async def source(request):
            self.received.append({'headers': dict(request.headers), 'method': request.method, 'body': await request.text()})
            return web.Response(body=b'fixture-content', headers={'Content-Disposition': 'attachment; filename="fixture.bin"'})
        async def large(request):
            return web.Response(body=b'x' * 5000)
        source_app = web.Application()
        source_app.router.add_route('*', '/file', source)
        source_app.router.add_get('/large', large)
        self.source = TestServer(source_app)
        await self.source.start_server()
        self.client = TestClient(TestServer(downloader.create_app(self.temp.name, allow_private=True, public=True)))
        await self.client.start_server()

    async def asyncTearDown(self):
        await self.client.close()
        await self.source.close()

    async def finish(self, result):
        job_id = result['job']['id']
        for _ in range(100):
            response = await self.client.get('/jobs/' + job_id)
            job = (await response.json())['job']
            if job['status'] not in ('queued', 'running'):
                return job
            await asyncio.sleep(.02)
        self.fail('Download did not finish')

    async def test_public_get_download_and_checksum(self):
        response = await self.client.get('/download', params={'url': str(self.source.make_url('/file'))})
        self.assertEqual(response.status, 202)
        job = await self.finish(await response.json())
        self.assertEqual(job['status'], 'done', job)
        self.assertEqual(Path(job['path']).read_bytes(), b'fixture-content')
        self.assertEqual(job['sha256'], hashlib.sha256(b'fixture-content').hexdigest())
        self.assertFalse(list(Path(self.temp.name).glob('*/payload.part')))

    async def test_custom_headers_upstream_post_and_secret_not_persisted(self):
        response = await self.client.post('/download', json={'url': str(self.source.make_url('/file')), 'headers': {'Authorization': 'Bearer secret-fixture', 'X-Custom': 'yes'}, 'method': 'POST', 'json': {'a': 1}, 'filename': 'saved.bin'})
        job = await self.finish(await response.json())
        self.assertEqual(job['status'], 'done', job)
        self.assertEqual(self.received[0]['headers']['X-Custom'], 'yes')
        self.assertEqual(self.received[0]['method'], 'POST')
        self.assertEqual(json.loads(self.received[0]['body']), {'a': 1})
        self.assertNotIn('secret-fixture', (Path(job['path']).parent/'job.json').read_text())

    async def test_size_failure_removes_partial(self):
        response = await self.client.post('/download', json={'url': str(self.source.make_url('/large')), 'max_bytes': 100})
        job = await self.finish(await response.json())
        self.assertEqual(job['status'], 'error')
        self.assertFalse(list(Path(self.temp.name).glob('*/payload.part')))

    async def test_validation_and_head_do_not_create_jobs(self):
        for data in [{'url': 'file:///etc/passwd'}, {'url': 'https://example.com', 'filename': '../escape'}, {'url': 'https://example.com', 'headers': {'X-Test': 'a\nb'}}]:
            response = await self.client.post('/download', json=data)
            self.assertEqual(response.status, 400)
        response = await self.client.head('/download', params={'url': str(self.source.make_url('/file'))})
        self.assertEqual(response.status, 405)
        self.assertFalse(self.client.app['jobs'])

    async def test_disk_reserve_rejects_new_work(self):
        with patch.object(downloader, 'FREE_RESERVE', 10**18):
            response = await self.client.get('/download', params={'url': str(self.source.make_url('/file'))})
        self.assertEqual(response.status, 507)
        self.assertFalse(self.client.app['jobs'])

    def test_public_destination_validation(self):
        for url in ['http://169.254.169.254/computeMetadata/v1/', 'http://127.0.0.1/', 'http://10.0.0.1/', 'http://metadata.google.internal/', 'http://user:pass@example.com/', 'ftp://example.com/file']:
            with self.assertRaises(ValueError):
                downloader.validate_url(url)

    async def test_dns_private_rejected_at_connection(self):
        resolver = downloader.PublicResolver()
        try:
            with patch.object(resolver.resolver, 'resolve', new=AsyncMock(return_value=[{'host': '169.254.169.254'}])):
                with self.assertRaises(OSError):
                    await resolver.resolve('rebind.example', 80)
        finally:
            await resolver.close()

    async def test_cross_origin_redirect_drops_custom_credentials(self):
        async def redirect(request):
            raise web.HTTPFound(str(self.source.make_url('/file')))
        app = web.Application(); app.router.add_get('/redirect', redirect)
        redirect_server = TestServer(app)
        await redirect_server.start_server()
        try:
            response = await self.client.post('/download', json={'url': str(redirect_server.make_url('/redirect')), 'headers': {'Authorization': 'Bearer hidden', 'X-API-Key': 'hidden'}})
            job = await self.finish(await response.json())
            self.assertEqual(job['status'], 'done', job)
            self.assertNotIn('Authorization', self.received[0]['headers'])
            self.assertNotIn('X-API-Key', self.received[0]['headers'])
        finally:
            await redirect_server.close()

    async def test_restart_marks_jobs_interrupted(self):
        root = Path(self.temp.name)
        downloader._persist(root, {'id': 'fixture', 'status': 'running', 'bytes': 2})
        (root/'fixture'/'payload.part').write_bytes(b'xx')
        jobs = downloader._load(root)
        self.assertEqual(jobs['fixture']['status'], 'interrupted')
        self.assertFalse((root/'fixture'/'payload.part').exists())


if __name__ == '__main__':
    unittest.main()
