// The grid of Table and Base, in light and dark: what is selected must stay
// readable. The grid is a canvas, so the colours are read from its pixels.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium } from "playwright";
import { hostPath } from "./test-paths.mjs";

const bridge = readFileSync(hostPath("internal/console/pagebridge.js"), "utf8");
const APPS = ["table", "base"];
const homeOf = (app) => new URL(`../dist/official/${app}/`, import.meta.url);
const recordsOf = Object.fromEntries(APPS.map((app) => [app, Object.entries(JSON.parse(readFileSync(new URL("sample.json", homeOf(app)), "utf8")))
  .flatMap(([collection, entries]) => entries.map(({ id, ...data }) => ({ collection, id, data, version: 1 })))]));

const outer = `
const params = new URLSearchParams(location.search);
const frame = document.querySelector("iframe");
addEventListener("message", async (event) => {
  const { id, method, args, myco } = event.data || {};
  if (event.source !== frame.contentWindow || event.origin !== location.origin || myco !== "call") return;
  const reply = (payload) => event.source.postMessage({ myco: "result", id, ...payload }, event.origin);
  if (method === "ready") return reply({ value: { page: { id: "pg_example" }, me: { name: "test", can_edit: true },
    preferences: { theme: params.has("dark") ? "dark" : "light", language: "zh" } } });
  const response = await fetch("/data/" + params.get("app"), { method: "POST", body: JSON.stringify({ method, args }) });
  reply(await response.json());
});
frame.src = "/app/" + params.get("app") + "/";`;
const mime = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".json": "application/json" };
const server = createServer(async (req, res) => {
  const route = new URL(req.url, "http://local").pathname;
  if (route === "/") return res.writeHead(200, { "content-type": "text/html" }).end("<style>html,body,iframe{width:100%;height:100%;margin:0;border:0;display:block}</style><iframe></iframe><script src='/host.js'></script>");
  if (route === "/host.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(outer);
  if (route === "/bridge.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(bridge);
  const [, kind, app, ...rest] = route.split("/");
  if (kind === "app" && APPS.includes(app)) {
    const name = rest.join("/") || "index.html";
    let data;
    try { data = readFileSync(new URL(name, homeOf(app))); } catch { return res.writeHead(404).end(); }
    if (name === "index.html") data = data.toString().replace("<head>", '<head><script src="/bridge.js"></script>');
    return res.writeHead(200, { "content-type": mime[name.slice(name.lastIndexOf("."))] || "application/octet-stream" }).end(data);
  }
  if (kind === "data") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { method, args } = JSON.parse(Buffer.concat(chunks));
    const value = method === "data.list" ? { records: recordsOf[app], seq: 1 }
      : method === "data.put" ? { collection: args.collection, id: args.id, data: args.data, version: (args.ifVersion || 0) + 1 } : true;
    return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ value }));
  }
  res.writeHead(404).end();
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}`;

/** How the header of the column at x reads, from the canvas' pixels: its
 *  name on its ground, and its icon's plate and glyph. */
const readHeader = (cells, x) => {
  // (the grid draws its header on a second canvas, over the cells')
  const canvas = [...cells.parentElement.querySelectorAll("canvas")].find((c) => c !== cells);
  const ratio = canvas.width / canvas.getBoundingClientRect().width;
  const g = canvas.getContext("2d");
  const px = (x, y, w, h) => g.getImageData(Math.round(x * ratio), Math.round(y * ratio), Math.round(w * ratio), Math.round(h * ratio)).data;
  const lum = ([r, gr, b]) => [r, gr, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05); };
  const colours = (data) => {
    const count = new Map();
    for (let i = 0; i < data.length; i += 4) { const k = `${data[i]},${data[i + 1]},${data[i + 2]}`; count.set(k, (count.get(k) || 0) + 1); }
    return [...count].sort((a, b) => b[1] - a[1]).map(([k]) => k.split(",").map(Number));
  };
  // (the column with x in it: out from there to where the colour ends)
  const edge = (at) => px(at, 3, 1 / ratio, 1 / ratio).slice(0, 3).join(",");
  let from = x, to = x;
  while (from > 0 && edge(from - 1) === edge(x)) from--;
  while (to < canvas.width / ratio && edge(to) === edge(x)) to++;
  const bg = edge(from).split(",").map(Number);
  const best = (list, against) => Math.max(...list.map((c) => contrast(c, against)));
  const icon = colours(px(from + 9, 9, 20, 20)).filter((c) => c.join() !== bg.join());
  return { from, to, bg, text: best(colours(px(from + 36, 6, to - from - 70, 26)), bg), plate: icon.length ? contrast(icon[0], bg) : 0, glyph: icon.length ? best(icon, icon[0]) : 0 };
};

const browser = await chromium.launch({ args: ["--no-sandbox"], ...(process.env.UI_SMOKE_EXECUTABLE ? { executablePath: process.env.UI_SMOKE_EXECUTABLE } : {}) });
const artifacts = new URL("../artifacts/table/", import.meta.url);
mkdirSync(artifacts, { recursive: true });
const errors = [];
try {
  for (const app of APPS) for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 620 }, deviceScaleFactor: 2, colorScheme: "light", locale: "zh-CN", timezoneId: "UTC" });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${url}/?app=${app}${theme === "dark" ? "&dark" : ""}`);
    const canvas = page.frameLocator("iframe").getByTestId("data-grid-canvas");
    await canvas.waitFor();
    await page.waitForTimeout(600); // (icons are decoded after the first draw)
    const box = await canvas.boundingBox();
    const shot = (name) => page.screenshot({ path: new URL(`${app}-${theme}-${name}.png`, artifacts).pathname });
    // The second column, by its header: the whole column is selected.
    await page.mouse.click(box.x + 330, box.y + 19);
    await page.waitForTimeout(400);
    await shot("column-hover");
    const hovered = await canvas.evaluate(readHeader, 330);
    await page.mouse.move(box.x + 330, box.y + box.height - 20);
    await page.waitForTimeout(400);
    await shot("column");
    const still = await canvas.evaluate(readHeader, 330);
    for (const [when, seen] of [["pointed at", hovered], ["at rest", still]]) {
      const what = `${app}, ${theme}, a selected column's header ${when}: ${JSON.stringify(seen)}`;
      console.log(what);
      assert.ok(seen.to - seen.from > 80, `the column's header was not found; ${what}`);
      assert.ok(seen.text >= 4.5, `its name is hard to read; ${what}`);
      assert.ok(seen.plate >= 3 && seen.glyph >= 3, `its type icon is hard to make out; ${what}`);
    }
    await page.mouse.click(box.x + 330, box.y + 38 + 54);
    await page.waitForTimeout(300);
    await shot("cell");
    await page.mouse.click(box.x + 14, box.y + 38 + 54);
    await page.waitForTimeout(300);
    await shot("row");
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log("PASS the selected column, cell and row in Table and Base");
} finally {
  await browser.close();
  server.close();
}
