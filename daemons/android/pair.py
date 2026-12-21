"""Show a one-time owner QR locally, then connect the named Android host on the VM."""
import argparse
import json
from pathlib import Path
import re
import sys
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[3]/"pylon-server"/"install"))
import work_cli

APPS = ["providers/pylon", "android/device", "android/files", "android/packages",
        "file/vfs", "personal/library/music"]


def api(app_id, operation, **args):
    req = urllib.request.Request(work_cli._gateway_url()+"/v1/apps/"+app_id+"/"+operation,
        json.dumps(args).encode(), {"Content-Type": "application/json",
        "Authorization": "Bearer "+work_cli._api_token()})
    with urllib.request.urlopen(req, timeout=45) as response:
        result = json.load(response)
    if not result.get("ok"):
        raise SystemExit(result.get("error") or "Gateway operation failed")
    return result


def host(op, **args):
    return api("providers/pylon", "call", host="vm", app="providers/pylon",
               op=op, args=args, confirm=True)


def show(name):
    import tkinter as tk
    root = tk.Tk()
    root.title("Pair with Pylon")
    root.configure(bg="white")
    result = api("platform/deploy", "enroll_code", target="vm", confirm=True)
    if result.get("owner") != "owner" or not result.get("code"):
        raise SystemExit("Expected a VM owner code")
    def label(text):
        tk.Label(root, text=text, bg="white", font=("Segoe UI", 14)).pack(padx=24,pady=8)
    label("Enter device name  " + name)
    try:
        import qrcode
        qr = qrcode.QRCode(border=4)
        qr.add_data(result["code"])
        qr.make()
        grid = qr.get_matrix()
        side = len(grid)*9
        canvas = tk.Canvas(root, width=side, height=side, bg="white", highlightthickness=0)
        canvas.pack()
        for y,row in enumerate(grid):
            for x,dark in enumerate(row):
                if dark:
                    canvas.create_rectangle(x*9,y*9,x*9+9,y*9+9,fill="black",outline="")
    except ImportError:
        pass
    label(result["code"])
    label("Keep this owner code private. Close after pairing.")
    root.after(int(result["expires_in"])*1000,root.destroy)
    root.mainloop()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("name")
    parser.add_argument("--connect-only",action="store_true")
    parser.add_argument("--apps", nargs="+",choices=APPS,default=APPS)
    options = parser.parse_args()
    name = options.name
    if not re.fullmatch("[a-z0-9]+(-[a-z0-9]+)*",name) or len(name)>24:
        parser.error("Use up to 24 lowercase letters, digits and internal hyphens.")
    spec = dict(name=name,transport="agent",address="managed-android-owner-"+name,
                apps=sorted(set(options.apps+["providers/pylon"])))
    if host("host_add",**spec).get("replaces"):
        raise SystemExit("Host name already in use")
    if not options.connect_only:
        show(name)
        if input("After the phone connects, enter its device name to register it: ").strip()!=name:
            return
    if host("host_add",**spec).get("replaces"):
        raise SystemExit("Host name already in use")
    host("host_add",confirm=True,**spec)
    status = host("host_test",name=name)
    if not status.get("reachable") or status.get('offline') or status.get('stale'):
        raise SystemExit("Host saved but offline. Check the phone connection.")
    print("Connected",name,status.get("build",""))


if __name__ == "__main__":
    main()
