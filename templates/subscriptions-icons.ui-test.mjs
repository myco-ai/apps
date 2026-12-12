// Official app icons are alpha masks in the host, not standalone opaque tiles.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import ts from "typescript";
import { build } from "esbuild";
import { chromium } from "playwright";
import { hostPath } from "./test-paths.mjs";
const apps = ["subscriptions", "scene-3d", "metronome"], shots = resolve("templates/subscriptions-icons-shots");
mkdirSync(shots, { recursive: true });
const data = apps.map(slug => {
  const dir = resolve("dist/official", slug), source = resolve("templates/src", slug, "public");
  const manifest = JSON.parse(readFileSync(join(dir, "myco.json"), "utf8"));
  assert.equal(manifest.icon, "icon.svg");
  const icon = readFileSync(join(dir, manifest.icon), "utf8");
  assert.equal(icon, readFileSync(join(source, "icon.svg"), "utf8"), "the built catalog retains the app's original SVG");
  assert(/viewBox="0 0 24 24"/.test(icon)); assert(/stroke="currentColor"/.test(icon));
  assert(!/script|foreignObject|(?:href|url)\s*[=(]/i.test(icon), "icons are self-contained vector shapes");
  return { slug, icon, locales: JSON.parse(readFileSync(join(dir, "locales.json"), "utf8")) };
});
// Compile the locked host's actual AppIcon function, rather than a copy of its
// rendering logic. A missing icon must fail instead of silently using fallback.
const hostSource = readFileSync(hostPath("web/src/app/Templates.tsx"), "utf8");
const syntax = ts.createSourceFile("Templates.tsx", hostSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const fn = syntax.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === "AppIcon");
assert(fn, "locked host exposes its AppIcon rendering function");
const installSource=readFileSync(hostPath("web/src/app/install.ts"),"utf8"),installSyntax=ts.createSourceFile("install.ts",installSource,ts.ScriptTarget.Latest,true);
const launcher=installSyntax.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==="iconPNG");
const tiles=installSyntax.statements.find(n=>ts.isVariableStatement(n)&&n.declarationList.declarations.some(d=>d.name.getText(installSyntax)==="TILES"));
assert(launcher&&tiles,"locked host exposes its launcher icon renderer and palette");
const hostCSS = readFileSync(hostPath("web/src/app/app.css"), "utf8");
const start = hostCSS.indexOf(".tp-icon {"), end = hostCSS.indexOf(".tp-search {", start);
assert(start >= 0 && end > start); const iconCSS = hostCSS.slice(start, end);
assert(iconCSS.includes("mask: var(--icon)"));
const opaque = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#eee"/><path d="M6 12h12" stroke="#333" stroke-width="2"/></svg>';
const built = await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
type Template={icon?:string;kind?:string};const iconOf=()=>{throw Error('Missing catalog icon')};
${fn.getText(syntax)}
${tiles.getText(installSyntax)}
${launcher.getText(installSyntax).replace("export ","")}
(window as any).__iconPNG=iconPNG;
const data=${JSON.stringify(data).replaceAll("<", "\\u003c")},q=new URLSearchParams(location.search),lang=q.get('lang')||'zh',theme=q.get('theme')||'light';
document.documentElement.dataset.theme=theme;document.documentElement.lang=lang;
const opaque=${JSON.stringify(opaque)};
function App(){return <main><header><h1>{lang==='en'?'Official app icons':'官方应用图标'}</h1><p>{lang==='en'?'Transparent original vectors, shown through the host catalog mask.':'原创透明线稿，使用宿主目录的真实遮罩显示。'}</p></header><section className="cards">{data.map(a=><article key={a.slug}><div className="preview" dangerouslySetInnerHTML={{__html:a.icon}}/><h2>{a.locales[lang].name}</h2><p className="description">{a.locales[lang].description}</p><div className="sizes"><span className="tp-icon"><span id={a.slug+'-normal'}><AppIcon t={{icon:a.icon}}/></span></span><span className="tp-icon is-small"><span id={a.slug+'-small'}><AppIcon t={{icon:a.icon}}/></span></span><span className="sizes-label">20 px / 16 px</span></div></article>)}</section><div className="negative"><span className="tp-icon"><span id="opaque"><AppIcon t={{icon:opaque}}/></span></span></div></main>};createRoot(document.getElementById('root')).render(<App/>);`, resolveDir: resolve("templates"), loader: "tsx" }, bundle: true, write: false, format: "iife", minify: true });
const css = `*{box-sizing:border-box}html{--fg:#202124;--fg-2:#35373a;--card:#fff;color-scheme:light;background:#f6f6f6;color:var(--fg);font-family:system-ui,sans-serif}html[data-theme=dark]{--fg:#ebebeb;--fg-2:#dedede;--card:#242424;color-scheme:dark;background:#191919}body{margin:0}main{max-width:1080px;margin:auto;padding:40px 30px}h1{font-size:24px;margin:0 0 12px}header p,.description{opacity:.7;font-size:14px;line-height:1.6}header{margin-bottom:28px}.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}article{background:var(--card);border:1px solid color-mix(in srgb,var(--fg) 12%,transparent);border-radius:12px;padding:24px;min-width:0}h2{font-size:17px;margin:22px 0 8px}.preview{height:88px;display:flex;align-items:center}.preview svg{width:72px;height:72px}.description{min-height:145px;margin:0}.sizes{display:flex;align-items:center;gap:12px;padding-top:20px;border-top:1px solid color-mix(in srgb,var(--fg) 10%,transparent)}.sizes-label{font-size:12px;opacity:.6}.sizes .tp-icon>span{display:flex}.negative{position:fixed;right:12px;bottom:12px}${iconCSS}`;
const server = createServer((req,res) => { if(req.url?.startsWith('/app.js'))res.writeHead(200,{'Content-Type':'text/javascript'}).end(built.outputFiles[0].text);else res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<!doctype html><html><head><style>'+css+'</style></head><body><div id="root"></div><script src="/app.js"></script></body></html>'); });
await new Promise(r=>server.listen(0,"127.0.0.1",r)); const base='http://127.0.0.1:'+server.address().port;
const browser = await chromium.launch(); const errors=[];
async function pixels(page,locator,theme){
  const png=await locator.screenshot();
  return page.evaluate(async({png,theme})=>{const image=new Image();image.src='data:image/png;base64,'+png;await image.decode();const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);const d=ctx.getImageData(0,0,c.width,c.height).data;let ink=0,holes=0,inside=0;for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const i=(y*c.width+x)*4,v=(d[i]+d[i+1]+d[i+2])/3,on=theme==='dark'?v>145:v<135;if(on)ink++;if(x>=c.width*.3&&x<c.width*.7&&y>=c.height*.3&&y<c.height*.7){inside++;if(!on)holes++}}return{ink:ink/(c.width*c.height),interiorEmpty:holes/inside}}, {png:png.toString('base64'),theme});
}
try {
 for(const lang of ['zh','en'])for(const theme of ['light','dark']){
  const context=await browser.newContext({viewport:{width:1080,height:650},deviceScaleFactor:2,colorScheme:theme==='dark'?'light':'dark'}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/?lang='+lang+'&theme='+theme);await page.locator('article').first().waitFor();
  for(const app of data)for(const size of ['normal','small']){
   const glyph=page.locator('#'+app.slug+'-'+size+' .tp-svg');await glyph.waitFor();
   const mask=await glyph.evaluate(e=>getComputedStyle(e).maskImage);assert(mask.includes('data:image/svg+xml'));
   const p=await pixels(page,glyph,theme);assert(p.ink>.08&&p.ink<.6,app.slug+' shows a line drawing, not an empty or opaque tile: '+JSON.stringify(p));assert(p.interiorEmpty>.3,app.slug+' retains holes in the host alpha mask');
  }
  for(const app of data){
   const launcher=await page.evaluate(async icon=>{const url=await window.__iconPNG('Demo',icon),im=new Image();im.src=url;await im.decode();const c=document.createElement('canvas');c.width=c.height=512;const ctx=c.getContext('2d');ctx.drawImage(im,0,0);const {data}=ctx.getImageData(128,128,256,256);let white=0;for(let i=0;i<data.length;i+=4)if(data[i]>245&&data[i+1]>245&&data[i+2]>245)white++;return{url,white:white/(256*256)}},app.icon);
   assert(launcher.white>.08&&launcher.white<.6,app.slug+' keeps its shape when the host recolors its launcher icon');
   if(lang==='zh'&&theme==='light')writeFileSync(join(shots,'launcher-'+app.slug+'.png'),Buffer.from(launcher.url.split(',')[1],'base64'));
  }
  const old=await pixels(page,page.locator('#opaque .tp-svg'),theme);assert(old.ink>.8&&old.interiorEmpty<.05,'the opaque-background negative control reproduces the old missing-shape behavior: '+JSON.stringify(old));
  await page.locator('.negative').evaluate(e=>e.remove());
  await page.screenshot({path:join(shots,'catalog-icons-'+lang+'-'+theme+'.png')});await context.close();
 }
 assert.deepEqual(errors,[]);console.log('PASS three packaged icons through the actual host AppIcon and mask CSS, normal/small sizes, opposite-OS light/dark, real 512px launcher rendering, bilingual previews and opaque-background regression control');
}finally{await browser.close();server.close()}
