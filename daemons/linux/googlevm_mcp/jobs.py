"""Durable VM jobs owned by independent user systemd services."""
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import uuid


def publish(path, value):
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False), encoding='utf-8')
    temporary.replace(path)


class Jobs:
    def __init__(self, directory):
        self.root = Path(directory)
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)

    def path(self, job_id):
        if len(job_id) != 32 or any(c not in '0123456789abcdef' for c in job_id):
            raise ValueError('Invalid job id')
        path = self.root / job_id
        if not path.is_dir():
            raise ValueError('Unknown job')
        return path

    def submit(self, payload, principal, session_id):
        job_id = uuid.uuid4().hex
        path = self.root / job_id
        path.mkdir(mode=0o700)
        publish(path/'input.json', dict(payload, principal=principal, session_id=session_id))
        status={'ok':True,'job_id':job_id,'status':'queued','submitted':time.time()}
        if payload.get('kind')=='youtube':status['queue_version']=1
        publish(path/'status.json',status)
        if payload.get('kind')=='youtube':self._start_next_youtube()
        else:self._launch(path)
        return {'ok':True, 'job_id':job_id, 'status':'queued'}

    def _launch(self, path, youtube=False):
        command=['systemd-run','--user','--quiet','--collect','--unit=pylon-mcp-job-'+path.name,
                 '--working-directory='+str(Path(__file__).resolve().parent.parent)]
        if youtube:
            command += ['--property=MemoryHigh=256M','--property=MemoryMax=384M',
                        '--property=MemorySwapMax=128M','--property=RuntimeMaxSec=900']
        result=subprocess.run(command+[sys.executable,'-m','googlevm_mcp.jobs',str(path)],capture_output=True,text=True,timeout=15)
        if result.returncode:
            publish(path/'status.json',{'ok':False,'job_id':path.name,'status':'failed','error':result.stderr})
            raise RuntimeError('Could not start background service: '+result.stderr)

    def _service_active(self, job_id):
        result=subprocess.run(['systemctl','--user','is-active','pylon-mcp-job-'+job_id],capture_output=True,text=True,timeout=5)
        return result.stdout.strip() in ('active','activating')

    def _queue_guard(self):
        from contextlib import contextmanager
        @contextmanager
        def guard():
            import fcntl
            with (self.root/'.youtube-queue.lock').open('a') as lock:
                fcntl.flock(lock,fcntl.LOCK_EX)
                yield
        return guard()

    def _start_next_youtube(self):
        # Queued captures are receipts on disk, not dozens of waiting Python/Deno processes.
        with self._queue_guard():
            pending=[]
            for path in self.root.iterdir():
                if not path.is_dir() or len(path.name)!=32:continue
                status_path=path/'status.json';input_path=path/'input.json'
                try:
                    status=json.loads(status_path.read_text(encoding='utf-8'))
                    if status.get('status') not in ('queued','running'):continue
                    payload=json.loads(input_path.read_text(encoding='utf-8'))
                except (OSError,ValueError):continue
                if payload.get('kind')!='youtube':continue
                if status.get('status')=='running' or status.get('launched_at') or not status.get('queue_version'):
                    if self._service_active(path.name):return
                    # A dead/ambiguous prior service requires review, never blind replay.
                    publish(status_path,dict(status,ok=False,status='interrupted',error='Prior capture service stopped; review its receipt before retrying'))
                else:pending.append((status.get('submitted',0),path,status))
            if pending:
                _,path,status=min(pending,key=lambda item:item[0])
                publish(path/'status.json',dict(status,launched_at=time.time()))
                self._launch(path,youtube=True)


    def get(self, job_id, principal, offset=0, length=65536):
        path = self.path(job_id)
        payload = json.loads((path/'input.json').read_text())
        if payload['principal'] != principal:
            raise ValueError('Job belongs to another client')
        if payload.get('kind')=='youtube':self._start_next_youtube()
        status = json.loads((path/'status.json').read_text())
        if offset < 0 or length < 0:
            raise ValueError('offset/length must be nonnegative')
        result = path/'result.json'
        status.update(result_path=str(result), session_id=payload.get('session_id',''))
        if result.exists():
            with result.open('rb') as stream:
                stream.seek(offset)
                content = stream.read(length or -1)
            import base64
            status.update(content_b64=base64.b64encode(content).decode(), offset=offset,
                          next_offset=offset+len(content), total_bytes=result.stat().st_size)
        elif status['status'] in ('queued','running') and not (payload.get('kind')=='youtube' and status.get('queue_version') and not status.get('launched_at')):
            active = subprocess.run(['systemctl','--user','is-active','pylon-mcp-job-'+job_id],capture_output=True,text=True)
            if active.stdout.strip() not in ('active','activating'):
                status.update(ok=False,status='interrupted',error='Job service stopped without a result')
        return status

    def cancel(self, job_id, principal):
        self.get(job_id, principal)
        result = subprocess.run(['systemctl','--user','stop','pylon-mcp-job-'+job_id],capture_output=True,text=True)
        path = self.path(job_id)
        status = json.loads((path/'status.json').read_text())
        if status['status'] in ('queued','running'):
            publish(path/'status.json',dict(status,status='cancelled',ok=False))
        return {'ok':result.returncode==0,'job_id':job_id,'status':json.loads((path/'status.json').read_text())['status']}


def worker(path):
    from .runtime import Runtime
    from .runner import execute
    path = Path(path)
    payload = json.loads((path/'input.json').read_text())
    status = json.loads((path/'status.json').read_text())
    publish(path/'status.json',dict(status,status='running',started=time.time()))
    try:
        if payload['kind']=='command':
            from .host_caps import terminal
            result = terminal.run(payload['arguments'], {'unrestricted':True})
        elif payload['kind']=='youtube':
            from .youtube import capture
            result = capture(payload['url'],payload['data_root'],payload.get('backend','auto'),payload.get('max_comments',100),payload.get('language',''),payload.get('download_video',False),payload.get('max_video_bytes',67108864))
        else:
            result = execute(payload['version'],payload['arguments'],payload['data_root'],True)
        publish(path/'result.json',result)
        publish(path/'status.json',dict(status,ok=bool(result.get('ok')),status='done' if result.get('ok') else 'failed',finished=time.time()))
        if payload.get('session_id'):
            records = Runtime(payload['runtime_dir'], True)
            records.event(payload['session_id'],'job.result',{'job_id':path.name,'result_path':str(path/'result.json'),'ok':result.get('ok')})
    except BaseException as exc:
        publish(path/'result.json',{'ok':False,'error':type(exc).__name__+': '+str(exc)})
        publish(path/'status.json',dict(status,ok=False,status='failed',finished=time.time()))
    finally:
        if payload.get('kind')=='youtube':
            try:Jobs(path.parent)._start_next_youtube()
            except Exception:pass  # Durable queued receipts are retried by the next submit/get.


if __name__=='__main__':
    worker(sys.argv[1])
