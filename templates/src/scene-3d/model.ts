import { Store, myco, type MycoRecord } from "../_lib/myco";
import { Kit } from "../_lib/appkit";
import { clone, readScene, SceneHistory, type SceneData } from "./domain";

export const scenes = new Store<SceneData>("scenes");
export const kit = new Kit([scenes], { quiet: true });
export type SceneRecord = MycoRecord<SceneData>;
export const pending = new Set<string>();
const histories = new Map<string, SceneHistory>(), generations = new Map<string, number>();
let reset = 0;
export function history(id: string) { let h = histories.get(id); if (!h) { h = new SceneHistory(); histories.set(id, h); } return h; }
export async function observe() {
  myco!.data.on(change => {
    if (change.collection === "scenes" && change.op === "delete") {
      generations.set(change.record, (generations.get(change.record) || 0) + 1); histories.delete(change.record);
    }
  });
  myco!.on?.("reset", () => { reset++; histories.clear(); });
}
function apply(row: SceneRecord) {
  const current = scenes.get(row.id);
  if (current && current.version > row.version) return false;
  scenes.rows = [...scenes.rows.filter(r => r.id !== row.id), row]; return true;
}
export async function writeScene(id: string, data: SceneData, version: number, mode: "edit" | "undo" | "redo" = "edit") {
  const clean = readScene(data);
  if (!kit.canEdit || pending.has(id)) throw Error("readonly_or_busy");
  const before = scenes.get(id), generation = generations.get(id) || 0, epoch = reset;
  if ((before?.version || 0) !== version) throw Error("conflict");
  pending.add(id); kit.pending++; kit.emit();
  try {
    const row = await myco!.data.put("scenes", clean, { id, ifVersion: version }) as SceneRecord;
    if (epoch === reset && (generations.get(id) || 0) === generation && (!scenes.get(id) || scenes.get(id)!.version <= row.version)) {
      const h = history(id); h.observe(version);
      if (before) {
        if (mode === "edit") h.committed(readScene(before.data), row.version);
        else h.restored(readScene(before.data), row.version, mode);
      } else h.observe(row.version);
      apply(row);
    }
    kit.failed = false; return row;
  } catch (error) {
    const e = error as { code?: string; latest?: SceneRecord };
    if (e.code === "conflict" && epoch === reset && (generations.get(id) || 0) === generation) {
      try {
        const latest = e.latest || await myco!.data.get("scenes", id) as SceneRecord;
        if (epoch === reset && (generations.get(id) || 0) === generation) apply(latest);
      } catch { /* keep the last confirmed scene and the user's draft */ }
    }
    kit.failed = e.code !== "conflict"; throw error;
  } finally { pending.delete(id); kit.pending--; kit.emit(); }
}
export async function removeScene(id: string, version: number) {
  if (!kit.canEdit || pending.has(id)) throw Error("readonly_or_busy");
  const before = scenes.get(id);
  if (!before || before.version !== version) throw Error("conflict");
  pending.add(id); kit.pending++; kit.emit();
  try {
    await myco!.data.remove("scenes", id, { ifVersion: version });
    if (scenes.get(id) === before) scenes.rows = scenes.rows.filter(r => r.id !== id);
    histories.delete(id); kit.failed = false;
    return clone(before.data);
  } catch (error) { kit.failed = true; throw error; }
  finally { pending.delete(id); kit.pending--; kit.emit(); }
}
