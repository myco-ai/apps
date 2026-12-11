export const GLB_LIMITS = { bytes: 8 * 1024 * 1024, json: 256 * 1024, nodes: 128, draws: 64, triangles: 50_000, vertices: 100_000 };
type Dict = Record<string, any>;
function check(ok: unknown, code = "invalid_glb"): asserts ok { if (!ok) throw Error(code); }
const integer = (n: unknown, max: number): n is number => Number.isSafeInteger(n) && Number(n) >= 0 && Number(n) <= max;
function clean(value: unknown, depth = 0) {
  check(depth <= 24, "glb_limit");
  if (!value || typeof value !== "object") { if (typeof value === "number") check(Number.isFinite(value)); return; }
  for (const [key, item] of Object.entries(value)) {
    check(!["__proto__", "constructor", "prototype"].includes(key));
    check(key !== "uri" && key !== "extensions", "unsupported_glb");
    clean(item, depth + 1);
  }
}
/** Strict, self-contained static GLB subset. Validate bounds before allocating
 * typed arrays in the loader. No textures, decoders, scripts or network URLs. */
export function inspectGLB(buffer: ArrayBuffer): { json: Dict; triangles: number; draws: number } {
  check(buffer.byteLength <= GLB_LIMITS.bytes, "glb_limit");
  check(buffer.byteLength >= 28);
  const view = new DataView(buffer);
  check(view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2 && view.getUint32(8, true) === buffer.byteLength);
  let offset = 12, json: Dict | null = null, binBytes = 0;
  while (offset < buffer.byteLength) {
    check(offset + 8 <= buffer.byteLength);
    const length = view.getUint32(offset, true), type = view.getUint32(offset + 4, true); offset += 8;
    check(length % 4 === 0 && offset + length <= buffer.byteLength);
    if (type === 0x4e4f534a) {
      check(json === null && offset === 20 && length <= GLB_LIMITS.json);
      json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(buffer, offset, length)).trim());
    } else if (type === 0x004e4942) { check(!!json && !binBytes); binBytes = length; }
    else throw Error("unsupported_glb");
    offset += length;
  }
  check(json && json.asset?.version === "2.0");
  clean(json);
  const j = json as Dict;
  check(!j.extensionsUsed?.length && !j.extensionsRequired?.length && !j.images?.length && !j.textures?.length && !j.skins?.length && !j.animations?.length, "unsupported_glb");
  const buffers = j.buffers || [], views = j.bufferViews || [], accessors = j.accessors || [], meshes = j.meshes || [], nodes = j.nodes || [];
  check([buffers, views, accessors, meshes, nodes].every(Array.isArray));
  check(buffers.length === 1 && !buffers[0].uri && integer(buffers[0].byteLength, binBytes));
  check(nodes.length > 0 && nodes.length <= GLB_LIMITS.nodes && views.length <= 512 && accessors.length <= 512 && meshes.length <= GLB_LIMITS.draws, "glb_limit");
  for (const b of views) {
    check(b.buffer === 0 && integer(b.byteOffset || 0, binBytes) && integer(b.byteLength, binBytes) && (b.byteOffset || 0) + b.byteLength <= buffers[0].byteLength);
    check((b.byteOffset || 0) % 4 === 0);
    if (b.byteStride !== undefined) check(integer(b.byteStride, 252) && b.byteStride >= 4 && b.byteStride % 4 === 0);
  }
  const components: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
  const bytes: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  let accessorElements = 0;
  for (const a of accessors) {
    check(!a.sparse && integer(a.bufferView, views.length - 1) && integer(a.count, GLB_LIMITS.vertices), "glb_limit");
    const b = views[a.bufferView], element = components[a.type] * bytes[a.componentType], stride = b.byteStride || element;
    accessorElements += a.count;
    check(accessorElements <= GLB_LIMITS.vertices * 4, "glb_limit");
    check((a.byteOffset || 0) % bytes[a.componentType] === 0);
    check(element > 0 && stride >= element && integer(a.byteOffset || 0, b.byteLength) && (a.byteOffset || 0) + (a.count ? (a.count - 1) * stride + element : 0) <= b.byteLength);
  }
  check(!j.materials || Array.isArray(j.materials) && j.materials.length <= 64, "glb_limit");
  const meshCounts: number[] = []; let primitives = 0;
  for (const mesh of meshes) {
    check(Array.isArray(mesh.primitives) && mesh.primitives.length > 0 && !mesh.weights);
    let count = 0;
    for (const p of mesh.primitives) {
      check(++primitives <= GLB_LIMITS.draws, "glb_limit");
      check((p.mode === undefined || p.mode === 4) && !p.targets && p.attributes && integer(p.attributes.POSITION, accessors.length - 1), "unsupported_glb");
      if (p.material !== undefined) check(integer(p.material, (j.materials?.length || 0) - 1));
      const pos = accessors[p.attributes.POSITION]; check(pos.type === "VEC3" && pos.componentType === 5126);
      check(Object.keys(p.attributes).length <= 4);
      for (const [name, index] of Object.entries(p.attributes)) {
        check(["POSITION", "NORMAL", "TEXCOORD_0", "COLOR_0"].includes(name) && integer(index, accessors.length - 1) && accessors[index].count === pos.count);
        const a = accessors[index];
        check(name === "POSITION" || name === "NORMAL" ? a.type === "VEC3" && a.componentType === 5126 : name === "TEXCOORD_0" ? a.type === "VEC2" && a.componentType === 5126 : ["VEC3", "VEC4"].includes(a.type) && [5121, 5123, 5126].includes(a.componentType));
      }
      if (p.indices !== undefined) check(integer(p.indices, accessors.length - 1) && accessors[p.indices].type === "SCALAR" && [5121, 5123, 5125].includes(accessors[p.indices].componentType));
      const vertices = p.indices === undefined ? pos.count : accessors[p.indices].count;
      check(vertices % 3 === 0); count += vertices / 3;
    }
    meshCounts.push(count);
  }
  const seen = new Set<number>(), visiting = new Set<number>();
  let triangles = 0, draws = 0, vertices = 0;
  const walk = (index: number, depth: number) => {
    check(integer(index, nodes.length - 1) && depth <= 12 && !visiting.has(index) && !seen.has(index));
    seen.add(index); visiting.add(index);
    const n = nodes[index];
    check(n.skin === undefined && n.weights === undefined);
    for (const key of ["matrix", "translation", "rotation", "scale"]) if (n[key] !== undefined) check(Array.isArray(n[key]) && n[key].length === ({ matrix: 16, translation: 3, rotation: 4, scale: 3 } as Dict)[key] && n[key].every((v: unknown) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 10000));
    if (n.mesh !== undefined) {
      check(integer(n.mesh, meshes.length - 1));
      triangles += meshCounts[n.mesh]; draws += meshes[n.mesh].primitives.length;
      for (const p of meshes[n.mesh].primitives) vertices += accessors[p.attributes.POSITION].count;
    }
    check(triangles <= GLB_LIMITS.triangles && draws <= GLB_LIMITS.draws && vertices <= GLB_LIMITS.vertices, "glb_limit");
    if (n.children !== undefined) { check(Array.isArray(n.children)); for (const child of n.children) walk(child, depth + 1); }
    visiting.delete(index);
  };
  check(Array.isArray(j.scenes) && j.scenes.length === 1 && (j.scene ?? 0) === 0);
  const roots = j.scenes[j.scene ?? 0]?.nodes;
  check(Array.isArray(roots)); for (const root of roots) walk(root, 0);
  // Unreferenced nodes are outside this deliberately small preview subset.
  check(seen.size === nodes.length, "unsupported_glb");
  check(draws > 0, "empty_glb");
  return { json: j, triangles, draws };
}
