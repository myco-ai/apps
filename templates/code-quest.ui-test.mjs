import assert from "node:assert/strict";
import { fixture } from "./graph-math-code-quest-fixture.mjs";

const app = await fixture("code-quest");
const challenge = (lang) => ({ id: "corner", data: {
  title: lang === "en" ? "Night relay" : "夜间中继",
  map: "#####\n#S..#\n###.#\n#..G#\n#####",
  direction: 1,
  intro: lang === "en" ? "Send a signal past the ridge by checking the tile ahead." : "检查前方格子，把信号送过岩壁。",
  hints: lang === "en" ? ["Watch the cell directly ahead.", "Turn right at the end of the corridor."] : ["观察机器人正前方的格子。", "在走廊尽头右转。"],
  solution: "repeat 6 { if clear { move } else { right } }",
} });

try {
  {
    const bad = { id: "bad", data: { ...challenge("en").data, title: "Unsolvable shared level", solution: "move" } };
    const { page, context } = await app.open({ records: [bad] });
    const program = page.getByRole("textbox", { name: "Program editor" });
    const status = page.locator(".quest-status");
    const step = page.getByRole("button", { name: "Step", exact: true });
    const run = page.getByRole("button", { name: "Run", exact: true });
    const stop = page.getByRole("button", { name: "Stop", exact: true });
    const picker = page.getByRole("combobox", { name: "Level", exact: true });
    await program.fill("while true");
    await step.click();
    assert.match(await status.textContent(), /Invalid command on line 1/);
    await program.fill("repeat 4 {\n  move\n}");
    await step.click();
    assert.match(await status.textContent(), /Paused on line 1/);
    await step.click();
    await page.getByRole("img", { name: "Rover at row 3, column 3." }).waitFor();
    await run.click();
    await stop.click();
    const stopped = await status.textContent();
    assert.match(stopped, /Paused on line/);
    await page.waitForTimeout(280);
    assert.equal(await status.textContent(), stopped);
    assert.equal(await program.getAttribute("readonly"), null);
    await run.click();
    await page.getByText("Beacon reached!", { exact: true }).waitFor();
    await page.getByText("Level completed", { exact: true }).waitFor();
    await page.reload();
    await page.getByText("Level completed", { exact: true }).waitFor();
    await program.fill("right move");
    await run.click();
    await page.getByText("The path ahead is blocked.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Reset rover" }).click();
    await page.getByRole("img", { name: "Rover at row 3, column 2." }).waitFor();
    await page.getByRole("textbox", { name: "What would you like to practice?" }).fill("A challenge using a condition");
    await page.getByRole("button", { name: "Ask agent for a challenge" }).click();
    await page.getByText("Request sent. Your agent’s work will appear here.", { exact: true }).waitFor();
    assert.match((await page.evaluate(() => window.agentRequests))[0], /pg_learning_fixture[\s\S]*challenges[\s\S]*A challenge using a condition/);
    await page.evaluate((record) => window.addRecord("challenges", record), challenge("en"));
    await page.getByRole("option", { name: "Night relay" }).waitFor({ state: "attached" });
    assert.equal(await page.getByRole("option", { name: "Unsolvable shared level" }).count(), 0);
    await picker.selectOption({ label: "Night relay" });
    assert.equal(await program.inputValue(), "");
    await page.getByRole("button", { name: "Show hint" }).click();
    await page.getByText("Watch the cell directly ahead.", { exact: true }).waitFor();
    assert.equal(await page.getByText("Turn right at the end of the corridor.", { exact: true }).count(), 0);
    await page.getByRole("button", { name: "Next hint" }).click();
    await page.getByText("Turn right at the end of the corridor.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "New level" }).click();
    await page.getByRole("textbox", { name: "Level name" }).fill("A detour");
    await page.getByRole("button", { name: "Row 1, column 2: ." }).click();
    await page.getByRole("button", { name: "Beacon", exact: true }).click();
    await page.getByRole("button", { name: "Row 2, column 2: ." }).click();
    await page.getByRole("combobox", { name: "Starting direction" }).selectOption("2");
    await page.getByRole("button", { name: "Save level" }).click();
    await picker.waitFor();
    await page.reload();
    await picker.selectOption({ label: "A detour" });
    await program.fill("move left move");
    await run.click();
    await page.getByText("Beacon reached!", { exact: true }).waitFor();
    await page.getByText("Level completed", { exact: true }).waitFor();
    await context.close();
  }

  for (const lang of ["zh", "en"]) for (const theme of ["light", "dark"]) for (const width of [1180, 390]) {
    const { page, context } = await app.open({ lang, theme, width, records: [challenge(lang)] });
    await page.getByRole("heading", { name: lang === "en" ? "Code Quest" : "编程闯关", exact: true }).waitFor();
    await page.locator("#quest-level").selectOption("sensor");
    await app.checkLayout(page);
    const step = page.getByRole("button", { name: lang === "en" ? "Step" : "单步", exact: true });
    for (let i = 0; i < 5; i++) await step.click();
    await page.getByRole("button", { name: lang === "en" ? "Show hint" : "查看提示" }).click();
    await page.evaluate(() => document.querySelector("main").scrollTo(0, 0));
    await app.capture(page, `${lang}-${theme}${width === 390 ? "-phone" : ""}`);
    await context.close();
  }
  console.log("PASS code-quest app: invalid program, step/run/stop/reset, collisions, goal, local progress and level editor, agent validation and hints, 8 appearance layouts");
} finally { await app.close(); }
