import { myco, Store, type MycoRecord } from '../_lib/myco';
import { Kit } from '../_lib/appkit';
import { empty, parseDiagram, type Diagram } from './domain';
export const diagrams = new Store<{
    title: string;
    document: string;
}>('diagrams');
export const kit = new Kit([diagrams]);
export function decode(row: MycoRecord<{
    title: string;
    document: string;
}> | null): Diagram { return row ? parseDiagram(row.data.document) : empty(); }
export async function persist(value: Diagram, id: string, version: number) { if (!kit.canEdit)
    throw Error('readonly'); const clean = parseDiagram(JSON.stringify(value)); const data={title:clean.title,document:JSON.stringify(clean)};
    if(new TextEncoder().encode(JSON.stringify(data)).length>60000)throw Error('diagram_too_large');
    const row = await myco!.data.put('diagrams', data, { id, ifVersion: version }); const at = diagrams.rows.findIndex(r => r.id === id); if (at < 0)
    diagrams.rows.push(row as typeof diagrams.rows[number]);
else if (diagrams.rows[at].version <= row.version)
    diagrams.rows[at] = row as typeof diagrams.rows[number]; kit.emit(); return row; }
