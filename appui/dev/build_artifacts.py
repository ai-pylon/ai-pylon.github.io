"""Build/check AppUI's declared portable distributions and mirrors.

Run from any directory: python framework/appui/dev/build_artifacts.py [--check]
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys
import re

WORKSPACE = Path(__file__).resolve().parents[3]
SOURCE = (WORKSPACE/'pylon-server/fwk').is_dir()
ROOT = WORKSPACE/'pylon-server' if SOURCE else WORKSPACE
APPUI = Path(__file__).resolve().parents[1]
OUTPUT_ROOT = APPUI.parent if SOURCE else ROOT
sys.path.insert(0, str(ROOT))
from framework.page_assets import build


def mirror_path(raw):
    parts=Path(raw).parts
    if SOURCE and len(parts)>=5 and parts[0]=='apps' and parts[3]=='page':
        return OUTPUT_ROOT/'pages'/parts[1]/parts[2]/Path(*parts[4:])
    return OUTPUT_ROOT/raw


def mirror_enabled(raw):
    parts=Path(raw).parts
    if len(parts)>=5 and parts[0]=='apps' and parts[3]=='page':
        owner=OUTPUT_ROOT/'pages'/parts[1]/parts[2] if SOURCE else OUTPUT_ROOT.joinpath(*parts[:3])
        return owner.is_dir()
    return True


STAMPED_TOP = ("sw.js", "app.htm", "artifacts.json")
STAMPED_DIRS = ("src", "ui", "assets", "lib", "vendor")


def _stamped(rel):
    parts = rel.split("/")
    return rel in STAMPED_TOP or (len(parts) > 1 and parts[0] in STAMPED_DIRS and rel.endswith((".js", ".css")))


def committed_sources(appui):
    """{appui-relative path: bytes} of the COMMITTED (git HEAD) loader inputs, plus loader.js itself
    (APPFORGE_MULTIUSER_NEXT #25: a stamp over the working tree took in other sessions' uncommitted edits, so the
    committed loader never matched a clean checkout)."""
    import subprocess
    repo = Path(subprocess.run(["git", "-C", str(appui), "rev-parse", "--show-toplevel"], capture_output=True, text=True,
                               check=True).stdout.strip())
    prefix = appui.resolve().relative_to(repo.resolve()).as_posix() + "/"
    names = subprocess.run(["git", "-C", str(repo), "ls-tree", "-r", "--name-only", "HEAD", "--", prefix],
                           capture_output=True, text=True, check=True).stdout.splitlines()
    want = [n for n in names if _stamped(n[len(prefix):]) or n == prefix + "loader.js"]
    batch = subprocess.run(["git", "-C", str(repo), "cat-file", "--batch"], input="".join("HEAD:%s\n" % n for n in want).encode(),
                           capture_output=True, check=True).stdout
    out, pos = {}, 0
    for n in want:
        head_end = batch.index(b"\n", pos)
        size = int(batch[pos:head_end].split()[2])
        out[n[len(prefix):]] = batch[head_end + 1:head_end + 1 + size]
        pos = head_end + 1 + size + 1
    return out


def versioned_loader(appui, sources=None):
    """Stamp portable deployments too; hosted loader versions are derived live. ``sources`` ({rel: bytes}, loader.js
    included) stamps from those instead of the working tree (``--committed``)."""
    if sources is None:
        loader = (appui / "loader.js").read_text(encoding="utf-8")
        files = [appui / name for name in STAMPED_TOP]
        for folder in STAMPED_DIRS:
            files += [file for file in (appui / folder).rglob("*") if file.suffix in (".js", ".css")]
        items = sorted((str(f.relative_to(appui)).replace("\\", "/"), f.read_bytes()) for f in files)
    else:
        loader = sources["loader.js"].decode("utf-8")
        items = sorted((k, v) for k, v in sources.items() if k != "loader.js")
    pattern = r"(var _fwVersion = ')[^']*(';)"
    normalized, count = re.subn(pattern, r"\1CONTENT_VERSION\2", loader)
    if count != 1:
        raise ValueError("Expected one loader asset-version declaration")
    digest = hashlib.sha256(normalized.replace("\r\n", "\n").encode() if sources is not None else normalized.encode())
    for rel, raw in items:
        body = raw.replace(b"\r\n", b"\n")
        digest.update(rel.encode() + b"\0")
        digest.update(str(len(body)).encode() + b"\0" + body)
    return re.sub(pattern, lambda match: match[1] + digest.hexdigest()[:16] + match[2], loader).encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="report drift without writing artifacts")
    parser.add_argument("--committed", action="store_true",
                        help="loader stamp from the committed sources (git HEAD), never the working tree: print the stamped "
                             "loader to stdout with --print, or check that the COMMITTED loader.js carries it")
    parser.add_argument("--print", action="store_true", help="with --committed: write the stamped loader to stdout")
    args = parser.parse_args()
    if args.committed:
        src = committed_sources(APPUI)
        stamped = versioned_loader(APPUI, src)
        if args.print:
            sys.stdout.buffer.write(stamped)
            return 0
        if src["loader.js"].replace(b"\r\n", b"\n") != stamped.replace(b"\r\n", b"\n"):
            print("Committed loader asset version is stale (run --committed --print and commit loader.js)", file=sys.stderr)
            return 1
        print("Committed loader asset version is current")
        return 0
    appui = APPUI
    manifest = appui / "artifacts.json"
    spec = json.loads(manifest.read_text(encoding="utf-8"))
    failures = []
    for output in spec["page_assets"]:
        result = build(appui, output, minify=False, manifest_path=manifest, fallback=False)
        if result is None:
            raise ValueError(f"Missing declaration: {output}")
        body, _ = result
        destinations = [appui / output]
        destinations += [mirror_path(mirror) for mirror in spec.get("mirrors", {}).get(output, []) if mirror_enabled(mirror)]
        for destination in destinations:
            destination = destination.resolve()
            if not destination.is_relative_to(OUTPUT_ROOT):
                raise ValueError(f"Artifact destination outside repository: {destination}")
            if destination.is_file() and destination.read_bytes() == body:
                continue
            if args.check:
                failures.append(str(destination.relative_to(OUTPUT_ROOT)))
            else:
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(body)
                print(f"Built {destination.relative_to(OUTPUT_ROOT)}")
    if failures:
        print("Artifact drift:\n" + "\n".join(failures), file=sys.stderr)
        return 1
    loader_path = appui / "loader.js"
    stamped = versioned_loader(appui)
    if loader_path.read_bytes().replace(b"\r\n", b"\n") != stamped:
        if args.check:
            print("Loader asset version is stale", file=sys.stderr)
            return 1
        loader_path.write_bytes(stamped)
        print("Stamped loader asset version")
    print("AppUI artifacts are current")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
