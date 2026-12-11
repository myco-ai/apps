import assert from "node:assert/strict";
import { build } from "esbuild";
const callbacks = [];
let reset;
let nextPut, nextDelete, latest;
globalThis.window = {
  myco: {
    on: (event, callback) => { if (event === "reset") reset = callback; },
    data: {
      on: fn => callbacks.push(fn),
      put: (...args) => nextPut(...args), remove: (...args) => nextDelete(...args), get: async () => latest,
    },
  },
};
const built = await build({ entryPoints: [new URL("./src/subscriptions/model.ts", import.meta.url).pathname], bundle: true, write: false, format: "esm", platform: "node" });
const { plans, kit, pending, writePlan, deletePlan, observeChanges } = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
observeChanges(); observeChanges(); assert.equal(callbacks.length, 1);
const record = (id, version, name) => ({ collection: "subscriptions", id, version, data: { name } });
const event = (id, op) => callbacks.forEach(fn => fn({ collection: "subscriptions", record: id, op, version: 10 }));

plans.rows = [record("a", 1, "original")];
let resolve;
nextPut = () => new Promise(done => { resolve = done; });
const saving = writePlan("a", { name: "mine" }, 1);
assert.equal(pending.has("a"), true);
assert.equal(kit.pending, 1);
plans.rows = [record("a", 3, "newer agent edit")];
resolve(record("a", 2, "mine")); await saving;
assert.equal(plans.get("a").data.name, "newer agent edit", "a late write response cannot replace a newer live record");

plans.rows = [];
const creation = writePlan("new", { name: "created" }, 0);
event("new", "delete");
resolve(record("new", 1, "created")); await creation;
assert.equal(plans.get("new"), null, "a deleted creation is not resurrected by its late acknowledgement");

const resetting = writePlan("reset", { name: "old response" }, 0);
reset(); plans.rows = [];
resolve(record("reset", 1, "old response")); await resetting;
assert.equal(plans.get("reset"), null, "a response from before a feed reset cannot undo its fresh snapshot");

plans.rows = [record("a", 1, "old")];
nextDelete = () => new Promise(done => { resolve = done; });
const removing = deletePlan("a", 1);
event("a", "delete");
plans.rows = [record("a", 1, "newly recreated")];
resolve(true); await removing;
assert.equal(plans.get("a").data.name, "newly recreated", "a late delete response preserves a recreated record");

latest = record("a", 5, "latest server copy");
nextPut = async () => { throw Object.assign(new Error("conflict"), { code: "conflict" }); };
await assert.rejects(writePlan("a", { name: "old draft" }, 1), /conflict/);
assert.equal(plans.get("a").version, 5, "a conflict without an inline record refreshes the current version");
assert.equal(kit.pending, 0); assert.equal(pending.size, 0);
nextPut = async () => { throw Object.assign(new Error("unavailable"), { code: "unavailable" }); };
await assert.rejects(writePlan("a", { name: "unsaved" }, 5), /unavailable/);
assert.equal(plans.get("a").data.name, "latest server copy", "failed saves keep the last confirmed record");
assert.equal(kit.failed, true);
kit.canEdit = false;
await assert.rejects(writePlan("a", { name: "not allowed" }, 5), /readonly/);
console.log("PASS subscription CAS conflicts, failed writes, late acknowledgements and delete/recreate races");
