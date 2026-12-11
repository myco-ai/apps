export type RequestDraft = {
    id: string;
    collection: string;
    name: string;
    method: string;
    url: string;
    query: string;
    headers: string;
    body: string;
    credential: string;
};
export type LocalState = {
    version: 1;
    collections: string[];
    requests: RequestDraft[];
};
export const methods = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];
export const fresh = (): LocalState => ({ version: 1, collections: ['My collection'], requests: [] });
export const draft = (id: string, collection: string): RequestDraft => ({ id, collection, name: '', method: 'GET', url: 'https://example.com/', query: '{}', headers: '{}', body: '', credential: '' });
const safeHeaders = new Set(['accept', 'accept-language', 'content-type', 'if-none-match', 'if-modified-since', 'x-request-id']);
export function pairs(text: string): Record<string, string> {
    let value:unknown;try{value=JSON.parse(text||'{}');}catch{throw Error('invalid_pairs');}
    if (!value || Array.isArray(value) || typeof value !== 'object' || Object.entries(value).some(([k, v]) => !k || k.length > 256 || typeof v !== 'string' || v.length > 16000))
        throw Error('invalid_pairs');
    return value as Record<string, string>;
}
export function prepare(request: RequestDraft, origin?: string) {
    if (!methods.includes(request.method))
        throw Error('invalid_method');
    let url:URL;try{url=new URL(request.url);}catch{throw Error('invalid_url');}
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash)
        throw Error('invalid_url');
    const query = pairs(request.query), headers = pairs(request.headers);
    if (Object.keys(headers).some(k => !safeHeaders.has(k.toLowerCase())) || new Set(Object.keys(headers).map(k => k.toLowerCase())).size !== Object.keys(headers).length || Object.values(headers).some(v => /[\r\n]/.test(v)))
        throw Error('unsafe_headers');
    if (new TextEncoder().encode(request.body).length > 262144)
        throw Error('body_too_large');
    if (request.body.trim()) {
        try{JSON.parse(request.body);}catch{throw Error('invalid_json');}
        if (['GET', 'HEAD'].includes(request.method))
            throw Error('body_not_allowed');
    }
    if (request.credential) {
        if (!origin || url.origin !== origin || !['GET', 'HEAD'].includes(request.method) || request.body.trim())
            throw Error('credential_scope');
        if (Object.keys(headers).some(k => k.toLowerCase() === 'content-type'))
            throw Error('credential_headers');
        const combined = Object.fromEntries([...url.searchParams, ...Object.entries(query)]);
        // Repeated URL query keys cannot be represented by this host API.
        if ([...url.searchParams.keys()].some((k, i, all) => all.indexOf(k) !== i))
            throw Error('repeated_query');
        return { credential: request.credential, path: url.pathname, query: combined, method: request.method, headers, response: 'auto' as const, redirect: false, timeout_ms: 15000, max_bytes: 1048576 };
    }
    for (const [k, v] of Object.entries(query))
        url.searchParams.set(k, v);
    if (request.body.trim() && !Object.keys(headers).some(k => k.toLowerCase() === 'content-type'))
        headers['Content-Type'] = 'application/json';
    return { url: url.href, method: request.method, headers, ...(request.body.trim() ? { body: request.body } : {}), response: 'auto' as const, redirect: false, timeout_ms: 15000, max_bytes: 1048576 };
}
export function cleanLocal(value: unknown): LocalState {
    if (value === null || value === undefined)
        return fresh();
    const v = value as LocalState;
    if (v.version !== 1 || !Array.isArray(v.collections) || !Array.isArray(v.requests) || v.collections.length > 100 || v.requests.length > 500)
        throw Error('invalid_backup');
    if (v.collections.some(c => typeof c !== 'string' || !c.trim() || c.length > 120) || new Set(v.collections).size !== v.collections.length)
        throw Error('invalid_backup');
    const ids = new Set<string>();
    const requests = v.requests.map(r => { if (!r || !Object.values(r).every(x => typeof x === 'string') || !r.id || ids.has(r.id) || !v.collections.includes(r.collection) || !methods.includes(r.method) || r.name.length > 120 || r.url.length > 16000 || r.query.length > 65536 || r.headers.length > 65536 || r.body.length > 262144)
        throw Error('invalid_backup'); ids.add(r.id); return { id: r.id, collection: r.collection, name: r.name, method: r.method, url: r.url, query: r.query, headers: r.headers, body: r.body, credential: r.credential || '' }; });
    return { version: 1, collections: [...v.collections], requests };
}
export function formatBody(body: string, encoding: string) { if (encoding !== 'utf8')
    return body; try {
    return JSON.stringify(JSON.parse(body), null, 2);
}
catch {
    return body;
} }
