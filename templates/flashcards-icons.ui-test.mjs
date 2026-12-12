// Catalog icons are SVG alpha masks, not full-color illustrations. Exercise
// the locked host's actual AppIcon and CSS against the published app files.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createServer } from 'node:http';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { hostPath } from './test-paths.mjs';

const apps = ['flashcards', 'api-lab', 'schema-studio'];
const root = resolve(process.env.FLASHCARDS_ICONS_ROOT || 'dist/official');
const shots = resolve('templates/flashcards-icons-shots');
mkdirSync(shots, { recursive: true });
const host = readFileSync(hostPath('web/src/app/Templates.tsx'), 'utf8');
const component = host.match(/function AppIcon\([\s\S]*?\n}\n/)[0];
const css = readFileSync(hostPath('web/src/app/app.css'), 'utf8');
const iconCSS = [...css.matchAll(/^\.tp-(?:icon|svg)[^{]*\{[^}]*}/gm)].map(m => m[0]).join('\n');
assert(iconCSS.includes('mask: var(--icon)'));
assert(component.includes('encodeURIComponent(t.icon)'));

const templates = apps.map(name => {
  const dir = join(root, name);
  const manifest = JSON.parse(readFileSync(join(dir, 'myco.json'), 'utf8'));
  assert.equal(manifest.icon, 'icon.svg');
  const icon = readFileSync(join(dir, manifest.icon), 'utf8');
  assert.match(icon, /viewBox="0 0 24 24"/);
  assert.match(icon, /fill="none"/);
  assert.match(icon, /stroke="currentColor"/);
  assert(!/<(?:script|image|foreignObject|style)\b|href=|url\(/i.test(icon));
  // An opaque rectangle makes every detail within it disappear in a mask.
  assert(!/fill="(?!none")/.test(icon));
  assert.equal(icon, readFileSync(`templates/src/${name}/public/icon.svg`, 'utf8'));
  return { ...manifest, icon, en: JSON.parse(readFileSync(join(dir, 'locales.json'), 'utf8')).en.name };
});
assert.equal(new Set(templates.map(t => t.icon)).size, 3);

const bundle = await build({
  stdin: {
    contents: `import React from 'react'; import {createRoot} from 'react-dom/client';
      const iconOf = () => { throw Error('Unexpected fallback icon'); };
      ${component}
      const ts = ${JSON.stringify(templates)};
      const en = new URL(location.href).searchParams.get('lang') === 'en';
      createRoot(document.getElementById('root')).render(<main><h1>{en ? 'Applications' : '应用'}</h1>
        <section>{ts.map(t => <article key={t.id} data-app={t.id}>
          <span className="tp-icon"><AppIcon t={t}/></span>
          <strong>{en ? t.en : t.name}</strong>
          <span className="tp-icon is-small"><AppIcon t={t}/></span>
        </article>)}</section></main>);`,
    loader: 'tsx', resolveDir: resolve('templates'),
  },
  bundle: true, write: false, format: 'iife', logLevel: 'silent',
});
const server = createServer((req, res) => {
  if (req.url === '/app.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    res.end(bundle.outputFiles[0].contents);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<!doctype html><meta charset="utf-8"><style>
    :root { --fg:#171717;--fg-2:#333;--card:#fff;color:var(--fg);background:#fafafa; }
    :root[data-theme=dark] { --fg:#eee;--fg-2:#dedede;--card:#252525;background:#191919; }
    *{box-sizing:border-box}body{margin:0;font:14px system-ui}main{max-width:960px;margin:auto;padding:32px}
    h1{font-size:24px;margin:0 0 24px}section{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
    article{display:flex;align-items:center;gap:12px;padding:20px;background:var(--card);border-radius:12px}
    strong{flex:1;font-weight:500}.tp-icon.is-small{margin-left:auto}
    @media(max-width:600px){main{padding:24px}section{grid-template-columns:1fr}}
    ${iconCSS}</style><div id="root"></div><script>document.documentElement.dataset.theme=new URL(location.href).searchParams.get('theme')</script><script src="/app.js"></script>`);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch();
const errors = [];
try {
  console.log(`Browser ${browser.version()}; catalog icons use the locked host component and CSS`);
  for (const lang of ['zh', 'en']) for (const theme of ['light', 'dark']) for (const width of [1280, 390]) {
    const context = await browser.newContext({ viewport: { width, height: 620 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/?lang=${lang}&theme=${theme}`);
    await page.locator('.tp-svg').first().waitFor();
    for (const app of apps) {
      for (const small of [false, true]) {
        const el = page.locator(`[data-app="myco/${app}"] .tp-icon${small ? '.is-small' : ':not(.is-small)'} .tp-svg`);
        const box = await el.boundingBox();
        assert.equal(box.width, small ? 16 : 20);
        // Read rendered pixels, not just a non-empty CSS mask URL. A failed
        // load paints nothing; an opaque card paints a nearly solid block.
        const png = await el.screenshot();
        const ratio = await page.evaluate(async ({ png, dark }) => {
          const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0));
          const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
          const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
          const ctx = canvas.getContext('2d'); ctx.drawImage(bitmap, 0, 0); bitmap.close();
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let foreground = 0;
          for (let i = 0; i < pixels.length; i += 4) if (dark ? pixels[i] > 110 : pixels[i] < 170) foreground++;
          return foreground / (pixels.length / 4);
        }, { png: png.toString('base64'), dark: theme === 'dark' });
        assert(ratio > 0.08 && ratio < 0.5, `${app} ${theme} ${small ? 16 : 20}px mask density: ${ratio}`);
      }
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: join(shots, `${lang}-${theme}-${width}.png`), fullPage: true });
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS three catalog SVG masks at 16/20px, Chinese/English, light/dark and desktop/phone widths');
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
}
