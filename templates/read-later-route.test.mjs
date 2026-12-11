import assert from "node:assert/strict";
import { build } from "esbuild";

const built = await build({ entryPoints: [new URL("./src/read-later/route.ts", import.meta.url).pathname], bundle: true, write: false, format: "esm", platform: "node" });
const { readingFragment, readingRoute, readingLink, resolveReadingRoute } = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
const articles = [{ id: "rl-demo", data: {} }, { id: "rl-other", data: {} }];
const highlights = [{ id: "hl-first", data: { article: "rl-demo" } }, { id: "hl-other", data: { article: "rl-other" } }];

assert.equal(readingRoute(""), null);
assert.equal(readingRoute("#"), null);
for (const highlight of [undefined, "hl-first"]) {
  const fragment = readingFragment("rl-demo", highlight);
  const route = readingRoute(fragment);
  assert.deepEqual(route, { article: "rl-demo", ...(highlight ? { highlight } : {}) });
  assert.deepEqual(resolveReadingRoute(route, articles, highlights), route);
  const url = readingLink("https://workspace.example/pages/pg_demo", "rl-demo", highlight);
  assert.equal(new URL(url).hash, fragment);
}
assert.throws(() => resolveReadingRoute({ article: "missing" }, articles, highlights), /article_not_found/);
assert.throws(() => resolveReadingRoute({ article: "rl-demo", highlight: "missing" }, articles, highlights), /highlight_not_found/);
assert.throws(() => resolveReadingRoute({ article: "rl-demo", highlight: "hl-other" }, articles, highlights), /highlight_not_found/);
for (const fragment of ["#other?id=rl-demo", "#article", "#article?id=", "#article?id=rl-demo&id=rl-other", "#article?id=rl-demo&highlight=", "#article?id=rl-demo&highlight=hl-first&highlight=hl-other", "#article?id=rl-demo&url=https://example.com", "#article?id=%00", "#article?id=%ZZ", "#article?id=a%2Fb", "#article?id=" + "x".repeat(129), "#article?\nid=rl-demo"]) {
  assert.throws(() => readingRoute(fragment), undefined, fragment);
}
for (const url of ["http://127.0.0.1:9000/apps/pg_demo", "https://workspace.example/pages/pg_demo?token=example", "https://user:example@workspace.example/pages/pg_demo", "javascript:alert(1)"]) {
  assert.throws(() => readingLink(url, "rl-demo"), undefined, url);
}
console.log("PASS read-later article/highlight routes, record ownership, missing targets and canonical links");
