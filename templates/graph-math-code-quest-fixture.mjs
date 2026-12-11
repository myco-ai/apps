import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright";
import { hostPath } from "./test-paths.mjs";

export async function fixture(app) {
  const root = resolve("dist/official", app);
  const host = readFileSync(hostPath("internal/console/pages.go"), "utf8");
  const csp = host.match(/const pageCSP = ([\s\S]*?)\n\n/)[1].match(/"[^"]*"/g).map((part) => JSON.parse(part)).join("");
  const server = createServer((request, response) => {
    const file = resolve(root, "." + new URL(request.url, "http://localhost").pathname);
    if (!file.startsWith(root + "/")) return response.writeHead(404).end();
    try {
      const bytes = readFileSync(file);
      const type = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" }[extname(file)];
      response.writeHead(200, { "Content-Type": type || "application/octet-stream", "Content-Security-Policy": csp }).end(bytes);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const browser = await chromium.launch(process.env.UI_SMOKE_EXECUTABLE ? { executablePath: process.env.UI_SMOKE_EXECUTABLE } : {});
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  const errors = [];

  async function open({ lang = "en", theme = "light", width = 1180, records = [], legacy = false, agent = true } = {}) {
    const context = await browser.newContext({
      viewport: { width, height: 850 },
      deviceScaleFactor: Number(process.env.SHOT_SCALE || 1),
      colorScheme: theme === "dark" ? "light" : "dark",
    });
    await context.addInitScript(({ lang, theme, records, legacy, agent, app }) => {
      const handlers = new Set();
      const events = new Set();
      const preferences = { language: lang, theme };
      window.myco = {
        features: ["preferences"], preferences,
        ready: Promise.resolve({ page: { id: "pg_learning_fixture", name: app }, me: { name: "alex" }, preferences }),
        on: (event, callback) => { if (event === "preferences") events.add(callback); return () => events.delete(callback); },
        data: {
          list: async () => ({ records, seq: 1 }),
          on: (callback) => { handlers.add(callback); return () => handlers.delete(callback); },
        },
        download: async (name, value, type) => {
          const bytes = new Uint8Array(await value.arrayBuffer());
          const view = new DataView(bytes.buffer);
          window.exported = { name, type, size: bytes.length, magic: Array.from(bytes.slice(0, 8)), width: view.getUint32(16), height: view.getUint32(20) };
        },
      };
      if (agent) window.myco.send = async (body) => {
        window.agentRequests = [...(window.agentRequests ?? []), body];
        if (window.failNextAgent) { window.failNextAgent = false; throw Error("no confirmation"); }
        return { id: "fixture-task" };
      };
      if (!legacy) window.myco.storage = {
        get: async (key) => JSON.parse(localStorage.getItem(key) || "null"),
        set: async (key, value) => localStorage.setItem(key, JSON.stringify(value)),
      };
      window.addRecord = (collection, record) => {
        records.push(record);
        handlers.forEach((callback) => callback({ collection, record: record.id, op: "put", version: 1 }));
      };
      window.setTheme = (next) => {
        preferences.theme = next;
        document.documentElement.dataset.mycoTheme = next;
        events.forEach((callback) => callback(preferences));
      };
      document.addEventListener("DOMContentLoaded", () => window.setTheme(theme));
    }, { lang, theme, records, legacy, agent, app });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(url + "?myco_lang=" + lang);
    await page.getByRole("heading", { level: 1 }).waitFor();
    return { page, context };
  }

  return {
    open,
    async checkLayout(page) {
      assert.ok(await page.evaluate(() => [...document.querySelectorAll("main, main section")].every((node) => {
        const bounds = node.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= innerWidth + 1;
      })), "application panels fit without page-level horizontal overflow");
      const canvas = page.locator("canvas");
      await page.waitForFunction(() => {
        const canvas = document.querySelector("canvas");
        const pixel = canvas.getContext("2d").getImageData(3, 3, 1, 1).data;
        return pixel[3] === 255;
      });
      assert.ok((await canvas.boundingBox()).width > 240, "canvas has useful area");
    },
    async capture(page, suffix) {
      if (!process.env.LEARNING_SHOTS) return;
      mkdirSync(process.env.LEARNING_SHOTS, { recursive: true });
      await page.screenshot({ path: join(process.env.LEARNING_SHOTS, `${app}-${suffix}.png`) });
    },
    async close() {
      await browser.close();
      await new Promise((done) => server.close(done));
      assert.deepEqual(errors, []);
    },
  };
}
