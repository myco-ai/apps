// Policy fixtures exercise the checker without editing real app sources.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
execFileSync("python3", ["-c", String.raw`
import hashlib, json, re, runpy, tempfile
from pathlib import Path
policy = runpy.run_path('scripts/check-icons.py')
validate, check = policy['validate_svg'], policy['check_catalog']
doc = Path('docs/app-icons.md').read_text()
valid = re.search(r'\x60\x60\x60svg\n(.*?)\n\x60\x60\x60', doc, re.S).group(1)
assert not validate(valid), 'the actual copyable documentation starter must pass'
assert not validate(valid.replace('</svg>', '<circle cx="12" cy="12" r="1" fill="currentColor"/></svg>'))
assert not validate(valid.replace('<rect ', '<rect fill="none" ')), 'outlined panels are not opaque backgrounds'
background = '<rect width="24" height="24" fill="currentColor"/>'
old = valid.replace('</svg>', background + '</svg>')
assert any('background rectangle' in error for error in validate(old))
assert validate(valid.replace('</svg>', '<g fill="currentColor"><rect width="100%" height="100%"/></g></svg>')), 'inherited paint and percentage backgrounds'
assert validate(valid.replace('</svg>', '<circle cx="12" cy="12" r="1" fill="#fff"/></svg>'))
assert validate(valid.replace('stroke="currentColor"', 'stroke="#181818"'))
assert validate(valid.replace('fill="none"', 'fill="#fff"', 1))
assert validate(valid.replace('stroke-width="1.75"', 'stroke-width="3"', 1))
assert validate(valid.replace('0 0 24 24', '0 0 64 64'))
assert validate(valid.replace('</svg>', '<path style="fill:#fff" d="M0 0h24v24H0z"/></svg>'))
assert validate('<svg'), 'malformed XML is a failure'
with tempfile.TemporaryDirectory(prefix='icon-policy-') as tmp:
    source = Path(tmp)
    public = source / 'demo/public'; public.mkdir(parents=True)
    manifest = public / 'myco.json'
    manifest.write_text(json.dumps({'id':'myco/demo','icon':'brand.svg'}))
    icon = public / 'brand.svg'; icon.write_text(valid)
    assert check(source, {}) == ([], 1, 0), 'follow manifest.icon, not a hard-coded filename'
    icon.write_text(old)
    assert check(source, {})[0], 'new incompatible SVG fails'
    frozen = {'myco/demo': hashlib.sha256(icon.read_bytes()).hexdigest()}
    assert check(source, frozen) == ([], 1, 1), 'the exact legacy bytes remain compatible'
    icon.write_text(old.replace('width="24"', 'width="23"'))
    assert check(source, frozen)[0], 'an edited legacy SVG must pass the new rules'
    icon.write_text(old)
    manifest.write_text(json.dumps({'id':'myco/new-app','icon':'brand.svg'}))
    assert check(source, frozen)[0], 'a new app cannot reuse the frozen SVG exemption'
    manifest.write_text(json.dumps({'id':'myco/demo','icon':'brand.svg'}))
    icon.write_text(valid)
    assert check(source, frozen)[0], 'a repaired legacy SVG removes its obsolete exemption'
    assert check(source, {}) == ([], 1, 0)
    manifest.write_text(json.dumps({'id':'myco/demo','icon':'../outside.svg'}))
    (source / 'demo/outside.svg').write_text(valid)
    assert check(source, {})[0], 'icon must remain inside the app public directory'
    manifest.write_text(json.dumps({'id':'myco/demo','icon':'missing.svg'}))
    assert check(source, {})[0]
`], { cwd: root, stdio: "pipe" });
console.log("PASS actual icon starter, transparent outlines and glyph dots, opaque plates, inherited/fixed paints, manifest paths and immutable legacy exceptions");
