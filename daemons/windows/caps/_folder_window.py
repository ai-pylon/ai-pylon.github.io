"""Open one exact Explorer folder and verify its window is foreground."""
import os,time
from pathlib import Path

def _key(path):return os.path.normcase(os.path.normpath(os.path.abspath(path)))

def _find(shell,folder):
    for window in shell.Windows():
        try:
            if os.path.basename(str(window.FullName)).lower()!='explorer.exe':continue
            if _key(str(window.Document.Folder.Self.Path))==_key(folder):return int(window.HWND)
        except Exception:continue  # Shell enumeration includes transient/non-folder windows.
    return None

def _open(folder):
    # The shell API opens/reuses the actual folder, including Explorer tabs.
    import ctypes
    from ctypes import wintypes
    shell32=ctypes.windll.shell32;ole32=ctypes.windll.ole32;pidl=ctypes.c_void_p()
    shell32.SHParseDisplayName.argtypes=[wintypes.LPCWSTR,ctypes.c_void_p,ctypes.POINTER(ctypes.c_void_p),wintypes.DWORD,ctypes.c_void_p]
    shell32.SHParseDisplayName.restype=ctypes.c_long
    shell32.SHOpenFolderAndSelectItems.argtypes=[ctypes.c_void_p,wintypes.UINT,ctypes.c_void_p,wintypes.DWORD]
    shell32.SHOpenFolderAndSelectItems.restype=ctypes.c_long
    ole32.CoTaskMemFree.argtypes=[ctypes.c_void_p]
    try:
        result=shell32.SHParseDisplayName(folder,None,ctypes.byref(pidl),0,None)
        if result<0:raise OSError('Cannot resolve Explorer folder (HRESULT %s)'%hex(result & 0xffffffff))
        result=shell32.SHOpenFolderAndSelectItems(pidl,0,None,0)
        if result<0:raise OSError('Cannot open Explorer folder (HRESULT %s)'%hex(result & 0xffffffff))
    finally:
        if pidl.value:ole32.CoTaskMemFree(pidl)

def _show(shell,folder,focus,ctx,timeout=5):
    existing=_find(shell,folder)
    _open(folder)
    until=time.monotonic()+timeout
    while True:
        hwnd=_find(shell,folder)
        if hwnd:
            result=focus({'hwnd':hwnd},ctx)
            if result.get('ok') and result.get('foreground'):return {'ok':True,'opened':folder,'hwnd':hwnd,'foreground':True,'reused':bool(existing)}
        if time.monotonic()>=until:break
        time.sleep(.1)
    return {'ok':False,'opened':folder,'foreground':False,'error':'Explorer opened the folder but its window could not be brought to the foreground','error_category':'unavailable'}

def open_folder(args,ctx,focus):
    if args.get('confirm') is not True:return {'ok':False,'needs_confirm':True,'error':'Opening a folder requires confirm=true'}
    raw=args.get('path')
    if not isinstance(raw,str) or not raw.strip():return {'ok':False,'error':'Folder path required'}
    folder=Path(raw).expanduser().resolve()
    if not folder.is_dir():return {'ok':False,'error':'Folder not found','error_category':'not_found'}
    if os.name!='nt':return {'ok':False,'error':'Explorer is only available on Windows','error_category':'unavailable'}
    import pythoncom
    pythoncom.CoInitialize()
    try:
        import win32com.client
        return _show(win32com.client.Dispatch('Shell.Application'),str(folder),focus,ctx)
    finally:pythoncom.CoUninitialize()
