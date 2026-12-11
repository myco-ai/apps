import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { chromium } from "playwright";
import { hostPath } from "./test-paths.mjs";

const root = resolve("dist/official/focus");
const output = resolve(process.env.FOCUS_SHOTS || "templates/focus-shots");
mkdirSync(output, { recursive: true });
const host = readFileSync(hostPath("internal/console/pages.go"), "utf8");
const csp = host.match(/const pageCSP = ([\s\S]*?)\n\n/)[1].match(/"[^"]*"/g).map((part) => JSON.parse(part)).join("");
const baseTime = Date.parse("2026-12-12T12:00:00Z");
const minute = 60_000;
const server = createServer((request, response) => {
  const file = resolve(root, "." + new URL(request.url, "http://localhost").pathname);
  if (!file.startsWith(root + "/")) return response.writeHead(404).end();
  try {
    const body = readFileSync(file);
    response.writeHead(200, {
      "Content-Type": ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css" })[extname(file)] || "application/octet-stream",
      "Content-Security-Policy": csp,
    }).end(body);
  } catch { response.writeHead(404).end(); }
});
await new Promise((onListening) => server.listen(0, "127.0.0.1", onListening));
const url = `http://127.0.0.1:${server.address().port}/index.html`;
const browser = await chromium.launch(process.env.UI_SMOKE_EXECUTABLE ? { executablePath: process.env.UI_SMOKE_EXECUTABLE } : {});
const errors = [];

async function open({ lang = "en", theme = "light", width = 1200, seeded = false, legacy = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: width < 600 ? 840 : 860 },
    deviceScaleFactor: Number(process.env.SHOT_SCALE || 1),
    colorScheme: theme === "dark" ? "light" : "dark",
    timezoneId: "UTC",
  });
  const sample = {
    version: 1,
    active: { id: "preview", title: lang === "en" ? "Draft the onboarding outline" : "起草新人入职提纲", duration: 25 * minute, elapsed: 8 * minute, startedAt: baseTime - 22 * minute, resumedAt: null },
    sessions: Array.from({ length: 5 }, (_, i) => ({
      id: String(i), elapsed: [25, 50, 15, 25, 25][i] * minute,
      endedAt: baseTime - [0.08, 1, 3, 4, 6][i] * 86_400_000, complete: true,
      title: (lang === "en" ? ["Write project proposal", "Review release notes", "Refine support responses", "Map team milestones", "Organize research"] : ["写项目提案", "审阅发布说明", "优化支持回复", "梳理团队里程碑", "整理调研资料"])[i],
      note: i === 0 ? lang === "en" ? "Next time, block out the outline before polishing the details." : "下一次先搭好提纲，再打磨细节。" : "",
    })),
  };
  await context.addInitScript(({ baseTime, lang, theme, seeded, sample, legacy }) => {
    const NativeDate = Date;
    const clock = () => Number(sessionStorage.getItem("time") || baseTime);
    const restoreAt = Number(new URLSearchParams(location.search).get("restore_at"));
    if (restoreAt > clock()) sessionStorage.setItem("time", String(restoreAt));
    window.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [clock()])); }
      static now() { return clock(); }
    };
    window.advance = (time) => { sessionStorage.setItem("time", String(clock() + time)); dispatchEvent(new Event("focus")); };
    window.snapshot = () => JSON.parse(localStorage.getItem("focus-fixture") || "null");
    const context = { page: { id: "pg_focus_fixture", name: "Focus" }, me: { name: "alex", can_edit: false }, preferences: { language: lang, theme } };
    const preference = new Set();
    window.myco = {
      features: ["preferences"], preferences: context.preferences, ready: Promise.resolve(context),
      on: (event, cb) => { if (event === "preferences") preference.add(cb); return () => preference.delete(cb); },
    };
    if (!legacy) window.myco.storage = {
      get: async () => {
        if (sessionStorage.getItem("read-error")) throw new Error("Read failed");
        return window.snapshot() || (seeded ? sample : null);
      },
      set: async (_key, value) => {
        if (sessionStorage.getItem("write-error")) throw new Error("Write failed");
        localStorage.setItem("focus-fixture", JSON.stringify(value));
      },
    };
    window.updateTheme = (theme) => {
      window.myco.preferences = { language: lang, theme };
      document.documentElement.dataset.mycoTheme = theme;
      preference.forEach((cb) => cb(window.myco.preferences));
    };
    document.addEventListener("DOMContentLoaded", () => window.updateTheme(theme));
  }, { baseTime, lang, theme, seeded, sample, legacy });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url + "?myco_lang=" + lang);
  await page.getByRole("heading", { name: lang === "en" ? "Focus timer" : "专注计时", exact: true }).waitFor();
  return { page, context };
}

const advance = (page, time) => page.evaluate((ms) => window.advance(ms), time);
const clock = async (page, value) => page.waitForFunction((text) => document.querySelector(".focus-clock")?.textContent === text, value);
const stored = async (page, kind) => page.waitForFunction((phase) => {
  const state = window.snapshot();
  if (!state) return false;
  return phase === "running" ? state.active?.resumedAt > 0 : phase === "paused" ? state.active?.resumedAt === null : state.active === null;
}, kind);

try {
  {
    const { page, context } = await open();
    await page.getByRole("button", { name: "Start focusing" }).waitFor();
    await page.getByRole("textbox", { name: "What are you working on? (optional)" }).fill("Write a handoff");
    await page.getByRole("button", { name: "Start focusing" }).click();
    await stored(page, "running");
    await advance(page, 5 * minute);
    await clock(page, "20:00");
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    await stored(page, "paused");
    await advance(page, 60 * minute);
    await page.reload();
    await clock(page, "20:00");
    await page.getByRole("button", { name: "Resume", exact: true }).click();
    await stored(page, "running");
    await advance(page, 3 * minute);
    await page.reload();
    await clock(page, "17:00");
    await page.goto(url + "?myco_lang=en&restore_at=" + (baseTime + 113 * minute));
    await stored(page, "ended");
    await page.getByText("Focus session complete", { exact: true }).waitFor();
    let snapshot = await page.evaluate(() => window.snapshot());
    assert.equal(snapshot.sessions.length, 1);
    assert.equal(snapshot.sessions[0].elapsed, 25 * minute);
    assert.equal(snapshot.sessions[0].endedAt, baseTime + 85 * minute);
    assert.equal(await page.locator(".focus-metrics strong").allTextContents().then((values) => values.join("/")), "25 minutes/25 minutes/1");
    await page.reload();
    assert.equal((await page.evaluate(() => window.snapshot())).sessions.length, 1);
    await page.getByRole("button", { name: "Add reflection" }).click();
    await page.getByRole("textbox", { name: "Reflection notes" }).fill("Start earlier tomorrow.");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.waitForFunction(() => window.snapshot().sessions[0].note === "Start earlier tomorrow.");
    await page.reload();
    await page.getByText("Start earlier tomorrow.", { exact: true }).waitFor();

    await page.evaluate(() => sessionStorage.setItem("read-error", "1"));
    await page.reload();
    await page.getByText("The timer records could not be loaded.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Start focusing" }).count(), 0);
    await page.evaluate(() => sessionStorage.removeItem("read-error"));
    await page.getByRole("button", { name: "Retry" }).click();
    await page.getByText("Start earlier tomorrow.", { exact: true }).waitFor();

    // A failed write is visible and retry saves the same in-memory timer.
    await page.evaluate(() => sessionStorage.setItem("write-error", "1"));
    await page.getByRole("button", { name: "Start focusing" }).click();
    await page.getByRole("alert").waitFor();
    await page.evaluate(() => sessionStorage.removeItem("write-error"));
    await page.getByRole("button", { name: "Retry" }).click();
    await stored(page, "running");
    await advance(page, 2 * minute);
    await page.getByRole("button", { name: "End and log" }).click();
    await stored(page, "ended");
    snapshot = await page.evaluate(() => window.snapshot());
    assert.equal(snapshot.sessions[0].complete, false);
    assert.equal(snapshot.sessions[0].elapsed, 2 * minute);
    await context.close();
  }
  {
    const { page, context } = await open({ legacy: true, lang: "zh", width: 390 });
    await page.getByRole("button", { name: "开始专注", exact: true }).click();
    await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.startsWith("myco:pg_focus_fixture:")));
    await advance(page, 4 * minute);
    await page.reload();
    await clock(page, "21:00");
    await context.close();
  }
  for (const lang of ["en", "zh"]) for (const theme of ["light", "dark"]) {
    const { page, context } = await open({ lang, theme, seeded: true });
    await clock(page, "17:00");
    const before = await page.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor);
    assert.equal(before, theme === "dark" ? "rgb(31, 31, 31)" : "rgb(255, 255, 255)");
    await page.screenshot({ path: join(output, `focus-${lang}-${theme}.png`) });
    await page.setViewportSize({ width: 390, height: 840 });
    assert.equal(await page.locator(".focus-app").evaluate((el) => el.scrollWidth <= el.clientWidth), true);
    assert.equal(await page.locator(".focus-grid").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length), 1);
    await page.getByRole("button", { name: lang === "en" ? "Resume" : "继续", exact: true }).waitFor();
    await page.screenshot({ path: join(output, `focus-${lang}-${theme}-phone.png`) });
    await page.evaluate((next) => window.updateTheme(next), theme === "dark" ? "light" : "dark");
    assert.notEqual(await page.locator("body").evaluate((body) => getComputedStyle(body).backgroundColor), before);
    await context.close();
  }
  assert.deepEqual(errors, []);
  console.log("PASS focus pause and reload, elapsed deadline recovery and deduplication, reflections, write retry, legacy storage and bilingual responsive themes");
} finally {
  await browser.close();
  await new Promise((onClose) => server.close(onClose));
}
