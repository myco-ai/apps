import assert from "node:assert/strict";
import { build } from "esbuild";

const load = async (file) => {
  const { outputFiles } = await build({ entryPoints: [new URL(file, import.meta.url).pathname], bundle: true, write: false, format: "esm" });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);
};
const { parseProgram, ProgramError, readLevel, simulate, validChallenge, reachable, MAX_STEPS } = await load("./src/code-quest/robot.ts");
const { originals } = await load("./src/code-quest/levels.ts");
const [river, ridge, sensor] = originals("en").map((item) => item.level);
function run(level, source) {
  const execution = simulate(level, parseProgram(source));
  let step = execution.next();
  while (!step.done && !["goal", "blocked", "limit"].includes(step.value.outcome)) step = execution.next();
  return step.value;
}
assert.equal(run(river, "repeat 4 { move }").outcome, "goal");
assert.equal(run(ridge, "repeat 5 { move } left repeat 4 { move }").outcome, "goal");
const path = "repeat 6 { if clear { move } else { right } }";
assert.equal(run(sensor, path).outcome, "goal");
assert.equal(run(sensor, "repeat 3 { move }").outcome, "blocked");
assert.equal(run(sensor, "move").outcome, "finished");
assert.equal(run(river, "right move").outcome, "blocked");
assert.equal(run(river, "repeat 12 { repeat 12 { repeat 12 { right } } }").steps, MAX_STEPS);
const action = simulate(river, parseProgram("repeat 4 {\n move\n}"));
assert.deepEqual([action.next().value.line, action.next().value.line], [1, 2]);
assert.equal(action.next().value.col, 3);
for (const source of ["", "move();", "while clear { move }", "repeat -1 { move }", "repeat 13 { move }",
  "repeat 1.0 { move }", "if clear {}", "if open { move }", "if clear { move } else left", "move ".repeat(101),
  "repeat 1 { ".repeat(7) + "move" + " }".repeat(7), "#".repeat(2401), "process.exit(0)"])
  assert.throws(() => parseProgram(source), ProgramError, source);
assert.throws(() => parseProgram("move\npaint"), (error) => error.line === 2);
assert.equal(parseProgram("# final turn\nleft # extra").length, 1);
const shared = { ...sensor, hints: ["Observe the wall.", "Turn after you reach it."], solution: path };
assert.ok(validChallenge(shared));
assert.equal(validChallenge({ ...shared, solution: "move" }), null);
assert.equal(validChallenge({ ...shared, hints: ["Only one"] }), null);
assert.equal(readLevel({ ...shared, map: shared.map.replace("G", "S") }), null);
assert.equal(readLevel({ ...shared, direction: -1 }), null);
assert.equal(reachable(readLevel({ ...shared, map: "S###\n####\n####\n###G" })), false);
assert.ok(reachable(ridge));
console.log("PASS bounded robot grammar, step execution, outcomes, original levels and solvable agent validation");
