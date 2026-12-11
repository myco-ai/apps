import '@xyflow/react/dist/style.css';
import { Handle, Position, ReactFlow, Background, Controls, MarkerType, type NodeProps, type Node, type Connection } from '@xyflow/react';
import { t as uiText } from '../_lib/i18n';
import type { Diagram, Table } from './domain';
type TableNode = Node<{
    table: Table;
}, 'table'>;
function TableCard({ data }: NodeProps<TableNode>) { const t = data.table; return <div className="ss-table"><header>{t.name || uiText('未命名表')}</header>{t.columns.map(c => <div className="ss-column" key={c.id}><Handle type="target" position={Position.Left} id={c.id}/><b>{c.primary ? 'PK' : c.unique ? 'UQ' : ''}</b><span>{c.name || uiText('未命名列')}</span><small>{c.type}</small><Handle type="source" position={Position.Right} id={c.id}/></div>)}</div>; }
const nodeTypes = { table: TableCard };
export function Board({ value, onMove, onConnect, onSelect, readonly }: {
    value: Diagram;
    onMove: (id: string, x: number, y: number) => void;
    onConnect: (c: Connection) => void;
    onSelect: (id: string) => void;
    readonly: boolean;
}) { return <ReactFlow nodes={value.tables.map(t => ({ id: t.id, type: 'table', position: { x: t.x, y: t.y }, data: { table: t } }))} edges={value.relations.map(r => ({ id: r.id, source: r.fromTable, sourceHandle: r.fromColumn, target: r.toTable, targetHandle: r.toColumn, label: r.onDelete, markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--muted)' }, style: { stroke: 'var(--muted)' }, labelStyle: { fill: 'var(--fg)' } }))} nodeTypes={nodeTypes} nodesDraggable={!readonly} nodesConnectable={!readonly} edgesReconnectable={false} onNodeDrag={(_, n) => onMove(n.id, n.position.x, n.position.y)} onNodeClick={(_, n) => onSelect(n.id)} onConnect={onConnect} fitView minZoom={.15} maxZoom={2} deleteKeyCode={null} aria-label={uiText('表关系图')}><Background color="var(--line)"/><Controls showInteractive={false}/></ReactFlow>; }
