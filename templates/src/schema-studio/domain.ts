export const types = ['bigint', 'integer', 'smallint', 'text', 'varchar(255)', 'boolean', 'numeric(12,2)', 'uuid', 'date', 'timestamp', 'timestamptz', 'jsonb'] as const;
export type Column = {
    id: string;
    name: string;
    type: string;
    nullable: boolean;
    primary: boolean;
    unique: boolean;
    default: string;
    description: string;
};
export type Table = {
    id: string;
    name: string;
    description: string;
    x: number;
    y: number;
    columns: Column[];
};
export type Relation = {
    id: string;
    fromTable: string;
    fromColumn: string;
    toTable: string;
    toColumn: string;
    onDelete: 'NO ACTION' | 'RESTRICT' | 'CASCADE' | 'SET NULL';
};
export type Diagram = {
    version: 1;
    title: string;
    tables: Table[];
    relations: Relation[];
};
export type Problem = {
    code: string;
    table?: string;
    column?: string;
    relation?: string;
};
export const empty = (): Diagram => ({ version: 1, title: '', tables: [], relations: [] });
const id = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(s);
const name = (s: unknown) => typeof s === 'string' && s.trim().length > 0 && new TextEncoder().encode(s).length <= 63 && !/[\u0000-\u001f]/.test(s);
export function parseDiagram(input: string): Diagram {
    if (new TextEncoder().encode(input).length > 58000)
        throw Error('diagram_too_large');
    const d = JSON.parse(input) as Diagram;
    if (d?.version !== 1 || typeof d.title !== 'string' || d.title.length > 120 || !Array.isArray(d.tables) || d.tables.length > 40 || !Array.isArray(d.relations) || d.relations.length > 200)
        throw Error('invalid_diagram');
    const ids = new Set<string>();
    const take = (v: string) => { if (!id(v) || ids.has(v))
        throw Error('invalid_diagram'); ids.add(v); };
    for (const t of d.tables) {
        take(t.id);
        if (typeof t.name !== 'string' || typeof t.description !== 'string' || t.description.length > 2000 || !Number.isFinite(t.x) || !Number.isFinite(t.y) || Math.abs(t.x) > 20000 || Math.abs(t.y) > 20000 || !Array.isArray(t.columns) || t.columns.length > 50)
            throw Error('invalid_diagram');
        for (const c of t.columns) {
            take(c.id);
            if (typeof c.name !== 'string' || !types.includes(c.type as typeof types[number]) || [c.nullable, c.primary, c.unique].some(v => typeof v !== 'boolean') || typeof c.default !== 'string' || c.default.length > 1000 || typeof c.description !== 'string' || c.description.length > 2000)
                throw Error('invalid_diagram');
        }
    }
    for (const r of d.relations) {
        take(r.id);
        if (!id(r.fromTable) || !id(r.toTable) || !id(r.fromColumn) || !id(r.toColumn) || !['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL'].includes(r.onDelete))
            throw Error('invalid_diagram');
    }
    return { version: 1, title: d.title, tables: d.tables.map(t => ({ id: t.id, name: t.name, description: t.description, x: t.x, y: t.y, columns: t.columns.map(c => ({ id: c.id, name: c.name, type: c.type, nullable: c.nullable, primary: c.primary, unique: c.unique, default: c.default, description: c.description })) })), relations: d.relations.map(r => ({ id: r.id, fromTable: r.fromTable, fromColumn: r.fromColumn, toTable: r.toTable, toColumn: r.toColumn, onDelete: r.onDelete })) };
}
export function validate(d: Diagram): Problem[] {
    const out: Problem[] = [];
    const tableNames = new Set<string>();
    for (const t of d.tables) {
        if (!name(t.name))
            out.push({ code: 'table_name', table: t.id });
        if (tableNames.has(t.name.toLowerCase()))
            out.push({ code: 'duplicate_table', table: t.id });
        tableNames.add(t.name.toLowerCase());
        if (!t.columns.length)
            out.push({ code: 'empty_table', table: t.id });
        const names = new Set<string>();
        for (const c of t.columns) {
            if(c.default.includes('\0'))out.push({code:'default_invalid',table:t.id,column:c.id});
            if (!name(c.name))
                out.push({ code: 'column_name', table: t.id, column: c.id });
            if (names.has(c.name.toLowerCase()))
                out.push({ code: 'duplicate_column', table: t.id, column: c.id });
            names.add(c.name.toLowerCase());
            if (c.primary && c.nullable)
                out.push({ code: 'primary_nullable', table: t.id, column: c.id });
            if (c.default && ((['bigint', 'integer', 'smallint', 'numeric(12,2)'].includes(c.type) && !/^[-+]?\d+(?:\.\d+)?$/.test(c.default)) || (c.type === 'boolean' && !['true', 'false'].includes(c.default.toLowerCase()))))
                out.push({ code: 'default_type', table: t.id, column: c.id });
        }
    }
    const refs = new Set<string>();
    for (const r of d.relations) {
        const from = d.tables.find(t => t.id === r.fromTable), to = d.tables.find(t => t.id === r.toTable), a = from?.columns.find(c => c.id === r.fromColumn), b = to?.columns.find(c => c.id === r.toColumn);
        const at = { relation: r.id, table: r.fromTable, column: r.fromColumn };
        if (!a || !b) {
            out.push({ code: 'missing_endpoint', ...at });
            continue;
        }
        if (a.type !== b.type)
            out.push({ code: 'type_mismatch', ...at });
        if (!b.unique && !(b.primary && to!.columns.filter(c => c.primary).length === 1))
            out.push({ code: 'target_not_unique', ...at });
        if (r.onDelete === 'SET NULL' && (!a.nullable || a.primary))
            out.push({ code: 'set_null_required', ...at });
        const k = [r.fromTable, r.fromColumn, r.toTable, r.toColumn].join('/');
        if (refs.has(k))
            out.push({ code: 'duplicate_relation', ...at });
        refs.add(k);
    }
    return out;
}
const qi = (s: string) => '"' + s.replace(/"/g, '""') + '"';
const literal = (s: string) => "'" + s.replace(/'/g, "''") + "'";
export function ddl(d: Diagram): string {
    d = parseDiagram(JSON.stringify(d));
    if (validate(d).length)
        throw Error('invalid_relations');
    const blocks = d.tables.map(t => 'CREATE TABLE ' + qi(t.name) + ' (\n' + [...t.columns.map(c => '  ' + qi(c.name) + ' ' + c.type + (!c.nullable || c.primary ? ' NOT NULL' : '') + (c.unique ? ' UNIQUE' : '') + (c.default ? ' DEFAULT ' + literal(c.default) : '')), ...(t.columns.some(c => c.primary) ? ['  PRIMARY KEY (' + t.columns.filter(c => c.primary).map(c => qi(c.name)).join(', ') + ')'] : [])].join(',\n') + '\n);');
    for (const r of d.relations) {
        const a = d.tables.find(t => t.id === r.fromTable)!, b = d.tables.find(t => t.id === r.toTable)!;
        blocks.push('ALTER TABLE ' + qi(a.name) + ' ADD FOREIGN KEY (' + qi(a.columns.find(c => c.id === r.fromColumn)!.name) + ') REFERENCES ' + qi(b.name) + ' (' + qi(b.columns.find(c => c.id === r.toColumn)!.name) + ') ON DELETE ' + r.onDelete + ';');
    }
    return '-- PostgreSQL schema draft. Review before applying.\nBEGIN;\n\n' + blocks.join('\n\n') + '\n\nCOMMIT;\n';
}
export function withoutTable(d: Diagram, id: string): Diagram { return { ...d, tables: d.tables.filter(t => t.id !== id), relations: d.relations.filter(r => r.fromTable !== id && r.toTable !== id) }; }
export function withoutColumn(d: Diagram, table: string, column: string): Diagram { return { ...d, tables: d.tables.map(t => t.id === table ? { ...t, columns: t.columns.filter(c => c.id !== column) } : t), relations: d.relations.filter(r => !(r.fromTable === table && r.fromColumn === column) && !(r.toTable === table && r.toColumn === column)) }; }
const xml = (s: string) => s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]!));
export function svg(d: Diagram, dark = false) {
    d = parseDiagram(JSON.stringify(d)); const minX = Math.min(0, ...d.tables.map(t => t.x)) - 120, minY = Math.min(0, ...d.tables.map(t => t.y)) - 120, width = Math.max(640, ...d.tables.map(t => t.x + 280)) - minX + 120, height = Math.max(400, ...d.tables.map(t => t.y + 60 + t.columns.length * 28)) - minY + 120; const bg = dark ? '#202020' : '#ffffff', fg = dark ? '#ededed' : '#252525', line = dark ? '#777777' : '#888888'; const edges = d.relations.map(r => { const a = d.tables.find(t => t.id === r.fromTable), b = d.tables.find(t => t.id === r.toTable); if (!a || !b)
    return ''; const ai = a.columns.findIndex(c => c.id === r.fromColumn), bi = b.columns.findIndex(c => c.id === r.toColumn); if (ai < 0 || bi < 0)
    return ''; const ay=a.y+58+ai*28,by=b.y+58+bi*28;
        const path=a.id===b.id?`M${a.x+260} ${ay} C${a.x+340} ${ay} ${a.x+340} ${a.y-60} ${a.x+130} ${a.y-60} C${a.x-80} ${a.y-60} ${a.x-80} ${by} ${a.x} ${by}`:`M${a.x+260} ${ay} L${b.x} ${by}`;
        return `<path d="${path}" fill="none" stroke="${line}" marker-end="url(#arrow)"/>`; }).join(''); const tables = d.tables.map(t => `<g><rect x="${t.x}" y="${t.y}" width="260" height="${60 + t.columns.length * 28}" rx="8" fill="${bg}" stroke="${line}"/><text x="${t.x + 12}" y="${t.y + 26}" fill="${fg}" font-weight="600">${xml(Array.from(t.name).slice(0,26).join(''))}</text>${t.columns.map((c, i) => `<text x="${t.x + 12}" y="${t.y + 60 + i * 28}" fill="${fg}" font-size="12">${xml((c.primary ? 'PK ' : '') + Array.from(c.name).slice(0,20).join('') + ' · ' + c.type)}</text>`).join('')}</g>`).join(''); return { width, height, text: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${minX} ${minY} ${width} ${height}"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10" fill="${line}"/></marker></defs><rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="${bg}"/><g font-family="system-ui,sans-serif" font-size="14">${edges}${tables}</g></svg>` }; }
