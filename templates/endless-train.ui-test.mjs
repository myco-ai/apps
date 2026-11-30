import assert from "node:assert/strict";
import http from "node:http";
import { createReadStream, existsSync, mkdirSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../dist/official/endless-train", import.meta.url));
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp" };
const server = http.createServer((request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (path === "/favicon.ico") return response.writeHead(204).end();
  const file = resolve(root, "." + (path === "/" ? "/index.html" : path));
  if (!file.startsWith(root + sep) || !mime[extname(file)] || !existsSync(file)) {
    response.writeHead(404).end();
    return;
  }
  response.setHeader("Content-Type", mime[extname(file)]);
  createReadStream(file).pipe(response);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
let browser;
const output = process.env.TRAIN_SCREENSHOTS;
try {
  browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    ...(process.env.UI_SMOKE_EXECUTABLE ? { executablePath: process.env.UI_SMOKE_EXECUTABLE } : {}),
  });
  if (output) mkdirSync(output, { recursive: true });

  for (const lang of ["en", "zh"]) {
    const narrow = lang === "zh";
    const page = await browser.newPage({
      viewport: { width: narrow && !output ? 360 : 1200, height: narrow && !output ? 720 : 680 },
      deviceScaleFactor: output ? 2 : 1,
      reducedMotion: "reduce",
      colorScheme: "dark",
    });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    const label = (en, zh) => narrow ? zh : en;
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        document.documentElement.dataset.mycoTheme = "light";
      }, { once: true });
    });
    await page.goto(url + `?myco_lang=${lang}`);
    await page.getByRole("heading", { name: label("Endless Train", "无尽列车") }).waitFor();
    const resume = page.getByRole("button", { name: label("Resume ride", "继续乘车") });
    await resume.waitFor();
    const exterior = page.getByRole("button", { name: label("Exterior", "外景") });
    const windowView = page.getByRole("button", { name: label("Window", "车窗"), exact: true });
    const front = page.getByRole("button", { name: label("Front", "车头"), exact: true });
    const toggleLight = page.getByRole("button", { name: label("Switch to night", "切换到夜晚") });
    const speed = page.getByRole("slider", { name: label("Target speed", "目标车速") });
    const distance = page.locator(".ride-distance strong");
    assert.equal(await exterior.getAttribute("aria-pressed"), "true");
    assert.equal(await distance.textContent(), "0.00");
    assert.equal(await page.locator(".ride-title").evaluate(el => getComputedStyle(el).color), "rgb(31, 35, 40)");
    if (output) await page.screenshot({ path: resolve(output, `${lang}-light.png`) });
    const cameraPixels = () => page.screenshot({ clip: { x: 110, y: 130, width: 120, height: 120 } });
    const initial = await cameraPixels();
    await windowView.click();
    assert.equal(await windowView.getAttribute("aria-pressed"), "true");
    assert.notDeepEqual(await cameraPixels(), initial, "the window camera changed the visible 3D scene");
    await front.click();
    assert.equal(await front.getAttribute("aria-pressed"), "true");
    await exterior.click();
    await page.evaluate(() => { document.documentElement.dataset.mycoTheme = "dark"; });
    await toggleLight.click();
    await page.getByRole("button", { name: label("Switch to day", "切换到白天") }).waitFor();
    assert.equal(await page.locator(".ride-title").evaluate(el => getComputedStyle(el).color), "rgb(243, 243, 244)");
    assert.notDeepEqual(await cameraPixels(), initial, "night changes the rendered scene");
    if (output) await page.screenshot({ path: resolve(output, `${lang}-dark.png`) });
    await page.getByRole("button", { name: label("Hide controls", "隐藏控制") }).click();
    await speed.waitFor({ state: "hidden" });
    await page.keyboard.press("Escape");
    await speed.waitFor({ state: "visible" });
    await speed.focus();
    await page.keyboard.press("End");
    assert.equal(await speed.inputValue(), "144");
    await resume.click();
    const crossing = narrow ? 0.01 : 0.14;
    await page.waitForFunction(value => Number(document.querySelector(".ride-distance strong")?.textContent) >= value, crossing, { timeout: 35_000 });
    await page.getByRole("button", { name: label("Pause ride", "暂停乘车") }).click();
    await page.waitForFunction(() => document.querySelector(".ride-speed strong")?.textContent === "0");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth), true);
    assert.deepEqual(errors, []);
    await page.close();
  }

  const fallback = await browser.newPage();
  await fallback.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === "webgl2" ? null : getContext.call(this, type, ...args);
    };
  });
  await fallback.goto(url + "?myco_lang=en");
  await fallback.getByRole("alert").getByText(/WebGL 2/).waitFor();
  assert.equal(await fallback.getByRole("slider").count(), 0);
  console.log("PASS Endless Train draws in 3D, crosses a section, and supports the cameras, speed, pause, lighting, host theme, narrow layout and WebGL fallback.");
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
