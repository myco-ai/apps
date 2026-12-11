import { cleanPersonal, freshPersonal, type Personal } from "./domain";

export type PrivateStorage = { get<T = unknown>(key: string): Promise<T | null>; set(key: string, value: unknown): Promise<unknown> };
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)])) : value;

/** This adapter is never backed by shared page data. A failed save must not
 * advance the session or report a card as learned. */
export class PersonalStore {
  value = freshPersonal();
  private writes: Promise<unknown> = Promise.resolve();
  private generation = 0;
  constructor(readonly storage: PrivateStorage, readonly key: string, readonly changed: () => void, readonly lock?: <T>(run: () => Promise<T>) => Promise<T>) {}
  async load() { const generation = ++this.generation, value = cleanPersonal(await this.storage.get(this.key)); if (generation !== this.generation) return; this.value = value; this.changed(); }
  update(change: (current: Personal) => Personal): Promise<void> {
    const run = async () => {
      this.generation++;
      const current = cleanPersonal(await this.storage.get(this.key));
      const next = change(current);
      await this.storage.set(this.key, next);
      if (JSON.stringify(canonical(await this.storage.get(this.key))) !== JSON.stringify(canonical(next))) throw Error("progress_not_saved");
      this.generation++;
      this.value = next;
      this.changed();
    };
    const task = () => this.lock ? this.lock(run) : run();
    const pending = this.writes.then(task, task);
    this.writes = pending.catch(() => undefined);
    return pending;
  }
}
