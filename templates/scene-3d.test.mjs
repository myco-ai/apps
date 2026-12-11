import assert from "node:assert/strict";
import { build } from "esbuild";
const load = async name => {
  const result = await build({ entryPoints: [new URL("./src/scene-3d/" + name + ".ts", import.meta.url).pathname], bundle: true, write: false, format: "esm", platform: "node" });
  return import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
};
const d = await load("domain"), { inspectGLB } = await load("glb");
const scene = { title: "Demo model", note: "", objects: [d.object("box", "o-box", "Block")] };
assert.deepEqual(d.readScene(scene), scene);
assert.deepEqual(d.importJSON(d.sceneJSON(scene)), scene);
assert.notEqual(d.readScene(scene).objects[0], scene.objects[0]);
for (const patch of [{ position: [NaN, 0, 0] }, { position: [51, 0, 0] }, { scale: [0, 1, 1] }, { rotation: [0, Infinity, 0] }, { shader: "arbitrary code" }, { kind: "script" }, { color: "url(https://example.com)" }]) {
  assert.throws(() => d.readScene({ ...scene, objects: [{ ...scene.objects[0], ...patch }] }));
}
assert.throws(() => d.readScene({ ...scene, script: "forbidden" }));
assert.throws(() => d.readScene({ ...scene, objects: Array.from({ length: 65 }, (_, i) => d.object("sphere", "o" + i, "Sphere")) }));
const maximum = { ...scene, objects: Array.from({ length: 64 }, (_, i) => d.object("sphere", "o" + i, "Sphere")) };
assert.equal(d.triangleCount(d.readScene(maximum)), 33792);
const group = d.object("group", "g", "Group"), child = { ...scene.objects[0], parent: "g" };
assert.deepEqual([...d.descendants({ ...scene, objects: [group, child] }, "g")], ["g", "o-box"]);
assert.equal(d.effectiveLocked({ ...scene, objects: [{ ...group, locked: true }, child] }, child.id), true);
assert.throws(() => d.readScene({ ...scene, objects: [{ ...group, parent: "g" }] }));
assert.throws(() => d.readScene({ ...scene, objects: [child] }));
assert.throws(() => d.readScene({ ...scene, objects: [group, { ...child, scale: [10, 10, 10] }, { ...d.object("group", "g2", "Nested"), parent: "g", scale: [10, 10, 10] }, { ...d.object("sphere", "s", "Sphere"), parent: "g2", scale: [10, 10, 10] }] }));
const h = new d.SceneHistory(); h.observe(1); h.committed(scene, 2); assert.equal(h.undo.length, 1);
h.restored({ ...scene, title: "Changed" }, 3, "undo"); assert.equal(h.undo.length, 0); assert.equal(h.redo[0].title, "Changed");
h.observe(4); assert.equal(h.redo.length, 0, "another version invalidates local undo rather than overwriting a collaborator");

function glb(change = value => value, binary = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer) {
  const j = change({ asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], buffers: [{ byteLength: binary.byteLength }], bufferViews: [{ buffer: 0, byteLength: binary.byteLength }], accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3" }] });
  let text = JSON.stringify(j); while (Buffer.byteLength(text) % 4) text += " ";
  const bytes = Buffer.from(text), result = new ArrayBuffer(28 + bytes.length + binary.byteLength), view = new DataView(result);
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, result.byteLength, true);
  view.setUint32(12, bytes.length, true); view.setUint32(16, 0x4e4f534a, true); new Uint8Array(result, 20, bytes.length).set(bytes);
  view.setUint32(20 + bytes.length, binary.byteLength, true); view.setUint32(24 + bytes.length, 0x004e4942, true); new Uint8Array(result, 28 + bytes.length).set(new Uint8Array(binary));
  return result;
}
assert.equal(inspectGLB(glb()).triangles, 1);
const mutate = f => glb(j => { f(j); return j; });
for (const f of [
  j => { j.buffers[0].uri = "https://example.com/model.bin"; },
  j => { j.images = [{ uri: "https://example.com/texture.png" }]; },
  j => { j.extensionsUsed = ["KHR_draco_mesh_compression"]; },
  j => { j.nodes[0].children = [0]; },
  j => { j.nodes.push({ mesh: 0 }); },
  j => { j.nodes[0].skin = 0; },
  j => { j.bufferViews[0].byteLength = 1000000; },
  j => { j.meshes[0].primitives[0].material = 9; },
  j => { j.accessors[0].count = 100000000; },
  j => { j.accessors[0].sparse = { count: 1 }; },
  j => { j.meshes[0].primitives[0].mode = 0; },
  j => { j.meshes[0].primitives[0].attributes.NORMAL = 99; },
  j => { j.animations = [{}]; },
  j => { j.scenes.push({ nodes: [0] }); },
]) assert.throws(() => inspectGLB(mutate(f)));
// These offsets fit inside their buffers; rejection must come from alignment.
for (const change of [j => { j.bufferViews[0].byteOffset = 1; j.bufferViews[0].byteLength = 36; }, j => { j.accessors[0].byteOffset = 1; }]) {
  assert.throws(() => inspectGLB(glb(j => { change(j); return j; }, new ArrayBuffer(40))), /invalid_glb/);
}
assert.throws(() => inspectGLB(new ArrayBuffer(8 * 1024 * 1024 + 1)), /glb_limit/);
const truncated = glb().slice(0, -4); assert.throws(() => inspectGLB(truncated));
console.log("PASS scene whitelist, limits, geometry budget, hierarchy, exports, collaborator-safe history and restricted GLB bounds");
