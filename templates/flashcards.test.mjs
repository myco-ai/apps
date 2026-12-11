// Reference schedules, real text formats, private-storage failure semantics,
// and the existing SDK's record boundary. No service, credentials or OS audio.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
process.env.TZ = "UTC";
const output = resolve("artifacts/flashcards-unit"); mkdirSync(output, { recursive: true });
await build({ entryPoints: Object.fromEntries(["domain", "io", "personal", "speech", "model"].map(name => [name, resolve("templates/src/flashcards/" + name + ".ts")])), outdir: output, bundle: true, platform: "node", format: "cjs", outExtension: { ".js": ".cjs" }, logLevel: "silent" });
const domain = require(resolve(output, "domain.cjs")), io = require(resolve(output, "io.cjs"));
const { DAY, schedule, freshPersonal, applyReview, currentReview, fingerprint, queue, cleanPersonal, localDay } = domain;
const card = { kind: "word", deck: "vocab", front: "recall", back: "Bring back to mind.", phonetic: "/rɪˈkɔːl/", example: "Recall the main idea.", language: "en-US", tags: ["learning"] };
const row = { id: "recall", data: card, version: 1 }, now = Date.parse("2026-12-12T09:00:00Z");

// Published SM-2 reference sequence for quality four: 1, 6, 15, ceil(37.5).
let review;
for (const interval of [1, 6, 15, 38]) {
  review = schedule(card, review, "good", now);
  assert.equal(review.interval, interval); assert.equal(review.ease, 2.5);
  assert.equal(review.due, now + interval * DAY);
}
const again = schedule(card, review, "again", now);
assert.equal(again.repetitions, 0); assert.equal(again.interval, 1); assert.equal(again.ease, 2.18);
assert.equal(again.due, now + 10 * 60000); assert.equal(again.lapses, 1);
assert.equal(schedule(card, again, "good", now).interval, 1);
assert.equal(schedule(card, undefined, "hard", now).ease, 2.36);
assert.equal(schedule(card, undefined, "easy", now).ease, 2.6);
let difficult;
for (let i = 0; i < 20; i++) difficult = schedule(card, difficult, "again", now);
assert.equal(difficult.ease, 1.3);
assert.throws(() => schedule(card, undefined, "invalid", now));
assert.throws(() => schedule(card, undefined, "good", NaN));
const epoch = schedule(card, undefined, "good", 0);
assert.equal(schedule(card, epoch, "good", DAY).introduced, 0);

let personal = freshPersonal(); personal.goals = { new: 1, review: 1 };
personal = applyReview(personal, row, "again", now);
assert.equal(personal.days["2026-12-12"].introduced.length, 1);
personal = applyReview(personal, row, "good", now + 10 * 60000);
assert.equal(personal.days["2026-12-12"].introduced.length, 1, "relearning is not a second new word");
assert.equal(personal.days["2026-12-12"].reviewed.length, 0);
personal = applyReview(personal, row, "good", now + DAY);
personal = applyReview(personal, row, "hard", now + DAY + 1);
assert.equal(personal.days["2026-12-13"].reviewed.length, 1, "repeated attempts do not inflate a daily goal");
assert.equal(localDay(Date.parse("2026-12-12T23:59:59Z")), "2026-12-12");
assert.equal(localDay(Date.parse("2026-12-13T00:00:00Z")), "2026-12-13");
assert.equal(currentReview({ ...row, data: { ...card, tags: ["new"], source: "notes", deck: "another" } }, personal).count, 4);
assert.equal(currentReview({ ...row, data: { ...card, back: "Changed answer" } }, personal), undefined);
assert(!fingerprint(card).includes(card.back));
const newRows = [row, { id: "second", data: { ...card, front: "adapt" } }, { id: "third", data: { ...card, front: "curious" } }];
const start = freshPersonal(); start.goals.new = 2;
assert.equal(queue(newRows, start, now).length, 2);
start.goals.new = 0; assert.equal(queue(newRows, start, now).length, 0);
assert.equal(queue(newRows, start, now, true).length, 3);
const learning = applyReview(start, row, "again", now);
assert.deepEqual(queue(newRows, learning, now + 600000).map(r => r.id), ["recall"]);
assert.equal(queue([{ ...row, data: { ...card, suspended: true } }], start, now, true).length, 0);
assert.equal(queue([{ ...row, data: { ...card, back: "" } }], start, now, true).length, 0);
const cleaned = cleanPersonal({ ...personal, reviews: { valid: { ...review, privateValue: "not a schedule field" }, invalid: { ...review, due: NaN }, fractional: { ...review, count: 1.5 } } });
assert.deepEqual(Object.keys(cleaned.reviews), ["valid"]); assert(!("privateValue" in cleaned.reviews.valid));
assert.throws(() => cleanPersonal({ version: 99 }));

assert.deepEqual(io.parseDelimited('a,"two, fields","line one\nline two"\r\nb,"say ""yes""",c\r\n', ","), [["a", "two, fields", "line one\nline two"], ["b", 'say "yes"', "c"]]);
assert.throws(() => io.parseDelimited('"not closed', ","), /invalid_quotes/);
assert.throws(() => io.parseDelimited('"closed"oops', ","), /invalid_quotes/);
const csv = io.parseText('\uFEFFword,phonetic,meaning,example,tags,language\r\nadapt,/əˈdæpt/,Change to fit,"Adapt, then test.",verbs,en-GB\r\n');
assert.equal(csv.mapping.back, 2); assert.equal(csv.mapping.phonetic, 1); assert.equal(csv.mapping.example, 3);
const mapped = io.mapRows(csv, csv.mapping, "Vocabulary", "word");
assert.equal(mapped.invalid.length, 0); assert.equal(mapped.items[0].card.back, "Change to fit"); assert.equal(mapped.items[0].card.language, "en-GB");
assert.throws(() => io.cleanCard({ ...card, kind: "unknown" }), /invalid_card/);
assert.throws(() => io.cleanCard({ ...card, tags: ["x".repeat(41)] }), /card_too_long/);
assert.equal(io.mapRows(csv, csv.mapping, "x".repeat(121), "word").invalid.length, 1);
const anki = io.parseText('#separator:tab\n#html:true\n#columns:GUID\tType\tDeck\tWord\tPhonetic\tMeaning\tExample\tTags\n#guid column:1\n#notetype column:2\n#deck column:3\n#tags column:8\ng1\tBasic\tWords\trecall\t/rɪˈkɔːl/\tRemember<br>again\t<script>alert(1)</script>A sentence. [sound:voice.mp3]\tlearn words\n# ignored comment\n"#literal"\tBasic\tWords\tadapt\t/x/\tChange\tExample\tlearn\n');
const ankiRows = io.mapRows(anki, anki.mapping, "Default", "word");
assert.equal(ankiRows.items.length, 2); assert.equal(ankiRows.items[0].deck, "Words");
assert.equal(ankiRows.items[0].card.front, "recall"); assert.equal(ankiRows.items[0].card.back, "Remember\nagain");
assert.equal(ankiRows.items[0].card.example, "A sentence."); assert.deepEqual(ankiRows.items[0].card.tags, ["learn", "words"]);
assert.equal(io.plainField('<img src="https://example.com/a" onerror="bad()">&lt;term&gt; &amp; &#x1f34e;', true), "<term> & 🍎");
const noHeaders = io.parseText("apple\ta fruit\npear\tanother fruit\n");
assert.equal(io.mapRows(noHeaders, noHeaders.mapping, "Words", "word").items.length, 2);
const badRows = io.parseText("front,back\ngood,answer\nmissing,\n");
assert.deepEqual(io.mapRows(badRows, badRows.mapping, "Cards", "question").invalid, [2]);
assert.throws(() => io.mapRows(csv, { ...csv.mapping, back: csv.mapping.front }, "Cards", "word"), /invalid_mapping/);
assert.throws(() => io.parseText("a\tb\n".repeat(1001)), /too_many_cards/);
assert.throws(() => io.parseText("a".repeat(2 * 1024 * 1024 + 1)), /file_too_large/);
const groups = [{ id: "vocab", data: { title: "Vocabulary", description: "Reading words", archived: true } }, { id: "empty", data: { title: "Empty", description: "Keep this deck" } }];
const restored = io.parseBackup(io.exportBackup(groups, [row], personal));
assert.equal(restored.items[0].card.example, card.example); assert.equal(restored.items[0].card.phonetic, card.phonetic);
assert.deepEqual(restored.decks.map(d => [d.title, d.description, d.archived]), [["Vocabulary", "Reading words", true], ["Empty", "Keep this deck", false]]);
assert.equal(restored.personal.reviews.recall.count, 4);
assert.equal(io.parseBackup(io.exportBackup(groups, [], undefined)).decks.length, 2);
for (const invalid of ['null', '{}', '{"format":"myco-flashcards","version":99,"decks":[],"cards":[]}']) assert.throws(() => io.parseBackup(invalid));
const escaped = io.exportCsv(groups, [{ ...row, data: { ...card, front: '=HYPERLINK("https://example.com")', back: "+1" } }]);
assert(escaped.includes("'=HYPERLINK")); assert(escaped.includes("'+1"));
const hashWord = io.parseText(io.exportCsv(groups, [{ ...row, data: { ...card, front: "#topic" } }]));
assert.equal(io.mapRows(hashWord, hashWord.mapping, "Words", "word").items[0].card.front, "#topic");

const { PersonalStore } = require(resolve(output, "personal.cjs"));
let saved = null, fail = false, acknowledgeWithoutSaving = false, notifications = 0;
const privateStorage = { async get() { return saved ? structuredClone(saved) : null; }, async set(_key, value) { if (fail) throw Error("disk full"); if (!acknowledgeWithoutSaving) saved = structuredClone(value); } };
const prefs = new PersonalStore(privateStorage, "person", () => { notifications++; });
await prefs.load();
fail = true;
await assert.rejects(prefs.update(s => applyReview(s, row, "good", now)), /disk full/);
assert.equal(prefs.value.reviews.recall, undefined); assert.equal(saved, null);
fail = false; acknowledgeWithoutSaving = true;
await assert.rejects(prefs.update(s => applyReview(s, row, "good", now)), /progress_not_saved/);
assert.equal(prefs.value.reviews.recall, undefined);
acknowledgeWithoutSaving = false;
await Promise.all([prefs.update(s => ({ ...s, goals: { new: 10, review: 40 } })), prefs.update(s => applyReview(s, row, "good", now))]);
assert.equal(saved.goals.new, 10); assert.equal(saved.reviews.recall.count, 1); assert.equal(notifications, 3);

// Host serialization may reorder JSON object keys. A delayed load must not
// replace a save that was confirmed after that load began.
let reordered = null;
const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().reverse().map(k => [k, sorted(v[k])])) : v;
const ordered = new PersonalStore({ async get() { return sorted(reordered); }, async set(_k, value) { reordered = structuredClone(value); } }, "ordered", () => {});
await ordered.update(s => applyReview(s, row, "good", now));
assert.equal(ordered.value.reviews.recall.count, 1);
let releaseLoad, readCount = 0, latest = null;
const stale = new PersonalStore({ async get() { if (++readCount === 1) return new Promise(resolve => { releaseLoad = resolve; }); return structuredClone(latest); }, async set(_k, v) { latest = structuredClone(v); } }, "stale", () => {});
const heldLoad = stale.load();
await stale.update(s => ({ ...s, goals: { new: 7, review: 25 } }));
releaseLoad(null); await heldLoad;
assert.equal(stale.value.goals.new, 7);

// Use the actual app model and SDK-shaped fake boundary. Failed writes leave
// existing content alone; an import retry reloads and deduplicates server truth.
const records = new Map(), writes = []; let failCardAt = -1, cardWrites = 0;
const clone = value => structuredClone(value);
const bridge = { ready: Promise.resolve({ page: { id: "pg_demo" }, me: { name: "alex", can_edit: true } }), storage: privateStorage,
  data: {
    async list(collection) { return { records: [...records.values()].filter(r => r.collection === collection).map(clone), seq: 1 }; },
    async put(collection, data, opts) {
      if (collection === "cards" && ++cardWrites === failCardAt) throw Error("temporary write failure");
      const key = collection + "/" + opts.id, before = records.get(key);
      if (opts.ifVersion !== (before?.version || 0)) throw Object.assign(Error("conflict"), { code: "conflict" });
      const record = { collection, id: opts.id, data: clone(data), version: (before?.version || 0) + 1 };
      records.set(key, record); writes.push(key); return clone(record);
    },
    async remove(collection, id, opts) { const key = collection + "/" + id, before = records.get(key); if (before?.version !== opts.ifVersion) throw Error("conflict"); records.delete(key); return true; },
    on() { return () => {}; },
  },
};
globalThis.window = { myco: bridge, addEventListener() {}, setTimeout, clearTimeout };
Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
const model = require(resolve(output, "model.cjs")); model.kit.me = "alex";
const created = await model.writeDeck("Vocabulary", "Words", "deck-test", 0);
assert.equal(created.version, 1);
await assert.rejects(model.writeDeck("Vocab", "Changed", created.id, 0), /conflict/);
await model.writeCard({ ...card, deck: created.id }, "card-test", 0);
await assert.rejects(model.writeCard({ ...card, deck: created.id, back: "stale overwrite" }, "card-test", 0), /conflict/);
assert.equal(records.get("cards/card-test").data.back, card.back);
const incoming = [{ deck: "Imported", card: { ...card, front: "one" } }, { deck: "Imported", card: { ...card, front: "two" } }];
failCardAt = cardWrites + 2;
await assert.rejects(model.importItems(incoming, () => {}), /1/);
failCardAt = -1;
const imported = await model.importItems(incoming, () => {});
assert.equal(imported.added, 1); assert.equal(imported.skipped, 1);
const extraExample = await model.importItems([{ ...incoming[0], card: { ...incoming[0].card, example: "A different example." } }], () => {});
assert.equal(extraExample.added, 1, "a different example must not silently disappear as a duplicate");
const emptyDeck = await model.importItems([], () => {}, [{ title: "Empty backup deck", description: "Restored", archived: true }]);
assert.equal(emptyDeck.deckAdded, 1); assert.equal(model.decks.rows.find(r => r.data.title === "Empty backup deck").data.archived, true);
model.kit.canEdit = false; const beforeWrites = writes.length;
await assert.rejects(model.writeCard(card)); await assert.rejects(model.importItems(incoming, () => {})); await assert.rejects(model.askAgent("Explain", "Words", true));
assert.equal(writes.length, beforeWrites); model.kit.canEdit = true;

// Private progress keys include the account; shared page records never get
// ratings. Same-millisecond double ratings are caught by their counter too.
const accountData = new Map();
bridge.storage = { async get(key) { return structuredClone(accountData.get(key) || null); }, async set(key, value) { accountData.set(key, structuredClone(value)); } };
await model.startPersonal();
const studyRow = model.cards.get("card-test"), studyKey = fingerprint(studyRow.data);
const sharedBefore = writes.length;
await model.rate(studyRow.id, studyKey, undefined, undefined, "good");
const firstRating = model.state().reviews[studyRow.id];
assert.equal(firstRating.count, 1); assert.equal(writes.length, sharedBefore);
assert(accountData.has("flashcards.personal.v1:alex"));
await assert.rejects(model.rate(studyRow.id, studyKey, undefined, undefined, "good"));
const snapshot = accountData.get("flashcards.personal.v1:alex");
snapshot.reviews[studyRow.id].count++;
await assert.rejects(model.rate(studyRow.id, studyKey, firstRating.reviewed, firstRating.count, "good"));
let releaseRead, started;
const waiting = new Promise(resolve => { started = resolve; });
bridge.storage.get = async key => { started(); await new Promise(resolve => { releaseRead = resolve; }); return structuredClone(accountData.get(key)); };
const lateRating = model.rate(studyRow.id, studyKey, firstRating.reviewed, firstRating.count + 1, "good");
await waiting; studyRow.data = { ...studyRow.data, back: "Changed while private storage was loading" }; releaseRead();
await assert.rejects(lateRating);
assert.equal(accountData.get("flashcards.personal.v1:alex").reviews[studyRow.id].count, 2);

const speech = require(resolve(output, "speech.cjs")); let spoken = [], cancelled = 0, errors = 0;
globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
window.speechSynthesis = { cancel() { cancelled++; }, getVoices() { return [{ lang: "en-US", localService: false }, { lang: "en-US", localService: true }]; }, speak(value) { spoken.push(value); } };
speech.speak("recall", "en-US", () => errors++);
assert.equal(spoken.length, 1); assert.equal(spoken[0].voice.localService, true); assert.equal(spoken[0].text, "recall");
speech.speak("单词", "zh-CN", () => errors++); assert.equal(errors, 1); assert.equal(spoken.length, 1);
window.speechSynthesis.getVoices = () => [{ lang: "en-US", localService: false }];
speech.speak("remote is forbidden", "en-US", () => errors++); assert.equal(errors, 2); assert.equal(spoken.length, 1);
speech.stopSpeech(); assert(cancelled >= 3);
let voicesReady, voiceList = [], removedVoiceListeners = 0;
window.speechSynthesis = { cancel() {}, getVoices: () => voiceList, speak: v => spoken.push(v), addEventListener(_name, fn) { voicesReady = fn; }, removeEventListener() { removedVoiceListeners++; } };
speech.speak("wait for installed voices", "en-US", () => errors++);
assert.equal(spoken.length, 1);
voiceList = [{ lang: "en-US", localService: true }]; voicesReady();
assert.equal(spoken.length, 2); assert.equal(spoken[1].text, "wait for installed voices");
const oldError = spoken[1].onerror;
speech.stopSpeech(); oldError({ error: "synthesis-failed" }); assert.equal(errors, 2, "late errors from stopped audio do not disturb the next card");
voiceList = []; speech.speak("cancel while waiting", "en-US", () => errors++); const lateVoices = voicesReady; speech.stopSpeech(); voiceList = [{ lang: "en-US", localService: true }]; lateVoices();
assert.equal(spoken.length, 2); assert(removedVoiceListeners >= 2);
console.log("PASS flashcards SM-2 vectors, daily goals, text/JSON formats, import retries, CAS, private persistence and local-only speech");
