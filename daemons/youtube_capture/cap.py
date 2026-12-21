"""YouTube capture on this endpoint: detached capture jobs, durable bundles and chunked reads of them.

Bundles live under `<data root>/youtube/<video id>/` (capture.json, thumbnail.jpg, index.md). google/youtube
calls it on the endpoint chosen to run captures: directly for a daemon linked to this server, or through
google/vm (youtube.* ops) for the VM. The Linux and Windows daemons both expose it from caps/youtube.py.
"""
import base64
import os
import sys

from . import engine, jobs

CAPABILITY = 'cap:media.youtube'
CHUNK = 1024 * 1024                     # base64 stays well under the daemon's 4 MiB WebSocket frame
FILES = ('capture.json', 'thumbnail.jpg', 'index.md')
MAX_JOB_IDS = 200


def _count(value, name, default, upper):
    value = default if value is None else value
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= upper:
        raise ValueError('%s must be an integer between 0 and %d' % (name, upper))
    return value


def capture(args, ctx):
    vid = engine.video_id(args.get('url') or '')
    backend = str(args.get('backend') or 'auto')
    if backend not in ('auto', 'http', 'browser'):
        raise ValueError('backend must be auto, http or browser')
    comments = _count(args.get('max_comments'), 'max_comments', 100, 100000)
    receipt = jobs.submit({'kind': 'youtube', 'url': 'https://www.youtube.com/watch?v=' + vid, 'backend': backend,
                           'max_comments': comments, 'data_root': str(jobs.data_root())})
    return dict(receipt, video_id=vid, path='data/youtube/' + vid + '/capture.json')


def listing(args, ctx):
    return engine.list_captures(jobs.data_root())


def job_states(args, ctx):
    ids = args.get('job_ids') or []
    if not isinstance(ids, list) or len(ids) > MAX_JOB_IDS:
        raise ValueError('job_ids must be a list of at most %d IDs' % MAX_JOB_IDS)
    return {'ok': True, 'items': [jobs.status(str(job_id)) for job_id in ids]}


def read(args, ctx):
    vid = engine.video_id(args.get('video_id') or '')
    name = args.get('file') or 'capture.json'
    if name not in FILES:
        raise ValueError('file must be one of ' + ', '.join(FILES))
    offset = _count(args.get('offset'), 'offset', 0, 1 << 40)
    length = _count(args.get('length'), 'length', CHUNK, CHUNK) or CHUNK
    path = jobs.data_root() / 'youtube' / vid / name
    if not path.is_file():
        return {'ok': False, 'error': 'No %s captured for %s' % (name, vid), 'error_category': 'not_found'}
    with path.open('rb') as stream:
        info = os.fstat(stream.fileno())
        stream.seek(offset)
        content = stream.read(length)
    # `version` changes when a capture replaces the file, so a multi-chunk reader can restart cleanly.
    return {'ok': True, 'video_id': vid, 'file': name, 'content_b64': base64.b64encode(content).decode('ascii'),
            'offset': offset, 'next_offset': offset + len(content), 'total_bytes': info.st_size,
            'eof': offset + len(content) >= info.st_size, 'version': '%d-%d' % (info.st_mtime_ns, info.st_size)}


def _prerequisites(args):
    import prereqs
    return prereqs.validate(args.get('prerequisites') or [])


def status(args, ctx):
    """Where captures live and whether the declared prerequisites are met in the capture interpreter."""
    interpreter = jobs.python()
    out = {'ok': True, 'data_root': str(jobs.data_root()), 'python': interpreter, 'venv': jobs.venv().is_dir(),
           'platform': sys.platform}
    entries = _prerequisites(args)
    if entries:
        import prereqs
        report = prereqs.check(entries, interpreter)
        return dict(out, prerequisites=report, ready=report['ready'])
    found = jobs.modules(interpreter)            # caller without a declaration: the module probe only
    return dict(out, modules=found, ready=bool(found.get('yt_dlp')))


def setup(args, ctx):
    entries = _prerequisites(args)
    if not entries:
        raise ValueError('prerequisites required: the calling app passes its manifest declaration')
    if args.get('confirm') is not True:
        return {'ok': True, 'dry_run': True, 'venv': str(jobs.venv()), 'install': [next(iter(e.values())) for e in entries]}
    return jobs.submit({'kind': 'setup', 'prerequisites': entries}, interpreter=sys.executable)


METHODS = {'capture': capture, 'list': listing, 'jobs': job_states, 'read': read, 'status': status, 'setup': setup}
