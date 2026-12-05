"""capability: cap:com.office.export  (Windows, via Word/PowerPoint/Excel COM).

Exports an Office source document to a "truth" PDF using the REAL Office
renderer — Word for .doc/.docx/.rtf, PowerPoint for .ppt/.pptx, Excel for
.xls/.xlsx (#4) — so a converter's output can be pixel-diffed against what Office
itself produces (office_verify render_diff, MIGRATION #106). This is the ONLY
place win32com is imported for Office automation.

Methods (dispatched by the daemon):
  to_pdf(path, out_pdf=?) -> {ok, pdf, pages?}   export <path> to a PDF
  pptx_layout(path, slides=?) -> {ok, slides}     PowerPoint's own layout: shape boxes + laid-out text lines (points)
  docx_layout(path) -> {ok, pages, paragraphs, tables}   Word's own layout: each paragraph's page / position, tables
  warmup() -> {ok}                               pay the cold-COM attach once

Runs each call inside its own COM apartment (pythoncom.CoInitialize) because the
daemon handles invokes on worker threads. Office apps are opened WITHOUT a window
and closed in a finally so a failed export never leaves a headless Office hung.
"""
from __future__ import annotations

import os
import tempfile

# Word/PowerPoint/Excel export format constants (COM enums).
_WD_EXPORT_PDF = 17          # wdExportFormatPDF
_PP_SAVE_AS_PDF = 32         # ppSaveAsPDF
_XL_TYPE_PDF = 0             # xlTypePDF (ExportAsFixedFormat Type arg)
_WORD_EXTS = (".doc", ".docx", ".docm", ".rtf", ".dotx", ".dotm", ".odt")
_PPT_EXTS = (".ppt", ".pptx", ".pptm", ".pps", ".ppsx", ".potx", ".potm", ".odp")
_XLS_EXTS = (".xls", ".xlsx", ".xlsm", ".xlsb", ".ods", ".csv")


def _kind(path):
    ext = os.path.splitext(path)[1].lower()
    if ext in _WORD_EXTS:
        return "word"
    if ext in _PPT_EXTS:
        return "powerpoint"
    if ext in _XLS_EXTS:
        return "excel"
    return ""


def _export_word(path, out_pdf):
    import win32com.client
    word = None
    doc = None
    try:
        word = win32com.client.DispatchEx("Word.Application")
        word.Visible = False
        word.DisplayAlerts = 0
        doc = word.Documents.Open(path, ReadOnly=True, AddToRecentFiles=False)
        # ExportAsFixedFormat(OutputFileName, ExportFormat=wdExportFormatPDF)
        doc.ExportAsFixedFormat(out_pdf, _WD_EXPORT_PDF)
        return True
    finally:
        try:
            if doc is not None:
                doc.Close(False)
        except Exception:
            pass
        try:
            if word is not None:
                word.Quit()
        except Exception:
            pass


def _export_powerpoint(path, out_pdf, slides=None):
    from .office_ppt_sessions import POOL
    def export(app, pres):
        if not slides:
            pres.SaveAs(out_pdf, _PP_SAVE_AS_PDF)
            return
        import shutil
        folder = tempfile.mkdtemp(prefix='pylon_ppt_subset_')
        subset = None
        try:
            snapshot = os.path.join(folder, 'subset.pptx')
            pres.SaveCopyAs(snapshot, 24)
            subset = app.Presentations.Open(snapshot, ReadOnly=True, WithWindow=False)
            selected = {int(s) for s in slides}
            for si in range(int(subset.Slides.Count), 0, -1):
                if si not in selected:
                    subset.Slides(si).Delete()
                else:
                    subset.Slides(si).SlideShowTransition.Hidden = 0
            subset.SaveAs(out_pdf, _PP_SAVE_AS_PDF)
        finally:
            if subset is not None:
                subset.Close()
            shutil.rmtree(folder, ignore_errors=True)
    POOL.run(path, export)
    return True


def _export_excel(path, out_pdf):
    import win32com.client
    xl = None
    wb = None
    try:
        xl = win32com.client.DispatchEx("Excel.Application")
        xl.Visible = False
        xl.DisplayAlerts = False
        wb = xl.Workbooks.Open(path, ReadOnly=True, UpdateLinks=0)
        # Workbook.ExportAsFixedFormat(Type=xlTypePDF, Filename=...)
        wb.ExportAsFixedFormat(_XL_TYPE_PDF, out_pdf)
        return True
    finally:
        try:
            if wb is not None:
                wb.Close(False)
        except Exception:
            pass
        try:
            if xl is not None:
                xl.Quit()
        except Exception:
            pass


def to_pdf(args, ctx):
    """Export an Office doc to a truth PDF via Word/PowerPoint COM.
    args: {path, out_pdf?}. Returns {ok, pdf, kind} or {ok:False, error}."""
    path = (args.get("path") or "").strip()
    if not path:
        return {"ok": False, "error": "path required", "error_category": "application"}
    if not os.path.isfile(path):
        return {"ok": False, "error": "file not found: %s" % path,
                "error_category": "application"}
    kind = _kind(path)
    if not kind:
        return {"ok": False, "error": "unsupported office type: %s" % os.path.splitext(path)[1],
                "error_category": "application"}
    out_pdf = (args.get("out_pdf") or "").strip()
    if not out_pdf:
        fd, out_pdf = tempfile.mkstemp(suffix=".pdf", prefix="office_truth_")
        os.close(fd)
    out_pdf = os.path.abspath(out_pdf)
    os.makedirs(os.path.dirname(out_pdf) or ".", exist_ok=True)

    import pythoncom
    pythoncom.CoInitialize()
    try:
        if kind == "word":
            _export_word(os.path.abspath(path), out_pdf)
        elif kind == "excel":
            _export_excel(os.path.abspath(path), out_pdf)
        else:
            _export_powerpoint(os.path.abspath(path), out_pdf, args.get("slides"))
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": "COM export failed: %s" % exc,
                "error_category": "application", "kind": kind}
    finally:
        try:
            pythoncom.CoUninitialize()
        except Exception:
            pass
    if not os.path.isfile(out_pdf) or os.path.getsize(out_pdf) == 0:
        return {"ok": False, "error": "export produced no PDF", "error_category": "application"}
    return {"ok": True, "pdf": out_pdf, "kind": kind, "bytes": os.path.getsize(out_pdf)}


def warmup(args, ctx):
    """Pay the cold Office-COM attach once so the first real export isn't slow.

    args: {app?: 'word'|'powerpoint'|'both'}  (default 'both'). A .pptx export
    needs PowerPoint warmed, a .docx needs Word — so a kind-aware caller should
    warm the app it's about to use (office_verify passes the doc's kind).
    Best-effort; each app is swallowed on failure."""
    want = (args.get("app") or "both").strip().lower()
    apps = []
    if want in ("word", "both", "all"):
        apps.append(("word", "Word.Application"))
    if want in ("powerpoint", "ppt", "both", "all"):
        apps.append(("powerpoint", "PowerPoint.Application"))
    if want in ("excel", "xls", "all"):
        apps.append(("excel", "Excel.Application"))
    if not apps:
        apps = [("word", "Word.Application")]

    import pythoncom
    pythoncom.CoInitialize()
    warmed = []
    errors = {}
    try:
        import win32com.client
        for name, progid in apps:
            app = None
            # #23: never Quit() a PowerPoint the USER already had open (COM
            # singleton — DispatchEx attaches to it; Quit() would kill their
            # session). Detect a pre-existing instance and leave it alone.
            _was_running = False
            if name == "powerpoint":
                try:
                    win32com.client.GetActiveObject("PowerPoint.Application")
                    _was_running = True
                except Exception:  # noqa: BLE001
                    _was_running = False
            try:
                app = win32com.client.DispatchEx(progid)
                try:
                    app.Visible = False
                except Exception:  # noqa: BLE001 — PowerPoint may refuse Visible=False
                    pass
                warmed.append(name)
            except Exception as exc:  # noqa: BLE001
                errors[name] = str(exc)
            finally:
                if not _was_running:
                    try:
                        if app is not None:
                            app.Quit()
                    except Exception:  # noqa: BLE001
                        pass
    finally:
        try:
            pythoncom.CoUninitialize()
        except Exception:  # noqa: BLE001
            pass
    if warmed:
        return {"ok": True, "warmed": warmed, "errors": errors or None}
    return {"ok": False, "error": "office warmup failed: %s" % (errors or "unknown"),
            "error_category": "unavailable"}


def _rect(o):
    return [round(float(o.Left), 1), round(float(o.Top), 1), round(float(o.Width), 1), round(float(o.Height), 1)]


def _lines(text_range, cap=200):
    """[[left, top, width, height, text]] of the laid-out LINES of a (legacy) TextRange - PowerPoint's own layout."""
    out = []
    try:
        n = int(text_range.Lines().Count)
    except Exception:  # noqa: BLE001
        return out
    for i in range(1, min(n, cap) + 1):
        try:
            ln = text_range.Lines(i, 1)
            t = (ln.Text or "").strip()
            if not t:
                continue
            out.append([round(float(ln.BoundLeft), 1), round(float(ln.BoundTop), 1), round(float(ln.BoundWidth), 1),
                        round(float(ln.BoundHeight), 1), t[:80]])
        except Exception:  # noqa: BLE001
            continue
    return out


def _table_layout(tbl, cap=400, cells=False):
    """{rows: [laid-out row heights], cells: [[row, col, [left, top, width, height], text lines]]} of a PowerPoint table
    (1-based row / col, slide points). A table grows its rows with their text, so a too long cell shows as a taller row /
    table, not an overflow. (A cell's own line boxes are relative to its text anchor, not the slide - not returned.)"""
    out = {"rows": [], "cells": []}
    try:
        nr, nc = int(tbl.Rows.Count), int(tbl.Columns.Count)
    except Exception:  # noqa: BLE001
        return out
    for r in range(1, nr + 1):
        try:
            out["rows"].append(round(float(tbl.Rows(r).Height), 1))
        except Exception:  # noqa: BLE001
            out["rows"].append(None)
        for c in range(1, nc + 1) if cells else ():
            if len(out["cells"]) >= cap:
                return out
            try:
                csh = tbl.Cell(r, c).Shape
                n = int(csh.TextFrame.TextRange.Lines().Count) if csh.TextFrame.HasText else 0
                out["cells"].append([r, c, _rect(csh), n])
            except Exception:  # noqa: BLE001
                continue
    return out


def pptx_layout(args, ctx):
    """How PowerPoint LAYS OUT a deck: per slide (hidden flag) every shape's box and, for text, the box of each laid-out line
    (points, from PowerPoint's own text engine) - the truth an overflow / overlap check needs.
    args: {path, slides?: [1-based slide numbers], cells?: true (default false: row heights only)}. Returns {ok, width, height, slides: [{slide, hidden, shapes: [{id, name,
    type, rect, table?, autosize?, lines?}]}]}."""
    path = os.path.abspath((args.get("path") or "").strip())
    if not os.path.isfile(path) or _kind(path) != "powerpoint":
        return {"ok": False, "error": "a .pptx path is required: %s" % path, "error_category": "application"}
    try:
        from .office_ppt_sessions import POOL
        return POOL.run(path, lambda _app, pres: _read_pptx_layout(pres, args))
    except Exception as exc:
        return {"ok": False, "error": "PowerPoint layout read failed: %s" % exc, "error_category": "application"}


def _read_pptx_layout(pres, args):
    want = {int(x) for x in (args.get("slides") or []) if str(x).strip().isdigit()}
    try:
        out = {"ok": True, "width": float(pres.PageSetup.SlideWidth), "height": float(pres.PageSetup.SlideHeight), "slides": []}
        for si in range(1, int(pres.Slides.Count) + 1):
            if want and si not in want:
                continue
            sl = pres.Slides(si)
            rec = {"slide": si, "hidden": bool(sl.SlideShowTransition.Hidden), "shapes": []}
            for sh in sl.Shapes:
                s = {"id": int(sh.Id), "name": str(sh.Name), "type": int(sh.Type), "rect": _rect(sh)}
                try:
                    if sh.Connector or int(sh.Type) == 9:          # a connector / line: no area of its own
                        s["connector"] = True
                except Exception:  # noqa: BLE001
                    pass
                try:
                    s["filled"] = bool(sh.Fill.Visible)
                except Exception:  # noqa: BLE001
                    pass
                try:
                    s["outlined"] = bool(sh.Line.Visible)
                except Exception:  # noqa: BLE001
                    pass
                try:
                    if int(sh.Type) == 1:                          # an autoshape: which one (a brace / bracket / arc is open)
                        s["autoshape"] = int(sh.AutoShapeType)
                except Exception:  # noqa: BLE001
                    pass
                try:
                    if sh.HasTable:
                        s["table"] = True
                        s.update(_table_layout(sh.Table, cells=args.get("cells") in (True, "true", 1)))
                except Exception:  # noqa: BLE001
                    pass
                try:
                    if sh.HasTextFrame and sh.TextFrame2.HasText:
                        s["autosize"] = int(sh.TextFrame2.AutoSize)
                        s["wrap"] = int(sh.TextFrame2.WordWrap) != 0       # msoTrue -1 / msoFalse 0
                        s["lines"] = _lines(sh.TextFrame.TextRange)
                except Exception:  # noqa: BLE001
                    pass
                rec["shapes"].append(s)
            out["slides"].append(rec)
        return out
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": "PowerPoint layout read failed: %s" % exc, "error_category": "application"}


def docx_layout(args, ctx):
    """How Word LAYS OUT a document: page count + size / margins, each paragraph's page and position (points, from Word's
    own layout; Range.Information) and each table's right edge / exact-height rows whose text is clipped.
    args: {path, max_paragraphs?: 3000}. Returns {ok, pages, width, height, margins: {left, right, top, bottom},
    paragraphs: [[index, page, x, y, style, text]], tables: [{table, page, right, rows, clipped: [[row, col]]}]}."""
    path = os.path.abspath((args.get("path") or "").strip())
    if not os.path.isfile(path) or _kind(path) != "word":
        return {"ok": False, "error": "a .docx path is required: %s" % path, "error_category": "application"}
    cap = int(args.get("max_paragraphs") or 3000)
    import pythoncom
    pythoncom.CoInitialize()
    import win32com.client
    word = doc = None
    try:
        word = win32com.client.DispatchEx("Word.Application")
        word.Visible = False
        word.DisplayAlerts = 0
        doc = word.Documents.Open(path, ReadOnly=True, AddToRecentFiles=False)
        doc.Repaginate()
        ps = doc.PageSetup
        out = {"ok": True, "pages": int(doc.ComputeStatistics(2)),              # wdStatisticPages
               "width": float(ps.PageWidth), "height": float(ps.PageHeight),
               "margins": {"left": float(ps.LeftMargin), "right": float(ps.RightMargin), "top": float(ps.TopMargin),
                           "bottom": float(ps.BottomMargin)}, "paragraphs": [], "tables": []}
        n = int(doc.Paragraphs.Count)
        for i in range(1, min(n, cap) + 1):
            try:
                p = doc.Paragraphs(i)
                rng = p.Range
                text = (rng.Text or "").strip()
                if not text:
                    continue
                style = ""
                try:
                    style = str(p.Style.NameLocal)
                except Exception:  # noqa: BLE001
                    pass
                out["paragraphs"].append([i, int(rng.Information(3)), round(float(rng.Information(5)), 1),   # page, x, y
                                          round(float(rng.Information(6)), 1), style, text[:80]])
            except Exception:  # noqa: BLE001
                continue
        out["truncated"] = n > cap
        for ti in range(1, int(doc.Tables.Count) + 1):
            try:
                t = doc.Tables(ti)
                rec = {"table": ti, "page": int(t.Range.Information(3)), "right": None, "rows": int(t.Rows.Count), "clipped": []}
                right = 0.0
                for cell in t.Range.Cells:
                    try:
                        x = float(cell.Range.Information(5))
                        right = max(right, x + float(cell.Width))
                        row = t.Rows(cell.RowIndex)
                        if int(row.HeightRule) == 2:                      # wdRowHeightExactly: Word clips the rest
                            last = cell.Range.Characters.Last
                            top = float(cell.Range.Information(6))
                            if float(last.Information(6)) > top + float(row.Height):
                                rec["clipped"].append([int(cell.RowIndex), int(cell.ColumnIndex)])
                    except Exception:  # noqa: BLE001
                        continue
                rec["right"] = round(right, 1) if right else None
                out["tables"].append(rec)
            except Exception:  # noqa: BLE001
                continue
        return out
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "error": "Word layout read failed: %s" % exc, "error_category": "application"}
    finally:
        try:
            if doc is not None:
                doc.Close(False)
        except Exception:  # noqa: BLE001
            pass
        try:
            if word is not None:
                word.Quit()
        except Exception:  # noqa: BLE001
            pass
        try:
            pythoncom.CoUninitialize()
        except Exception:  # noqa: BLE001
            pass


METHODS = {"to_pdf": to_pdf, "warmup": warmup, "pptx_layout": pptx_layout, "docx_layout": docx_layout}
CAPABILITY = "cap:com.office.export"
VARIANT = None
ATTRS = {"windows": True}
