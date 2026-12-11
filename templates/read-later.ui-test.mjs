import { hostPath } from "./test-paths.mjs";
// 稍后读 in a real browser: the production bundle under the host's page CSP,
// an in-memory record bridge, sample data. Library (list, cards, search,
// filters, keys, bulk), tonight's picks, saving by paste and by the dialog,
// the reader (progress, highlights with notes, the panel, Markdown export),
// import and export; desktop and phone widths, light and dark, zh and en.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, extname, resolve } from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); } catch {
  ({ chromium } = createRequire(join(execFileSync("npm", ["root", "-g"], { encoding: "utf8" }).trim(), "noop.js"))("playwright"));
}
const root = resolve("dist/official/read-later");
assert(existsSync(join(root, "index.html")), "build first: npm --prefix templates run build");
const sample = JSON.parse(readFileSync(join(root, "sample.json"), "utf8"));
// The same library with its agent-written summaries and notes in English.
const sampleEn = JSON.parse(readFileSync(resolve("templates/src/read-later/testdata/sample.en.json"), "utf8"));
const source = readFileSync(hostPath("internal/console/pages.go"), "utf8");
const csp = source.match(/const pageCSP = ([\s\S]*?)\n\n/)[1].match(/"[^"]*"/g).map((s) => JSON.parse(s)).join("");
const shots = resolve(process.env.READ_LATER_SHOTS || "templates/read-later-shots");
mkdirSync(shots, { recursive: true });

// The App's bridge, in memory. Each page load starts from the sample.
const bridge = (opts) => `<script>(() => {
  const params = new URLSearchParams(location.search);
  const theme = params.get("theme") || "light", language = params.get("myco_lang") || "zh";
  document.documentElement.dataset.mycoTheme = theme;
  document.documentElement.lang = language === "en" ? "en" : "zh-CN";
  document.documentElement.style.colorScheme = theme;
  const recs = {}; let seq = 0; const subs = []; const prefs = new Set();
  for (const [c, list] of Object.entries(${JSON.stringify(opts.sample)})) for (const r of list) { const { id, ...data } = r; recs[c + "/" + id] = { collection: c, id, data, version: 1 }; }
  window.__writes = []; window.__downloads = []; window.__sent = []; window.__clipboard = [];
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async text => { window.__clipboard.push(text); } }, configurable: true });
  const fire = (c) => subs.forEach((f) => f(c));
  window.__agentPut = (c, id, data) => { const cur = recs[c + "/" + id]; const r = { collection: c, id, data, version: (cur ? cur.version : 0) + 1 }; recs[c + "/" + id] = r; seq++; fire({ seq, collection: c, record: id, op: "put", data, version: r.version, by: "reader-agent" }); };
  window.__recs = recs;
  window.myco = {
    features: ["preferences", "data-query"${opts.send ? ', "page-handler"' : ""}],
    preferences: { language, theme },
    ready: Promise.resolve({ page: { id: "pg_demo", name: "Read later", url: "https://workspace.example/pages/pg_demo" }, me: { name: "alex", can_edit: true }, preferences: { language, theme } }),
    on: (ev, f) => { if (ev === "preferences") { prefs.add(f); return () => prefs.delete(f); } return () => {}; },
    data: {
      list: async (c) => ({ records: Object.values(recs).filter((r) => !c || r.collection === c).map((r) => ({ ...r, data: JSON.parse(JSON.stringify(r.data)) })), seq }),
      get: async (c, id) => { const r = recs[c + "/" + id]; if (!r) throw Object.assign(new Error("not found"), { code: "not_found" }); return { ...r, data: JSON.parse(JSON.stringify(r.data)) }; },
      put: async (c, data, o = {}) => {
        const id = o.id || "gen" + (++seq); const cur = recs[c + "/" + id];
        if (JSON.stringify(data).length > 65536) throw Object.assign(new Error("too large"), { code: "too_large" });
        const r = { collection: c, id, data: JSON.parse(JSON.stringify(data)), version: (cur ? cur.version : 0) + 1 };
        recs[c + "/" + id] = r; seq++; window.__writes.push([c, id]); return { ...r };
      },
      remove: async (c, id) => { delete recs[c + "/" + id]; seq++; window.__writes.push([c, id, "rm"]); return true; },
      on: (f) => { subs.push(f); return () => {}; },
    },
    download: async (name, content) => { window.__downloads.push({ name, content: typeof content === "string" ? content : "[binary]" }); return { path: "~/Downloads/" + name }; },
    ${opts.send ? `send: async (text) => { window.__sent.push(text); return { id: "msg_demo" }; },
    handler: { get: async () => ({ agent: "reader-agent" }), choose: async () => ({ agent: "reader-agent" }) },` : ""}
  };
  window.__setTheme = (t) => { window.myco.preferences = { language, theme: t }; document.documentElement.dataset.mycoTheme = t; prefs.forEach((f) => f(window.myco.preferences)); };
})();</script>`;

const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json" };
const server = createServer((req, res) => {
  const u = new URL(req.url, "http://local");
  const file = resolve(root, "." + (u.pathname === "/" ? "/index.html" : u.pathname));
  if (!file.startsWith(root + "/") || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  let body = readFileSync(file);
  if (file.endsWith(".html")) body = Buffer.from(body.toString().replace("<head>", "<head>" + bridge({ send: u.searchParams.has("send"), sample: u.searchParams.get("myco_lang") === "en" ? sampleEn : sample })));
  res.writeHead(200, { "Content-Type": types[extname(file)] || "application/octet-stream", "Content-Security-Policy": csp });
  res.end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/index.html`;
const browser = await chromium.launch(process.env.UI_SMOKE_EXECUTABLE ? { executablePath: process.env.UI_SMOKE_EXECUTABLE } : {});
const errors = [];
const outside = [];
// Fixed clock: sample dates read the same in every run.
const NOW = new Date("2026-12-07T20:30:00+08:00").getTime();

async function open({ width = 1280, height = 820, lang = "zh", theme = "light", send = false, mobile = false, fragment = "" } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: Number(process.env.SHOT_SCALE || 1), colorScheme: theme === "dark" ? "light" : "dark", hasTouch: mobile, isMobile: mobile });
  await ctx.addInitScript(`{ const N = ${NOW}; const D = Date; class FD extends D { constructor(...a) { super(...(a.length ? a : [N + (D.now() - window.__t0)])); } static now() { return N + (D.now() - window.__t0); } } window.__t0 = D.now(); Date = FD; }`);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${lang}/${theme}/${width}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${lang}/${theme}/${width} console: ${m.text()}`); });
  page.on("response", (r) => { if (r.status() >= 400 && !r.url().endsWith("/favicon.ico")) errors.push(`${r.status()} ${r.url()}`); });
  page.on("request", (r) => { if (!r.url().startsWith("http://127.0.0.1") && !r.url().startsWith("data:")) outside.push(r.url()); });
  await page.goto(`${base}?myco_lang=${lang}&theme=${theme}${send ? "&send=1" : ""}${fragment}`);
  await page.locator(".rl-side, .rl-main, .rd-main").first().waitFor();
  return { page, ctx };
}
const shot = (page, name) => page.screenshot({ path: join(shots, name + ".png") });
const text = (page, sel) => page.locator(sel).first().innerText();

// ---- desktop, Chinese, light: the library ----
{
  const { page, ctx } = await open();
  assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
  assert.match(await text(page, ".rl-h1"), /收件箱/);
  const inboxRows = await page.locator(".rl-row").count();
  assert.equal(inboxRows, sample.articles.filter((a) => a.status === "inbox").length, "inbox lists its entries");
  assert(await page.locator(".rl-tonight .rl-pick").count() >= 2, "tonight's picks");
  assert.match(await text(page, ".rl-nudge"), /一个多月/, "month-old nudge");
  assert(await page.locator(".rl-proc.is-failed").count() === 1 && await page.locator(".rl-proc.is-queued").count() >= 1, "processing states");
  await shot(page, "library-zh-light");

  // search reaches the saved text, tags and highlights
  await page.keyboard.press("/");
  await page.keyboard.type("hooch");
  await page.waitForTimeout(100);
  assert.equal(await page.locator(".rl-row").count(), 1, "full-text search finds the starter article");
  await page.fill(".rl-search input", "#design");
  assert.equal(await page.locator(".rl-row").count(), sample.articles.filter((a) => a.tags.includes("design")).length, "tag search");
  await page.fill(".rl-search input", "");
  await page.locator(".rl-search input").blur();

  // keys: j to focus, e to archive, undo
  await page.keyboard.press("j");
  const firstTitle = await text(page, ".rl-row.is-focus .rl-row-title");
  await page.keyboard.press("e");
  await page.waitForTimeout(50);
  assert.equal(await page.locator(".rl-row").count(), inboxRows - 1, "e archives");
  await page.locator(".note button").click();
  await page.waitForTimeout(50);
  assert.equal(await page.locator(".rl-row").count(), inboxRows, "undo brings it back");
  assert.match(await text(page, ".rl-rows"), new RegExp(firstTitle.slice(0, 12).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));

  // filters and sort
  await page.locator('button[aria-label="筛选"]').click();
  await page.locator(".rl-filter .rl-fchip", { hasText: "5 分钟内" }).click();
  await page.keyboard.press("Escape");
  const short = await page.locator(".rl-row").count();
  assert(short > 0 && short < inboxRows, "length filter");
  await page.locator(".rl-active-filters .link-btn").click();

  // bulk: select two, move to later
  await page.locator(".rl-row").nth(0).hover();
  await page.locator(".rl-row").nth(0).locator(".rl-check").click();
  await page.locator(".rl-row").nth(1).click({ modifiers: ["Shift"] });
  assert.match(await text(page, ".rl-bulk-n"), /2/);
  await shot(page, "bulk-zh-light");
  await page.locator(".rl-bulk .tool", { hasText: "稍后读" }).click();
  assert.equal(await page.locator(".rl-row").count(), inboxRows - 2, "bulk move");
  await page.locator(".note button").click();

  // cards
  await page.keyboard.press("v");
  assert(await page.locator(".rl-card").count() === inboxRows, "cards view");
  await shot(page, "cards-zh-light");
  await page.keyboard.press("v");

  // paste a link anywhere to save it
  const before = await page.locator(".rl-row").count();
  await page.evaluate(() => { const dt = new DataTransfer(); dt.setData("text/plain", "看看这个 https://notes.example/essays/on-walking?utm_source=x"); window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true })); });
  await page.waitForTimeout(200);
  assert.equal(await page.locator(".rl-row").count(), before + 1, "paste saves a link");
  const saved = await page.evaluate(() => Object.values(window.__recs).find((r) => r.collection === "articles" && r.data.url.includes("on-walking")));
  assert.equal(saved.data.process, "queued");
  assert.equal(saved.data.status, "inbox");
  assert.match(saved.id, /^rl-[0-9a-f]{10}$/);
  // the same link again (without tracking) is the same entry
  await page.keyboard.press("a");
  await page.locator(".rl-modal textarea").fill("https://www.notes.example/essays/on-walking/");
  await page.locator(".rl-modal .btn-primary").click();
  await page.waitForTimeout(150);
  assert.equal(await page.locator(".rl-row").count(), before + 1, "dedup by normalized address");

  // an agent's write shows up as it happens
  await page.evaluate((id) => { const r = window.__recs["articles/" + id]; window.__agentPut("articles", id, { ...r.data, title: "On Walking", site: "Notes", process: "done", summary: "Walking as a way to think.", minutes: 7 }); }, saved.id);
  await page.waitForTimeout(80);
  assert.match(await text(page, ".rl-rows"), /On Walking/);
  await ctx.close();
}

// ---- the reader: highlight, note, panel, export, progress ----
{
  const { page, ctx } = await open({ width: 1280, height: 860 });
  const errId = sample.articles.find((a) => a.url.includes("error-messages")).id;
  await page.locator(`.rl-row[data-id="${errId}"]`).click();
  await page.locator(".rd-body p").first().waitFor();
  assert.match(await text(page, ".rd-title"), /Error Messages/);
  assert.equal(await page.locator("mark.hl").count() >= 3, true, "saved highlights painted");
  assert.match(await text(page, ".rd-summary"), /陌生人/);
  assert.match(await text(page, ".rd-resume"), /34%/, "continue from where you stopped");
  assert.equal(await text(page, ".rd-pct"), "34%");
  await shot(page, "reader-zh-light");
  // select a sentence and mark it green
  await page.locator(".rd-scroll").evaluate((s) => { s.scrollTop = 0; });
  const para = page.locator(".rd-body p:not(:has(mark))").nth(1);
  await para.evaluate((p) => { const r = document.createRange(); const t = p.firstChild; r.setStart(t, 0); r.setEnd(t, Math.min(60, t.length)); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
  await para.dispatchEvent("mouseup");
  await page.locator(".rd-selpop").waitFor();
  await shot(page, "reader-select-zh-light");
  await page.locator(".rd-selpop .rd-swatch.hl-green").click();
  await page.waitForTimeout(80);
  const hs = await page.evaluate((id) => Object.values(window.__recs).filter((r) => r.collection === "highlights" && r.data.article === id), errId);
  assert.equal(hs.length, 4, "new highlight saved");
  const fresh = hs.find((h) => h.data.color === "green" && h.id.startsWith("hl-") && !h.id.startsWith("hl-err"));
  assert(fresh && fresh.data.text.length > 10 && fresh.data.prefix !== undefined, "highlight anchored with context");
  assert(/[A-Za-z.,;:!?"')]$/.test(fresh.data.text) && !/^[A-Za-z]/.test(fresh.data.suffix), "a selection ending inside a word takes the whole word: " + fresh.data.text + "|" + fresh.data.suffix.slice(0, 8));
  assert.equal(await page.locator(`mark[data-id="${fresh.id}"]`).evaluateAll((ms) => ms.map((m) => m.textContent).join("")), fresh.data.text, "painted exactly");
  // click it, write a note
  await page.locator(`mark[data-id="${fresh.id}"]`).first().click();
  await page.locator(".rd-markpop .rd-poptool", { hasText: "笔记" }).click();
  await page.locator(".rd-markpop textarea").fill("Ask the team about this.");
  await page.keyboard.press("Control+Enter");
  await page.waitForTimeout(80);
  assert.equal(await page.evaluate((id) => window.__recs["highlights/" + id].data.note, fresh.id), "Ask the team about this.");
  // panel and export
  await page.keyboard.press("Shift+H");
  await page.locator(".rd-panel").waitFor();
  assert.equal(await page.locator(".rd-hl").count(), 4);
  await shot(page, "reader-panel-zh-light");
  await page.locator('.rd-panel button[aria-label="导出 Markdown"]').click();
  await page.waitForTimeout(80);
  const md = await page.evaluate(() => window.__downloads.at(-1));
  assert(md.name.endsWith(".md") && md.content.includes("> A good error message") && md.content.includes("Ask the team about this."), "highlights Markdown");
  // reading progress is kept
  await page.locator(".rd-scroll").evaluate((s) => { s.scrollTop = (s.scrollHeight - s.clientHeight) * 0.6; s.dispatchEvent(new Event("scroll")); });
  await page.waitForTimeout(1100);
  const p = await page.evaluate((id) => window.__recs["articles/" + id].data.progress, errId);
  assert(p > 0.5 && p < 0.7, "progress saved: " + p);
  // appearance: sepia, sans, bigger
  await page.locator('button[aria-label="排版"]').click();
  await page.locator(".rd-theme.is-sepia").click();
  await page.locator('.rd-appearance [role="radio"]', { hasText: "无衬线" }).click();
  await page.keyboard.press("Escape");
  assert(await page.locator(".rd.rd-sepia .rd-article.is-sans").count() === 1);
  await page.keyboard.press("Escape");
  await page.locator(".rl-main").waitFor();
  await ctx.close();
}

// ---- English, dark, Chinese article, keyboard reading ----
{
  const { page, ctx } = await open({ lang: "en", theme: "dark" });
  assert.match(await text(page, ".rl-h1"), /Inbox/);
  const chinese = await page.locator("button,label,h1").evaluateAll((ns) => ns.filter((n) => !n.closest(".rl-row,.rl-pick,.rl-card,.rl-tags")).map((n) => n.innerText).filter((t) => /[\u3400-\u9fff]/.test(t)));
  assert.deepEqual(chinese, [], "English chrome");
  await shot(page, "library-en-dark");
  await page.locator(".rl-nav", { hasText: "Later" }).click();
  const paper = sample.articles.find((a) => a.url.includes("three-pass")).id;
  await page.locator(`.rl-row[data-id="${paper}"]`).click();
  await page.locator(".rd-body p").first().waitFor();
  await page.waitForTimeout(150);
  await shot(page, "reader-en-dark");
  await page.keyboard.press("Shift+H");
  await page.waitForTimeout(100);
  await shot(page, "reader-panel-en-dark");
  await page.keyboard.press("]");
  await page.waitForTimeout(150);
  assert.notEqual(await text(page, ".rd-title"), "如何读一篇论文：三遍法的实践笔记", "] goes to the next");
  await page.keyboard.press("Escape");
  await page.locator(".rl-nav", { hasText: "Highlights" }).click();
  assert(await page.locator(".rl-hlitem").count() >= 7);
  await shot(page, "highlights-en-dark");
  await ctx.close();
}

// ---- import, export, digest, the agent hand-off ----
{
  const { page, ctx } = await open({ send: true });
  await page.locator(".rl-nav", { hasText: "导入" }).click();
  const bookmarks = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3>Bookmarks bar</H3><DL><p><DT><H3>设计</H3><DL><p>
    <DT><A HREF="https://typo.example/rhythm" ADD_DATE="1764000000">Vertical rhythm</A>
    <DT><A HREF="https://fieldnotes.example/2026/error-messages">dupe</A></DL><p>
    <DT><A HREF="https://maps.example/how-maps-lie" ADD_DATE="1763000000">How maps lie</A></DL><p></DL>`;
  await page.setInputFiles('.rl-modal input[type="file"]', { name: "bookmarks.html", mimeType: "text/html", buffer: Buffer.from(bookmarks) });
  await page.locator(".rl-preview").waitFor();
  await page.locator(".rl-modal .btn-primary").click();
  await page.waitForTimeout(200);
  const imported = await page.evaluate(() => Object.values(window.__recs).filter((r) => r.collection === "articles" && r.data.source === "import").map((r) => r.data));
  assert.equal(imported.length, 2, "bookmarks imported, duplicates skipped");
  assert.deepEqual(imported.find((a) => a.url.includes("rhythm")).tags, ["设计"], "folders become tags");
  assert.match(imported.find((a) => a.url.includes("rhythm")).added_at, /^2025-11-24/);
  // export everything
  for (const [label, ext] of [["JSON", ".json"], ["Markdown", ".md"], ["CSV", ".csv"]]) {
    await page.locator(".rl-nav", { hasText: "导出" }).click();
    await page.locator(".rl-export", { hasText: label }).click();
    await page.waitForTimeout(80);
    const d = await page.evaluate(() => window.__downloads.at(-1));
    assert(d.name.endsWith(ext), d.name);
  }
  const json = JSON.parse(await page.evaluate(() => window.__downloads.find((d) => d.name.endsWith(".json")).content));
  assert.equal(json.articles.length, sample.articles.length + 2);
  assert(json.articles.some((a) => a.text && a.highlights.length), "JSON carries text and highlights");
  // ask an agent to process the queued entry
  const queued = sample.articles.find((a) => a.process === "queued").id;
  await page.locator(`.rl-row[data-id="${queued}"]`).click({ button: "right" });
  await page.locator(".pop .menu-item", { hasText: "请 agent 处理" }).click();
  await page.waitForTimeout(100);
  const sent = await page.evaluate(() => window.__sent);
  assert.equal(sent.length, 1);
  assert(sent[0].includes(queued) && sent[0].includes("pg_demo"), "the agent is told which entry and page");
  // digest commands
  await page.locator(".rl-nav", { hasText: "每日推荐" }).click();
  assert.match(await text(page, ".rl-modal"), /myco automation create/);
  await shot(page, "digest-zh-light");
  await ctx.close();
}

// ---- phone width ----
for (const [lang, theme] of [["zh", "light"], ["en", "dark"]]) {
  const { page, ctx } = await open({ width: 390, height: 844, lang, theme, mobile: true });
  assert(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), "no sideways scroll on a phone");
  await shot(page, `phone-library-${lang}-${theme}`);
  await page.locator(".rl-menu-btn").click();
  await page.locator(".rl.has-drawer .rl-side").waitFor();
  await shot(page, `phone-drawer-${lang}-${theme}`);
  await page.locator(".rl-scrim").click({ position: { x: 370, y: 400 } });
  const errId = sample.articles.find((a) => a.url.includes("error-messages")).id;
  await page.locator(`.rl-row[data-id="${errId}"]`).click();
  await page.locator(".rd-body p").first().waitFor();
  await page.waitForTimeout(150);
  assert(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), "reader fits a phone");
  await shot(page, `phone-reader-${lang}-${theme}`);
  await ctx.close();
}

// ---- canonical article/highlight links, including repeated host opens ----
for (const [width, lang, theme] of [[1280, "zh", "light"], [1280, "zh", "dark"], [1280, "en", "light"], [1280, "en", "dark"], [390, "zh", "light"], [390, "en", "dark"]]) {
  const article = sample.articles.find(a => a.url.includes("error-messages")).id;
  const highlight = sample.highlights.find(h => h.article === article).id;
  const fragment = "#article?" + new URLSearchParams({ id: article, highlight });
  const { page, ctx } = await open({ width, lang, theme, mobile: width === 390, fragment });
  await page.locator(`mark[data-id="${highlight}"].is-flash`).first().waitFor();
  const visibleMark = () => page.waitForFunction(hid => {
    const mark = document.querySelector(`mark[data-id="${hid}"]`), scroll = document.querySelector(".rd-scroll");
    if (!mark || !scroll) return false;
    const a = mark.getBoundingClientRect(), b = scroll.getBoundingClientRect();
    return a.top >= b.top && a.bottom <= b.bottom;
  }, highlight);
  await visibleMark();
  await page.locator(`mark[data-id="${highlight}"]`).first().click();
  await page.locator(".rd-markpop .rd-copy-highlight").click();
  assert.equal(await page.evaluate(() => window.__clipboard.at(-1)), "https://workspace.example/pages/pg_demo" + fragment, "copy contains the canonical page and exact saved highlight");
  await page.keyboard.press("Escape");
  await page.locator(".rd-scroll").evaluate(el => { el.scrollTop = 0; });
  await page.evaluate(() => window.postMessage({ myco: "page-route", fragment: location.hash }, "*"));
  await visibleMark();
  await shot(page, `direct-highlight-${width}-${lang}-${theme}`);
  await page.evaluate(() => window.dispatchEvent(new MessageEvent("message", { source: null, data: { myco: "page-route", fragment: "#article?id=missing" } })));
  assert.equal(new URL(page.url()).hash, fragment, "an unrelated window cannot navigate the app");
  await page.evaluate(() => { location.hash = "#article?id=" + new URLSearchParams(location.hash.split("?")[1]).get("id") + "&highlight=missing"; });
  await page.waitForFunction(() => !location.hash.includes("highlight="));
  assert.equal(await page.locator(".rd-title").count(), 1, "deleted highlight falls back to its existing article");
  await page.evaluate(id => { window.__agentPut("highlights", "hl-orphan", { article: id, text: "A quotation missing from the current copy.", note: "Keep this saved note", color: "yellow" }); location.hash = "#article?id=" + id + "&highlight=hl-orphan"; }, article);
  await page.locator(".rd-panel").waitFor();
  assert.match(await text(page, ".rd-panel"), /Keep this saved note/);
  await page.evaluate(() => { location.hash = "#article?id=missing"; });
  await page.locator(".rl-main").waitFor();
  assert.equal(new URL(page.url()).hash, "", "a missing article returns to the library");
  const length = await page.evaluate(() => history.length);
  await page.locator(`.rl-row[data-id="${article}"]`).click();
  await page.locator(".rd-main").waitFor();
  assert.equal(new URL(page.url()).hash, "#article?id=" + article);
  if (width > 600) await page.locator(".rd-copy-link").click();
  else {
    await page.locator('.rd-bar button[aria-label="' + (lang === "en" ? "More" : "更多") + '"]').click();
    await page.locator(".pop .rd-menu-copy-link").click();
  }
  assert.equal(await page.evaluate(() => window.__clipboard.at(-1)), "https://workspace.example/pages/pg_demo#article?id=" + article);
  await page.keyboard.press("Escape");
  await page.locator(".rl-main").waitFor();
  assert.equal(new URL(page.url()).hash, "");
  assert.equal(await page.evaluate(() => history.length), length, "opening and closing details never add history entries");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "direct routes fit phones");
  await ctx.close();
}

// ---- the agent's helper: address ids, extraction, writing records ----
{
  const { spawnSync } = await import("node:child_process");
  const { mkdtempSync, chmodSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const tool = join(root, "tools", "readlater.mjs");
  const run = (argv, env = {}) => {
    const r = spawnSync(process.execPath, [tool, ...argv], { encoding: "utf8", env: { ...process.env, ...env }, timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  assert.deepEqual(run(["id", "https://www.Example.com/a/b/?utm_source=x&b=2&a=1#top"]), { url: "https://www.example.com/a/b/?utm_source=x&b=2&a=1#top", normalized: "example.com/a/b?a=1&b=2", id: "rl-da7227a339" });
  const dir = mkdtempSync(join(tmpdir(), "read-later-"));
  writeFileSync(join(dir, "page.html"), `<!doctype html><html lang="en"><head><title>Tide Pools at Dawn | Coastline Review</title><meta property="og:site_name" content="Coastline Review"><meta name="author" content="Ada Example"></head><body>
    <nav><a href="/">Home</a></nav><div class="share-bar"><a href="#">Share</a></div>
    <article><h1>Tide Pools at Dawn</h1><p>The best tide pools are found an hour before low tide, when the rocks are still wet and the water is clear and calm.</p>
    <p>Anemones close when touched, so look with your eyes first. A small mirror helps you see under ledges, where crabs wait out the day.</p>
    <h2>What to bring</h2><ul><li>Shoes with grip</li><li>A tide table</li></ul><p>More in <a href="/guides/tides">our tide guide</a>, which covers timing and safety in detail.</p></article>
    <aside class="related"><a href="/x">Other post</a></aside><footer>© Coastline</footer></body></html>`);
  const x = run(["extract", "https://coast.example/2026/tide-pools", "--html", join(dir, "page.html")]);
  assert.equal(x.title, "Tide Pools at Dawn");
  assert.equal(x.site, "Coastline Review");
  assert.equal(x.author, "Ada Example");
  assert.match(x.markdown, /^The best tide pools/);
  assert.match(x.markdown, /## What to bring\n\n- Shoes with grip\n- A tide table/);
  assert.match(x.markdown, /\[our tide guide\]\(https:\/\/coast\.example\/guides\/tides\)/);
  assert(!/Home|Share|Other post|Coastline$/.test(x.markdown), "page chrome left out");
  // put, through a stand-in myco CLI that records what it is asked
  const bin = join(dir, "bin"); mkdirSync(bin);
  writeFileSync(join(bin, "myco"), `#!/usr/bin/env node
const fs = require("fs"); const argv = process.argv.slice(2); let input = ""; try { input = fs.readFileSync(0, "utf8"); } catch {}
fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ argv, input }) + "\\n");
const sub = argv.slice(0, 3).join(" ");
if (sub === "page data get" && process.env.STUB_EXISTING) { process.stdout.write(process.env.STUB_EXISTING); process.exit(0); }
if (sub === "page data get" || sub === "page data rm") { process.stderr.write(JSON.stringify({ error: "not_found", message: "no such record" })); process.exit(1); }
process.stdout.write("{}");
`);
  chmodSync(join(bin, "myco"), 0o755);
  writeFileSync(join(dir, "a.json"), JSON.stringify({ ...x, icon: "https://coast.example/fav.png", summary: "Go an hour before low tide.", why: "Short and practical.", suggested_tags: ["outdoors"] }));
  const existing = { collection: "articles", id: "x", version: 4, data: { url: "https://coast.example/2026/tide-pools", title: "My own title", status: "later", favorite: true, tags: ["sea"], progress: 0.5, added_by: "alex", added_at: "2026-12-01T10:00:00Z", source: "share" } };
  const log = join(dir, "log");
  const res = run(["put", "--page", "pg_demo", "--file", join(dir, "a.json"), "--by", "reader-agent"], { PATH: `${bin}:${process.env.PATH}`, STUB_LOG: log, STUB_EXISTING: JSON.stringify(existing) });
  assert.match(res.id, /^rl-[0-9a-f]{10}$/);
  const calls = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const textPut = calls.find((c) => c.argv.includes("texts") && c.argv[2] === "put");
  assert.deepEqual(JSON.parse(textPut.input), { article: res.id, part: 1, content: x.markdown });
  const art = calls.filter((c) => c.argv.includes("articles") && c.argv[2] === "put").at(-1);
  assert(art.argv.includes("--if-version") && art.argv.includes("4"), "writes on the version it read");
  const d = JSON.parse(art.input);
  assert.equal(d.title, "My own title", "a title a person typed stays");
  assert.deepEqual([d.status, d.favorite, d.tags, d.progress, d.source], ["later", true, ["sea"], 0.5, "share"], "people's fields stay");
  assert.deepEqual([d.summary, d.process, d.processed_by, d.icon], ["Go an hour before low tide.", "done", "reader-agent", undefined], "agent fields, remote icons left out");
  assert(calls.indexOf(textPut) < calls.indexOf(art), "text first, then done");
}

await browser.close();
server.close();
assert.deepEqual(errors, [], "no page errors");
assert.deepEqual(outside, [], "nothing loaded from outside");
console.log(`PASS read-later library, search, keys, bulk, paste, dedup, live agent writes, reader highlights/notes/panel/export/progress/appearance, import/export, agent hand-off, phone, agent helper extract/put (${shots})`);
