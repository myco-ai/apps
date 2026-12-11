import assert from "node:assert/strict";
import { fixture } from "./graph-math-code-quest-fixture.mjs";

const app = await fixture("graph-math");
const shared = (lang) => ({ id: "wave", data: {
  title: lang === "en" ? "Stretching a sine wave" : "拉伸正弦波",
  expression: "a*sin(b*x)+c",
  a: 2.5, b: 1, c: 0.4,
  explanation: lang === "en"
    ? "Increase a while keeping b and c fixed. Compare the height of the crests and the value at x = 2."
    : "保持 b 和 c 不变，增大 a。比较波峰高度以及 x = 2 时的函数值。",
} });

try {
  {
    const { page, context } = await app.open({ legacy: true, records: [{ id: "bad", data: { ...shared("en").data, title: "Invalid shared expression", expression: "window.alert(1)" } }] });
    const input = page.getByRole("textbox", { name: "Function expression" });
    const table = page.getByRole("table");
    await input.fill("1/x");
    assert.equal(await table.locator("tbody td").nth(3).textContent(), "—");
    assert.equal(await page.getByRole("slider").count(), 0);
    await input.fill("globalThis.alert(1)");
    await page.getByText(/Invalid expression near/).waitFor();
    assert.equal(await page.getByRole("button", { name: "Export PNG" }).isDisabled(), true);
    await input.fill("a*x+c");
    await page.getByRole("slider", { name: "a", exact: true }).focus();
    await page.keyboard.press("End");
    assert.equal(await table.locator("tbody td").nth(4).textContent(), "20.5");
    const columns = () => table.locator("th").allTextContents();
    const original = await columns();
    await page.getByRole("button", { name: "Zoom in" }).click();
    await page.getByRole("button", { name: "Zoom in" }).click();
    assert.notDeepEqual(await columns(), original);
    await page.getByRole("button", { name: "Reset view" }).click();
    assert.deepEqual(await columns(), original);
    const graph = page.locator("canvas");
    const box = await graph.boundingBox();
    await page.mouse.move(box.x + 200, box.y + 140);
    await page.mouse.down();
    await page.mouse.move(box.x + 355, box.y + 140);
    await page.mouse.up();
    assert.notDeepEqual(await columns(), original);
    await graph.hover();
    await page.mouse.wheel(0, -350);
    await graph.focus();
    await page.keyboard.press("ArrowRight");
    const savedColumns = await columns();
    const save = page.getByRole("button", { name: "Save plot" });
    await page.getByRole("textbox", { name: "Local plots" }).fill("A linear test");
    await save.click();
    await page.getByText("Saved on this device.", { exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "A linear test" }).click();
    assert.equal(await input.inputValue(), "a*x+c");
    assert.deepEqual(await columns(), savedColumns);
    assert.equal(await page.getByRole("slider", { name: "a", exact: true }).inputValue(), "10");
    await page.getByRole("button", { name: "Export PNG" }).click();
    await page.waitForFunction(() => window.exported);
    const exported = await page.evaluate(() => window.exported);
    assert.equal(exported.type, "image/png");
    assert.equal(exported.width, 1200);
    assert.ok(exported.height > 56 && exported.size > 1000);
    assert.deepEqual(exported.magic, [137, 80, 78, 71, 13, 10, 26, 10]);
    const topic = page.getByRole("textbox", { name: "What would you like to explore?" });
    const ask = page.getByRole("button", { name: "Ask agent for an experiment" });
    await topic.fill("How does amplitude change a wave?");
    await page.evaluate(() => { window.failNextAgent = true; });
    await ask.click();
    await page.getByText("Request unconfirmed. Check the chat.", { exact: true }).waitFor();
    assert.equal(await topic.inputValue(), "How does amplitude change a wave?");
    await ask.click();
    await page.getByText("Request sent. Your agent’s work will appear here.", { exact: true }).waitFor();
    const requests = await page.evaluate(() => window.agentRequests);
    assert.equal(requests.length, 2);
    assert.match(requests[1], /pg_learning_fixture[\s\S]*experiments[\s\S]*How does amplitude change a wave/);
    await page.evaluate((record) => window.addRecord("experiments", record), shared("en"));
    await page.getByRole("button", { name: "Stretching a sine wave" }).click();
    await page.getByText(/Increase a while/).waitFor();
    assert.equal(await page.getByRole("button", { name: "Invalid shared expression" }).count(), 0);
    await context.close();
  }

  for (const lang of ["zh", "en"]) for (const theme of ["light", "dark"]) for (const width of [1180, 390]) {
    const { page, context } = await app.open({ lang, theme, width, records: [shared(lang)] });
    const name = lang === "en" ? "Function plotter" : "函数画板";
    await page.getByRole("heading", { name, exact: true }).waitFor();
    const curve = page.locator("canvas");
    await app.checkLayout(page);
    const pixel = () => curve.evaluate((canvas) => [...canvas.getContext("2d").getImageData(3, 3, 1, 1).data]);
    const before = await pixel();
    await page.evaluate((next) => window.setTheme(next), theme === "dark" ? "light" : "dark");
    await page.waitForFunction(({ before }) => document.querySelector("canvas").getContext("2d").getImageData(3, 3, 1, 1).data[0] !== before[0], { before });
    await page.evaluate((theme) => window.setTheme(theme), theme);
    await page.waitForFunction(({ before }) => document.querySelector("canvas").getContext("2d").getImageData(3, 3, 1, 1).data[0] === before[0], { before });
    await page.getByRole("button", { name: shared(lang).data.title }).click();
    await page.evaluate(() => document.querySelector("main").scrollTo(0, 0));
    await app.capture(page, `${lang}-${theme}${width === 390 ? "-phone" : ""}`);
    await context.close();
  }
  console.log("PASS graph-math app: parse errors, slider and numeric table, pan and zoom, local restore, PNG, live agent records and 8 appearance layouts");
} finally { await app.close(); }
