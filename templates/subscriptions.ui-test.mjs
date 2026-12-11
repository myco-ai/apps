import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve, join, extname } from "node:path";
import { chromium } from "playwright";
import { hostPath } from "./test-paths.mjs";

const root = resolve("dist/official/subscriptions");
assert(existsSync(join(root, "index.html")), "build subscriptions first");
const sample = JSON.parse(readFileSync(join(root, "sample.json"), "utf8"));
const sampleEn = JSON.parse(readFileSync("templates/src/subscriptions/testdata/sample.en.json", "utf8"));
const cspSource = readFileSync(hostPath("internal/console/pages.go"), "utf8");
const csp = cspSource.match(/const pageCSP = ([\s\S]*?)\n\n/)[1].match(/"[^"]*"/g).map(value => JSON.parse(value)).join("");
const shots = resolve(process.env.SUBSCRIPTIONS_SHOTS || "templates/subscriptions-shots");
mkdirSync(shots, { recursive: true });
const fixture = (lang, theme, readonly, empty) => `<script>(()=>{
  const sample=${JSON.stringify(empty ? { subscriptions: [] } : lang === "en" ? sampleEn : sample).replaceAll("<", "\\u003c")};
  const recs={};let seq=0;const listeners=[];
  for(const [collection,rows] of Object.entries(sample))for(const {id,...data} of rows)recs[collection+'/'+id]={collection,id,data,version:1};
  const clone=v=>JSON.parse(JSON.stringify(v));
  const emit=(record,op='put')=>listeners.forEach(f=>f({seq:++seq,collection:'subscriptions',record:record.id,op,data:record.data,version:record.version,by:'demo-agent'}));
  window.__records=recs;window.__writes=[];window.__attempts=[];window.__downloads=[];window.__failure=null;
  window.__agentPut=(id,data)=>{const r={collection:'subscriptions',id,data,version:(recs['subscriptions/'+id]?.version||0)+1};recs['subscriptions/'+id]=r;emit(r)};
  window.__agentDelete=id=>{const r=recs['subscriptions/'+id];delete recs['subscriptions/'+id];if(r)emit(r,'delete')};
  document.documentElement.dataset.mycoTheme=${JSON.stringify(theme)};document.documentElement.lang=${JSON.stringify(lang)};document.documentElement.style.colorScheme=${JSON.stringify(theme)};
  const preferences={language:${JSON.stringify(lang)},theme:${JSON.stringify(theme)}};
  window.myco={features:['preferences'],preferences,ready:Promise.resolve({page:{id:'pg_demo',name:'Subscriptions',url:'https://workspace.example/pages/pg_demo'},me:{name:'alex',can_edit:${!readonly}},preferences}),
  data:{
    list:async collection=>({records:clone(Object.values(recs).filter(r=>!collection||r.collection===collection)),seq}),
    get:async(collection,id)=>{const r=recs[collection+'/'+id];if(!r)throw Object.assign(new Error('Not found'),{code:'not_found'});return clone(r)},
    put:async(collection,data,opts={})=>{
      window.__attempts.push({collection,id:opts.id,version:opts.ifVersion});
      if(${readonly})throw Object.assign(new Error('Read only'),{code:'permission_denied'});
      if(window.__failure){const code=window.__failure;window.__failure=null;throw Object.assign(new Error('Unavailable'),{code})}
      const key=collection+'/'+opts.id,previous=recs[key];
      if(opts.ifVersion!==(previous?.version||0))throw Object.assign(new Error('Conflict'),{code:'conflict',latest:clone(previous)});
      const r={collection,id:opts.id,data:clone(data),version:(previous?.version||0)+1};recs[key]=r;window.__writes.push(clone(r));
      if(window.__loseAck){window.__loseAck=false;emit(r);throw Object.assign(new Error('Reply lost'),{code:'unavailable'})}
      return clone(r)
    },
    remove:async(collection,id,opts={})=>{const key=collection+'/'+id,r=recs[key];if(${readonly})throw Object.assign(new Error('Read only'),{code:'permission_denied'});if(!r||opts.ifVersion!==r.version)throw Object.assign(new Error('Conflict'),{code:'conflict',latest:r&&clone(r)});delete recs[key];window.__writes.push({id,removed:true});return true},
    on:f=>{listeners.push(f);return()=>{}},
  },download:async(name,content)=>{window.__downloads.push({name,content});return{path:'Downloads/'+name}},on:()=>()=>{}};
})();</script>`;
const server = createServer((request, response) => {
  const url = new URL(request.url, "http://local"), file = resolve(root, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
  if (url.pathname === "/favicon.ico") { response.writeHead(204).end(); return; }
  if (!file.startsWith(root + "/") || !existsSync(file)) { response.writeHead(404).end(); return; }
  let content = readFileSync(file);
  if (file.endsWith(".html")) content = Buffer.from(content.toString().replace("<head>", "<head>" + fixture(url.searchParams.get("myco_lang") || "zh", url.searchParams.get("theme") || "light", url.searchParams.has("readonly"), url.searchParams.has("empty"))));
  response.writeHead(200, { "Content-Type": ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" })[extname(file)] || "application/octet-stream", "Content-Security-Policy": csp }); response.end(content);
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const errors = [], outside = [];
async function open({ width = 1280, lang = "zh", theme = "light", readonly = false, empty = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, timezoneId: "UTC", colorScheme: theme === "dark" ? "light" : "dark" });
  const page = await context.newPage();
  await page.clock.install({ time: new Date("2026-12-12T12:00:00Z") });
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("request", request => { if (!request.url().startsWith(base) && !request.url().startsWith("data:")) outside.push(request.url()); });
  await page.goto(`${base}/?myco_lang=${lang}&theme=${theme}${readonly ? "&readonly=1" : ""}${empty ? "&empty=1" : ""}`);
  await page.locator(".su-header").waitFor();
  return { page, context };
}
const shot = (page, name) => page.screenshot({ path: join(shots, name + ".png"), fullPage: false });
const button = (page, name) => page.getByRole("button", { name, exact: true });

try {
  {
    const { page, context } = await open();
    assert.equal(await page.locator(".su-total").count(), 3, "currencies remain separate");
    assert.match(await page.locator(".su-total").filter({ hasText: "USD" }).innerText(), /516\.00/);
    assert.match(await page.locator(".su-total").filter({ hasText: "CNY" }).innerText(), /816\.00/);
    assert.equal(await page.locator(".su-column.is-overdue .su-plan").count(), 1);
    assert.equal(await page.locator(".su-column.is-week .su-plan").count(), 3);
    assert.equal(await page.locator(".su-board [data-plan=sub-music]").count(), 0, "cancelled records have no renewals");
    await shot(page, "board-zh-light");
    await button(page, "添加订阅").click();
    const form = page.getByRole("dialog");
    await page.getByLabel("订阅名称", { exact: true }).fill("Demo storage");
    await page.getByLabel("每期金额", { exact: true }).fill("19.99");
    await page.getByLabel("下次续费日期", { exact: true }).fill("2027-01-31");
    await button(form, "币种").click();
    await page.getByLabel("搜索选项", { exact: true }).fill("USD");
    await page.keyboard.press("Enter");
    await button(form, "付费周期").focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    assert.match(await button(form, "付费周期").innerText(), /每月/);
    assert.equal(await page.getByRole("dialog").count(), 1, "Escape closes the picker before the form");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "下次续费日期", "Tab moves from the picker to the next field");
    await page.getByLabel("备注", { exact: true }).fill("Keep the original price.");
    await shot(page, "editor-zh-light");
    await button(form, "保存订阅").click();
    await page.waitForFunction(() => Object.values(window.__records).some(row => row.data.name === "Demo storage"));
    const created = await page.evaluate(() => Object.values(window.__records).find(row => row.data.name === "Demo storage"));
    assert.equal(created.data.amount_minor, 1999);
    assert.equal(created.data.anchor_date, "2027-01-31");
    assert.equal(created.data.currency, "USD");
    assert.equal(await page.getByRole("dialog").count(), 0);
    await page.locator(`[data-plan="${created.id}"] .su-renew-action`).click();
    await button(page.getByRole("dialog"), "确认记录续费").click();
    await page.waitForFunction(id => window.__records['subscriptions/' + id].data.next_date === "2027-02-28", created.id);
    await page.locator(`[data-plan="${created.id}"] .su-renew-action`).click();
    await button(page.getByRole("dialog"), "确认记录续费").click();
    await page.waitForFunction(id => window.__records['subscriptions/' + id].data.next_date === "2027-03-31", created.id);
    await page.locator(`[data-plan="${created.id}"] .su-renew-action`).click();
    await page.evaluate(id => { const r = window.__records['subscriptions/' + id]; window.__agentPut(id, { ...r.data, note: "Review this update before renewing" }); }, created.id);
    assert.equal(await button(page.getByRole("dialog"), "确认记录续费").isDisabled(), true, "changed confirmation targets require a new review");
    await button(page.getByRole("dialog"), "取消").click();
    await page.locator(`[data-plan="${created.id}"] .su-more`).click();
    await page.getByRole("menuitem", { name: "记为停用", exact: true }).click();
    await button(page.getByRole("dialog"), "确认记录停用").click();
    await page.waitForFunction(id => window.__records['subscriptions/' + id].data.status === "cancelled", created.id);
    await page.getByRole("radio", { name: "全部订阅", exact: true }).click();
    await page.locator(`[data-plan="${created.id}"] .su-plan-open`).click();
    await page.getByLabel("备注", { exact: true }).fill("My unfinished edit");
    await page.evaluate(id => { const record = window.__records['subscriptions/' + id]; window.__agentPut(id, { ...record.data, note: "Agent's concurrent edit", external_ref: "demo-ref" }); }, created.id);
    assert.equal(await button(page.getByRole("dialog"), "保存订阅").isDisabled(), true, "a stale form cannot overwrite the agent");
    await button(page, "载入最新内容").click();
    assert.equal(await page.getByLabel("备注", { exact: true }).inputValue(), "Agent's concurrent edit");
    await page.getByLabel("备注", { exact: true }).fill("Reviewed by both");
    await page.evaluate(() => { window.__failure = "unavailable"; });
    await button(page.getByRole("dialog"), "保存订阅").click();
    await page.getByRole("alert").waitFor();
    assert.equal(await page.getByRole("dialog").count(), 1, "failed writes keep the form");
    assert.equal(await page.evaluate(id => window.__records['subscriptions/' + id].data.note, created.id), "Agent's concurrent edit", "failed writes never change saved data");
    await button(page.getByRole("dialog"), "保存订阅").click();
    await page.waitForFunction(id => window.__records['subscriptions/' + id].data.note === "Reviewed by both", created.id);
    assert.equal(await page.evaluate(id => window.__records['subscriptions/' + id].data.external_ref, created.id), "demo-ref", "unrecognized fields survive an edit");
    await page.locator(`[data-plan="${created.id}"] .su-plan-open`).click();
    await page.evaluate(id => window.__agentDelete(id), created.id);
    await page.getByText("这条订阅已被删除", { exact: true }).waitFor();
    assert.equal(await button(page.getByRole("dialog"), "保存订阅").count(), 0, "deleted records are not recreated by a stale form");
    await button(page.getByRole("dialog"), "关闭").last().click();
    await button(page, "导出订阅记录").click();
    const exported = await page.evaluate(() => window.__downloads.at(-1));
    assert.equal(JSON.parse(exported.content).subscriptions.length, sample.subscriptions.length);
    await context.close();
  }
  {
    const { page, context } = await open();
    await page.evaluate(() => window.__agentPut("sub-invalid", { name: "Broken input", amount_minor: -5, currency: "USD", cycle: "monthly", next_date: "2026-13-40" }));
    await button(page, "查看并修正").click();
    await page.locator(".su-invalid-row").click();
    await page.getByLabel("每期金额", { exact: true }).fill("15.50");
    await page.getByLabel("下次续费日期", { exact: true }).fill("2027-01-15");
    await button(page.getByRole("dialog"), "保存订阅").click();
    await page.waitForFunction(() => window.__records['subscriptions/sub-invalid'].data.amount_minor === 1550);
    assert.equal(await page.locator(".su-invalid-row").count(), 0);
    await context.close();
  }
  {
    const { page, context } = await open({ empty: true });
    await button(page, "添加订阅").first().click();
    await page.getByLabel("订阅名称", { exact: true }).fill("Uncertain creation");
    await page.getByLabel("每期金额", { exact: true }).fill("5.00");
    await page.evaluate(() => { window.__loseAck = true; });
    await button(page.getByRole("dialog"), "保存订阅").click();
    await button(page, "载入最新内容").waitFor();
    assert.equal(await button(page.getByRole("dialog"), "保存订阅").isDisabled(), true, "a creation with a lost acknowledgement is reviewed before retrying");
    await button(page, "载入最新内容").click();
    await button(page.getByRole("dialog"), "保存订阅").click();
    await page.waitForFunction(() => Object.values(window.__records).length === 1 && Object.values(window.__records)[0].version === 2);
    const createdID = await page.evaluate(() => Object.values(window.__records)[0].id);
    await page.locator(`[data-plan="${createdID}"] .su-more`).click();
    await page.getByRole("menuitem", { name: "删除订阅记录", exact: true }).click();
    await button(page.getByRole("dialog"), "删除记录").click();
    await page.getByText("从一项订阅开始", { exact: true }).waitFor();
    await button(page, "撤销").click();
    await page.locator(`[data-plan="${createdID}"]`).waitFor();
    assert.equal(await page.evaluate(() => Object.values(window.__records).length), 1, "undo restores the same record without duplicating it");
    await context.close();
  }
  {
    const { page, context } = await open({ width: 320 });
    await page.evaluate(() => window.__agentPut("sub-long", {
      ...window.__records['subscriptions/sub-notes'].data,
      name: "Long".repeat(30), category: "Category".repeat(7), note: "Long note ".repeat(390),
      amount_minor: 1000000000000, currency: "JPY",
    }));
    await page.getByRole("textbox", { name: "搜索订阅", exact: true }).fill("CategoryCategory");
    await button(page, "筛选币种").click();
    await page.getByLabel("搜索选项", { exact: true }).fill("JPY");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator(".su-board .su-plan").count(), 1, "text and currency filters combine");
    assert.equal(await page.locator(".su-content").evaluate(el => el.scrollWidth > el.clientWidth + 1), false, "long valid names, categories and prices fit a small phone");
    await page.getByRole("textbox", { name: "搜索订阅", exact: true }).fill("no-match");
    await page.getByText("没有符合的订阅", { exact: true }).waitFor();
    await button(page, "清除筛选").click();
    assert.equal(await page.locator(".su-board .su-plan").count(), sample.subscriptions.length, "clear restores both filters and includes the new record");
    await context.close();
  }
  {
    const { page, context } = await open({ readonly: true });
    assert.equal(await button(page, "添加订阅").isDisabled(), true);
    assert.equal(await page.locator(".su-renew-action:enabled").count(), 0);
    await page.locator(".su-plan-open").first().click();
    assert.equal(await button(page.getByRole("dialog"), "保存订阅").count(), 0);
    assert.equal(await page.evaluate(() => window.__attempts.length), 0);
    await context.close();
  }
  {
    const { page, context } = await open({ empty: true });
    await page.getByText("从一项订阅开始", { exact: true }).waitFor();
    assert.equal(await page.locator(".su-total").count(), 0);
    await shot(page, "empty-zh-light");
    await context.close();
  }
  assert.deepEqual(errors, [], "core subscription flows have no browser errors");
  console.log("PASS subscription core flows, conflicts, readonly and empty state");
  for (const lang of ["zh", "en"]) for (const width of [1280, 390]) for (const theme of ["light", "dark"]) {
    const { page, context } = await open({ width, lang, theme });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "no horizontal overflow");
    if (width === 390) assert((await page.locator(".su-plan").first().boundingBox()).y < 650, "phone renewal cards appear before the summary consumes the screen");
    const color = await page.locator(".su").evaluate(el => getComputedStyle(el).backgroundColor);
    if (theme === "dark") assert(!/255, 255, 255/.test(color), "explicit dark theme overrides light OS preference");
    if (lang === "en") {
      const chrome = await page.locator(".su-header,.su-overview,.su-total,.su-toolbar,.su-bottom-note,.su-estimate-note").allTextContents();
      assert.equal(chrome.some(text => /[\u3400-\u9fff]/.test(text)), false, "English chrome has no Chinese leakage");
    }
    await shot(page, `${width === 390 ? "phone" : "board"}-${lang}-${theme}`);
    await button(page, lang === "en" ? "Add subscription" : "添加订阅").click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, "editor fits phones");
    await shot(page, `editor-${width}-${lang}-${theme}`);
    await context.close();
  }
  assert.deepEqual(errors, [], "no browser errors");
  assert.deepEqual(outside, [], "the app never contacts billing providers");
  console.log("PASS subscriptions money/currencies, renewal dates, CRUD, conflicts, failed writes, read-only, empty state, language/theme/phone matrix");
} finally { await browser.close(); server.close(); }
