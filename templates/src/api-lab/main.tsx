import '../_lib/sheet.css';
import './style.css';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { myco, type CredentialConnection } from '../_lib/myco';
import { t as uiText } from '../_lib/i18n';
import { uid } from '../_lib/appkit';
import { draft, fresh, formatBody, methods, prepare, type LocalState, type RequestDraft } from './domain';
import * as local from './storage';
type ResponseView = {
    status: number;
    status_text: string;
    headers: Record<string, string>;
    body: string;
    encoding: string;
    truncated?: boolean;
    ms: number;
};
const errors = (): Record<string,string> => ({ invalid_json:uiText('JSON正文格式不正确，请先修正'), unsupported: uiText('此设备暂不支持该能力，请升级桌面App后重试'), permission_denied: uiText('请求未获授权，请核对目标地址和网络权限'), no_credentials: uiText('凭据连接不可用，请在宿主中重新连接'), timeout: uiText('等待响应超时，请先核对服务端结果再决定是否重发'), too_large: uiText('响应超过连接限制，未显示内容'), cancelled: uiText('操作已取消，请核对当前状态'), busy: uiText('连接正忙，请稍后手动发送'), rate_limited: uiText('请求过于频繁，请稍后手动发送'),  invalid_pairs: uiText('参数和请求头需为字符串值的JSON对象'), invalid_url: uiText('请输入没有账号、密码和片段的HTTP或HTTPS地址'), unsafe_headers: uiText('只能填写列表中的非敏感请求头，凭据请用宿主连接'), body_not_allowed: uiText('GET和HEAD不能带请求体'), credential_scope: uiText('Bearer连接仅支持同源GET或HEAD，不能带请求体'), credential_headers: uiText('Bearer请求不接受Content-Type'), repeated_query: uiText('Bearer请求暂不支持重复的查询参数名'), body_too_large: uiText('JSON请求体超过256 KiB'), invalid_backup: uiText('本机请求数据格式不正确'), local_conflict: uiText('另一个窗口刚保存了请求，请重新打开页面后再编辑'), storage_failed: uiText('本机数据无法保存，请核对存储空间后重新打开') });
const errorText = (e: unknown) => { const code = (e as {
    code?: string;
})?.code || (e as Error)?.message; const messages=errors();return messages[code] || uiText('操作未完成，请检查地址、授权或本机存储后重试'); };
function App() {
    const [, refresh] = useState(0);
    useEffect(() => myco?.on?.('preferences', () => refresh(n => n + 1)), []);
    const [state, setState] = useState<LocalState>(fresh), [request, setRequest] = useState<RequestDraft>(() => draft(uid('req-'), 'My collection')), [selected, setSelected] = useState('My collection');
    const [ready, setReady] = useState(false), [blocked, setBlocked] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [saving, setSaving] = useState(false), [response, setResponse] = useState<ResponseView | null>(null), [tab, setTab] = useState('body'), [connections, setConnections] = useState<CredentialConnection[]>([]), [credentialsReady, setCredentialsReady] = useState(false), [templates, setTemplates] = useState<{
        id: string;
        data: Record<string, unknown>;
    }[]>([]), [collectionName, setCollectionName] = useState(''), [remove, setRemove] = useState(false);
    const db = useRef<IDBDatabase>(), key = useRef(''), revision = useRef(0), lock = useRef(false), generation = useRef(0), sending = useRef(false), connecting = useRef(false), alive = useRef(true), templateRead = useRef(0);
    const refreshTemplates = async () => { const token = ++templateRead.current; try { const r = await myco!.data.list('templates'); if (alive.current && token === templateRead.current) setTemplates(r.records.map(r => ({id:r.id,data:r.data}))); } catch { if (alive.current && token === templateRead.current) setError(uiText('模板暂时无法读取，本机请求仍可使用')); } };
    useEffect(() => {
        alive.current = true;
        void (async () => {
            try {
                const ctx = await myco!.ready;
                if (!ctx.isolation) {
                    setBlocked(uiText('请更新myco App并重新打开页面后使用本机请求'));
                    return;
                }
                key.current = ctx.page.id + ':' + ctx.me.name;
                const database = await local.open(key.current);
                if (!alive.current) {
                    database.close();
                    return;
                }
                db.current = database;
                const saved = await local.read(database, key.current);
                if (!alive.current)
                    return;
                revision.current = saved.revision;
                const loaded = saved.revision === 0 ? {...saved.data,collections:[uiText('我的集合')]} : saved.data;
                setState(loaded);
                const c = loaded.collections[0] || uiText('我的集合');
                setSelected(c);
                setRequest(saved.data.requests[0] || draft(uid('req-'), c));
                setReady(true);
                try {
                    const caps = await myco?.os?.list();
                    const can = !!myco?.credentials && !!caps?.caps.find(c => c.name === 'credentials.http' && c.available);
                    setCredentialsReady(can);
                    if (can)
                        setConnections((await myco!.credentials!.list()).filter(c => c.authentication === 'bearer'));
                }
                catch { /* Anonymous requests remain available. */ }
                await refreshTemplates();
            }
            catch {
                if (alive.current)
                    setBlocked(uiText('无法读取本机请求，请检查本机存储并重新打开页面'));
            }
        })();
        return () => { alive.current = false; generation.current++; db.current?.close(); };
    }, []);
    const save = async (next: LocalState) => { if (lock.current || !ready || !db.current)
        return; lock.current = true; setSaving(true); setError(''); try {
        const rev = await local.write(db.current, key.current, revision.current, next);
        revision.current = rev;
        setState(next);
        return true;
    }
    catch (e) {
        setError(errorText(e));
        return false;
    }
    finally {
        lock.current = false;
        setSaving(false);
    } };
    const switchTo = (value: RequestDraft) => { if (sending.current)
        return; generation.current++; setRequest({ ...value }); setResponse(null); setError(''); setRemove(false); };
    const update = (patch: Partial<RequestDraft>) => { generation.current++; setRequest(r => ({ ...r, ...patch })); setResponse(null); };
    const send = async () => { if (sending.current || connecting.current || !ready)
        return; sending.current = true; setBusy(true); setResponse(null); setError(''); const token = ++generation.current; try {
        const conn = connections.find(c => c.id === request.credential && c.authentication === 'bearer');
        const args = prepare(request, conn?.origin);
        const transport = (myco?.features?.includes('os') ? myco.os?.net : undefined) || (myco?.features?.includes('net') ? myco.net : undefined);
        if (!transport)
            throw Error('unsupported');
        const start = performance.now();
        const r = await transport.fetch(args);
        if (alive.current && token === generation.current)
            setResponse({ ...r, ms: Math.round(performance.now() - start) });
    }
    catch (e) {
        if (alive.current && token === generation.current)
            setError(errorText(e));
    }
    finally {
        sending.current = false;
        if (alive.current)
            setBusy(false);
    } };
    const connect = async () => { if (!credentialsReady || busy || connecting.current)
        return; connecting.current=true;setBusy(true);setError(''); try {
        const url = new URL(request.url);
        if (url.protocol !== 'https:' || url.username || url.password)
            throw Error('invalid_url');
        const c = await myco!.credentials!.connect({ name: request.name || url.hostname, origin: url.origin, authentication: 'bearer', paths: [{ path: url.pathname }] });
        setConnections(await myco!.credentials!.list());
        update({ credential: c.id });
    }
    catch (e) {
        setError(errorText(e));
    } finally {connecting.current=false;if(alive.current)setBusy(false);} };
    const networkAvailable=!!((myco?.features?.includes('os')&&myco.os?.net)||(myco?.features?.includes('net')&&myco.net));
    if (blocked)
        return <div className="app al-block"><h1>{uiText('接口调试')}</h1><p role="alert">{blocked}</p></div>;
    if (!ready)
        return <div className="app al-block">{uiText('正在读取本机请求…')}</div>;
    return <div className="app al-app"><aside className="al-side"><h1>{uiText('接口调试')}</h1><p className="al-muted">{uiText('集合、参数和响应只留在本机')}</p><select className="fi" aria-label={uiText('请求集合')} value={selected} disabled={busy || saving} onChange={e => { setSelected(e.target.value); switchTo(draft(uid('req-'), e.target.value)); }}>{state.collections.map(c => <option key={c}>{c}</option>)}</select><div className="al-inline"><input className="fi" aria-label={uiText('新集合名称')} placeholder={uiText('新集合名称')} value={collectionName} maxLength={120} onChange={e => setCollectionName(e.target.value)}/><button className="btn" disabled={saving || busy || !collectionName.trim() || state.collections.includes(collectionName.trim()) || state.collections.length >= 100} onClick={() => { void save({ ...state, collections: [...state.collections, collectionName.trim()] }).then(ok => { if (ok) {
        setSelected(collectionName.trim());
        switchTo(draft(uid('req-'), collectionName.trim()));
        setCollectionName('');
    } }); }}>{uiText('添加')}</button></div>
 <nav>{state.requests.filter(r => r.collection === selected).map(r => <button className={r.id === request.id ? 'al-item is-on' : 'al-item'} key={r.id} disabled={busy || saving} onClick={() => switchTo(r)}><small>{r.method}</small><span>{r.name || r.url}</span></button>)}</nav><button className="btn" disabled={busy || saving} onClick={() => switchTo(draft(uid('req-'), selected))}>{uiText('新请求')}</button><details><summary>{uiText('agent的非敏感模板')}</summary><button className="btn" disabled={busy || saving} onClick={()=>void refreshTemplates()}>{uiText('刷新模板')}</button><p className="al-muted">{uiText('复制到本机后检查内容，再手动发送')}</p>{templates.map(r => <button key={r.id} className="al-item" disabled={busy || saving} onClick={() => { const string = (k: string, f = '') => typeof r.data[k] === 'string' ? String(r.data[k]).slice(0, 262144) : f; const method = string('method', 'GET'); switchTo({ ...draft(uid('req-'), selected), name: string('title').slice(0, 120), method: methods.includes(method) ? method : 'GET', url: string('url', 'https://example.com/'), query: string('query', '{}'), headers: string('headers', '{}'), body: string('body') }); }}>{String(r.data.title || r.id)}</button>)}</details></aside>
 <main className="al-main"><header className="al-heading"><div><h2>{uiText('手动请求')}</h2><p>{uiText('先检查目标和参数。发送操作可能改变服务端数据。')}</p></div><button className="btn" disabled={saving || busy || !request.name.trim()} onClick={() => { void save({ ...state, requests: [...state.requests.filter(r => r.id !== request.id), { ...request, collection: selected }] }); }}>{saving ? uiText('正在保存…') : uiText('保存到本机')}</button></header>
 {!networkAvailable&&<p role="alert" className="al-error">{uiText('此设备暂不支持网络请求，请在新版App中打开')}</p>}<label className="al-field">{uiText('请求名称')}<input className="fi" disabled={busy || saving} maxLength={120} value={request.name} onChange={e => update({ name: e.target.value })}/></label><div className="al-url"><select className="fi" aria-label={uiText('请求方法')} disabled={busy || saving} value={request.method} onChange={e => update({ method: e.target.value })}>{methods.map(m => <option key={m}>{m}</option>)}</select><input className="fi" aria-label="URL" disabled={busy || saving} maxLength={16000} value={request.url} onChange={e => update({ url: e.target.value })}/><button className="btn btn-primary" disabled={busy || saving || !networkAvailable || !request.url.trim()} onClick={() => void send()}>{busy ? uiText('正在请求…') : uiText('发送请求')}</button></div>
 <div className="al-auth"><label>{uiText('身份')}<select className="fi" disabled={busy || saving} value={request.credential} onChange={e => update({ credential: e.target.value })}><option value="">{uiText('匿名请求')}</option>{connections.filter(c => c.authentication === 'bearer').map(c => <option key={c.id} value={c.id}>{c.name} · {c.origin}</option>)}</select></label><button className="btn" disabled={!credentialsReady || busy} onClick={() => void connect()}>{uiText('连接Bearer凭据')}</button></div><p className="al-muted">{uiText('凭据只在宿主窗口输入。Bearer仅支持同源GET/HEAD，不携带请求体。')}</p>
 {!credentialsReady&&<p className="al-muted">{uiText('Bearer连接需要支持宿主凭据的桌面App')}</p>}<div className="al-tabs" role="group" aria-label={uiText('请求内容')}>{[['body', uiText('JSON正文')], ['query', uiText('查询参数')], ['headers', uiText('请求头')]].map(([k, label]) => <button key={k} className={tab === k ? 'btn is-on' : 'btn'} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}</button>)}</div><textarea className="fi al-editor" aria-label={tab === 'body' ? uiText('JSON正文') : tab === 'query' ? uiText('查询参数') : uiText('请求头')} disabled={busy || saving} spellCheck={false} value={request[tab as 'body' | 'query' | 'headers']} maxLength={tab === 'body' ? 262144 : 65536} onChange={e => update({ [tab]: e.target.value })}/><p className="al-muted">{tab === 'headers' ? uiText('仅允许Accept、Accept-Language、Content-Type、条件请求头和X-Request-ID；不接受密钥或Cookie') : tab === 'query' ? uiText('填写JSON对象，参数值使用字符串；私密参数不会共享') : uiText('正文只支持JSON。GET和HEAD请留空。')}</p>
 {error && <p role="alert" className="al-error">{error}</p>}<section className="al-response" aria-label={uiText('响应')}><header><h2>{uiText('响应')}</h2>{response && <span>{response.status} {response.status_text} · {uiText('总耗时{0} ms',response.ms)}</span>}</header>{response ? <><p className="al-muted">{uiText('响应仅留在内存，切换请求或关闭页面后清除')}</p>{response.truncated && <p role="alert">{uiText('响应超过上限，当前内容已截断')}</p>}<details><summary>{uiText('响应头')}</summary><pre>{JSON.stringify(response.headers, null, 2)}</pre></details>{response.encoding !== 'utf8' && <p>{uiText('二进制响应以Base64显示')}</p>}<pre className="al-body">{formatBody(response.body, response.encoding)}</pre></> : <p className="al-muted">{uiText('手动发送后，状态与响应会出现在这里')}</p>}</section>
 <footer><button className="btn" disabled={busy || !state.requests.some(r => r.id === request.id)} onClick={() => setRemove(true)}>{uiText('删除本机请求')}</button>{remove && <span>{uiText('确认删除此本机请求？')}<button className="btn" disabled={saving} onClick={() => { void save({ ...state, requests: state.requests.filter(r => r.id !== request.id) }).then(ok => { if (ok)
        switchTo(draft(uid('req-'), selected)); }); }}>{uiText('确认删除')}</button><button className="btn" onClick={() => setRemove(false)}>{uiText('取消')}</button></span>}</footer></main></div>;
}
createRoot(document.getElementById('root')!).render(myco ? <App /> : <div className="outside">{uiText('请在myco App中打开此应用')}</div>);
