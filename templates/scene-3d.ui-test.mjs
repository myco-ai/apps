import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, join, extname } from "node:path";
import { chromium } from "playwright";
import { hostPath } from "./test-paths.mjs";
const root = resolve("dist/official/scene-3d"), shots = resolve("templates/scene-3d-shots");
mkdirSync(shots, { recursive: true });
const samples = Object.fromEntries(["zh", "en"].map(lang => [lang, JSON.parse(readFileSync(lang === "en" ? "templates/src/scene-3d/testdata/sample.en.json" : join(root, "sample.json"), "utf8"))]));
const csp = readFileSync(hostPath("internal/console/pages.go"), "utf8").match(/const pageCSP = ([\s\S]*?)\n\n/)[1].match(/"[^"]*"/g).map(x => JSON.parse(x)).join("");
const fixture = (lang, theme, readonly, empty) => "<script>(" + function (data, language, theme, readonly) {
  const rows = {}, callbacks = [], clone = x => JSON.parse(JSON.stringify(x));
  for (const r of data.scenes) { const { id, ...value } = r; rows[id] = { collection: "scenes", id, version: 1, data: value }; }
  window.__rows = rows; window.__writes = []; window.__downloads = []; window.__failure = null;
  const emit = (id, op = "put") => callbacks.forEach(f => f({ collection: "scenes", record: id, op, data: rows[id]?.data, version: rows[id]?.version || 2 }));
  window.__agentPut = (id, data) => { rows[id] = { collection: "scenes", id, version: (rows[id]?.version || 0) + 1, data }; emit(id); };
  window.__agentDelete = id => { delete rows[id]; emit(id, "delete"); };
  document.documentElement.dataset.mycoTheme = theme; document.documentElement.style.colorScheme = theme; document.documentElement.lang = language;
  const preferences = { language, theme };
  window.myco = { features: ["preferences"], preferences, ready: Promise.resolve({ preferences, page: { id: "pg_demo", name: "Demo scenes", url: "https://workspace.example/pages/pg_demo" }, me: { name: "alex", can_edit: !readonly } }), on: () => () => {},
    data: { list: async () => ({ records: clone(Object.values(rows)), seq: 0 }), get: async (_, id) => clone(rows[id]), on: f => { callbacks.push(f); return () => {}; },
      put: async (collection, data, opts) => {
        if (readonly) throw Object.assign(Error("readonly"), { code: "permission_denied" });
        if (window.__failure) { const code = window.__failure; window.__failure = null; throw Object.assign(Error("failed"), { code }); }
        const before = rows[opts.id]; if (opts.ifVersion !== (before?.version || 0)) throw Object.assign(Error("conflict"), { code: "conflict", latest: clone(before) });
        const row = { collection, id: opts.id, version: (before?.version || 0) + 1, data: clone(data) }; rows[opts.id] = row; window.__writes.push(clone(row)); return clone(row);
      }, remove: async (_, id, opts) => { if (readonly || rows[id]?.version !== opts.ifVersion) throw Error("conflict"); delete rows[id]; window.__writes.push({ id, deleted: true }); return true; } },
    download: async (name, content) => { window.__downloads.push({ name, text: typeof content === "string" ? content : null, size: content.size || content.byteLength || content.length }); return { path: "Downloads/" + name }; },
  };
}.toString() + ")(" + JSON.stringify(empty ? { scenes: [] } : samples[lang]).replaceAll("<", "\\u003c") + "," + JSON.stringify(lang) + "," + JSON.stringify(theme) + "," + readonly + ");</script>";
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://local"), path = resolve(root, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
  if (url.pathname === "/favicon.ico") { res.writeHead(204).end(); return; }
  if (!path.startsWith(root + "/") || !existsSync(path)) { res.writeHead(404).end(); return; }
  let bytes = readFileSync(path);
  if (extname(path) === ".html") bytes = Buffer.from(bytes.toString().replace("<head>", "<head>" + fixture(url.searchParams.get("myco_lang") || "zh", url.searchParams.get("theme") || "light", url.searchParams.has("readonly"), url.searchParams.has("empty"))));
  res.writeHead(200, { "Content-Type": ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" })[extname(path)] || "application/octet-stream", "Content-Security-Policy": csp }); res.end(bytes);
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const errors = [], outside = [];
async function open({ width = 1280, lang = "zh", theme = "light", readonly = false, empty = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, colorScheme: theme === "dark" ? "light" : "dark" }), page = await ctx.newPage();
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => { if (!r.url().startsWith(base) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) outside.push(r.url()); });
  await page.goto(base + "/?myco_lang=" + lang + "&theme=" + theme + (readonly ? "&readonly=1" : "") + (empty ? "&empty=1" : ""));
  await page.locator(".sc-header").waitFor();
  await page.waitForFunction(() => Number(document.querySelector("canvas")?.dataset.frames) >= 30);
  return { page, ctx };
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
const shot = (page, name) => page.screenshot({ path: join(shots, name + ".png") });
try {
  {
    const { page, ctx } = await open();
    await page.locator('[data-object="body"] .sc-node-name').click();
    await page.getByLabel("对象名称", { exact: true }).fill("Edited room");
    await page.getByLabel("位置 X", { exact: true }).fill("-2.5"); await page.keyboard.press("Tab");
    await button(page, "应用更改").click();
    await page.waitForFunction(() => window.__rows["scene-garden"].data.objects.find(n => n.id === "body").position[0] === -2.5);
    await button(page, "撤销").click();
    await page.waitForFunction(() => window.__rows["scene-garden"].data.objects.find(n => n.id === "body").position[0] === 0);
    await button(page, "重做").click();
    await page.waitForFunction(() => window.__rows["scene-garden"].data.objects.find(n => n.id === "body").name === "Edited room");
    await button(page, "显示或隐藏：Edited room").click();
    await page.waitForFunction(() => !window.__rows["scene-garden"].data.objects.find(n => n.id === "body").visible);
    await button(page, "锁定或解锁：Edited room").click();
    assert.equal(await page.getByLabel("对象名称", { exact: true }).isDisabled(), true);
    await button(page, "锁定或解锁：Edited room").click();
    await page.getByLabel("对象名称", { exact: true }).fill("Unfinished local name");
    await page.evaluate(() => { const data = structuredClone(window.__rows["scene-garden"].data); data.note = "Agent changed the scene"; window.__agentPut("scene-garden", data); });
    await page.getByRole("status").filter({ hasText: "内容刚被修改，请载入最新版本" }).waitFor();
    assert.equal(await button(page, "应用更改").isDisabled(), true);
    await button(page, "载入最新内容").click();
    await page.getByLabel("对象名称", { exact: true }).fill("Keep this draft");
    await page.evaluate(() => { window.__failure = "unavailable"; });
    await button(page, "应用更改").click();
    await page.getByText("没有保存成功，请检查连接后重试", { exact: true }).waitFor();
    assert.equal(await page.getByLabel("对象名称", { exact: true }).inputValue(), "Keep this draft", "failed writes retain the property draft");
    await button(page, "应用更改").click();
    await page.waitForFunction(() => window.__rows["scene-garden"].data.objects.find(n => n.id === "body").name === "Keep this draft");
    await button(page, "导出场景 JSON").click();
    const exported = await page.evaluate(() => JSON.parse(window.__downloads.at(-1).text));
    assert.equal(exported.format, "myco-scene-3d");
    await button(page, "导出当前视图 PNG").click();
    assert((await page.evaluate(() => window.__downloads.at(-1).size)) > 1000, "PNG contains rendered pixels");
    assert((await page.evaluate(() => window.__rows["scene-garden"].version)) > 1);
    await ctx.close();
  }
  console.log("PASS scene editing, numeric transforms, locks, CAS conflicts, failed drafts, undo/redo and rendered exports");
  {
    const { page, ctx } = await open({ readonly: true });
    await page.locator('[data-object="body"] .sc-node-name').click();
    assert.equal(await page.getByLabel("对象名称", { exact: true }).isDisabled(), true);
    assert.equal(await page.evaluate(() => window.__writes.length), 0);
    await ctx.close();
  }
  {
    const { page, ctx } = await open({ empty: true }); await page.getByText("从一个几何体开始", { exact: true }).waitFor();
    await button(page, "新建场景").last().click(); await page.waitForFunction(() => Object.keys(window.__rows).length === 1); await ctx.close();
  }
  // Measure the actual renderer at the supported maximum, including a 4x4x4
  // arrangement. Timing is reported as a reference, not a cross-GPU CI SLO.
  {
    const { page, ctx } = await open();
    await page.evaluate(() => {
      const data = structuredClone(window.__rows["scene-garden"].data), template = data.objects.find(n => n.kind === "sphere");
      data.objects = Array.from({ length: 64 }, (_, i) => ({ ...template, id: "sphere-" + i, name: "Sphere " + i, parent: "", position: [(i % 4 - 1.5) * 1.5, (Math.floor(i / 4) % 4) * 1.5 + .5, (Math.floor(i / 16) - 1.5) * 1.5], scale: [1, 1, 1] }));
      window.__agentPut("scene-garden", data);
    });
    await button(page, "适合视图").click();
    const metrics = await page.evaluate(async () => {
      const frames = []; let before = performance.now();
      for (let i = 0; i < 90; i++) await new Promise(resolve => requestAnimationFrame(now => { if (i > 15) frames.push(now - before); before = now; resolve(); }));
      frames.sort((a, b) => a - b); const c = document.querySelector("canvas");
      return { objects: 64, triangles: Number(c.dataset.triangles), calls: Number(c.dataset.draws), render_ms: Number(c.dataset.renderMs), frame_p50_ms: frames[Math.floor(frames.length * .5)], frame_p95_ms: frames[Math.floor(frames.length * .95)], viewport: [c.clientWidth, c.clientHeight], renderer: "Chromium SwiftShader", device_pixel_ratio: devicePixelRatio };
    });
    assert(metrics.triangles >= 33792 && metrics.triangles < 40000); assert(metrics.calls < 75);
    writeFileSync(join(shots, "performance.json"), JSON.stringify(metrics, null, 2)); console.log("MEASURE", JSON.stringify(metrics));
    await ctx.close();
  }
  for (const lang of ["zh", "en"]) for (const theme of ["light", "dark"]) for (const width of [1280, 390]) {
    const { page, ctx } = await open({ lang, theme, width });
    assert.equal(await page.locator(".sc-work").evaluate(el => el.scrollWidth > el.clientWidth + 1), false, "workspace fits its viewport");
    if (width === 390) {
      await page.getByText(lang === "en" ? "Phone viewing mode: orbit the scene and preview models; use a wider screen to edit." : "手机浏览模式：可旋转视图和预览模型；编辑请使用宽屏。", { exact: true }).waitFor();
      await button(page, lang === "en" ? "Scenes and layers" : "场景与图层").click();
      await page.locator(".sc-node-name").first().click();
      assert.equal(await page.evaluate(() => window.__writes.length), 0, "phone browsing never writes scene data");
      await button(page, lang === "en" ? "Scenes and layers" : "场景与图层").click();
    }
    if (lang === "en") {
      const chrome = await page.locator(".sc-header,.sc-tools,.sc-add,.sc-inspector").allTextContents();
      assert.equal(chrome.some(t => /[\u3400-\u9fff]/.test(t)), false, "English chrome is translated");
    }
    await shot(page, (width === 390 ? "phone-" : "scene-") + lang + "-" + theme);
    await ctx.close();
  }
  assert.deepEqual(errors, []); assert.deepEqual(outside, []);
  console.log("PASS scene WebGL, read-only, mobile browsing, language/theme and bounded-load renderer");
} finally { await browser.close(); server.close(); }
