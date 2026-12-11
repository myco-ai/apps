import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve, extname } from "node:path";
import { chromium } from "playwright";

const root = resolve("dist/official/todo");
const cases = [
  ["broken", "not-a-date"], ["overflow", "2026-02-30"], ["zero_month", "2026-00-10"],
  ["wrong_type", 123], ["valid", "2024-02-29"],
];
const bridge = `<script>
const rows = Object.fromEntries(${JSON.stringify(cases)}.map(([id, due], i) => [id, {id, collection:"tasks", version:1, data:{title:id,due,order:i}}]));
const list = {collection:"list",id:"main",version:1,data:{title:"Dates"}};
window.fixtureRows = rows;
window.myco = {
  ready: Promise.resolve({page:{id:"todo_test",name:"Dates"},me:{name:"tester"}}),
  data: {
    list: async (collection) => ({records: collection === "list" ? [list] : Object.values(rows),seq:0}),
    on: () => () => {},
    put: async (collection, data, {id}) => rows[id] = {id,collection,data,version:(rows[id]?.version || 0) + 1},
  },
};
</script>`;
const server = createServer((req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  const file = resolve(root, "." + pathname);
  if (!file.startsWith(root + "/")) return res.writeHead(404).end();
  try {
    const data = readFileSync(file);
    const ext = extname(file);
    res.writeHead(200, { "Content-Type": ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css" })[ext] || "application/octet-stream" });
    res.end(ext === ".html" ? data.toString().replace("</head>", bridge + "</head>") : data);
  } catch { res.writeHead(404).end(); }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch(process.env.UI_SMOKE_EXECUTABLE ? { executablePath: process.env.UI_SMOKE_EXECUTABLE } : {});
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 820 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/index.html?myco_lang=zh`);
  const rows = page.locator(".td-row");
  await rows.first().waitFor();
  assert.equal(await rows.count(), cases.length, "a malformed record cannot crash the list");
  assert.equal(await rows.locator(".td-due").count(), 1, "only the leap date gets a due label");
  await page.getByRole("button", { name: /^今天/ }).click();
  assert.equal(await rows.count(), 1, "invalid rows do not count as overdue");
  await page.getByRole("button", { name: /^全部/ }).click();
  await rows.first().getByRole("button", { name: "详情" }).click();
  assert.equal(await rows.first().locator('input[type="date"]').inputValue(), "");
  await rows.first().getByRole("button", { name: "今天", exact: true }).click();
  assert.match(await rows.first().locator('input[type="date"]').inputValue(), /^\d{4}-\d{2}-\d{2}$/);
  const quick = page.getByRole("textbox", { name: "添加待办" });
  await quick.fill("跟进报告 13月32日");
  await quick.press("Enter");
  await page.waitForFunction(() => Object.values(window.fixtureRows).some((r) => r.data.title === "跟进报告 13月32日" && r.data.due === null));
  await quick.fill("确认排期 3月15日");
  await quick.press("Enter");
  await page.waitForFunction(() => Object.values(window.fixtureRows).some((r) => r.data.title === "确认排期" && /^\d{4}-03-15$/.test(r.data.due)));
  assert.deepEqual(errors, []);
  console.log("PASS todo renders imported invalid dates, excludes them from Today and allows valid edits");
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
