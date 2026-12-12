#!/usr/bin/env python3
"""Check app-owned SVGs against the host catalog's alpha-mask contract."""
from pathlib import Path
import hashlib
import json
import math
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
ALLOWED_TAGS = {"svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "title", "desc"}


def validate_svg(text):
    errors = []
    try:
        root = ET.fromstring(text)
    except ET.ParseError as error:
        return [f"Invalid SVG: {error}"]
    required = {"viewBox": "0 0 24 24", "fill": "none", "stroke": "currentColor",
                "stroke-width": "1.75", "stroke-linecap": "round", "stroke-linejoin": "round"}
    for name, value in required.items():
        if root.get(name) != value:
            errors.append(f"Root {name} must be {value!r}")
    if root.tag != "{http://www.w3.org/2000/svg}svg":
        errors.append("Use an SVG root with the SVG namespace")

    def walk(node, inherited_fill="none"):
        tag = node.tag.rsplit("}", 1)[-1]
        if tag not in ALLOWED_TAGS:
            errors.append(f"Unsupported icon element: {tag}")
        for name in ["fill", "stroke"]:
            if name in node.attrib and node.get(name) not in ["none", "currentColor"]:
                errors.append(f"{tag} {name} must be none or currentColor; do not hard-code colors")
        if "style" in node.attrib:
            errors.append("Use SVG presentation attributes instead of inline styles")
        fill = node.get("fill", inherited_fill)
        if tag == "rect" and fill != "none":
            try:
                def length(name):
                    value = node.get(name, "0")
                    return float(value[:-1]) * 24 / 100 if value.endswith("%") else float(value)
                width, height = length("width"), length("height")
                if not math.isfinite(width * height) or width * height >= 24 * 24 / 2:
                    errors.append("Filled background rectangle hides the drawing in an alpha mask")
            except ValueError:
                errors.append("Use numeric viewBox units for rectangle dimensions")
        for child in node:
            walk(child, fill)
    walk(root)
    return errors


def check_catalog(source, legacy):
    errors, preserved, seen = [], 0, set()
    for manifest_path in sorted(source.glob("*/public/myco.json")):
        name = manifest_path.parent.parent.name
        manifest = json.loads(manifest_path.read_text())
        app_id = manifest.get("id")
        if not app_id or app_id in seen:
            errors.append(f"{name}: manifest.id must be present and unique")
            continue
        seen.add(app_id)
        public = manifest_path.parent.resolve()
        icon = (public / manifest.get("icon", "")).resolve()
        if not manifest.get("icon") or public not in icon.parents or not icon.is_file():
            errors.append(f"{name}: manifest.icon must name an SVG file inside public/")
            continue
        content = icon.read_bytes()
        violations = validate_svg(content)
        frozen = legacy.get(app_id)
        if frozen and not violations:
            errors.append(f"{name}: icon is compliant; remove its obsolete legacy exception")
        elif frozen and hashlib.sha256(content).hexdigest() == frozen:
            preserved += 1
        else:
            errors.extend(f"{name}: {message}" for message in violations)
    errors.extend(f"{name}: remove the exception for this missing app" for name in sorted(set(legacy) - seen))
    return errors, len(seen), preserved


def main():
    legacy = json.loads((ROOT / "scripts/icon-legacy.json").read_text())
    errors, count, preserved = check_catalog(ROOT / "templates/src", legacy)
    if not count:
        errors.append("No app manifests found")
    if errors:
        print("\n".join(errors), file=sys.stderr)
        print("See docs/app-icons.md. Fix new/edited SVGs; do not refresh legacy hashes.", file=sys.stderr)
        return 1
    print(f"PASS icon policy: {count} apps, {preserved} unchanged legacy SVGs")
    return 0


if __name__ == "__main__":
    sys.exit(main())
