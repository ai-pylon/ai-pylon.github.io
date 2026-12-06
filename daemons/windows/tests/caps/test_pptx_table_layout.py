"""Default table layout reads row heights without per-cell COM round trips."""
import ast
from pathlib import Path
from types import SimpleNamespace

path = Path(__file__).resolve().parents[4] / 'daemons/windows/caps/com_office_export.py'
tree = ast.parse(path.read_text(encoding='utf-8'))
fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == '_table_layout')
scope = {'_rect': lambda shape: [0, 0, 10, 10]}
exec(compile(ast.Module(body=[fn], type_ignores=[]), str(path), 'exec'), scope)
class Rows:
    Count = 3
    def __call__(self, n):
        return SimpleNamespace(Height=n * 10)
class Table:
    Rows = Rows()
    Columns = SimpleNamespace(Count=4)
    def __init__(self):
        self.calls = 0
    def Cell(self, r, c):
        self.calls += 1
        return SimpleNamespace(Shape=SimpleNamespace(TextFrame=SimpleNamespace(HasText=False)))
table = Table()
result = scope['_table_layout'](table)
assert result == {'rows': [10, 20, 30], 'cells': []} and table.calls == 0
result = scope['_table_layout'](table, cells=True)
assert len(result['cells']) == 12 and table.calls == 12
result = scope['_table_layout'](table, cap=2, cells=True)
assert len(result['cells']) == 2
print('PASS: table rows by default, explicit cells, bounded cell reads')
