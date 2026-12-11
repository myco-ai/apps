import '../_lib/sheet.css';
import './style.css';
import { useEffect, useRef, useState } from 'react';
import { mount, useKit, Toast, uid } from '../_lib/appkit';
import { t as uiText } from '../_lib/i18n';
import { myco, dark, save } from '../_lib/myco';
import { decode, diagrams, kit, persist } from './model';
import { ddl, empty, parseDiagram, svg, types, validate, withoutColumn, withoutTable, type Column, type Diagram, type Table } from './domain';
import { Board } from './board';
import { Confirm } from './confirm';
const labels = (): Record<string,string> => ({ default_invalid: uiText('默认值不能包含空字符'), table_name: uiText('表名需为1–63字节且不含控制字符'), duplicate_table: uiText('表名重复'), empty_table: uiText('表至少需要一列'), column_name: uiText('列名需为1–63字节且不含控制字符'), duplicate_column: uiText('同一表中的列名重复'), primary_nullable: uiText('主键列不能允许空值'), default_type: uiText('默认值与数字或布尔类型不匹配'), missing_endpoint: uiText('外键引用的表或列不存在'), type_mismatch: uiText('外键两端类型需要一致'), target_not_unique: uiText('外键目标需为唯一列或单列主键'), set_null_required: uiText('SET NULL要求来源列允许空值且不是主键'), duplicate_relation: uiText('重复的外键关系') });
function App() {
    useKit(kit);
    const [, refresh] = useState(0);
    useEffect(() => myco?.on?.('preferences', () => refresh(n => n + 1)), []);
    const [active, setActive] = useState(diagrams.rows[0]?.id || uid('schema-')), [value, setValue] = useState<Diagram>(() => { try {
        return decode(diagrams.rows[0] || null);
    }
    catch {
        return empty();
    } }), [base, setBase] = useState(diagrams.rows[0]?.version || 0), [dirty, setDirty] = useState(false), [selected, setSelected] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [panel, setPanel] = useState('edit'), [confirm, setConfirm] = useState<{
        table: string;
        column?: string;
    } | null>(null);
    const [readInvalid,setReadInvalid]=useState(()=>{try{decode(diagrams.rows[0]||null);return false;}catch{return true;}});
    const working = useRef(false), draftGeneration = useRef(0), fileRead = useRef(0), input = useRef<HTMLInputElement>(null);
    useEffect(()=>()=>{draftGeneration.current++;fileRead.current++;},[]);
    const row = diagrams.get(active), changed = !!row && row.version !== base, table = value.tables.find(t => t.id === selected), problems = validate(value);
    const edit = (next: Diagram) => { if (!kit.canEdit || working.current || readInvalid)
        return; draftGeneration.current++; setValue(next); setDirty(true); setError(''); };
    const patchTable = (patch: Partial<Table>) => { if (table)
        edit({ ...value, tables: value.tables.map(t => t.id === table.id ? { ...t, ...patch } : t) }); };
    const patchColumn = (id: string, patch: Partial<Column>) => { if (table)
        patchTable({ columns: table.columns.map(c => c.id === id ? { ...c, ...patch, ...(patch.primary === true ? { nullable: false } : {}) } : c) }); };
    const load = (id: string) => { if (dirty) {
        setError(uiText('请先保存或放弃本机草稿，再切换结构'));
        return;
    } try {
        const r = diagrams.get(id);
        draftGeneration.current++;
        setValue(decode(r));
        setActive(id);
        setBase(r?.version || 0);
        setReadInvalid(false);
        setSelected('');
        setError('');
    }
    catch {
        setError(uiText('结构记录无法读取，请检查JSON格式'));
    } };
    const discard = () => { try {
        draftGeneration.current++;
        setValue(decode(row));
        setBase(row?.version || 0);
        setReadInvalid(false);
        setDirty(false);
        setSelected('');
        setError('');
    }
    catch {
        setError(uiText('结构记录无法读取，请检查JSON格式'));
    } };
    const saveDraft = async () => { if (working.current)
        return; working.current = true; setBusy(true); setError(''); try {
        const saved = await persist(value, active, base);
        setBase(saved.version);
        setDirty(false);
    }
    catch (e) {
        setError((e as {
            code?: string;
        }).code === 'conflict' ? uiText('结构已被别人修改，草稿仍保留。请导出JSON后重新载入并合并。') : uiText('结构保存失败，草稿仍保留，请核对权限和大小'));
    }
    finally {
        working.current = false;
        setBusy(false);
    } };
    const exportFile = async (kind: string) => { try {
        const checked = parseDiagram(JSON.stringify(value));
        if (kind === 'json')
            await save('schema.json', JSON.stringify(checked, null, 2), 'application/json');
        else if (kind === 'sql')
            await save('schema.sql', ddl(checked), 'text/plain');
        else {
            const image = svg(checked, dark());
            await save('schema.svg', image.text, 'image/svg+xml');
        }
    }
    catch {
        setError(uiText('导出失败，请先修复结构校验问题或缩小内容'));
    } };
    const addTable = () => { if (value.tables.length >= 40)
        return; const id = uid('table-'); edit({ ...value, tables: [...value.tables, { id, name: 'table_' + (value.tables.length + 1), description: '', x: 60 + value.tables.length % 3 * 310, y: 60 + Math.floor(value.tables.length / 3) * 240, columns: [{ id: uid('col-'), name: 'id', type: 'bigint', nullable: false, primary: true, unique: false, default: '', description: '' }] }] }); setSelected(id); };
    return <div className="app ss-app"><header className="ss-top"><div><h1>{uiText('数据库建模')}</h1><p>{uiText('画清表与约束，再审阅PostgreSQL DDL；不会连接数据库')}</p></div><div className="ss-tools"><select className="fi" aria-label={uiText('选择结构')} value={diagrams.get(active) ? active : ''} disabled={busy} onChange={e => load(e.target.value)}><option value="">{uiText('未保存结构')}</option>{diagrams.rows.map(r => <option key={r.id} value={r.id}>{r.data.title || r.id}</option>)}</select><button className="btn" disabled={dirty || busy || !kit.canEdit} onClick={() => { draftGeneration.current++;setReadInvalid(false);setActive(uid('schema-')); setValue(empty()); setBase(0); setSelected(''); }}>{uiText('新结构')}</button><button className="btn btn-primary" disabled={!dirty || busy || !kit.canEdit} onClick={() => void saveDraft()}>{busy ? uiText('正在保存…') : uiText('保存结构')}</button></div></header>
 <div className="ss-toolbar"><input className="fi" aria-label={uiText('结构名称')} placeholder={uiText('结构名称')} disabled={!kit.canEdit || busy} value={value.title} maxLength={120} onChange={e => edit({ ...value, title: e.target.value })}/><button className="btn" disabled={!kit.canEdit || busy || readInvalid || value.tables.length >= 40} onClick={addTable}>{uiText('添加表')}</button><button className="btn" onClick={() => setPanel(panel === 'ddl' ? 'edit' : 'ddl')}>{uiText('审阅DDL')}</button><button className="btn" onClick={() => void exportFile('sql')} disabled={readInvalid || !!problems.length}>{uiText('导出DDL')}</button><button className="btn" disabled={readInvalid} onClick={() => void exportFile('svg')}>{uiText('导出图片SVG')}</button><button className="btn" disabled={readInvalid} onClick={() => void exportFile('json')}>{uiText('导出JSON')}</button><button className="btn" disabled={!kit.canEdit || busy || dirty} onClick={() => input.current?.click()}>{uiText('导入JSON')}</button><input type="file" accept=".json" hidden ref={input} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file)
        return; void (async () => { try {
        if (file.size > 58000)
            throw Error('large');
        const token=draftGeneration.current, readToken=++fileRead.current;
        const bytes=await file.arrayBuffer();
        if(readToken!==fileRead.current)return;
        if(token!==draftGeneration.current){setError(uiText('导入期间草稿已变化，请重新选择文件'));return;}
        const parsed = parseDiagram(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
        edit(parsed);
        setSelected('');
    }
    catch {
        setError(uiText('JSON无法读取，需为本应用格式且小于58 KB'));
    } })(); }}/></div>
 {(changed || dirty) && <div className="ss-banner">{changed ? uiText('共享结构有新版本；不会覆盖你的草稿') : uiText('草稿尚未保存')}<button className="btn" disabled={busy} onClick={discard}>{uiText('放弃草稿并载入最新')}</button></div>}{!kit.canEdit && <p className="ss-banner">{uiText('此页面只读，可以查看和导出结构')}</p>}{readInvalid&&<p role="alert" className="ss-error">{uiText('结构记录无法读取，请检查JSON格式')}</p>}{error && <p role="alert" className="ss-error">{error}</p>}
 <div className="ss-work"><section className="ss-canvas"><Board value={value} readonly={!kit.canEdit || busy || readInvalid} onMove={(id, x, y) => edit({ ...value, tables: value.tables.map(t => t.id === id ? { ...t, x, y } : t) })} onSelect={setSelected} onConnect={c => { if (c.source && c.target && c.sourceHandle && c.targetHandle)
        edit({ ...value, relations: [...value.relations, { id: uid('fk-'), fromTable: c.source, fromColumn: c.sourceHandle, toTable: c.target, toColumn: c.targetHandle, onDelete: 'NO ACTION' }] }); }}/>{!value.tables.length && <div className="ss-empty">{uiText('添加第一张表，再从列右侧拖到目标列左侧建立外键')}</div>}</section><aside className="ss-inspector">{panel === 'ddl' ? <><h2>{uiText('PostgreSQL DDL')}</h2><pre>{problems.length ? uiText('请先修复下方约束问题') : ddl(value)}</pre></> : table ? <><h2>{uiText('表与列')}</h2><label>{uiText('表名')}<input className="fi" disabled={!kit.canEdit || busy} value={table.name} onChange={e => patchTable({ name: e.target.value })}/></label><label>{uiText('约束说明')}<textarea className="fi" disabled={!kit.canEdit || busy} rows={2} maxLength={2000} value={table.description} onChange={e => patchTable({ description: e.target.value })}/></label><div className="ss-columns">{table.columns.map(c => <fieldset key={c.id} disabled={!kit.canEdit || busy}><div className="ss-row"><input className="fi" aria-label={uiText('列名')} value={c.name} onChange={e => patchColumn(c.id, { name: e.target.value })}/><button className="btn" aria-label={uiText('删除列')} onClick={() => setConfirm({ table: table.id, column: c.id })}>×</button></div><select className="fi" aria-label={uiText('列类型')} value={c.type} onChange={e => patchColumn(c.id, { type: e.target.value })}>{types.map(t => <option key={t}>{t}</option>)}</select><div className="ss-flags"><label><input type="checkbox" checked={c.primary} onChange={e => patchColumn(c.id, { primary: e.target.checked })}/>PK</label><label><input type="checkbox" checked={c.unique} onChange={e => patchColumn(c.id, { unique: e.target.checked })}/>UNIQUE</label><label><input type="checkbox" checked={c.nullable} disabled={c.primary} onChange={e => patchColumn(c.id, { nullable: e.target.checked })}/>{uiText('允许空值')}</label></div><input className="fi" aria-label={uiText('默认字面值')} placeholder={uiText('默认字面值（留空则无默认值）')} value={c.default} onChange={e => patchColumn(c.id, { default: e.target.value })}/><input className="fi" aria-label={uiText('列说明')} placeholder={uiText('列说明')} value={c.description} onChange={e => patchColumn(c.id, { description: e.target.value })}/></fieldset>)}</div><button className="btn" disabled={!kit.canEdit || busy || table.columns.length >= 50} onClick={() => patchTable({ columns: [...table.columns, { id: uid('col-'), name: 'column_' + (table.columns.length + 1), type: 'text', nullable: true, primary: false, unique: false, default: '', description: '' }] })}>{uiText('添加列')}</button><button className="btn ss-danger" disabled={!kit.canEdit || busy} onClick={() => setConfirm({ table: table.id })}>{uiText('删除表')}</button></> : <p>{uiText('选择一张表编辑名称、列与约束')}</p>}
 <h2>{uiText('外键关系')}</h2><p className="ss-muted">{uiText('从引用列拖向被引用列。当前支持单列外键。')}</p>{value.relations.map(r => <div className="ss-relation" key={r.id}><span>{value.tables.find(t => t.id === r.fromTable)?.name} → {value.tables.find(t => t.id === r.toTable)?.name}</span><select className="fi" aria-label={uiText('删除规则')} disabled={!kit.canEdit || busy} value={r.onDelete} onChange={e => edit({ ...value, relations: value.relations.map(x => x.id === r.id ? { ...x, onDelete: e.target.value as typeof r.onDelete } : x) })}>{['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL'].map(v => <option key={v}>{v}</option>)}</select><button className="btn" disabled={!kit.canEdit || busy} onClick={() => edit({ ...value, relations: value.relations.filter(x => x.id !== r.id) })}>{uiText('移除关系')}</button></div>)}<h2>{uiText('关系校验')}</h2>{problems.length ? <ul className="ss-problems">{problems.map((p, i) => <li key={i}>{value.tables.find(t => t.id === p.table)?.name}: {labels()[p.code] || p.code}</li>)}</ul> : <p className="ss-muted">{uiText('当前结构校验通过')}</p>}</aside></div>
 {confirm && <Confirm onClose={() => setConfirm(null)} onConfirm={() => { edit(confirm.column ? withoutColumn(value, confirm.table, confirm.column) : withoutTable(value, confirm.table)); setConfirm(null); }}/>}<Toast kit={kit}/></div>;
}
void mount(kit, App);
