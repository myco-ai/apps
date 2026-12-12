# App icons

The host uses the SVG's **alpha channel as a CSS mask**, then paints the
shape in its own foreground color. The host also supplies the rounded tile.
An opaque background rectangle makes the whole mask opaque: people see a
solid block instead of the drawing. A white drawing on a dark SVG tile has
the same problem, even when the SVG looks correct by itself.

## Source format

Keep an original, self-contained line drawing in `public/icon.svg`, referenced
by `public/myco.json` as `"icon": "icon.svg"`. Follow these defaults:

- `viewBox="0 0 24 24"`, `fill="none"`, `stroke="currentColor"`.
- Stroke width `1.75`, rounded line caps and joins.
- A transparent background. Do not draw a background plate or bake in a tile.
- No hard-coded fill or stroke colors, gradients, inline styles or external assets.
- Small glyph details may use `fill="currentColor"`; they must leave the
  drawing recognizable as a mask. Large filled rectangles are background plates.

Copy this starter and replace its geometry with your own drawing:

```svg
<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"
     viewBox="0 0 24 24" fill="none" stroke="currentColor"
     stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
  <rect x="4" y="4" width="16" height="16" rx="3"/>
  <path d="M8 12h8M12 8v8"/>
</svg>
```

There is no app generator in this repository; the starter above is the
copyable icon template. Keep it transparent when using it in a new app.

## Checks and existing apps

`make check` runs `scripts/check-icons.py`. It follows each manifest's `icon`
path and checks the root format, paint values and common background-plate
mistakes. `make icons` runs just this check. Python 3 is required, as for packing.

Existing icons with older sizes or styling are frozen by exact SHA256 in
`scripts/icon-legacy.json`. This preserves their current behavior while the
new policy is introduced. A new app cannot inherit another app's exception,
and changing an exempt SVG requires making it compliant and removing its
exception. Do not add or refresh hashes to bypass a failure. Existing exceptions
are compatibility records, not examples to copy.

Static checks cover common mistakes; they do not prove that a glyph is legible.
Before publishing an icon change:

1. Render the real host `AppIcon`/mask CSS in light and dark at its 20 px and
   16 px glyph sizes. Inspect the 512 px launcher PNG produced by `iconPNG`
   when relevant. Test helpers must use the checkout pinned in `host.lock.json`.
2. Build and pack, and confirm the manifest's path resolves to the exact SVG.
3. Increase only the affected app's patch version. After CI publishes,
   refresh the real catalog and compare its returned SVG and version with source.

Useful existing browser coverage is in
`templates/subscriptions-icons.ui-test.mjs` and
`templates/flashcards-icons.ui-test.mjs`; extend coverage within the app being
changed instead of adding app-specific logic to the host or SDK.
