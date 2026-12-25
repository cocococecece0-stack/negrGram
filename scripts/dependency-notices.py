#!/usr/bin/env python3
"""Collect local locked dependency license texts for the distribution bundle.

Run after npm ci and cargo fetch --locked. No network requests are made by
this script. A missing local dependency is named rather than misrepresented.
"""
from pathlib import Path
import argparse
import json
import os
import tomllib

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--output", type=Path, default=ROOT / "src-tauri" / "THIRD_PARTY_NOTICES.txt")
OUT = parser.parse_args().output
lines = [
    "negrGram — third-party dependency notices",
    "This file is generated from installed dependencies and lockfiles.",
    "The license declared by each upstream component applies to that component.",
    "Missing local sources are identified explicitly; consult the upstream package.",
    "This inventory does not grant a license to redistribute negrGram itself.",
    "",
]
def section(name, version, declared, location, candidates=()):
    lines.extend([f"===== {name} {version} =====", f"Declared license: {declared or 'not declared'}"])
    if not location or not location.is_dir():
        lines.extend(["Local package source not installed for this target.", ""])
        return
    found = set()
    for path in list(location.iterdir()) + list(candidates):
        if not path.is_file() or path.is_symlink():
            continue
        if not (path.name.lower().startswith(("license", "licence", "copying", "notice", "copyright")) or path in candidates):
            continue
        try:
            resolved = path.resolve()
            if not resolved.is_relative_to(location.resolve()) or resolved in found:
                continue
            if path.stat().st_size > 512 * 1024:
                lines.append(f"{path.name}: too large to embed; see upstream.")
                continue
            content = path.read_text(encoding="utf-8", errors="replace").strip()
        except OSError:
            continue
        found.add(resolved)
        lines.extend([f"--- {path.name} ---", content, ""])
    if not found:
        lines.append("No standalone license text in installed package; consult upstream metadata.")
    lines.append("")

npm = json.loads((ROOT / "package-lock.json").read_text())["packages"]
for key, data in sorted(npm.items()):
    if not key.startswith("node_modules/") or data.get("dev") or data.get("link"):
        continue
    folder = ROOT / key
    try:
        meta = json.loads((folder / "package.json").read_text())
    except (OSError, ValueError):
        meta = {}
    section("npm:" + meta.get("name", key.split("node_modules/")[-1]), data.get("version", ""), meta.get("license", data.get("license")), folder)
cargo = tomllib.loads((ROOT / "src-tauri" / "Cargo.lock").read_text())["package"]
registry = Path(os.environ.get("CARGO_HOME", str(Path.home()/".cargo"))) / "registry/src"
for pkg in sorted(cargo, key=lambda p:(p["name"],p["version"])):
    if not pkg.get("source", "").startswith("registry+"):
        continue
    locations = list(registry.glob(f"*/{pkg['name']}-{pkg['version']}"))
    folder = locations[0] if locations else None
    try:
        meta = tomllib.loads((folder/"Cargo.toml").read_text()).get("package", {})
    except (OSError, ValueError, TypeError):
        meta = {}
    declared = meta.get("license")
    explicit = [folder / meta["license-file"]] if folder and meta.get("license-file") else []
    section("crate:" + pkg["name"], pkg["version"], declared, folder, explicit)

OUT.write_text("\n".join(lines), encoding="utf-8")
print(f"Dependency notices written ({OUT.stat().st_size:,} bytes).")
