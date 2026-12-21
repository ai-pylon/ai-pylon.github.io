"""IMPROVE #30: after a STABLE session ends (the host restarts) the agent retries every 0.5 s for a minute,
so its caps are back right after the host answers; a reconnect storm still backs off exponentially."""
import ast
import os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
SRC = os.path.join(ROOT, "daemons", "windows", "agent.py")


def _load():
    # agent.py does a lot at import (config, tray, edge); take only the pure helper
    tree = ast.parse(open(SRC, encoding="utf-8").read())
    fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "_next_backoff")
    ns = {}
    exec(compile(ast.Module(body=[fn], type_ignores=[]), SRC, "exec"), ns)
    return ns["_next_backoff"]


def test_next_backoff():
    nb = _load()
    # connect failures right after a stable session: the fast lane
    assert nb(1, 0.1, 3.0, 1, 30, 15) == 0.5
    assert nb(16, 0.1, 59.0, 1, 30, 15) == 0.5
    # the window is over: exponential again
    assert nb(1, 0.1, 61.0, 1, 30, 15) == 2
    assert nb(16, 0.1, float("inf"), 1, 30, 15) == 30
    # a stable session just ended (accepted): the floor
    assert nb(8, 20.0, float("inf"), 1, 30, 15) == 1