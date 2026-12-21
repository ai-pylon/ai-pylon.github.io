"""Detached capture jobs: a capture outlives the daemon's short call window and its restarts.

A job is a directory `<home>/jobs/yt-<id>/` holding input.json, status.json and result.json. Only the worker
writes status after launch (with its own pid), so a status read never races the launcher. Run as
`python -m youtube_capture.jobs <job dir>` from the daemons directory. Works on Linux and Windows.
"""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid

PREFIX = 'yt-'
DAEMONS_DIR = Path(__file__).resolve().parents[1]         # the directory holding youtube_capture/ and prereqs.py
START_GRACE_S = 120
MODULES = ('yt_dlp', 'playwright', 'websocket')


def home():
    return Path(os.environ.get('PYLON_YOUTUBE_HOME') or Path.home() / '.pylon')


def jobs_root():
    return home() / 'jobs'


def venv():
    return home() / 'youtube' / 'venv'


def venv_python(root=None):
    root = Path(root or venv())
    return root / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')


def data_root():
    """Where bundles live: `<root>/youtube/<video id>/capture.json`."""
    configured = os.environ.get('PYLON_YOUTUBE_DATA')
    if configured:
        return Path(configured)
    retired = Path.home() / 'pylon-server' / 'mcp-data'
    if (retired / 'youtube').is_dir():
        return retired          # captures made by the retired VM service keep their place and refresh history
    return home() / 'capture-data'


def python():
    """The interpreter with the capture libraries: explicit setting, our venv, then the retired service's venv."""
    configured = os.environ.get('PYLON_YOUTUBE_PYTHON')
    candidates = ([Path(configured)] if configured else []) + [
        venv_python(),
        Path.home() / '.local/share/pylon-server/googlevm-mcp/.venv/bin/python']
    return next((str(p) for p in candidates if p.is_file()), sys.executable)


def modules(interpreter=None):
    code = ('import importlib.util,json;print(json.dumps({m:bool(importlib.util.find_spec(m)) for m in %r}))'
            % (MODULES,))
    try:
        done = subprocess.run([interpreter or python(), '-c', code], capture_output=True, text=True, timeout=20)
        return json.loads(done.stdout)
    except (OSError, ValueError, subprocess.SubprocessError):
        return {name: False for name in MODULES}


def publish(path, value):
    path = Path(path)
    temporary = path.with_name(path.name + '.' + uuid.uuid4().hex + '.tmp')
    try:
        temporary.write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def _read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def _alive(pid):
    if os.name == 'nt':
        # Never os.kill here: on Windows it terminates the process. Ask for its exit code instead.
        import ctypes
        kernel = ctypes.windll.kernel32
        handle = kernel.OpenProcess(0x1000, False, int(pid))   # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return ctypes.GetLastError() == 5                   # access denied: it exists
        try:
            code = ctypes.c_ulong()
            return bool(kernel.GetExitCodeProcess(handle, ctypes.byref(code))) and code.value == 259   # STILL_ACTIVE
        finally:
            kernel.CloseHandle(handle)
    if os.name != 'posix':
        return True             # liveness unknown elsewhere, so never declare death
    try:
        os.kill(int(pid), 0)
    except ProcessLookupError:
        return False
    except (PermissionError, ValueError, OverflowError):
        return True
    return True


def submit(payload, interpreter=None):
    job_id = uuid.uuid4().hex
    path = jobs_root() / (PREFIX + job_id)
    path.mkdir(parents=True, mode=0o700)
    publish(path / 'input.json', payload)
    publish(path / 'status.json', {'job_id': job_id, 'status': 'queued', 'kind': payload.get('kind'),
                                   'submitted': time.time()})
    command = [interpreter or python(), '-m', 'youtube_capture.jobs', str(path)]
    try:
        if os.name == 'nt':
            # Own process group, no console window, and out of the daemon's job object when allowed,
            # so the capture outlives a daemon restart.
            flags = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
            try:
                child = subprocess.Popen(command, cwd=str(DAEMONS_DIR), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                         stderr=subprocess.DEVNULL, creationflags=flags | subprocess.CREATE_BREAKAWAY_FROM_JOB)
            except OSError:
                child = subprocess.Popen(command, cwd=str(DAEMONS_DIR), stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                         stderr=subprocess.DEVNULL, creationflags=flags)
            threading.Thread(target=child.wait, daemon=True).start()
        elif shutil.which('systemd-run'):
            # A transient user unit survives a restart of the daemon's own service.
            done = subprocess.run(['systemd-run', '--user', '--quiet', '--collect', '--unit=pylon-youtube-' + job_id,
                                   '--working-directory=' + str(DAEMONS_DIR)] + command,
                                  capture_output=True, text=True, timeout=20)
            if done.returncode:
                raise RuntimeError(done.stderr.strip() or 'systemd-run failed')
        else:
            child = subprocess.Popen(command, cwd=str(DAEMONS_DIR), stdin=subprocess.DEVNULL,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
            threading.Thread(target=child.wait, daemon=True).start()     # reap it, so a dead worker is not a zombie
    except (OSError, RuntimeError, subprocess.SubprocessError) as exc:
        publish(path / 'status.json', {'job_id': job_id, 'status': 'failed', 'kind': payload.get('kind'),
                                       'error': 'Could not start the job: ' + str(exc)[:300]})
        raise RuntimeError('Could not start the capture job: ' + str(exc)[:300]) from exc
    return {'ok': True, 'job_id': job_id, 'status': 'queued'}


def status(job_id):
    if not isinstance(job_id, str) or not re.fullmatch(r'[0-9a-f]{32}', job_id):
        raise ValueError('Invalid capture job ID')
    try:
        current = _read(jobs_root() / (PREFIX + job_id) / 'status.json')
    except (OSError, ValueError):
        return {'job_id': job_id, 'status': 'unavailable'}
    if current.get('status') == 'running' and current.get('pid') and not _alive(current['pid']):
        current.update(status='interrupted', error='Job stopped without a result')
    elif current.get('status') == 'queued' and time.time() - float(current.get('submitted') or 0) > START_GRACE_S:
        current.update(status='interrupted', error='Job never started')
    return current


def setup_venv(prerequisites):
    """Create the capture venv and install the declared prerequisites into it (daemons/prereqs.py)."""
    import prereqs
    target = venv()
    log = []
    if not venv_python(target).is_file():
        done = subprocess.run([sys.executable, '-m', 'venv', str(target)], capture_output=True, text=True, timeout=600)
        log.append({'step': 'python -m venv', 'rc': done.returncode, 'tail': (done.stderr or done.stdout)[-1500:]})
        if done.returncode:
            return {'ok': False, 'error': 'Could not create the capture venv', 'log': log}
        subprocess.run([str(venv_python(target)), '-m', 'pip', 'install', '--upgrade', 'pip'], capture_output=True, text=True, timeout=600)
    result = prereqs.install(prerequisites, str(venv_python(target)), tmpdir=str(home() / 'tmp'))
    log += result['steps']
    failed = [i['name'] for i in result['report']['items'] if i['state'] not in ('ok', 'skipped') and not i['optional']]
    return {'ok': result['ok'], 'venv': str(target), 'prerequisites': result['report'], 'log': log,
            **({} if result['ok'] else {'error': 'Still missing: ' + ', '.join(failed)})}


def worker(path):
    path = Path(path)
    payload = _read(path / 'input.json')
    current = _read(path / 'status.json')
    publish(path / 'status.json', dict(current, status='running', started=time.time(), pid=os.getpid()))
    try:
        if payload.get('kind') == 'youtube':
            from . import engine
            result = engine.capture(payload['url'], payload['data_root'], payload.get('backend', 'auto'),
                                    int(payload.get('max_comments', 100)))
        elif payload.get('kind') == 'setup':
            result = setup_venv(payload.get('prerequisites') or [])
        else:
            raise ValueError('Unknown job kind')
        publish(path / 'result.json', result)
        summary = {k: result.get(k) for k in ('video_id', 'state', 'sha256', 'error') if result.get(k) is not None}
        publish(path / 'status.json', dict(current, **summary, status='done' if result.get('ok') else 'failed',
                                           ok=bool(result.get('ok')), pid=os.getpid(), finished=time.time()))
    except BaseException as exc:  # noqa: BLE001 - every exit must leave a terminal status
        error = type(exc).__name__ + ': ' + str(exc)[:500]
        publish(path / 'result.json', {'ok': False, 'error': error})
        publish(path / 'status.json', dict(current, status='failed', ok=False, error=error, pid=os.getpid(),
                                           finished=time.time()))


if __name__ == '__main__':
    worker(sys.argv[1])
