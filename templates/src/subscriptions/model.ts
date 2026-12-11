import { Store, myco, type MycoRecord } from "../_lib/myco";
import { Kit } from "../_lib/appkit";
import type { Subscription } from "./domain";

export const plans = new Store<Subscription>("subscriptions");
export const kit = new Kit([plans], { quiet: true });
export type PlanRecord = MycoRecord<Subscription>;
export const pending = new Set<string>();
const deletions = new Map<string, number>();
let observing = false;
let resetGeneration = 0;

/** Track delete events even when a pending creation has no local row yet. */
export function observeChanges() {
  if (observing) return;
  observing = true;
  myco!.data.on(change => {
    if (change.collection === "subscriptions" && change.op === "delete") deletions.set(change.record, (deletions.get(change.record) || 0) + 1);
  });
  myco!.on?.("reset", () => { resetGeneration++; });
}

function apply(record: PlanRecord) {
  const current = plans.get(record.id);
  if (current && current.version > record.version) return;
  plans.rows = [...plans.rows.filter(row => row.id !== record.id), record];
}

/** Keep unsuccessful writes out of totals. A form's original version is
 * mandatory, so a late save cannot overwrite another person's edits. */
export async function writePlan(id: string, data: Subscription, version: number): Promise<PlanRecord> {
  if (!kit.canEdit || pending.has(id)) throw Error("readonly_or_busy");
  const generation = deletions.get(id) || 0;
  const reset = resetGeneration;
  pending.add(id); kit.pending++; kit.emit();
  try {
    const record = await myco!.data.put("subscriptions", data, { id, ifVersion: version }) as PlanRecord;
    if ((deletions.get(id) || 0) === generation && resetGeneration === reset) apply(record);
    kit.failed = false;
    return record;
  } catch (error) {
    const e = error as { code?: string; latest?: PlanRecord };
    if (e.code === "conflict" && (deletions.get(id) || 0) === generation && resetGeneration === reset) {
      if (e.latest) apply(e.latest);
      else {
        try {
          const latest = await myco!.data.get("subscriptions", id) as PlanRecord;
          if ((deletions.get(id) || 0) === generation && resetGeneration === reset) apply(latest);
        } catch { /* keep the draft; a failed refresh is not a successful write */ }
      }
    }
    kit.failed = e.code !== "conflict";
    throw error;
  } finally { pending.delete(id); kit.pending--; kit.emit(); }
}

export async function deletePlan(id: string, version: number) {
  if (!kit.canEdit || pending.has(id)) throw Error("readonly_or_busy");
  const original = plans.get(id);
  const generation = deletions.get(id) || 0;
  const reset = resetGeneration;
  pending.add(id); kit.pending++; kit.emit();
  try {
    await myco!.data.remove("subscriptions", id, { ifVersion: version });
    const current = plans.get(id);
    if (current === original && current?.version === version) plans.rows = plans.rows.filter(row => row.id !== id);
    kit.failed = false;
  } catch (error) {
    const e = error as { code?: string; latest?: PlanRecord };
    if (e.code === "conflict" && (deletions.get(id) || 0) === generation && resetGeneration === reset) {
      if (e.latest) apply(e.latest);
      else {
        try {
          const latest = await myco!.data.get("subscriptions", id) as PlanRecord;
          if ((deletions.get(id) || 0) === generation && resetGeneration === reset) apply(latest);
        } catch { /* the confirmation remains open; no deletion is assumed */ }
      }
    }
    kit.failed = e.code !== "conflict";
    throw error;
  } finally { pending.delete(id); kit.pending--; kit.emit(); }
}
