import assert from "node:assert/strict";
import { build } from "esbuild";

const load = async (file) => {
  const { outputFiles } = await build({ entryPoints: [new URL(file, import.meta.url).pathname], bundle: true, write: false, format: "esm" });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);
};
const { compile, ExpressionError, readExperiment } = await load("./src/graph-math/expression.ts");
const { initialView, zoom, pointOf, pan } = await load("./src/graph-math/plot.ts");
const params = { a: 3, b: 4, c: -1 };
const value = (source, x = 2) => compile(source).at(x, params);

for (const [source, expected] of [
  ["-x^2", -4], ["(-x)^2", 4], ["2^-2", 0.25], ["2^3^2", 512], ["10-3-2", 5],
  ["1e2 / 4 + .5 + 1.", 26.5], ["sqrt(a^2+b^2)+c", 4], ["log(1000)+ln(e)", 4],
  ["sin(pi/2)+cos(0)", 2], ["1/(1/0)", NaN], ["sqrt(-1)^0", NaN], ["1/x", 0.5],
]) assert.equal(value(source), expected, source);
assert.deepEqual(compile("c+a+a+x").used, ["a", "c"]);

for (const source of ["", "2x", "x.y", "min(1,2)", "x;globalThis.alert(1)", "constructor(0)",
  "x[0]", "1+", "(x", "Infinity", "x = 2", "0x1", "(".repeat(40) + "x" + ")".repeat(40), "1+".repeat(70) + "1", " ".repeat(241)])
  assert.throws(() => compile(source), ExpressionError, source);
assert.throws(() => compile("x + !"), (error) => error.column === 5);

const record = { title: "Wave", expression: "a*sin(x)", ...params, explanation: "Move a." };
assert.deepEqual(readExperiment(record), record);
for (const bad of [{ ...record, a: 11 }, { ...record, b: "1" }, { ...record, expression: "open(x)" }, { ...record, explanation: null }])
  assert.equal(readExperiment(bad), null);
const size = { width: 500, height: 300 };
const anchor = pointOf(initialView, size, 120, 170);
const after = pointOf(zoom(initialView, size, 0.8, 120, 170), size, 120, 170);
assert.ok(Math.abs(anchor.x - after.x) < 1e-10 && Math.abs(anchor.y - after.y) < 1e-10);
assert.deepEqual(pan(initialView, 500, 125, 125), { x: -4, y: 4, span: 16 });
console.log("PASS graph expression allowlist, precedence, finite domain, record validation and viewport");
