import "../_lib/sheet.css";
import "./scene.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Check, Download, Eye, EyeOff, Folder, Focus, Grip, Image, Layers, Lock, Maximize, Move3d, Plus, Redo2, Rotate3d, Trash2, Undo2, Unlock, Upload } from "lucide-react";
import { mount, Toast, uid, useKit } from "../_lib/appkit";
import { save } from "../_lib/myco";
import { t as uiText } from "../_lib/i18n";
import { clone, descendants, effectiveLocked, importJSON, KINDS, MAX_OBJECTS, object, readScene, sceneJSON, triangleCount, type Kind, type SceneData, type SceneObject, type Vec } from "./domain";
import { SceneEngine, type TransformMode } from "./engine";
import { GLB_LIMITS } from "./glb";
import { history, kit, observe, pending, removeScene, scenes, writeScene, type SceneRecord } from "./model";

const kindName = (kind: Kind) => ({ group: uiText("组"), box: uiText("方块"), sphere: uiText("球体"), cylinder: uiText("圆柱"), cone: uiText("圆锥"), torus: uiText("圆环"), plane: uiText("平面") })[kind];
const errorText = (error: unknown) => {
  const e = error as { message?: string; code?: string };
  const code = e.code || e.message;
  if (code === "conflict") return uiText("场景刚被修改，已保留最新内容，请重新操作");
  if (code === "unsupported_glb") return uiText("此 GLB 含不支持的内容：仅接受无贴图、无扩展的自包含静态模型");
  if (code === "glb_limit" || code === "too_large") return uiText("模型超过预览限制：8 MiB、128 节点、64 绘制批次、5 万三角面");
  if (["invalid_scene", "invalid_object", "invalid_hierarchy", "scale_limit", "invalid_format"].includes(code || "")) return uiText("场景参数无效或超过上限，请检查数值、层级和对象数量");
  if (code === "invalid_glb" || code === "empty_glb" || e instanceof SyntaxError) return uiText("文件无效或不在支持范围内");
  return uiText("没有保存成功，请检查连接后重试");
};
const blank = (): SceneData => ({ title: uiText("新场景"), note: "", objects: [] });
type Item = { row: SceneRecord; scene: SceneData };

function App() {
  useKit(kit);
  const [id, setID] = useState(""), [selected, setSelected] = useState(""), [mode, setMode] = useState<TransformMode>("translate");
  const [mobile, setMobile] = useState(innerWidth <= 760), [support, setSupport] = useState<boolean | null>(null);
  const [preview, setPreview] = useState(""), [loading, setLoading] = useState(false), [rail, setRail] = useState(false), [remove, setRemove] = useState<{ id: string; version: number } | null>(null);
  const engine = useRef<SceneEngine | null>(null), canvas = useRef<HTMLCanvasElement>(null), file = useRef<HTMLInputElement>(null), jsonFile = useRef<HTMLInputElement>(null), importToken = useRef(0);
  const lastScene = useRef<string | null>(null);
  const transformAction = useRef<(key: string, transform: Partial<SceneObject>, version: number) => void>(() => {});
  const parsed = useMemo(() => scenes.rows.flatMap(row => { try { return [{ row, scene: readScene(row.data) }]; } catch { return []; } }), [kit.version]);
  const active: Item | undefined = parsed.find(item => item.row.id === id) || parsed[0];
  const scene = active?.scene, row = active?.row, currentID = row?.id || "";
  const busy = pending.has(currentID), editable = kit.canEdit && !mobile && support === true && !preview && !loading && !busy;
  const selectedObject = scene?.objects.find(node => node.id === selected);
  const h = history(currentID); if (!busy) h.observe(row?.version || 0);
  useEffect(() => { if (id !== currentID) setID(currentID); }, [currentID, id]);
  useEffect(() => { const resize = () => setMobile(innerWidth <= 760); window.addEventListener("resize", resize); return () => window.removeEventListener("resize", resize); }, []);
  useEffect(() => {
    try {
      const instance = new SceneEngine(canvas.current!, {
        onSelect: setSelected,
        onTransform: (key, pose, version) => transformAction.current(key, pose, version),
        onLost: () => { engine.current = null; setSupport(false); setPreview(""); setLoading(false); importToken.current++; },
      });
      engine.current = instance; setSupport(true);
      return () => { importToken.current++; instance.dispose(); engine.current = null; };
    } catch { setSupport(false); }
  }, []);
  useEffect(() => {
    importToken.current++; engine.current?.clearPreview(); setPreview(""); setLoading(false); setSelected(""); setRemove(null);
    engine.current?.fit();
  }, [currentID]);
  useEffect(() => { engine.current?.sync(scene || blank(), row?.version || 0, selected, editable, mode, busy); if (lastScene.current !== currentID) { engine.current?.fit(); lastScene.current = currentID; } }, [scene, row?.version, selected, editable, mode, currentID, busy]);
  const edit = async (next: SceneData, version: number, direction: "edit" | "undo" | "redo" = "edit") => {
    if (!row || !editable) return false;
    try { await writeScene(row.id, next, version, direction); return true; }
    catch (error) { kit.flash(errorText(error)); return false; }
  };
  transformAction.current = (key, pose, version) => {
    if (!scene || !row || !editable || effectiveLocked(scene, key)) return;
    const next = clone(scene), target = next.objects.find(node => node.id === key);
    if (target) { Object.assign(target, pose); void edit(next, version); }
  };
  const add = (kind: Kind) => {
    if (!scene || !row || !editable) return;
    const key = uid("o-"), next = clone(scene);
    if (next.objects.length >= MAX_OBJECTS) { kit.flash(uiText("每个场景最多 64 个对象")); return; }
    const node = object(kind, key, kindName(kind)); if (kind === "plane") { node.rotation = [-90, 0, 0]; node.position = [0, 0, 0]; }
    next.objects.push(node); setSelected(key); void edit(next, row.version);
  };
  const addScene = async (data = blank()) => {
    if (!kit.canEdit || mobile || support !== true || loading || kit.pending) return;
    try { const record = await writeScene(uid("scene-"), data, 0); setID(record.id); setSelected(""); }
    catch (error) { kit.flash(errorText(error)); }
  };
  const updateNode = (key: string, patch: Partial<SceneObject>) => {
    if (!scene || !row) return;
    const next = clone(scene), target = next.objects.find(node => node.id === key);
    if (target) { Object.assign(target, patch); void edit(next, row.version); }
  };
  const removeObject = () => {
    if (!scene || !row || !selectedObject || effectiveLocked(scene, selectedObject.id)) return;
    const all = descendants(scene, selectedObject.id), next = clone(scene);
    if (next.objects.some(n => all.has(n.id) && n.locked)) { kit.flash(uiText("请先解锁要删除的对象")); return; }
    next.objects = next.objects.filter(n => !all.has(n.id)); setSelected(""); void edit(next, row.version);
  };
  const exportJSON = async () => { if (scene) try { await save("scene.json", sceneJSON(scene), "application/json"); kit.flash(uiText("已存到下载")); } catch { kit.flash(uiText("导出失败，请重试")); } };
  const exportPNG = async () => { try { if (engine.current) { await save("scene.png", await engine.current.png(), "image/png"); kit.flash(uiText("已存到下载")); } } catch { kit.flash(uiText("导出失败，请重试")); } };
  const openFile = async (files: FileList | null, type: "glb" | "json") => {
    const input = files?.[0]; if (!input) return;
    const token = ++importToken.current; setLoading(true);
    try {
      if (input.size > (type === "glb" ? GLB_LIMITS.bytes : 58 * 1024)) throw Error("too_large");
      if (type === "glb") {
        if (!/\.glb$/i.test(input.name) || !engine.current) throw Error("unsupported_glb");
        const buffer = await input.arrayBuffer(); if (token !== importToken.current) return;
        if (await engine.current.loadGLB(buffer) && token === importToken.current) setPreview(input.name);
      } else if (kit.canEdit && !mobile) {
        const data = importJSON(await input.text()); if (token !== importToken.current) return;
        const record = await writeScene(uid("scene-"), data, 0);
        if (token === importToken.current) setID(record.id);
      }
    } catch (error) { if (token === importToken.current) kit.flash(errorText(error)); }
    finally { if (token === importToken.current) setLoading(false); }
  };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!editable || /INPUT|TEXTAREA|SELECT/.test((event.target as HTMLElement)?.tagName)) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault(); const direction = event.shiftKey ? "redo" : "undo", target = h[direction].at(-1);
        if (target && row) void edit(target, row.version, direction);
      }
    };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  });
  const chooseScene = (key: string) => { setID(key); setSelected(""); setRail(false); };

  return <div className="app sc">
    <header className="sc-header"><Box className="ico" /><h1>{uiText("场景工坊")}</h1><span className="sc-save" role="status">{kit.pending ? uiText("正在保存…") : kit.failed ? uiText("没保存上") : !kit.canEdit ? uiText("只能查看") : uiText("已保存")}</span><span className="sc-grow" /><button className="btn sc-layer-toggle" onClick={() => setRail(!rail)} aria-expanded={rail} aria-label={uiText("场景与图层")}><Layers className="ico" /><span>{uiText("场景与图层")}</span></button><button className="btn" disabled={!scene || !!preview} onClick={() => void exportJSON()} aria-label={uiText("导出场景 JSON")} title={uiText("导出场景 JSON")}><Download className="ico" /><span>JSON</span></button><button className="btn" disabled={support !== true} onClick={() => void exportPNG()} aria-label={uiText("导出当前视图 PNG")} title={uiText("导出当前视图 PNG")}><Image className="ico" /><span>PNG</span></button></header>
    <div className="sc-work">
      <aside className={"sc-rail" + (rail ? " is-open" : "")}>
        <div className="sc-section-head"><span>{uiText("场景")}</span><button className="icon-btn" disabled={!editable && !!scene || !kit.canEdit || mobile || support !== true || loading || !!kit.pending} aria-label={uiText("新建场景")} onClick={() => void addScene()}><Plus className="ico" /></button></div>
        <div className="sc-scenes">{parsed.map(item => <button key={item.row.id} className={"sc-scene" + (item.row.id === currentID ? " is-on" : "")} onClick={() => chooseScene(item.row.id)}><Box className="ico" /><span>{item.scene.title}</span>{item.row.id === currentID && <Check className="ico" />}</button>)}</div>
        {parsed.length < scenes.rows.length && <p className="sc-hint" role="status">{uiText("部分场景参数无效，已跳过；请让作者按白名单修正")}</p>}
        <div className="sc-section-head"><span>{uiText("对象层级")}</span><span>{scene?.objects.length || 0}/{MAX_OBJECTS}</span></div>
        <div className="sc-tree">{scene ? <Tree scene={scene} selected={selected} editable={editable} onSelect={setSelected} onPatch={updateNode} /> : <p className="sc-hint">{uiText("还没有场景")}</p>}</div>
        <div className="sc-rail-bottom"><button className="btn" disabled={!row || !editable} onClick={() => setRemove(remove ? null : row ? { id: row.id, version: row.version } : null)}><Trash2 className="ico" />{uiText("删除场景")}</button>
          {remove && row && <div className="sc-confirm"><p>{remove.version !== row.version || remove.id !== row.id ? uiText("场景已被修改，请取消后重新确认删除") : uiText("删除整个场景？此操作不能撤销。")}</p><button className="btn" disabled={busy || !editable || remove.version !== row.version || remove.id !== row.id} onClick={() => { void removeScene(remove.id, remove.version).then(() => { setRemove(null); setID(""); }).catch(e => kit.flash(errorText(e))); }}>{uiText("确认删除")}</button><button className="btn" onClick={() => setRemove(null)}>{uiText("取消")}</button></div>}
        </div>
      </aside>
      <main className="sc-stage">
        <div className="sc-tools">
          <div className="seg" aria-label={uiText("变换工具")}>{([["translate", Move3d, uiText("移动")], ["rotate", Rotate3d, uiText("旋转")], ["scale", Maximize, uiText("对象缩放")]] as const).map(([value, Icon, name]) => <button key={value} className={mode === value ? "is-on" : ""} disabled={!editable} onClick={() => setMode(value)} title={name} aria-label={name}><Icon className="ico" /><span>{name}</span></button>)}</div>
          <button className="icon-btn" disabled={!editable || !h.undo.length} aria-label={uiText("撤销")} onClick={() => row && void edit(h.undo.at(-1)!, row.version, "undo")}><Undo2 className="ico" /></button><button className="icon-btn" disabled={!editable || !h.redo.length} aria-label={uiText("重做")} onClick={() => row && void edit(h.redo.at(-1)!, row.version, "redo")}><Redo2 className="ico" /></button><span className="sc-grow" />
          <button className="icon-btn sc-fit" disabled={support !== true} aria-label={uiText("适合视图")} onClick={() => engine.current?.fit()}><Focus className="ico" /></button>
          <button className="btn" disabled={support !== true || loading} onClick={() => file.current?.click()}><Upload className="ico" />{uiText("本机 GLB 预览")}</button><button className="btn sc-json-import" disabled={!editable && !!scene || !kit.canEdit || mobile || support !== true || loading || !!kit.pending} onClick={() => jsonFile.current?.click()}>{uiText("导入 JSON")}</button>
          <input ref={file} type="file" accept=".glb" hidden onChange={e => { void openFile(e.target.files, "glb"); e.target.value = ""; }} /><input ref={jsonFile} type="file" accept=".json" hidden onChange={e => { void openFile(e.target.files, "json"); e.target.value = ""; }} />
        </div>
        {mobile && <div className="sc-banner">{uiText("手机浏览模式：可旋转视图和预览模型；编辑请使用宽屏。")}</div>}
        {preview && <div className="sc-banner"><span>{uiText("本机预览：{0}；不会上传或修改共享场景", preview)}</span><button className="btn" onClick={() => { importToken.current++; engine.current?.clearPreview(); setPreview(""); }}>{uiText("退出预览")}</button></div>}
        {loading && <div className="sc-banner" role="status">{uiText("正在检查并载入模型…")}</div>}
        <div className="sc-viewport"><canvas ref={canvas} aria-label={uiText("三维场景视图")} />
          {support === false && <div className="sc-fallback" role="status"><Box /><h2>{uiText("此设备暂不支持 WebGL2，或画布已中断")}</h2><p>{uiText("仍可查看场景与对象列表、导出 JSON。重新打开页面可尝试恢复画布。")}</p></div>}
          {support === true && !scene && !preview && <div className="sc-empty"><h2>{uiText("从一个几何体开始")}</h2><p>{uiText("搭建讲解模型、产品草图和轻量三维场景。")}</p><button className="btn btn-primary" disabled={!kit.canEdit || mobile || !!kit.pending} onClick={() => void addScene()}>{uiText("新建场景")}</button></div>}
          <div className="sc-canvas-caption"><span>{preview ? uiText("仅在本机预览") : uiText("拖动旋转 · 滚轮缩放")}</span><span>{scene && !preview ? uiText("{0} 个对象 · {1} 三角面", scene.objects.length, triangleCount(scene)) : ""}</span></div>
        </div>
        <div className="sc-add"><span>{uiText("添加对象")}</span>{KINDS.map(kind => <button key={kind} className="btn" disabled={!editable || !scene || scene.objects.length >= MAX_OBJECTS} onClick={() => add(kind)}>{kind === "group" ? <Folder className="ico" /> : <Plus className="ico" />}{kindName(kind)}</button>)}</div>
      </main>
      <aside className="sc-inspector">{row && scene ? <Inspector key={row.id + ":" + selected} row={row} scene={scene} node={selectedObject} editable={editable} onApply={edit} onDelete={removeObject} /> : <p className="sc-hint">{uiText("创建或选择一个场景")}</p>}</aside>
    </div><Toast kit={kit} />
  </div>;
}
function Tree({ scene, selected, editable, onSelect, onPatch }: { scene: SceneData; selected: string; editable: boolean; onSelect: (id: string) => void; onPatch: (id: string, patch: Partial<SceneObject>) => void }) {
  const nodes = (parent: string, depth = 0): JSX.Element[] => scene.objects.filter(n => n.parent === parent).flatMap(n => [
    <div key={n.id} className={"sc-node" + (selected === n.id ? " is-on" : "")} style={{ paddingLeft: 8 + depth * 14 }} data-object={n.id}>
      <button className="sc-node-name" onClick={() => onSelect(n.id)} title={n.name}>{n.kind === "group" ? <Folder className="ico" /> : <Box className="ico" />}<span>{n.name}</span></button>
      <button className="icon-btn" aria-label={uiText("显示或隐藏：{0}", n.name)} disabled={!editable || effectiveLocked(scene, n.id)} onClick={() => onPatch(n.id, { visible: !n.visible })}>{n.visible ? <Eye className="ico" /> : <EyeOff className="ico" />}</button>
      <button className="icon-btn" aria-label={uiText("锁定或解锁：{0}", n.name)} disabled={!editable || !!n.parent && effectiveLocked(scene, n.parent)} onClick={() => onPatch(n.id, { locked: !n.locked })}>{n.locked ? <Lock className="ico" /> : <Unlock className="ico" />}</button>
    </div>, ...nodes(n.id, depth + 1),
  ]);
  return <>{nodes("")}</>;
}
function Inspector({ row, scene, node, editable, onApply, onDelete }: { row: SceneRecord; scene: SceneData; node?: SceneObject; editable: boolean; onApply: (next: SceneData, version: number) => Promise<boolean>; onDelete: () => void }) {
  const [base, setBase] = useState(row.version), [draft, setDraft] = useState(() => clone(scene)), [dirty, setDirty] = useState(false);
  const stale = dirty && base !== row.version;
  useEffect(() => { if (!dirty) { setDraft(clone(scene)); setBase(row.version); } }, [row.version, dirty]);
  const current = node ? draft.objects.find(n => n.id === node.id) : undefined;
  const locked = !!node && effectiveLocked(scene, node.id);
  const change = (patch: Partial<SceneObject>) => { if (current) { setDraft(d => ({ ...d, objects: d.objects.map(n => n.id === current.id ? { ...n, ...patch } : n) })); setDirty(true); } };
  const values = (key: "position" | "rotation" | "scale", label: string) => current && <fieldset className="sc-vector"><legend>{label}</legend>{current[key].map((v, i) => <label key={i}><span>{["X", "Y", "Z"][i]}</span><input key={base + ":" + v} aria-label={label + " " + ["X", "Y", "Z"][i]} type="number" step={key === "rotation" ? 5 : .1} defaultValue={v} disabled={!editable || locked} onFocus={() => setDirty(true)} onBlur={e => { const n = e.target.valueAsNumber; if (!Number.isFinite(n)) { e.target.value = String(v); return; } const next = [...current[key]] as Vec; next[i] = n; change({ [key]: next }); }} /></label>)}</fieldset>;
  const forbidden = node ? descendants(scene, node.id) : new Set<string>();
  return <><h2>{node ? uiText("对象属性") : uiText("场景属性")}</h2>
    {stale && <div className="sc-inspector-notice" role="status">{uiText("内容刚被修改，请载入最新版本")}<button className="btn" onClick={() => { setDirty(false); setDraft(clone(scene)); setBase(row.version); }}>{uiText("载入最新内容")}</button></div>}
    {current ? <><label className="sc-field"><span>{uiText("对象名称")}</span><input value={current.name} maxLength={80} disabled={!editable || locked} onChange={e => change({ name: e.target.value })} /></label>
      <p className="sc-hint">{kindName(current.kind)} · {uiText("坐标相对于父组")}</p>{values("position", uiText("位置"))}{values("rotation", uiText("角度"))}{values("scale", uiText("比例"))}
      <fieldset className="sc-parents"><legend>{uiText("所属组")}</legend>{[{ id: "", name: uiText("根层级") }, ...scene.objects.filter(n => n.kind === "group" && !forbidden.has(n.id))].map(n => <button key={n.id} className={"btn" + (current.parent === n.id ? " is-on" : "")} disabled={!editable || locked} onClick={() => change({ parent: n.id })}>{n.name}</button>)}</fieldset>
      {current.kind !== "group" && <><label className="sc-field sc-color"><span>{uiText("颜色")}</span><input type="color" aria-label={uiText("对象颜色")} value={current.color} disabled={!editable || locked} onChange={e => change({ color: e.target.value })} /></label>
        <label className="sc-field"><span>{uiText("粗糙度")}: {current.roughness}</span><input type="range" aria-label={uiText("粗糙度")} min="0" max="1" step=".05" value={current.roughness} disabled={!editable || locked} onChange={e => change({ roughness: +e.target.value })} /></label>
        <label className="sc-field"><span>{uiText("金属度")}: {current.metalness}</span><input type="range" aria-label={uiText("金属度")} min="0" max="1" step=".05" value={current.metalness} disabled={!editable || locked} onChange={e => change({ metalness: +e.target.value })} /></label></>}
    </> : <><label className="sc-field"><span>{uiText("场景名称")}</span><input value={draft.title} maxLength={100} disabled={!editable} onChange={e => { setDraft({ ...draft, title: e.target.value }); setDirty(true); }} /></label><label className="sc-field"><span>{uiText("场景说明")}</span><textarea value={draft.note} maxLength={2000} disabled={!editable} rows={5} onChange={e => { setDraft({ ...draft, note: e.target.value }); setDirty(true); }} /></label><p className="sc-hint">{uiText("单场景最多 64 个对象。使用少量几何体表达一个清晰的想法。")}</p></>}
    <button className="btn btn-primary sc-apply" disabled={!dirty || stale || !editable || locked} onClick={() => { void onApply(draft, base).then(ok => { if (ok) setDirty(false); }); }}>{uiText("应用更改")}</button>
    {node && <button className="btn sc-delete-object" disabled={!editable || locked} onClick={onDelete}><Trash2 className="ico" />{uiText("删除对象及子项")}</button>}
    <div className="sc-inspector-limit"><Grip className="ico" /><span>{uiText("模型预览只接受无贴图、无扩展的自包含静态 GLB。原文件仅留在本机。")}</span></div>
  </>;
}
void mount(kit, App, observe);
