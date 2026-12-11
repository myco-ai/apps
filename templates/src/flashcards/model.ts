import { Kit, uid } from "../_lib/appkit";
import { Store, myco, type MycoRecord } from "../_lib/myco";
import { t as uiText } from "../_lib/i18n";
import { applyReview, currentReview, fingerprint, type Card, type Deck, type Grade, type Personal } from "./domain";
import { cleanCard, type Incoming } from "./io";
import { PersonalStore, type PrivateStorage } from "./personal";

export const decks = new Store<Deck & Record<string, unknown>>("decks");
export const cards = new Store<Card & Record<string, unknown>>("cards");
export const kit = new Kit([decks, cards]);
export let personal: PersonalStore;
export let personalError = "";
export const state = () => personal.value;
function remember<T extends Record<string, unknown>>(store: Store<T>, record: MycoRecord) {
  const row = { ...record, data: record.data as T };
  const at = store.rows.findIndex(r => r.id === row.id);
  if (at < 0) store.rows.push(row);
  else if (store.rows[at].version <= row.version) store.rows[at] = row;
  kit.emit();
}

export async function startPersonal() {
  const context = await myco!.ready;
  const namespace = "flashcards:" + context.page.id + ":" + context.me.name;
  const bridge = myco!.storage;
  const fallback: PrivateStorage = {
    async get(key) { const raw = localStorage.getItem(namespace + ":" + key); return raw ? JSON.parse(raw) : null; },
    async set(key, value) { localStorage.setItem(namespace + ":" + key, JSON.stringify(value)); },
  };
  const locks = navigator.locks;
  personal = new PersonalStore(bridge || fallback, "flashcards.personal.v1:" + context.me.name, kit.emit, locks ? run => locks.request(namespace, run) : undefined);
  try { await personal.load(); personalError = ""; } catch { personalError = uiText("读不了这台设备的学习进度，暂时不能评分。请重新打开页面后再试。"); }
  window.addEventListener("focus", () => { void personal.load().then(() => { personalError = ""; kit.emit(); }, () => { personalError = uiText("读不了这台设备的学习进度，暂时不能评分。请重新打开页面后再试。"); kit.emit(); }); });
}

export async function writeDeck(title: string, description: string, id?: string, expectedVersion?: number, archived?: boolean) {
  if (!kit.canEdit) throw Error(uiText("只读页面不能修改卡片"));
  if (!title.trim() || title.trim().length > 120 || description.length > 2000) throw Error(uiText("卡组名称需为1–120个字，说明不超过2000字"));
  const existing = id ? decks.get(id) : null;
  if (decks.rows.some(r => r.id !== id && r.data.title.trim().toLowerCase() === title.trim().toLowerCase())) throw Error(uiText("已经有同名卡组，请使用其他名称"));
  if (id && expectedVersion !== 0 && (!existing || existing.version !== expectedVersion)) throw Error(uiText("卡组已被修改，请重新打开后再编辑"));
  const rec = await myco!.data.put("decks", { ...(existing?.data || {}), title: title.trim(), description: description.trim(), archived: archived ?? existing?.data.archived ?? false, ...(existing ? {} : { created: new Date().toISOString(), by: kit.me }) }, { id: id || uid("deck-"), ifVersion: expectedVersion ?? 0 });
  remember(decks, rec); return rec;
}

export async function writeCard(raw: Card, id?: string, expectedVersion?: number) {
  if (!kit.canEdit) throw Error(uiText("只读页面不能修改卡片"));
  const card = cleanCard(raw);
  if (!decks.get(card.deck) || decks.get(card.deck)!.data.archived) throw Error(uiText("这个卡组不存在或已归档"));
  const before = id ? cards.get(id) : null;
  if (id && expectedVersion !== 0 && (!before || before.version !== expectedVersion)) throw Error(uiText("卡片已被修改，请重新打开后再编辑"));
  const rec = await myco!.data.put("cards", { ...card, created: before?.data.created || new Date().toISOString(), by: before?.data.by || kit.me }, { id: id || uid("card-"), ifVersion: expectedVersion ?? 0 });
  remember(cards, rec); return rec;
}

export async function deleteCard(row: MycoRecord<Card & Record<string, unknown>>) {
  if (!kit.canEdit) throw Error(uiText("只读页面不能修改卡片"));
  await myco!.data.remove("cards", row.id, { ifVersion: row.version });
  const at = cards.rows.findIndex(r => r.id === row.id && r.version === row.version);
  if (at >= 0) cards.rows.splice(at, 1);
  kit.emit();
}

export async function rate(id: string, shown: string, beforeReviewed: number | undefined, beforeCount: number | undefined, grade: Grade) {
  if (personalError) throw Error(personalError);
  const row = cards.get(id);
  if (!row || fingerprint(row.data) !== shown || row.data.suspended || !decks.get(row.data.deck) || decks.get(row.data.deck)!.data.archived) throw Error(uiText("卡片已变化，请重新查看后再评分"));
  cleanCard(row.data);
  await personal.update(current => {
    const currentCard = cards.get(id);
    if (!currentCard || fingerprint(currentCard.data) !== shown || currentCard.data.suspended || !decks.get(currentCard.data.deck) || decks.get(currentCard.data.deck)!.data.archived) throw Error(uiText("卡片已变化，请重新查看后再评分"));
    const latest = currentReview(currentCard, current);
    if (latest?.reviewed !== beforeReviewed || latest?.count !== beforeCount) throw Error(uiText("另一个窗口刚复习了这张卡，请刷新进度后继续"));
    return applyReview(current, currentCard, grade, Date.now());
  });
}

export type ImportResult = { added: number; skipped: number; deckAdded: number; mapping: Map<string, string> };
export async function importItems(items: Incoming[], progress: (done: number, total: number) => void, groups: Deck[] = []): Promise<ImportResult> {
  if (!kit.canEdit) throw Error(uiText("只读页面不能修改卡片"));
  await Promise.all([decks.load(), cards.load()]);
  const result: ImportResult = { added: 0, skipped: 0, deckAdded: 0, mapping: new Map() };
  const identity = (c: Card) => JSON.stringify([c.deck, c.kind, c.front, c.back, c.phonetic || "", c.example || "", c.source || "", c.language || "en-US", [...(c.tags || [])].sort(), c.suspended || false]);
  const identities = new Map(cards.rows.map(r => [identity(r.data), r.id]));
  const getDeck = async (title: string) => {
    const name = title.trim();
    const matches = decks.rows.filter(d => d.data.title.trim().toLowerCase() === name.toLowerCase());
    if (matches.length > 1) throw Error(uiText("已有多个同名卡组，请先重命名再导入"));
    if (matches.length) return matches[0];
    const meta = groups.find(d => d.title === title);
    const rec = await writeDeck(name, meta?.description || "", undefined, undefined, meta?.archived);
    result.deckAdded++; return decks.get(rec.id)!;
  };
  try {
    for (const group of groups) await getDeck(group.title);
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const deck = await getDeck(it.deck);
      const data = cleanCard(it.card, deck.id);
      const key = identity(data);
      const existing = identities.get(key);
      if (existing) { result.skipped++; if (it.id) result.mapping.set(it.id, existing); }
      else {
        const rec = await myco!.data.put("cards", { ...data, created: new Date().toISOString(), by: kit.me }, { id: uid("card-"), ifVersion: 0 });
        remember(cards, rec);
        result.added++; identities.set(key, rec.id); if (it.id) result.mapping.set(it.id, rec.id);
      }
      progress(i + 1, items.length);
    }
  } catch (error) {
    const message = (error as Error).message;
    throw Error(uiText("已确认导入{0}张后停止：{1}。再次导入会跳过已存在的卡片。", result.added, message));
  } finally { kit.emit(); }
  return result;
}

export async function restorePersonal(incoming: Personal, mapping: Map<string, string>) {
  await personal.update(current => {
    const next: Personal = { ...current, reviews: { ...current.reviews }, days: { ...current.days }, goals: incoming.goals, autoSpeak: incoming.autoSpeak };
    for (const [from, to] of mapping) {
      const review = incoming.reviews[from], card = cards.get(to);
      if (review && card && review.fingerprint === fingerprint(card.data) && (!currentReview(card, current) || review.reviewed > currentReview(card, current)!.reviewed)) next.reviews[to] = review;
    }
    for (const [date, day] of Object.entries(incoming.days)) {
      const before = next.days[date] || { introduced: [], reviewed: [] };
      next.days[date] = { introduced: [...new Set([...before.introduced, ...day.introduced.map(id => mapping.get(id)).filter((id): id is string => !!id)])], reviewed: [...new Set([...before.reviewed, ...day.reviewed.map(id => mapping.get(id)).filter((id): id is string => !!id)])] };
    }
    return next;
  });
}

type AgentBridge = { send?: (body: string) => Promise<{ id: string }> };
export const canAskAgent = () => typeof (myco as unknown as AgentBridge | undefined)?.send === "function";
export async function askAgent(explanation: string, deck: string, words: boolean) {
  if (!kit.canEdit) throw Error(uiText("只读页面不能修改卡片"));
  const bridge = myco as unknown as AgentBridge;
  if (!bridge.send) throw Error(uiText("请在对话里把讲解和此页面链接发给agent"));
  await bridge.send(uiText("请把以下讲解整理成便于复习的记忆卡，每张只问一个要点，先核实，不确定的内容请标注。", explanation) + "\n\nPage: " + kit.page + "\nDeck: " + deck + "\n" + (words ? "Create vocabulary cards: front=word, phonetic=IPA, back=meaning, example=sentence, kind=word." : "Create question/answer cards: front=question, back=answer, kind=question.") + "\nUse the page's agent.md and existing decks/cards schema. Preserve existing cards; do not change anyone's review progress.\n\n" + explanation);
}
