"""Check and install an app's declared prerequisites on this endpoint (standard library only).

Apps declare them in their manifest "prerequisites" list; the app sends the entries that run on an
endpoint (``"where": "endpoint"``) with its capability call. One entry is one of:

    {"pip": "yt-dlp[default]>=2025.1"}                       a Python package in the given interpreter
    {"binary": "ffmpeg" | ["deno", "node"],                   a program on PATH (any of the names), or
     "install": {"linux": "apt:ffmpeg", "windows": "winget:Gyan.FFmpeg"}}   how to install it
    {"playwright_browser": "chromium", "system_deps": true}  a Playwright browser download (+ Linux system libraries);
     "only_shell": true                                       limits chromium to its headless shell (much smaller)

Common keys: "reason" (shown to the user), "optional" (default false: required),
"platforms" (["linux", "windows", "darwin"], default all), "where" ("server" | "endpoint").
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

KINDS = ('pip', 'binary', 'playwright_browser')
_REQ = re.compile(r'^\s*([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]+\])?\s*(.*)$')
_CONSTRAINT = re.compile(r'^(==|>=|<=|!=|>|<)\s*([^\s,;]+)$')


def platform_name(value: str | None = None) -> str:
    p = value or sys.platform
    return 'windows' if p.startswith('win') else 'darwin' if p == 'darwin' else 'linux' if p.startswith('linux') else p


def kind(entry: dict) -> str:
    found = [k for k in KINDS if k in entry]
    if len(found) != 1:
        raise ValueError('A prerequisite needs exactly one of: ' + ', '.join(KINDS))
    return found[0]


def validate(entries) -> list[dict]:
    if not isinstance(entries, list):
        raise ValueError('prerequisites must be a list')
    out = []
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError('each prerequisite must be an object')
        k = kind(entry)
        value = entry[k]
        names = value if isinstance(value, list) else [value]
        if not names or not all(isinstance(n, str) and re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._\[\],<>=!~ -]{0,120}', n) for n in names):
            raise ValueError('invalid %s prerequisite' % k)
        out.append(entry)
    return out


def applies(entry: dict, platform: str | None = None) -> bool:
    platforms = entry.get('platforms')
    return not platforms or platform_name(platform) in platforms


def _ver(v: str) -> tuple:
    return tuple(int(x) for x in re.findall(r'\d+', v)[:4]) or (0,)


def _satisfies(installed: str, constraints: str) -> bool:
    for part in filter(None, (c.strip() for c in constraints.split(','))):
        m = _CONSTRAINT.match(part)
        if not m:
            continue
        a, b = _ver(installed), _ver(m.group(2))
        n = max(len(a), len(b))
        a, b = a + (0,) * (n - len(a)), b + (0,) * (n - len(b))
        if not {'==': a == b, '!=': a != b, '>=': a >= b, '<=': a <= b, '>': a > b, '<': a < b}[m.group(1)]:
            return False
    return True


def pip_name(spec: str) -> tuple[str, str]:
    m = _REQ.match(spec)
    return (m.group(1), m.group(2).strip()) if m else (spec.strip(), '')


def _run(cmd, timeout=60, env=None):
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env,
                          creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))


def _browser_args(entry: dict) -> list[str]:
    return (['--only-shell'] if entry.get('only_shell') else []) + [entry['playwright_browser']]


def _pip_versions(python: str, names: list[str]) -> dict:
    code = ('import json,importlib.metadata as m,sys\nout={}\nfor n in sys.argv[1:]:\n'
            ' try:out[n]=m.version(n)\n except m.PackageNotFoundError:out[n]=None\nprint(json.dumps(out))')
    try:
        done = _run([python, '-c', code, *names], timeout=30)
        return json.loads(done.stdout)
    except (OSError, ValueError, subprocess.SubprocessError):
        return {n: None for n in names}


def _which(names: list[str], python: str) -> str:
    extra = str(Path(python).parent)
    for n in names:
        found = shutil.which(n) or shutil.which(n, path=extra)
        if found:
            return found
    return ''


def _browser_dirs(python: str, entry: dict) -> list[str] | None:
    """Install locations Playwright reports for the browser; None when Playwright is not importable."""
    try:
        done = _run([python, '-m', 'playwright', 'install', '--dry-run', *_browser_args(entry)], timeout=60)
    except (OSError, subprocess.SubprocessError):
        return None
    if done.returncode:
        return None
    return [line.split(':', 1)[1].strip() for line in done.stdout.splitlines() if line.strip().lower().startswith('install location')]


def check(entries, python: str | None = None, platform: str | None = None) -> dict:
    """{ready, items:[{kind, name, state: ok|missing|outdated|skipped, found, optional, reason, install}]}."""
    python = python or sys.executable
    entries = validate(entries)
    items = []
    pips = [e for e in entries if kind(e) == 'pip' and applies(e, platform)]
    versions = _pip_versions(python, [pip_name(e['pip'])[0] for e in pips]) if pips else {}
    for e in entries:
        k = kind(e)
        row = {'kind': k, 'name': e[k] if isinstance(e[k], str) else ' or '.join(e[k]), 'optional': bool(e.get('optional')),
               'reason': e.get('reason', '')}
        if not applies(e, platform):
            row['state'] = 'skipped'
        elif k == 'pip':
            name, constraints = pip_name(e['pip'])
            have = versions.get(name)
            row.update(found=have or '', state='missing' if not have else 'ok' if _satisfies(have, constraints) else 'outdated')
        elif k == 'binary':
            path = _which(e['binary'] if isinstance(e['binary'], list) else [e['binary']], python)
            row.update(found=path, state='ok' if path else 'missing')
            how = (e.get('install') or {}).get(platform_name(platform))
            if how:
                row['install'] = how
        else:
            dirs = _browser_dirs(python, e)
            ok = bool(dirs) and all(Path(d).is_dir() for d in dirs)
            row.update(found=', '.join(dirs or []), state='ok' if ok else 'missing')
        items.append(row)
    ready = all(i['state'] in ('ok', 'skipped') or i['optional'] for i in items)
    return {'ready': ready, 'python': python, 'platform': platform_name(platform), 'items': items}


def _sudo_ok() -> bool:
    if os.name != 'posix':
        return False
    if os.geteuid() == 0:
        return True
    try:
        return shutil.which('sudo') is not None and _run(['sudo', '-n', 'true'], timeout=10).returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def _find_uv(python: str) -> str | None:
    if os.environ.get('PYLON_INSTALLER', '').lower() == 'pip':
        return None
    exe = 'uv.exe' if os.name == 'nt' else 'uv'
    for cand in (os.environ.get('PYLON_UV'), str(Path(python).parent / exe), shutil.which('uv')):
        if cand and os.path.isfile(cand) and os.access(cand, os.X_OK):
            return cand
    return None


def _pip_cmd(python: str) -> tuple[str, list[str]]:
    """(label, argv prefix) of the package installer for this interpreter: uv pip when available, else pip."""
    uv = _find_uv(python)
    if uv:
        return 'uv pip', [uv, 'pip', 'install', '--python', python, '--upgrade']
    return 'pip', [python, '-m', 'pip', 'install', '--disable-pip-version-check', '--upgrade']


def _installer_env(env: dict | None) -> dict:
    e = dict(env or os.environ)
    cache = e.get('PYLON_PIP_CACHE_DIR')
    if cache:
        e.setdefault('PIP_CACHE_DIR', cache)
        e.setdefault('UV_CACHE_DIR', os.path.join(cache, 'uv'))
        e.setdefault('UV_LINK_MODE', 'copy')
    if e.get('PIP_INDEX_URL'):
        e.setdefault('UV_INDEX_URL', e['PIP_INDEX_URL'])
    return e


def install(entries, python: str | None = None, include_optional: bool = False, tmpdir: str | None = None) -> dict:
    """Install what check() reports missing. Returns {ok, steps:[{step, rc, tail}], report}.
    tmpdir: an on-disk temporary directory for the installers (a small VM's tmpfs /tmp fills up with a browser)."""
    python = python or sys.executable
    env = None
    if tmpdir:
        Path(tmpdir).mkdir(parents=True, exist_ok=True)
        env = dict(os.environ, TMPDIR=str(tmpdir), TEMP=str(tmpdir), TMP=str(tmpdir))
    env = _installer_env(env)
    entries = validate(entries)
    before = check(entries, python)
    todo = [(e, i) for e, i in zip(entries, before['items'])
            if i['state'] in ('missing', 'outdated') and (include_optional or not i['optional'])]
    steps = []

    def run(label, cmd, timeout=1800):
        try:
            done = _run(cmd, timeout=timeout, env=env)
            steps.append({'step': label, 'rc': done.returncode, 'tail': (done.stderr or done.stdout)[-1500:]})
            return done.returncode == 0
        except (OSError, subprocess.SubprocessError) as exc:
            steps.append({'step': label, 'rc': -1, 'tail': str(exc)[:500]})
            return False

    specs = [e['pip'] for e, _ in todo if kind(e) == 'pip']
    if specs:
        # PREREQ-04: same path as the server (fwk/deps.install_specs): ONE uv call when uv is there (parallel resolve +
        # download), else pip; only when that fails, one call per package so one impossible package does not block
        # the others. PYLON_PIP_CACHE_DIR = a shared wheel cache for pip and uv.
        base = _pip_cmd(python)
        if not run(base[0] + ' install ' + ' '.join(specs), base[1] + specs) and len(specs) > 1:
            for spec in specs:
                run(base[0] + ' install ' + spec, base[1] + [spec])
    for e, i in todo:
        k = kind(e)
        if k == 'playwright_browser':
            run('playwright install ' + ' '.join(_browser_args(e)), [python, '-m', 'playwright', 'install', *_browser_args(e)])
            if e.get('system_deps') and platform_name() == 'linux':
                if _sudo_ok():
                    run('playwright install-deps ' + e[k], ['sudo', '-n', python, '-m', 'playwright', 'install-deps', e[k]])
                else:
                    steps.append({'step': 'playwright install-deps ' + e[k], 'rc': -1,
                                  'tail': 'Needs root: run  sudo %s -m playwright install-deps %s' % (python, e[k])})
        elif k == 'binary':
            how = i.get('install') or ''
            tool, _, package = how.partition(':')
            if tool == 'apt' and _sudo_ok():
                run('apt-get install ' + package, ['sudo', '-n', 'apt-get', 'install', '-y', package], timeout=900)
            elif tool == 'winget' and shutil.which('winget'):
                run('winget install ' + package, ['winget', 'install', '--id', package, '-e', '--silent',
                                                  '--accept-package-agreements', '--accept-source-agreements'], timeout=900)
            else:
                steps.append({'step': 'install ' + i['name'], 'rc': -1,
                              'tail': 'Install it manually%s.' % (' (' + how + ')' if how else '')})
    after = check(entries, python)
    return {'ok': after['ready'], 'steps': steps, 'report': after}
