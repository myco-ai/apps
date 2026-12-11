import { Store, myco, type MycoRecord } from "../_lib/myco";
import { Kit } from "../_lib/appkit";
import { readPreset, type Preset } from "./domain";
export const presets = new Store<Preset>("presets");
export const kit = new Kit([presets], { quiet: true });
export type PresetRecord = MycoRecord<Preset>;
export const pending = new Set<string>();
const generations = new Map<string, number>(); let epoch = 0;
export async function observe() {
  myco!.data.on(c => { if (c.collection === "presets" && c.op === "delete") generations.set(c.record, (generations.get(c.record) || 0) + 1); });
  myco!.on?.("reset", () => { epoch++; });
}
function apply(row: PresetRecord) { const current = presets.get(row.id); if (!current || current.version <= row.version) presets.rows = [...presets.rows.filter(r => r.id !== row.id), row]; }
export async function putPreset(id: string, data: Preset, version: number) {
  const clean = readPreset(data);
  if (!kit.canEdit || pending.has(id)) throw Error("readonly_or_busy");
  const generation = generations.get(id) || 0, beforeEpoch = epoch;
  pending.add(id); kit.pending++; kit.emit();
  try {
    const row = await myco!.data.put("presets", clean, { id, ifVersion: version }) as PresetRecord;
    if (epoch === beforeEpoch && (generations.get(id) || 0) === generation) apply(row);
    kit.failed = false; return row;
  } catch (error) {
    const e = error as { code?: string; latest?: PresetRecord };
    if (e.code === "conflict") {
      try { const row = e.latest || await myco!.data.get("presets", id) as PresetRecord; if (epoch === beforeEpoch && (generations.get(id) || 0) === generation) apply(row); } catch { /* keep the editor's draft */ }
    }
    kit.failed = e.code !== "conflict"; throw error;
  } finally { pending.delete(id); kit.pending--; kit.emit(); }
}
export async function removePreset(id: string, version: number) {
  if (!kit.canEdit || pending.has(id)) throw Error("readonly_or_busy");
  const before = presets.get(id);
  if (!before || before.version !== version) throw Error("conflict");
  pending.add(id); kit.pending++; kit.emit();
  try { await myco!.data.remove("presets", id, { ifVersion: version }); if (presets.get(id) === before) presets.rows = presets.rows.filter(r => r.id !== id); kit.failed = false; }
  catch (error) { kit.failed = true; throw error; }
  finally { pending.delete(id); kit.pending--; kit.emit(); }
}
