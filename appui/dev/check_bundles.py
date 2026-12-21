"""Validate the AppUI bundle graph and report raw, minified and gzip sizes."""
from __future__ import annotations

import gzip
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT/'pylon-server' if (ROOT/'pylon-server/fwk').is_dir() else ROOT))
from framework import bundler
from framework.page_assets import minify_javascript


def main():
    source = (Path(__file__).resolve().parents[1] / "loader.js").read_text(encoding="utf-8")
    defs = bundler._load_bundle_defs()
    match = re.search(r"var _bundleDeps = (\{[\s\S]*?\n\});", source)
    deps = json.loads(match[1])
    if not defs:
        raise ValueError("No bundle definitions parsed")
    bodies = {}
    for name, files in defs.items():
        if not files:
            raise ValueError(f"Empty bundle: {name}")
        bodies[name] = b"\n;\n".join(Path(bundler._appui_path(file)).read_bytes() for file in files)

    def closure(name, trail=()):
        if name in trail:
            raise ValueError(f"Dependency cycle: {trail + (name,)}")
        if name not in defs:
            raise ValueError(f"Unknown bundle dependency: {name}")
        result = {name}
        for dependency in deps.get(name, []):
            result |= closure(dependency, trail + (name,))
        return result

    for name in defs:
        closure(name)
    # A new page or workflow must remain opt-in. Walk transitive dependencies
    # so a change to a nested bundle cannot silently add a screen to every app.
    for base in ("foundationCore", "foundation", "shell"):
        for name in closure(base):
            for file in defs[name]:
                if base == "foundationCore" and file.startswith("/appui/ui/"):
                    raise ValueError(f"Core depends on UI file {file} through {name}")
                if file.startswith(("/appui/ui/workflows/", "/appui/ui/page-templates/")):
                    raise ValueError(f"{base} pulls in optional {file} through {name}")
    appui = Path(__file__).resolve().parents[1]
    for demo in (*appui.joinpath("src").rglob("*.demo.js"), *appui.joinpath("ui").rglob("*.demo.js")):
        if not demo.with_name(demo.name.removesuffix(".demo.js") + ".js").is_file():
            raise ValueError(f"Missing component next to {demo}")
    # A source file may sit in two bundles only when one bundle's dependency closure contains the
    # other (a compatibility alias: the loader skips a bundle whose files are all loaded). Otherwise
    # a page can load both and evaluate the file twice - a top-level `const AppUIX` then throws
    # "Identifier 'AppUIX' has already been declared" (ISS-175 / ISS-176).
    owners = {}
    for name, bundle_files in defs.items():
        for file in bundle_files:
            owners.setdefault(file, []).append(name)
    for file, names in owners.items():
        for i, a in enumerate(names):
            for b in names[i + 1:]:
                if a not in closure(b) and b not in closure(a):
                    raise ValueError(f"{file} is in co-loadable bundles {a} and {b} (not dependency-related)")
    foundation = closure("foundation")
    files = [file for name in foundation for file in defs[name]]
    if len(files) != len(set(files)):
        raise ValueError("Foundation includes duplicate source files")
    for name in ("foundationCore", "dialog", "menu", "statusbar", "foundation", "shell"):
        body = b"\n;\n".join(bodies[item] for item in sorted(closure(name)))
        compact = minify_javascript(body)
        print(f"{name:16} raw={len(body):7} minified={len(compact):7} gzip={len(gzip.compress(compact, mtime=0)):7}")
    print(f"Validated {len(defs)} bundles")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
