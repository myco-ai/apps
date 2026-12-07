// Getting an entry's clean copy. Two ways, both optional:
//   - here, when this App can reach the network: fetch the page, keep its
//     main text, title, site, a small cover and icon. Login-only pages and
//     summaries are left to an agent.
//   - an agent (people's own agents can use their own logged-in browser):
//     entries marked process "queued" are its to do, and the page tells it
//     with myco.send when the App allows (see public/agent.md).
import { myco } from "../_lib/myco";
import { network, networkState } from "../_lib/net";
import { t as uiText } from "../_lib/i18n";
import { extractHtml } from "./extract";
import { articles, kit, list, nowIso, patch, str, writeText, type Article } from "./model";

type Handler = { agent: string; name?: string };
type Extras = {
  send?: (text: string) => Promise<{ id: string }>;
  handler?: { get(): Promise<Handler | null>; choose(): Promise<Handler | null> };
  automation?: { propose(a: { name: string; cron: string; tz?: string; task: string }): Promise<{ id: string } | null> };
};
const bridge = () => myco as unknown as (Extras & { features?: string[] }) | undefined;
export const canFetch = () => networkState === "ready";
export const canSend = () => typeof bridge()?.send === "function";
export const hasHandler = () => !!bridge()?.features?.includes("page-handler") && !!bridge()?.handler;
export const canPropose = () => !!bridge()?.features?.includes("automation-propose") && !!bridge()?.automation;

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
/** An image made small enough to keep in a record (a data: URL), or "". */
async function shrink(url: string, maxW: number, type: "image/jpeg" | "image/png", limit: number): Promise<string> {
  if (!url || url.startsWith("data:")) return url.startsWith("data:image/") && url.length <= limit ? url : "";
  try {
    const r = await network().fetch({ url, response: "base64", max_bytes: 4 * 1024 * 1024, timeout_ms: 15000 });
    if (r.status >= 400 || r.encoding !== "base64") return "";
    const ct = (r.headers["content-type"] || r.headers["Content-Type"] || "image/jpeg").split(";")[0];
    if (!/^image\//.test(ct) || /svg/.test(ct)) return "";
    const blob = new Blob([b64ToBytes(r.body)], { type: ct });
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, maxW / bmp.width);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [0.72, 0.6, 0.48]) {
      const out = c.toDataURL(type, q);
      if (out.length <= limit) return out;
    }
    return "";
  } catch { return ""; }
}

/** Fetches and saves an entry's clean copy here. Throws with a reason. */
export async function fetchHere(id: string, me: string) {
  const a = articles.get(id);
  if (!a) return;
  const url = str(a.data.url);
  patch(id, { process: "working", process_note: "", processed_by: me });
  try {
    const r = await network().fetch({ url, response: "text", max_bytes: 6 * 1024 * 1024, timeout_ms: 25000, redirect: true });
    if (r.status === 401 || r.status === 403) throw new Error(uiText("这个网页要登录才能看：交给 agent 用你登录过的浏览器来取"));
    if (r.status >= 400) throw new Error(uiText("网页打不开（{0}）", r.status));
    const ct = (r.headers["content-type"] || r.headers["Content-Type"] || "").toLowerCase();
    if (ct && !/html|xml|text\/plain/.test(ct)) throw new Error(uiText("这个链接不是网页（{0}）：交给 agent 处理", ct.split(";")[0]));
    const x = /text\/plain/.test(ct) ? null : extractHtml(r.body, r.url || url);
    const md = x ? x.markdown : r.body.trim();
    if (!md || md.length < 120) throw new Error(uiText("没找到正文：可能要登录，或者是用脚本画出来的页面。交给 agent 用浏览器来取"));
    await writeText(id, md);
    const [thumb, icon] = await Promise.all([x?.cover ? shrink(x.cover, 480, "image/jpeg", 28000) : "", x?.icon ? shrink(x.icon, 64, "image/png", 6000) : ""]);
    const cur = articles.get(id)?.data || a.data;
    const next: Partial<Article> = {
      title: str(cur.title) || x?.title || "", site: str(cur.site) || x?.site || "", author: str(cur.author) || x?.author || "",
      published: str(cur.published) || x?.published || "", lang: str(cur.lang) || x?.lang || "", excerpt: str(cur.excerpt) || x?.excerpt || "",
      cover: str(cur.cover) || x?.cover || "", thumb: str(cur.thumb) || thumb, icon: str(cur.icon) || icon,
      words: x?.words || 0, minutes: x?.minutes || 0,
      // the summary and why are an agent's: still its to do
      process: str(cur.summary) ? "done" : "queued", process_note: "", processed_at: nowIso(),
    };
    patch(id, next);
  } catch (e) {
    const message = (e as { code?: string; message?: string }).code === "permission_denied" ? uiText("没有允许这个应用联网") : (e as Error).message || uiText("没取到");
    patch(id, { process: "failed", process_note: message });
    throw new Error(message);
  }
}

/** Marks entries for an agent and tells it, when the App can. Returns what
 *  the person should know. */
export async function askAgent(ids: string[], page: string): Promise<string> {
  for (const id of ids) patch(id, { process: "queued", process_note: "" });
  const b = bridge();
  if (!b?.send) return uiText("已排队：处理这个页面的 agent 会来取（见「每日推荐」里的设置）");
  try {
    if (hasHandler() && !(await b.handler!.get())) {
      const chosen = await b.handler!.choose();
      if (!chosen) return uiText("已排队，还没选处理的 agent");
    }
    const titles = ids.slice(0, 5).map((id) => `- ${str(articles.get(id)?.data.title) || str(articles.get(id)?.data.url)} (${id})`).join("\n");
    await b.send(uiText("稍后读：请处理排队的 {0} 篇（取正文、写摘要、推荐标签、阅读时间和一句推荐理由）。页面 {1}，做法见应用的 agent 指南：myco template get --template myco/read-later", ids.length, page)
      + "\n" + titles + (ids.length > 5 ? "\n…" : ""));
    return uiText("已交给 agent：{0} 篇", ids.length);
  } catch (e) {
    const code = (e as { code?: string }).code;
    return code === "denied" ? uiText("已排队；你没有允许发消息给 agent") : uiText("已排队；没能通知 agent：{0}", (e as Error).message || "");
  }
}

/** The commands for the daily and weekly digests (a person runs them once). */
export function digestCommands(page: string, agent = "<agent>") {
  return {
    daily: `myco automation create --name "稍后读 · 今晚读这 3 篇" --to ${agent} --cron "30 18 * * *" --tz ${tz()} --skip-if-busy --body "Read later: pick tonight's 3 for page ${page} (follow the app guide's Digest section: myco template get --template myco/read-later)"`,
    weekly: `myco automation create --name "稍后读 · 每周清理" --to ${agent} --cron "0 10 * * 0" --tz ${tz()} --skip-if-busy --body "Read later: weekly nudge for page ${page} (follow the app guide's Digest section: myco template get --template myco/read-later)"`,
  };
}
export const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };
export async function proposeDigests(page: string): Promise<string> {
  const b = bridge();
  if (!canPropose()) return "";
  const made: string[] = [];
  for (const [name, cron, task] of [
    [uiText("稍后读 · 今晚读这 3 篇"), "30 18 * * *", `Read later: pick tonight's 3 for page ${page} (follow the app guide's Digest section: myco template get --template myco/read-later)`],
    [uiText("稍后读 · 每周清理"), "0 10 * * 0", `Read later: weekly nudge for page ${page} (follow the app guide's Digest section: myco template get --template myco/read-later)`],
  ]) {
    const r = await b!.automation!.propose({ name, cron, tz: tz(), task }).catch(() => null);
    if (r) made.push(name);
  }
  return made.length ? uiText("已设好：{0}", made.join("、")) : uiText("没有设定时任务");
}
export const suggestedNotIn = (a: Article) => list(a.suggested_tags).filter((t) => !list(a.tags).includes(t));
export { kit };
