"""pytest collection for the daemon tests (APPFORGE_MULTIUSER_NEXT #27).

Several daemon tests are main-style scripts: their checks run at import and end with ``sys.exit(...)``. Imported by
pytest, that SystemExit used to abort the whole collection (INTERNALERROR), so ``pytest windows/tests`` ran nothing.
Here a module that exits at import becomes ONE item carrying its exit status (0 = its checks passed), like the
pylon-server conftest does; every other module collects as usual."""
import os
import sys

import pytest

# some daemon tests import `daemons.<module>` (the client repo root on the path, as the launchers run them)
_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)


class _ScriptExit(pytest.Item):
    def __init__(self, *, code, output='', **kw):
        super().__init__(**kw)
        self.code = code
        self.output = output

    def runtest(self):
        if self.code not in (0, None):
            tail = '\n'.join(self.output.splitlines()[-40:])
            raise AssertionError('script exited with status %r at import; its last output:\n%s' % (self.code, tail))

    def reportinfo(self):
        return self.path, 0, 'script exit status'


class _Tee:
    def __init__(self, inner, sink):
        self.inner, self.sink = inner, sink

    def write(self, s):
        self.sink.append(s)
        return self.inner.write(s)

    def __getattr__(self, name):
        return getattr(self.inner, name)


class _ScriptAwareModule(pytest.Module):
    def collect(self):
        import sys
        printed = []
        out = sys.stdout
        sys.stdout = _Tee(out, printed)
        try:
            items = list(super().collect())
        except SystemExit as exc:              # the module ran its checks as a script during import
            items = [_ScriptExit.from_parent(self, name='script', code=exc.code, output=''.join(printed))]
        except pytest.Collector.CollectError as exc:
            # a Linux daemon module on Windows (APPFORGE_MULTIUSER_NEXT2 #25): it needs fcntl / a Linux-only package
            why = next((m for m in _PLATFORM_ONLY if m in str(exc)), None)
            if os.name == 'nt' and why:
                pytest.skip('needs %s (Linux only): runs on the Linux host' % why, allow_module_level=True)
            raise
        finally:
            sys.stdout = out
        yield from items


_PLATFORM_ONLY = ("No module named 'fcntl'", "No module named 'aiohttp'")


def pytest_ignore_collect(collection_path, config):
    """On Windows a WHOLE-TREE run leaves linux/tests out: its modules import linux/caps as ``caps`` first and the
    windows tests then get the wrong package (#25 of NEXT2). ``pytest linux/tests`` still runs them (skipping what
    needs Linux)."""
    if os.name != 'nt':
        return None
    p = os.path.normcase(str(collection_path))
    linux_tests = os.path.normcase(os.path.join(_ROOT, 'daemons', 'linux', 'tests'))
    if not p.startswith(linux_tests):
        return None
    asked = [os.path.normcase(os.path.abspath(a.split('::')[0])) for a in config.args]
    return None if any(a.startswith(linux_tests) for a in asked) else True


def pytest_report_header(config):
    if os.name == 'nt':
        return 'daemons: linux/tests is left out of a whole-tree run on Windows (run `pytest linux/tests` for it)'


def pytest_pycollect_makemodule(module_path, parent):
    return _ScriptAwareModule.from_parent(parent, path=module_path)
