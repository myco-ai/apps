// Dialogs: saving links, importing, exporting, the daily and weekly digest,
// editing an entry, and the keys.
import { useRef, useState } from "react";
import { Bot, CalendarClock, Copy, FileUp, RefreshCw } from "lucide-react";
import { t as uiText } from "../_lib/i18n";
import { save } from "../_lib/myco";
import { uid } from "../_lib/appkit";
import {
  articleId, articles, highlights, kit, list, nowIso, patch, saveLink, str, writeText, type Article, type ArticleRec, type Status,
} from "./model";
import { appName, exportCsv, exportJson, exportMarkdown, parseImport, parseUrls, stamp, type Incoming } from "./io";
import { Dialog, copy, local } from "./ui";
import { canFetch, canPropose, canSend, digestCommands, proposeDigests } from "./process";

export function AddDialog({ me, initial = "", onClose, onSaved }: { me: string; initial?: string; onClose: () => void; onSaved: (ids: string[], fresh: string[], opts: { fetch: boolean; agent: boolean }) => void }) {
  const [text, setText] = useState(initial);
  const [tags, setTags] = useState("");
  const [where, setWhere] = useState<Status>(() => local.get<Status>("add-where", "inbox"));
  const [fetchHere, setFetchHere] = useState(() => canFetch() && local.get("add-fetch", true));
  const [agent, setAgent] = useState(() => canSend() && local.get("add-agent", true));
  const [busy, setBusy] = useState(false);
  const found = parseUrls(text);
  const submit = async () => {
    if (!found.length || busy) return;
    setBusy(true);
    local.set("add-where", where); local.set("add-fetch", fetchHere); local.set("add-agent", agent);
    const tagList = tags.split(/[,，#\s]+/).map((t) => t.trim()).filter(Boolean);
    const ids: string[] = [], fresh: string[] = [];
    for (const f of found) {
      const r = await saveLink(f.url, me, { status: where, tags: tagList, source: "app" });
      if (r) { ids.push(r.id); if (!r.existed) fresh.push(r.id); }
    }
    setBusy(false);
    onSaved(ids, fresh, { fetch: fetchHere, agent });
    onClose();
  };
  return (
    <Dialog title={uiText("保存链接")} onClose={onClose} foot={<>
      <span className="rl-modal-hint">{found.length > 1 ? uiText("找到 {0} 个链接", found.length) : text.trim() && !found.length ? uiText("没认出链接") : ""}</span>
      <button type="button" className="btn" onClick={onClose}>{uiText("取消")}</button>
      <button type="button" className="btn btn-primary" disabled={!found.length || busy || !kit.canEdit} onClick={submit}>{found.length > 1 ? uiText("保存 {0} 篇", found.length) : uiText("保存")}</button>
    </>}>
      <label className="rl-field">
        <span className="rl-field-label">{uiText("链接")}</span>
        <textarea className="fi rl-urls" autoFocus rows={3} value={text} placeholder={uiText("粘贴一个或多个网址")} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey || (!e.shiftKey && !text.includes("\n")))) { e.preventDefault(); void submit(); } }} />
      </label>
      <label className="rl-field">
        <span className="rl-field-label">{uiText("标签（可选）")}</span>
        <input className="fi" value={tags} placeholder={uiText("用空格或逗号分开")} onChange={(e) => setTags(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); } }} />
      </label>
      <div className="rl-field-row">
        <span className="rl-field-label">{uiText("放到")}</span>
        <div className="seg" role="radiogroup" aria-label={uiText("放到")}>
          <button type="button" role="radio" aria-checked={where === "inbox"} className={where === "inbox" ? "is-on" : ""} onClick={() => setWhere("inbox")}>{uiText("收件箱")}</button>
          <button type="button" role="radio" aria-checked={where === "later"} className={where === "later" ? "is-on" : ""} onClick={() => setWhere("later")}>{uiText("稍后读")}</button>
        </div>
      </div>
      {canFetch() && <label className="rl-check-row"><input type="checkbox" checked={fetchHere} onChange={(e) => setFetchHere(e.target.checked)} /><span>{uiText("现在就在这里取正文")}<span className="faint"> · {uiText("要登录的网页交给 agent")}</span></span></label>}
      {canSend() && <label className="rl-check-row"><input type="checkbox" checked={agent} onChange={(e) => setAgent(e.target.checked)} /><span>{uiText("请 agent 写摘要、推荐标签")}</span></label>}
      {!canFetch() && !canSend() && <p className="rl-hint"><Bot className="ico" />{uiText("保存后会排队，等 agent 来取正文、写摘要。也可以直接对 agent 说「稍后读 + 链接」。")}</p>}
    </Dialog>
  );
}

export function ImportDialog({ me, onClose }: { me: string; onClose: () => void }) {
  const [items, setItems] = useState<Incoming[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<null | { done: number; total: number }>(null);
  const [error, setError] = useState("");
  const [where, setWhere] = useState<Status>("later");
  const input = useRef<HTMLInputElement>(null);
  const read = async (f: File) => {
    setError(""); setName(f.name);
    try {
      const text = await f.text();
      const found = parseImport(f.name, text);
      setItems(found);
      if (!found.length) setError(uiText("这个文件里没找到链接"));
    } catch (e) { setItems(null); setError(uiText("读不了这个文件：{0}", (e as Error).message)); }
  };
  const run = async () => {
    if (!items?.length) return;
    let added = 0, skipped = 0;
    setBusy({ done: 0, total: items.length });
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const id = await articleId(it.url);
      if (articles.get(id)) { skipped++; setBusy({ done: i + 1, total: items.length }); continue; }
      const base: Partial<Article> = {
        title: it.title || "", tags: it.tags || [], status: it.status || where, favorite: !!it.favorite, note: it.note || "",
        added_at: it.added_at || nowIso(), source: "import", process: "queued",
      };
      const data = it.article ? { ...base, ...it.article, source: str(it.article.source) || "import" } : base;
      if (it.text) data.process = (str(data.process) || "done") as Article["process"];
      await saveLink(it.url, me, data);
      if (it.text) await writeText(id, it.text);
      for (const h of it.highlights || []) void kit.track(highlights.put({ ...h, article: id }, uid("hl-")));
      added++;
      setBusy({ done: i + 1, total: items.length });
    }
    setBusy(null);
    kit.flash(skipped ? uiText("导入了 {0} 篇，{1} 篇已经有了", added, skipped) : uiText("导入了 {0} 篇", added));
    onClose();
  };
  const hasStatus = items?.some((i) => i.status || i.article?.status);
  return (
    <Dialog title={uiText("导入")} onClose={onClose} foot={<>
      <span className="rl-modal-hint">{busy ? uiText("正在导入 {0} / {1}", busy.done, busy.total) : ""}</span>
      <button type="button" className="btn" onClick={onClose}>{uiText("取消")}</button>
      <button type="button" className="btn btn-primary" disabled={!items?.length || !!busy || !kit.canEdit} onClick={run}>{items?.length ? uiText("导入 {0} 篇", items.length) : uiText("导入")}</button>
    </>}>
      <p className="rl-dialog-text">{uiText("从浏览器导出的书签（HTML）、CSV（有 url 一列）、本应用导出的 JSON，或者任何带网址的文本。书签文件夹会变成标签；已经有的链接会跳过。")}</p>
      <button type="button" className="rl-drop" onClick={() => input.current?.click()}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void read(f); }}>
        <FileUp className="ico" />
        <span>{name || uiText("选一个文件，或者拖到这里")}</span>
        {items && <span className="faint">{uiText("找到 {0} 个链接", items.length)}</span>}
      </button>
      <input ref={input} type="file" hidden accept=".html,.htm,.csv,.json,.txt,.md,text/html,text/csv,application/json,text/plain" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ""; }} />
      {error && <p className="rl-error">{error}</p>}
      {items && items.length > 0 && !hasStatus && (
        <div className="rl-field-row">
          <span className="rl-field-label">{uiText("放到")}</span>
          <div className="seg" role="radiogroup" aria-label={uiText("放到")}>
            {(["inbox", "later", "archive"] as Status[]).map((s) => <button key={s} type="button" role="radio" aria-checked={where === s} className={where === s ? "is-on" : ""} onClick={() => setWhere(s)}>{s === "inbox" ? uiText("收件箱") : s === "later" ? uiText("稍后读") : uiText("归档")}</button>)}
          </div>
        </div>
      )}
      {items && items.length > 0 && (
        <ul className="rl-preview">
          {items.slice(0, 6).map((i) => <li key={i.url}><span>{i.title || i.article?.title || i.url}</span>{(i.tags || []).length > 0 && <span className="faint"> · {(i.tags || []).map((t) => "#" + t).join(" ")}</span>}</li>)}
          {items.length > 6 && <li className="faint">{uiText("还有 {0} 个…", items.length - 6)}</li>}
        </ul>
      )}
    </Dialog>
  );
}

export function ExportDialog({ rows, scopeLabel, onClose }: { rows: ArticleRec[]; scopeLabel: string; onClose: () => void }) {
  const [scope, setScope] = useState<"all" | "view">("all");
  const [withText, setWithText] = useState(false);
  const pick = scope === "all" ? articles.rows : rows;
  const run = async (kind: "json" | "md" | "csv") => {
    const base = `${appName()} ${stamp()}`;
    const [name, body, type] = kind === "json" ? [`${base}.json`, exportJson(pick), "application/json"]
      : kind === "csv" ? [`${base}.csv`, exportCsv(pick), "text/csv"] : [`${base}.md`, exportMarkdown(pick, withText), "text/markdown"];
    try { await save(name, body, type); kit.flash(uiText("已存到下载：{0}", name)); onClose(); } catch (e) { kit.flash((e as Error).message || uiText("没存上")); }
  };
  return (
    <Dialog title={uiText("导出")} onClose={onClose}>
      <div className="rl-field-row">
        <span className="rl-field-label">{uiText("导出范围")}</span>
        <div className="seg" role="radiogroup" aria-label={uiText("导出范围")}>
          <button type="button" role="radio" aria-checked={scope === "all"} className={scope === "all" ? "is-on" : ""} onClick={() => setScope("all")}>{uiText("全部（{0}）", articles.rows.length)}</button>
          <button type="button" role="radio" aria-checked={scope === "view"} className={scope === "view" ? "is-on" : ""} onClick={() => setScope("view")}>{uiText("{0}（{1}）", scopeLabel, rows.length)}</button>
        </div>
      </div>
      <div className="rl-exports">
        <button type="button" className="rl-export" disabled={!pick.length} onClick={() => run("json")}><b>JSON</b><span>{uiText("全部字段、正文和划线，可以再导入")}</span></button>
        <button type="button" className="rl-export" disabled={!pick.length} onClick={() => run("md")}><b>Markdown</b><span>{uiText("标题、链接、摘要、标签和划线，适合放进笔记")}</span></button>
        <button type="button" className="rl-export" disabled={!pick.length} onClick={() => run("csv")}><b>CSV</b><span>{uiText("一篇一行，用表格打开")}</span></button>
      </div>
      <label className="rl-check-row"><input type="checkbox" checked={withText} onChange={(e) => setWithText(e.target.checked)} /><span>{uiText("Markdown 里带上保存的正文")}</span></label>
    </Dialog>
  );
}

export function DigestDialog({ page, onClose }: { page: string; onClose: () => void }) {
  const cmds = digestCommands(page || "<pg_id>");
  const [msg, setMsg] = useState("");
  const row = (title: string, text: string, cmd: string) => (
    <div className="rl-digest">
      <div className="rl-digest-title"><CalendarClock className="ico" />{title}</div>
      <div className="rl-digest-text">{text}</div>
      <div className="rl-cmd"><code>{cmd}</code><button type="button" className="icon-btn" title={uiText("复制")} aria-label={uiText("复制")} onClick={() => void copy(cmd).then((ok) => kit.flash(ok ? uiText("命令已复制") : uiText("复制不了")))}><Copy className="ico" /></button></div>
    </div>
  );
  return (
    <Dialog title={uiText("每日推荐和每周清理")} wide onClose={onClose} foot={<>
      <span className="rl-modal-hint">{msg}</span>
      {canPropose() ? <button type="button" className="btn btn-primary" onClick={() => void proposeDigests(page).then(setMsg)}>{uiText("一键设好")}</button> : null}
      <button type="button" className="btn" onClick={onClose}>{uiText("好的")}</button>
    </>}>
      <p className="rl-dialog-text">{uiText("让一个 agent 定时来看你的稍后读：每天傍晚挑 3 篇今晚读的，写在列表顶上；每周把等了一个多月的找出来，提醒你读一读或者归档。没设的时候，列表顶上也会按等待时间和篇幅挑 3 篇。")}</p>
      {row(uiText("每天 18:30 · 今晚读这 3 篇"), uiText("从没读完的里面挑，照顾篇幅和你最近读的方向，每篇写一句为什么。"), cmds.daily)}
      {row(uiText("每周日 10:00 · 每周清理"), uiText("列出等了 30 天以上还没打开的，建议哪些值得读、哪些可以归档。"), cmds.weekly)}
      {!canPropose() && <p className="rl-hint"><RefreshCw className="ico" />{uiText("在一台装了 myco 的电脑上运行一次（把 <agent> 换成处理这个页面的 agent 的名字），之后它会按时自己跑。")}</p>}
    </Dialog>
  );
}

export function EditDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const a = articles.get(id);
  const [title, setTitle] = useState(str(a?.data.title));
  const [url, setUrl] = useState(str(a?.data.url));
  const [note, setNote] = useState(str(a?.data.note));
  const [tags, setTags] = useState(list(a?.data.tags).join(" "));
  if (!a) return null;
  const submit = () => {
    patch(id, { title: title.trim(), url: url.trim() || str(a.data.url), note: note.trim(), tags: [...new Set(tags.split(/[,，#\s]+/).map((t) => t.trim()).filter(Boolean))] });
    onClose();
  };
  return (
    <Dialog title={uiText("编辑")} onClose={onClose} foot={<>
      <button type="button" className="btn" onClick={onClose}>{uiText("取消")}</button>
      <button type="button" className="btn btn-primary" disabled={!kit.canEdit} onClick={submit}>{uiText("保存")}</button>
    </>}>
      <label className="rl-field"><span className="rl-field-label">{uiText("标题")}</span><input className="fi" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="rl-field"><span className="rl-field-label">{uiText("链接")}</span><input className="fi" value={url} onChange={(e) => setUrl(e.target.value)} /></label>
      <label className="rl-field"><span className="rl-field-label">{uiText("标签")}</span><input className="fi" value={tags} placeholder={uiText("用空格或逗号分开")} onChange={(e) => setTags(e.target.value)} /></label>
      <label className="rl-field"><span className="rl-field-label">{uiText("备注")}</span><textarea className="fi" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></label>
    </Dialog>
  );
}

export function KeysDialog({ onClose }: { onClose: () => void }) {
  const groups: [string, [string, string][]][] = [
    [uiText("列表"), [
      ["J / K", uiText("下一篇 / 上一篇")], ["↵ / O", uiText("打开阅读")], ["X", uiText("选择")], ["E", uiText("归档")], ["L", uiText("稍后读")], ["I", uiText("移回收件箱")],
      ["S", uiText("设为收藏")], ["T", uiText("标签")], ["#", uiText("删除")], ["A", uiText("保存链接")], ["/", uiText("搜索")], ["V", uiText("列表 / 卡片")],
      ["G I · G L · G A · G F · G H", uiText("去收件箱 · 稍后读 · 归档 · 收藏 · 划线")], [uiText("⌘V 粘贴"), uiText("直接保存剪贴板里的链接")],
    ]],
    [uiText("阅读"), [
      ["Esc", uiText("回到列表")], ["J / K", uiText("往下 / 往上滚")], ["[ / ]", uiText("上一篇 / 下一篇")], ["H", uiText("给选中的文字划线")], ["N", uiText("划线并写笔记")],
      ["Shift+H", uiText("划线与笔记")], ["+ / -", uiText("字号")], ["O", uiText("打开原网页")], ["E · S · L · T", uiText("归档 · 收藏 · 稍后读 · 标签")],
    ]],
  ];
  return (
    <Dialog title={uiText("快捷键")} wide onClose={onClose}>
      <div className="rl-keys">
        {groups.map(([g, keys]) => (
          <div key={g} className="rl-keys-group">
            <div className="rl-keys-title">{g}</div>
            {keys.map(([k, v]) => <div key={k} className="rl-key"><span>{v}</span><kbd>{k}</kbd></div>)}
          </div>
        ))}
      </div>
    </Dialog>
  );
}
