// The read-later app's pure helpers: the address identity every client
// (this page, the share targets, the agents' tools) must agree on, reading
// time and splitting long texts into records.
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
const load = async (file) => {
  const source = fs.readFileSync(new URL(file, import.meta.url), "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(output).toString("base64"));
};
const { cleanUrl, normalizeUrl, articleId, countWords, readingMinutes, splitText, snapToWords, PART_CHARS } = await load("./src/read-later/url.ts");

// Shared vectors (mirrored by the host's Go port).
const vectors = [
  ["https://www.Example.com/a/b/?utm_source=x&b=2&a=1#top", "example.com/a/b?a=1&b=2"],
  ["example.com", "example.com"],
  ["http://example.com:80/", "example.com"],
  ["https://news.example.org:8443/x/?fbclid=1", "news.example.org:8443/x"],
  ["https://example.com/p?q=a%20b", "example.com/p?q=a%20b"],
  ["  https://example.com/p?q=a+b  ", "example.com/p?q=a%20b"],
  ["https://example.com:443/x?GCLID=1&z=1&z=0", "example.com/x?z=1&z=0"],
  ["http://localhost:8080/a/", "localhost:8080/a"],
];
for (const [input, want] of vectors) assert.equal(normalizeUrl(input), want, input);
assert.equal(await articleId("example.com"), "rl-0caaf24ab1");
assert.equal(await articleId("https://www.example.com/#x"), await articleId("http://example.com"));
const ids = {};
for (const [input] of vectors) ids[input] = await articleId(input);
if (process.env.PRINT_VECTORS) console.log(JSON.stringify(ids, null, 1));

// Only web addresses are saved.
for (const bad of ["", "   ", "mailto:a@example.com", "javascript:alert(1)", "a@example.com", "https://user:pw@example.com/", "ftp://example.com/x", "notaurl"])
  assert.equal(cleanUrl(bad), null, bad);
assert.equal(cleanUrl("example.com/a"), "https://example.com/a");
assert.equal(cleanUrl("example.com:8080/a"), "https://example.com:8080/a");

// Reading time: Latin words and CJK characters.
assert.deepEqual(countWords("Slow reading, done well. 慢慢读"), { cjk: 3, latin: 4, words: 7 });
assert.equal(readingMinutes("word ".repeat(2300)), 10);
assert.equal(readingMinutes("字".repeat(4000)), 10);
assert.equal(readingMinutes(""), 1);

// Long texts split at paragraph breaks, every part within a record.
const paras = Array.from({ length: 300 }, (_, i) => `Paragraph ${i} ` + "x".repeat(200));
const parts = splitText(paras.join("\n\n"));
assert(parts.length > 1 && parts.every((p) => p.length <= PART_CHARS));
assert.equal(parts.join("\n\n"), paras.join("\n\n"));
assert.deepEqual(splitText(""), [""]);
const huge = splitText("y".repeat(PART_CHARS * 2 + 5));
assert.equal(huge.length, 3);
assert.equal(huge.join(""), "y".repeat(PART_CHARS * 2 + 5));
// Highlights take whole words: a selection ending in "alr" takes "already".
const line = "name the problem in terms the reader already uses. 慢慢读书";
const snap = (a, b) => { const [s, e] = snapToWords(line, a, b); return line.slice(s, e); };
assert.equal(snap(0, line.indexOf("already") + 3), "name the problem in terms the reader already");
assert.equal(snap(line.indexOf("roblem"), line.indexOf("roblem") + 3), "problem");
assert.equal(snap(line.indexOf("uses"), line.indexOf("uses") + 5), "uses.");
assert.equal(snap(line.indexOf("慢"), line.indexOf("慢") + 2), "慢慢", "CJK keeps the exact selection");
console.log("PASS read-later address identity, shared vectors, reading time, text parts and word snapping");
