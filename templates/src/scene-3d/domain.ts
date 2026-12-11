export const MAX_OBJECTS = 64;
export const MAX_SCENE_BYTES = 56 * 1024;
export const KINDS = ["group", "box", "sphere", "cylinder", "cone", "torus", "plane"] as const;
export type Kind = typeof KINDS[number];
export type Vec = [number, number, number];
export type SceneObject = {
  id: string; name: string; kind: Kind; parent: string;
  position: Vec; rotation: Vec; scale: Vec;
  color: string; roughness: number; metalness: number;
  visible: boolean; locked: boolean;
};
export type SceneData = { title: string; note: string; objects: SceneObject[] };
const identifier = (s: unknown): s is string => typeof s === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(s);
const finite = (n: unknown, min: number, max: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
const vector = (v: unknown, min: number, max: number): v is Vec => Array.isArray(v) && v.length === 3 && v.every(n => finite(n, min, max));
const objectKeys = new Set(["id", "name", "kind", "parent", "position", "rotation", "scale", "color", "roughness", "metalness", "visible", "locked"]);
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export function readScene(value: unknown): SceneData {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("invalid_scene");
  const s = value as SceneData;
  if (Object.keys(s).some(key => !["title", "note", "objects"].includes(key))) throw Error("invalid_scene");
  if (typeof s.title !== "string" || !s.title.trim() || s.title.length > 100 || typeof s.note !== "string" || s.note.length > 2000 ||
    !Array.isArray(s.objects) || s.objects.length > MAX_OBJECTS || new TextEncoder().encode(JSON.stringify(value)).length > MAX_SCENE_BYTES) throw Error("invalid_scene");
  const ids = new Map<string, SceneObject>();
  for (const node of s.objects) {
    if (!node || typeof node !== "object" || Object.keys(node).some(k => !objectKeys.has(k)) ||
      !identifier(node.id) || ids.has(node.id) || typeof node.name !== "string" || !node.name.trim() || node.name.length > 80 ||
      !(KINDS as readonly unknown[]).includes(node.kind) || (node.parent !== "" && !identifier(node.parent)) ||
      !vector(node.position, -50, 50) || !vector(node.rotation, -360, 360) || !vector(node.scale, .1, 10) ||
      typeof node.color !== "string" || !/^#[\da-fA-F]{6}$/.test(node.color) || !finite(node.roughness, 0, 1) || !finite(node.metalness, 0, 1) ||
      typeof node.visible !== "boolean" || typeof node.locked !== "boolean") throw Error("invalid_object");
    ids.set(node.id, node);
  }
  for (const node of s.objects) {
    const seen = new Set([node.id]); let parent = node.parent, depth = 0, scale = Math.max(...node.scale);
    while (parent) {
      const p = ids.get(parent);
      if (!p || p.kind !== "group" || seen.has(parent) || ++depth > 4) throw Error("invalid_hierarchy");
      seen.add(parent); scale *= Math.max(...p.scale); parent = p.parent;
    }
    if (scale > 20) throw Error("scale_limit");
  }
  return clone({ title: s.title, note: s.note, objects: s.objects });
}
export function object(kind: Kind, id: string, name: string): SceneObject {
  return { id, name, kind, parent: "", position: [0, .5, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: "#8296a4", roughness: .65, metalness: .05, visible: true, locked: false };
}
export function descendants(scene: SceneData, id: string): Set<string> {
  const all = new Set([id]); let changed = true;
  while (changed) { changed = false; for (const node of scene.objects) if (all.has(node.parent) && !all.has(node.id)) { all.add(node.id); changed = true; } }
  return all;
}
export function effectiveLocked(scene: SceneData, id: string): boolean {
  let node = scene.objects.find(n => n.id === id);
  while (node) { if (node.locked) return true; node = scene.objects.find(n => n.id === node!.parent); }
  return false;
}
export function triangleCount(scene: SceneData) {
  const per: Record<Kind, number> = { group: 0, box: 12, sphere: 528, cylinder: 96, cone: 48, torus: 384, plane: 2 };
  return scene.objects.reduce((n, x) => n + per[x.kind], 0);
}
export function sceneJSON(scene: SceneData): string {
  return JSON.stringify({ format: "myco-scene-3d", version: 1, scene: readScene(scene) }, null, 2);
}
export function importJSON(text: string): SceneData {
  if (new TextEncoder().encode(text).length > MAX_SCENE_BYTES + 1024) throw Error("too_large");
  const value = JSON.parse(text);
  if (value?.format !== "myco-scene-3d" || value.version !== 1) throw Error("invalid_format");
  return readScene(value.scene);
}

/** History belongs to confirmed versions, never optimistic or other people's writes. */
export class SceneHistory {
  undo: SceneData[] = [];
  redo: SceneData[] = [];
  version = 0;
  observe(version: number) { if (this.version !== version) { this.undo = []; this.redo = []; this.version = version; } }
  committed(before: SceneData, version: number) { this.undo.push(clone(before)); if (this.undo.length > 30) this.undo.shift(); this.redo = []; this.version = version; }
  restored(current: SceneData, version: number, direction: "undo" | "redo") {
    const from = direction === "undo" ? this.undo : this.redo, to = direction === "undo" ? this.redo : this.undo;
    from.pop(); to.push(clone(current)); this.version = version;
  }
}
