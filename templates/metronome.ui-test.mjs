import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, join, extname } from "node:path";
import { chromium } from "playwright";
import { hostPath } from "./test-paths.mjs";
const root = resolve("dist/official/metronome"), shots = resolve("templates/metronome-shots");
mkdirSync(shots, { recursive: true });
const samples = Object.fromEntries(["zh", "en"].map(lang => [lang, JSON.parse(readFileSync(lang === "en" ? "templates/src/metronome/testdata/sample.en.json" : join(root, "sample.json"), "utf8"))]));
const csp = readFileSync(hostPath("internal/console/pages.go"), "utf8").match(/const pageCSP = ([\s\S]*?)\n\n/)[1].match(/"[^"]*"/g).map(x => JSON.parse(x)).join("");
const fixture = (lang, theme, readonly, empty) => "<script>(" + function (data, language, theme, readonly) {
  const rows = {}, callbacks = [], clone = x => JSON.parse(JSON.stringify(x));
  for (const r of data.presets) { const { id, ...value } = r; rows[id] = { collection: "presets", id, version: 1, data: value }; }
  window.__rows = rows; window.__writes = []; window.__downloads = []; window.__failure = null;
  const emit = (id, op = "put") => callbacks.forEach(f => f({ collection: "presets", record: id, op, data: rows[id]?.data, version: rows[id]?.version || 2 }));
  window.__agentPut = (id, data) => { rows[id] = { collection: "presets", id, version: (rows[id]?.version || 0) + 1, data }; emit(id); };
  window.__agentDelete = id => { delete rows[id]; emit(id, "delete"); };
  document.documentElement.dataset.mycoTheme = theme; document.documentElement.style.colorScheme = theme; document.documentElement.lang = language;
  const preferences = { language, theme };
  window.myco = { features: ["preferences"], preferences, ready: Promise.resolve({ preferences, page: { id: "pg_demo", name: "Demo practice", url: "https://workspace.example/pages/pg_demo" }, me: { name: "alex", can_edit: !readonly } }), on: () => () => {},
    data: { list: async () => ({ records: clone(Object.values(rows)), seq: 0 }), get: async (_, id) => clone(rows[id]), on: f => { callbacks.push(f); return () => {}; },
      put: async (collection, data, opts) => {
        if (readonly) throw Object.assign(Error("readonly"), { code: "permission_denied" });
        if (window.__failure) { const code = window.__failure; window.__failure = null; throw Object.assign(Error("failed"), { code }); }
        const before = rows[opts.id]; if (opts.ifVersion !== (before?.version || 0)) throw Object.assign(Error("conflict"), { code: "conflict", latest: clone(before) });
        const row = { collection, id: opts.id, version: (before?.version || 0) + 1, data: clone(data) }; rows[opts.id] = row; window.__writes.push(clone(row)); return clone(row);
      }, remove: async (_, id, opts) => { if (readonly || rows[id]?.version !== opts.ifVersion) throw Error("conflict"); delete rows[id]; window.__writes.push({ id, deleted: true }); return true; } },
    download: async (name, content) => { window.__downloads.push({ name, text: typeof content === "string" ? content : null, size: content.size || content.byteLength || content.length }); return { path: "Downloads/" + name }; },
  };
}.toString() + ")(" + JSON.stringify(empty ? { presets: [] } : samples[lang]).replaceAll("<", "\\u003c") + "," + JSON.stringify(lang) + "," + JSON.stringify(theme) + "," + readonly + ");</script>";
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
async function open({ width = 1280, lang = "zh", theme = "light", readonly = false, empty = false, noGL = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, colorScheme: theme === "dark" ? "light" : "dark" }), page = await ctx.newPage();
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => { if (!r.url().startsWith(base) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) outside.push(r.url()); });
  await page.addInitScript(() => {
    window.__audio = {starts:[],closed:0}; const Native = window.AudioContext;
    window.AudioContext = class extends Native {
      createOscillator() { const n=super.createOscillator(),start=n.start.bind(n);n.start=t=>{window.__audio.starts.push({at:t,now:this.currentTime});start(t)};return n; }
      close() { window.__audio.closed++;return super.close(); }
    };
  });
  await page.goto(base + "/?myco_lang=" + lang + "&theme=" + theme + (readonly ? "&readonly=1" : "") + (empty ? "&empty=1" : ""));
  await page.locator(".mt-header").waitFor();
  await page.locator(".mt-play").waitFor(); await page.bringToFront();
  return { page, ctx };
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
const shot = (page, name) => page.screenshot({ path: join(shots, name + ".png") });
try {
  {
    const {page,ctx}=await open();
    assert.equal(await page.locator(".mt-tempo strong").textContent(),"72");
    await button(page,"加快一拍").click();assert.equal(await page.locator(".mt-tempo strong").textContent(),"73");
    await button(page,"3/4").click();assert.equal(await page.locator(".mt-beat").count(),3);
    await button(page,"第 2 拍：轻拍").click();await button(page,"第 2 拍：强拍").waitFor();
    assert.equal(await page.evaluate(()=>window.__writes.length),0,"personal controls do not mutate shared presets");
    await button(page,"开始练习").click();await button(page,"停止").waitFor();await page.locator(".mt-beat.is-now").waitFor();
    await page.waitForFunction(()=>window.__audio.starts.length>=2);
    const tones=await page.evaluate(()=>window.__audio.starts);assert(tones.every(t=>t.at>=t.now-.025),"real AudioContext schedules future sounds");
    assert.equal(await button(page,"加快一拍").isDisabled(),true);
    await page.evaluate(()=>{const data=structuredClone(window.__rows["preset-steady"].data);data.title="Updated shared plan";window.__agentPut("preset-steady",data)});
    await page.getByText("共享预设已更新；本轮使用开始时的版本，停止后载入新版本。",{exact:true}).waitFor();
    assert.notEqual(await page.locator(".mt-title h2").textContent(),"Updated shared plan");
    await button(page,"停止").click();await page.getByRole("heading",{name:"Updated shared plan",exact:true}).waitFor();
    const count=await page.evaluate(()=>window.__audio.starts.length);await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>window.__audio.starts.length),count);
    await button(page,"开始练习").click();await button(page,"停止").waitFor();
    // Headless Chromium keeps background tabs focused; deliver the native blur event
    // here and verify the real AudioContext/UI stop path. Clock edge cases are separate.
    await page.evaluate(()=>window.dispatchEvent(new Event("blur")));
    await page.getByText("已停止播放：切换窗口或后台后需要重新开始",{exact:true}).waitFor();
    await page.bringToFront();
    await button(page,"编辑预设").click();const dialog=page.getByRole("dialog");
    await page.getByLabel("预设名称",{exact:true}).fill("My deliberate practice");
    await page.getByLabel("乐段 1 速度",{exact:true}).fill("20");await button(page,"保存预设").click();
    await page.getByRole("alert").waitFor();assert.equal(await page.evaluate(()=>window.__writes.length),0);
    await page.getByLabel("乐段 1 速度",{exact:true}).fill("80");
    await page.evaluate(()=>{window.__failure="unavailable"});await button(page,"保存预设").click();
    await page.getByText("没有保存成功，请检查连接后重试",{exact:true}).waitFor();assert.equal(await page.getByLabel("预设名称",{exact:true}).inputValue(),"My deliberate practice");
    await button(page,"保存预设").click();await dialog.waitFor({state:"hidden"});
    await page.waitForFunction(()=>window.__rows["preset-steady"].data.title==="My deliberate practice");
    await button(page,"编辑预设").click();await page.getByLabel("预设名称",{exact:true}).fill("Keep draft");
    await page.evaluate(()=>{const data=structuredClone(window.__rows["preset-steady"].data);data.note="Collaborator note";window.__agentPut("preset-steady",data)});
    await page.getByText("预设刚被修改，请先载入最新内容",{exact:true}).waitFor();assert.equal(await button(page,"保存预设").isDisabled(),true);
    await button(page,"载入最新内容").click();assert.equal(await page.getByLabel("预设名称",{exact:true}).inputValue(),"My deliberate practice");
    await page.keyboard.press("Escape");await page.getByRole("dialog").waitFor({state:"hidden"});
    await button(page,"另存练习预设").click();await page.getByLabel("预设名称",{exact:true}).fill("Original practice copy");
    await button(page,"添加乐段").click();await button(page,"保存预设").click();await page.waitForFunction(()=>Object.keys(window.__rows).length===4);
    await button(page,"删除预设").click();await button(page,"确认删除").click();await page.waitForFunction(()=>Object.keys(window.__rows).length===3);
    await ctx.close();
  }
  console.log("PASS real Web Audio future scheduling, visual beats, stop on window blur event, local controls, snapshot updates, preset CRUD, validation, conflicts and failed drafts");
  {
    const {page,ctx}=await open({readonly:true});assert.equal(await button(page,"新建预设").isDisabled(),true);await button(page,"加快一拍").click();
    await button(page,"开始练习").click();await button(page,"停止").waitFor();await page.locator(".mt-beat.is-now").waitFor();await button(page,"停止").click();
    assert.equal(await page.evaluate(()=>window.__writes.length),0);await ctx.close();
  }
  {
    const {page,ctx}=await open({empty:true});await page.getByText("还没有共享预设，先自由练习，或创建一份分段计划。",{exact:true}).waitFor();
    await button(page,"新建预设").click();await page.getByLabel("预设名称",{exact:true}).fill("First practice");await button(page,"保存预设").click();await page.waitForFunction(()=>Object.keys(window.__rows).length===1);await ctx.close();
  }
  for(const lang of ["zh","en"])for(const theme of ["light","dark"])for(const width of [1280,390,320]){
    const {page,ctx}=await open({lang,theme,width});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,"document fits phone viewport");
    assert.equal(await page.locator(".mt-header").evaluate(el=>el.scrollWidth>innerWidth),false,"header fits phone viewport");
    assert.equal(await page.locator(".mt-main").evaluate(el=>el.scrollWidth>el.clientWidth+1),false,"practice fits its viewport");
    if(lang==="en")assert.equal(/[\u3400-\u9fff]/.test(await page.locator(".mt-header,.mt-main,.mt-library").allTextContents().then(a=>a.join(""))),false,"English chrome and samples");
    await shot(page,(width<760?"phone-"+width+"-":"practice-")+lang+"-"+theme);
    await button(page,lang==="en"?"Edit preset":"编辑预设").click();
    assert.equal(await page.getByRole("dialog").evaluate(el=>el.scrollWidth>el.clientWidth+1),false,"editor fits phone viewport");
    if(lang==="en")assert.equal(/[\u3400-\u9fff]/.test(await page.getByRole("dialog").textContent()),false,"English editor");
    await shot(page,"editor-"+width+"-"+lang+"-"+theme);await ctx.close();
  }
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
  console.log("PASS read-only practice, empty state, editor, mobile widths, English/Chinese and light/dark");
}finally{await browser.close();server.close()}
