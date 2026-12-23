import { useEffect, useMemo, useRef, useState } from 'react'
import { Background, BackgroundVariant, Handle, Position, ReactFlow, ReactFlowProvider, getNodesBounds, getViewportForBounds, useReactFlow, useUpdateNodeInternals, type Edge, type Node, type NodeProps } from '@xyflow/react'
import dagre from '@dagrejs/dagre'
import { ArrowLeft, ArrowUpRight, ChevronRight, Focus, GitBranch, Layers, ListTree, Minus, Plus, Workflow } from 'lucide-react'
import { buildProcessMap, type ProcessMapNode, type ProcessMapRecord } from '../ui/process-map'
import type { RevisionReference } from '../ui/navigation'
import { IconButton } from '../ui/Controls'
import { framePadding } from '../ui/flow-framing'
import './ProcessCatalogMap.css'

const FRAME_PADDING = framePadding(0.16)

type CatalogNode = Node<{
  entry: ProcessMapNode; root: boolean; vertical: boolean
  activate?: () => void; focus: (id: string) => void
}, 'catalog'>

function CatalogGraphNode({ data }: NodeProps<CatalogNode>) {
  const { entry, root, vertical } = data
  const content = <>
    <span className="pc-map-node-kind">{entry.kind === 'process' ? <ListTree size={15} /> : <Layers size={15} />}{entry.kind === 'process' ? entry.isNew ? 'New process' : `Process v${entry.process?.version}` : entry.kind === 'area' ? 'Business area' : 'Catalog'}{data.activate && <ArrowUpRight size={14} />}</span>
    <strong className="pc-map-node-label">{entry.label}</strong>
    {entry.kind === 'process' ? <>
      <span className="pc-map-node-owner">{entry.owner}</span>
      <span className="pc-map-node-source"><GitBranch size={13} />{entry.blueprint ? `Blueprint v${entry.blueprint.version} / ${entry.currentWorkflowCount} on source` : 'Blueprint unavailable'}</span>
    </> : <span className="pc-map-node-count">{entry.processCount} {entry.processCount === 1 ? 'process' : 'processes'}</span>}
    <span className="pc-map-node-footer"><span><Workflow size={13} />{entry.workflowCount} workflow {entry.workflowCount === 1 ? 'link' : 'links'}</span>{entry.unsaved && <span className="pc-map-unsaved">Unsaved</span>}</span>
  </>
  const actionLabel = entry.kind === 'area' ? `Explore business area ${entry.label}` : `Select process ${entry.label}`
  return <>
    {!root && <Handle type="target" position={Position.Left} />}
    {data.activate ? <button type="button" className={`pc-map-node pc-map-${entry.kind} nodrag nopan`} title={entry.label} aria-label={actionLabel} onClick={data.activate} onFocus={() => data.focus(entry.id)}>{content}</button>
      : <div className={`pc-map-node pc-map-${entry.kind} pc-map-root`} title={entry.label}>{content}</div>}
    {root && <Handle type="source" position={vertical ? Position.Left : Position.Right} />}
  </>
}

const nodeTypes = { catalog: CatalogGraphNode }

export type ProcessCatalogMapProps = {
  records: ProcessMapRecord[]
  area?: string
  onAreaChange: (area: string | undefined) => void
  onOpenProcess: (process: RevisionReference) => void
}

function CatalogMap({ records, area, onAreaChange, onOpenProcess }: ProcessCatalogMapProps) {
  const flow = useReactFlow<CatalogNode>()
  const updateNodeInternals = useUpdateNodeInternals()
  const initialized = flow.viewportInitialized
  const canvas = useRef<HTMLDivElement>(null)
  const location = useRef<HTMLDivElement>(null)
  const previousArea = useRef(area)
  const focusLocation = useRef(false)
  const lastFit = useRef<{ key: string; width: number; height: number } | undefined>(undefined)
  const [vertical, setVertical] = useState(false)
  const [zoom, setZoom] = useState(100)
  const projection = useMemo(() => buildProcessMap(records, area), [records, area])
  const layoutKey = JSON.stringify({
    nodes: projection.nodes.map(entry => ({ id: entry.id, width: 260, height: entry.kind === 'process' ? 212 : 148 })),
    edges: projection.edges.map(edge => ({ source: edge.source, target: edge.target })),
  })
  const positions = useMemo(() => {
    const structure = JSON.parse(layoutKey) as { nodes: { id: string; width: number; height: number }[]; edges: { source: string; target: string }[] }
    if (vertical) {
      return structure.nodes.reduce<(typeof structure.nodes[number] & { position: { x: number; y: number } })[]>((placed, entry) => {
        const previous = placed.at(-1)
        placed.push({ ...entry, position: { x: 44, y: previous ? previous.position.y + previous.height + 32 : 20 } })
        return placed
      }, [])
    }
    const layout = new dagre.graphlib.Graph()
    layout.setDefaultEdgeLabel(() => ({}))
    layout.setGraph({ rankdir: 'LR', nodesep: 28, ranksep: 64, marginx: 20, marginy: 20 })
    structure.nodes.forEach(entry => layout.setNode(entry.id, { width: entry.width, height: entry.height }))
    structure.edges.forEach(edge => layout.setEdge(edge.source, edge.target))
    dagre.layout(layout)
    return structure.nodes.map(entry => {
      const placed = layout.node(entry.id)
      return { id: entry.id, width: entry.width, height: entry.height, position: { x: placed.x - entry.width / 2, y: placed.y - entry.height / 2 } }
    })
  }, [layoutKey, vertical])
  const nodes: CatalogNode[] = projection.nodes.map((entry, index) => ({
    ...positions[index],
    id: entry.id, type: 'catalog', draggable: false, focusable: false,
    data: {
      entry, root: index === 0, vertical,
      activate: index === 0 ? undefined : entry.kind === 'area' ? () => changeArea(entry.area) : entry.process ? () => onOpenProcess(entry.process!) : undefined,
      focus: id => {
        const node = positions.find(candidate => candidate.id === id)
        const element = canvas.current
        if (!node || !element) return
        const viewport = flow.getViewport()
        const left = node.position.x * viewport.zoom + viewport.x
        const top = node.position.y * viewport.zoom + viewport.y
        if (left < 0 || top < 0 || left + node.width * viewport.zoom > element.clientWidth || top + node.height * viewport.zoom > element.clientHeight) {
          void flow.setCenter(node.position.x + node.width / 2, node.position.y + node.height / 2, { zoom: Math.max(viewport.zoom, 0.85), duration: 0 })
        }
      },
    },
  }))
  const edges: Edge[] = projection.edges.map(edge => ({
    ...edge, type: 'smoothstep', focusable: false, selectable: false,
    style: { stroke: 'var(--pbc-border-strong)', strokeWidth: 1.5 },
    ariaLabel: `${projection.nodes.find(node => node.id === edge.source)?.label} contains ${projection.nodes.find(node => node.id === edge.target)?.label}`,
  }))

  useEffect(() => {
    if (previousArea.current === area) return
    previousArea.current = area
    if (focusLocation.current) location.current?.focus()
    focusLocation.current = false
  }, [area])

  useEffect(() => {
    const root = positions[0]
    if (root) updateNodeInternals(root.id)
  }, [vertical, positions, updateNodeInternals])

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    let frame = 0
    const reframe = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!element.clientWidth || !element.clientHeight) return
        const narrow = element.clientWidth < 620
        if (narrow !== vertical) { setVertical(narrow); return }
        if (!initialized || !positions.length) return
        const fitKey = `${vertical}:${layoutKey}`
        if (lastFit.current?.key === fitKey && lastFit.current.width === element.clientWidth && lastFit.current.height === element.clientHeight) return
        lastFit.current = { key: fitKey, width: element.clientWidth, height: element.clientHeight }
        const bounds = getNodesBounds(positions.map(node => ({ ...node, data: {} })))
        const fitted = getViewportForBounds(bounds, element.clientWidth, element.clientHeight - 56, 0.1, 1, FRAME_PADDING)
        if (fitted.zoom >= 0.65) void flow.setViewport(fitted, { duration: 0 })
        else {
          const first = vertical ? positions[0] : positions[1] ?? positions[0]
          void flow.setViewport({ x: (element.clientWidth - first.width * 0.85) / 2 - first.position.x * 0.85, y: 24 - first.position.y * 0.85, zoom: 0.85 }, { duration: 0 })
        }
      })
    }
    const observer = new ResizeObserver(reframe)
    observer.observe(element)
    reframe()
    return () => { cancelAnimationFrame(frame); observer.disconnect() }
  }, [positions, initialized, flow, layoutKey, vertical])

  function changeArea(next: string | undefined) {
    focusLocation.current = next !== area
    onAreaChange(next)
  }

  const focusedLabel = area === undefined ? 'All business areas' : area || 'Unassigned processes'
  const duration = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160
  return <section className="pc-map" aria-label="Connected process map">
    <header className="pc-map-heading">
      <div className="pc-map-location" ref={location} tabIndex={-1} role="group" aria-label={`Map location: ${focusedLabel}`}>
        {area === undefined ? <span><Layers size={16} />All business areas</span> : <><button type="button" className="text-button" onClick={() => changeArea(undefined)}><ArrowLeft size={15} />All business areas</button><ChevronRight size={14} /><strong>{focusedLabel}</strong></>}
      </div>
      <select aria-label="Map business area" value={area === undefined ? 'all' : `area:${encodeURIComponent(area)}`} onChange={event => onAreaChange(event.target.value === 'all' ? undefined : projection.areas.find(group => `area:${encodeURIComponent(group.key)}` === event.target.value)?.key)}>
        <option value="all">All business areas ({projection.areas.length})</option>
        {projection.missingArea && <option value={`area:${encodeURIComponent(area!)}`} disabled>{focusedLabel} / no matches</option>}
        {projection.areas.map(group => <option value={`area:${encodeURIComponent(group.key)}`} key={group.key}>{group.label} ({group.count})</option>)}
      </select>
    </header>
    {projection.nodes.length ? <div className="pc-map-canvas" ref={canvas} data-viewport-ready={initialized}>
      <ReactFlow<CatalogNode> nodes={nodes} edges={edges} nodeTypes={nodeTypes}
        nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesReconnectable={false} edgesFocusable={false} elementsSelectable={false}
        onlyRenderVisibleElements={nodes.length > 100}
        onMove={(_event, viewport) => setZoom(Math.round(viewport.zoom * 100))}
        minZoom={0.1} maxZoom={1.8} zoomOnDoubleClick={false} preventScrolling={false} forceColorMode="light" elevateEdgesOnSelect={false}
        aria-label="Business-area membership map. Connections do not represent execution order.">
        <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="var(--pbc-border)" bgColor="var(--pbc-surface)" />
      </ReactFlow>
      <div className="pc-map-tools" role="group" aria-label="Process map tools"><IconButton label="Zoom out process map" onClick={() => void flow.zoomOut({ duration: duration() })}><Minus size={16} /></IconButton><output aria-label="Process map zoom" className="mono">{zoom}%</output><IconButton label="Zoom in process map" onClick={() => void flow.zoomIn({ duration: duration() })}><Plus size={16} /></IconButton><IconButton label="Fit process map" onClick={() => void flow.fitView({ padding: FRAME_PADDING, duration: duration() })}><Focus size={17} /></IconButton></div>
    </div> : <div className="pc-map-empty" role="status"><ListTree size={28} /><p>{projection.missingArea ? 'No matching processes in this business area.' : 'No processes in the current filters.'}</p>{projection.missingArea && <button type="button" className="text-button" onClick={() => changeArea(undefined)}>All business areas<ArrowLeft size={15} /></button>}</div>}
    <footer className="pc-map-footer"><span>Business-area membership / not execution order</span><span>{records.length} filtered {records.length === 1 ? 'process' : 'processes'}</span></footer>
  </section>
}

export function ProcessCatalogMap(props: ProcessCatalogMapProps) {
  return <ReactFlowProvider><CatalogMap {...props} /></ReactFlowProvider>
}