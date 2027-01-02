import { useEffect, useMemo, useRef, useState } from 'react'
import { Background, BackgroundVariant, BaseEdge, EdgeLabelRenderer, getViewportForBounds, Handle, MiniMap, Position, ReactFlow, ReactFlowProvider, useReactFlow, type EdgeProps, type NodeProps } from '@xyflow/react'
import { ArrowDown, ArrowRight, Focus, GitBranch, Layers, List, Minus, Plus, RotateCcw } from 'lucide-react'
import { agentModelSummary } from '../domain/agent-models'
import type { Blueprint } from '../domain/contracts'
import { arrangeBlueprintGraph, getOverviewBounds, type OverviewEdge, type StepNode } from '../ui/blueprint-layout'
import { Badge, IconButton, KindIcon, nodeKinds } from '../ui/Controls'
import { framePadding } from '../ui/flow-framing'

const FRAME_PADDING = framePadding(0.16)
const FRAME_PADDING_TIGHT = framePadding(0.06)

function ProcessGraphNode({ data, selected }: NodeProps<StepNode>) {
  const horizontal = data.direction === 'LR'
  const gate = data.members?.at(-1)
  const collapsed = (data.members?.length ?? 1) > 1
  return (
    <div className={`process-node kind-${gate?.kind ?? data.step.kind} ${data.members ? 'is-overview' : ''} ${selected ? 'is-selected' : ''}`} title={[data.step.label, data.modelSummary].filter(Boolean).join('\n')}>
      <Handle type="target" position={horizontal ? Position.Left : Position.Top} />
      <div className="node-eyebrow"><span><KindIcon kind={data.step.kind} size={14} />{nodeKinds[data.step.kind].label}</span><span className="mono">{String(data.index + 1).padStart(2, '0')}</span></div>
      <div className="node-label">{data.step.label}</div>
      {!collapsed && data.modelSummary && <div className="node-model">{data.modelSummary}</div>}
      {collapsed && gate && <div className="stage-gate"><KindIcon kind={gate.kind} size={13} /><span>{gate.label}</span></div>}
      {collapsed ? (
        <button className="stage-expand nodrag nopan" aria-label={`${data.members!.length} steps collapsed, expand stage: ${data.step.label}`} onClick={event => { event.stopPropagation(); data.onExpand?.() }}>
          <span>{data.members!.length} steps collapsed</span><ArrowRight size={14} />
        </button>
      ) : <div className="node-footer"><span>{data.step.lane}</span><span className={`source-indicator ${data.linked ? 'is-linked' : ''}`} role="img" aria-label={data.linked ? 'Source linked' : 'No source reference'} /></div>}
      <Handle type="source" position={horizontal ? Position.Right : Position.Bottom} />
    </div>
  )
}

const nodeTypes = { process: ProcessGraphNode }

function StageRoute({ id, data, markerEnd, style, label }: EdgeProps<OverviewEdge>) {
  if (!data) return null
  const path = data.points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ')
  return <>
    <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style} />
    {label && <EdgeLabelRenderer><div className="stage-route" style={{ ...(data.labelWidth ? { width: `${data.labelWidth}px` } : {}), transform: `translate(-50%, -50%) translate(${data.labelX}px, ${data.labelY}px)` }}>{label}</div></EdgeLabelRenderer>}
  </>
}

import { LayerMenu } from './LayerMenu'
import { useLayer } from './MapLayers'
const edgeTypes = { overview: StageRoute }

function FlowTool({ clashSteps, blueprint, selectedId, onSelect, embedded, studio }: { clashSteps?:ReadonlyMap<string,string>; embedded?:boolean; studio?:boolean; blueprint: Blueprint; selectedId: string; onSelect: (id: string) => void }) {
  const [direction, setDirection] = useState<'LR' | 'TB'>('LR')
  const [display, setDisplay] = useState<'overview' | 'graph' | 'list'>('overview')
  const [zoom, setZoom] = useState(100)
  const flow = useReactFlow<StepNode>()
  const initialized = flow.viewportInitialized
  const flowElement = useRef<HTMLDivElement>(null)
  const lastFrame = useRef('')
  const overview = display === 'overview'
  const graph = useMemo(() => arrangeBlueprintGraph(blueprint, overview ? 'LR' : direction, overview), [blueprint, direction, overview])
  const selectNode = (node: StepNode) => onSelect(node.data.members?.find(member => member.id === selectedId)?.id ?? node.id)
  const overlay=useLayer(blueprint,selectedId)
  const dim=(id:string)=>overlay?.lens && !overlay.hits.has(id)
  const nodes = graph.nodes.map(node => ({
    ...node,
    className:clashSteps && (clashSteps.has(node.id) || node.data.members?.some(m=>clashSteps.has(m.id)))?'limit-conflict':dim(node.id) && !node.data.members?.some(m=>!dim(m.id))?'map-dim':node.className,
    selected: node.id === selectedId || Boolean(node.data.members?.some(member => member.id === selectedId)),
    data: { ...node.data, onExpand: () => { selectNode(node); setDisplay('graph') } },
  }))
  const edges = graph.edges
  const focusId = display === 'graph' ? selectedId : undefined
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const focusSelected = () => {
    if (overview) { setDisplay('graph'); onSelect(selectedId); return }
    const node = nodes.find(item => item.id === selectedId) ?? nodes[0]
    if (node) void flow.setCenter(node.position.x + 122, node.position.y + 74, { zoom: 1, duration: reducedMotion() ? 0 : 240 })
  }

  useEffect(() => {
    if (display === 'list' || !initialized) {lastFrame.current='';return}
    const element = flowElement.current
    if (!element) return
    let frame = 0
    const reframe = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const step = graph.nodes.find(node => node.id === focusId) ?? graph.nodes[0]
        if (!step || !element.clientWidth || !element.clientHeight) return
        const frameId = [display,direction,element.clientWidth,graph.nodes.map(n=>n.id).join(',')].join('|')
        if(studio && lastFrame.current===frameId)return
        lastFrame.current=frameId
        if (overview) {
          const viewport = getViewportForBounds(getOverviewBounds(graph.nodes, graph.edges), element.clientWidth, Math.max(1, element.clientHeight - 60), 0.1, 1.15, FRAME_PADDING_TIGHT)
          void flow.setViewport(element.clientWidth < 600 ? { x: 16 - step.position.x * 0.9, y: 24 - step.position.y * 0.9, zoom: 0.9 } : viewport, { duration: 0 })
          return
        }
        void flow.setViewport({
          x: (direction === 'TB' ? (element.clientWidth - 244) / 2 : 24) - step.position.x,
          y: (direction === 'TB' ? 24 : (element.clientHeight - 148) / 2) - step.position.y,
          zoom: 1,
        }, { duration: 0 })
      })
    }
    const observer = new ResizeObserver(reframe)
    observer.observe(element)
    reframe()
    return () => { cancelAnimationFrame(frame); observer.disconnect() }
  }, [graph, direction, display, initialized, flow, focusId, overview, studio])

  return (
    <section className="blueprint-canvas" aria-label="Process blueprint" data-viewport-ready={initialized}>
      <header className="canvas-heading">
        <div><span className="eyebrow">Process map</span><span className="canvas-count">{overlay?.caption||blueprint.nodes.length+' steps / '+new Set(blueprint.nodes.map(node => node.lane)).size+' roles'}</span></div>
        <LayerMenu flow blueprint={blueprint} selected={selectedId}/>
        <div className="segmented-control" role="group" aria-label="Process display">
          <IconButton label="Stage overview" aria-pressed={overview} onClick={() => setDisplay('overview')}><Layers size={16} /><span className="display-label">Stage overview</span></IconButton>
          <IconButton label="Diagram view" aria-pressed={display === 'graph'} onClick={() => setDisplay('graph')}><GitBranch size={16} /><span className="display-label">Diagram view</span></IconButton>
          <IconButton label="Accessible step list" aria-pressed={display === 'list'} onClick={() => setDisplay('list')}><List size={17} /><span className="display-label">List</span></IconButton>
        </div>
      </header>
      {display !== 'list' ? (
        <div className="flow-wrap" ref={flowElement}>
          <ReactFlow<StepNode> nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
            onNodeClick={(_event, node) => selectNode(node)}
            onKeyDown={event => {
              if ((event.key === 'Enter' || event.key === ' ') && event.target instanceof HTMLElement) {
                const id = event.target.closest<HTMLElement>('.react-flow__node')?.dataset.id
                const node = nodes.find(item => item.id === id)
                if (node && !event.target.closest('button')) { event.preventDefault(); selectNode(node) }
              }
            }}
            onMove={(_event, viewport) => setZoom(Math.round(viewport.zoom * 100))}
            nodesDraggable={false} nodesConnectable={false} edgesReconnectable={false}
            minZoom={0.1} maxZoom={1.75}
            forceColorMode="light" elevateEdgesOnSelect={false} selectionOnDrag={false} zoomOnDoubleClick={false} zoomOnScroll={!embedded} zoomOnPinch preventScrolling={!embedded}
            aria-label="Directed process graph. Use the accessible step list for sequential keyboard navigation.">
            {!studio&&<Background variant={BackgroundVariant.Dots} gap={20} size={1} color="var(--pbc-border)" bgColor="var(--pbc-surface)" />}
            {!overview && <MiniMap className="process-minimap" pannable zoomable ariaLabel="Full process overview"
              nodeColor={node => node.selected ? 'var(--pbc-accent)' : 'var(--pbc-border-strong)'}
              nodeStrokeColor="var(--pbc-border)" maskColor="var(--pbc-overlay)"
              style={{ width: 136, height: 104, background: 'var(--pbc-panel-strong)' }} />}
          </ReactFlow>
          <div className="graph-toolbar" role="group" aria-label="Graph tools">
            <IconButton label="Zoom out" onClick={() => void flow.zoomOut({ duration: reducedMotion() ? 0 : 120 })}><Minus size={16} /></IconButton>
            <output className="zoom-label mono" aria-label="Graph zoom">{zoom}%</output>
            <IconButton label="Zoom in" onClick={() => void flow.zoomIn({ duration: reducedMotion() ? 0 : 120 })}><Plus size={16} /></IconButton>
            <span className="toolbar-divider" />
            <IconButton label={overview ? 'Fit overview' : 'Fit all steps'} onClick={() => {
              const element = flowElement.current
              if (overview && element && element.clientWidth && element.clientHeight && graph.nodes.length) {
                const viewport = getViewportForBounds(getOverviewBounds(graph.nodes, graph.edges), element.clientWidth, Math.max(1, element.clientHeight - 60), 0.1, 1.15, FRAME_PADDING_TIGHT)
                void flow.setViewport(viewport, { duration: reducedMotion() ? 0 : 240 })
                return
              }
              void flow.fitView({ padding: FRAME_PADDING, duration: reducedMotion() ? 0 : 240 })
            }}><Focus size={17} /></IconButton>
            <IconButton label="Focus selected step at 100%" onClick={focusSelected}><RotateCcw size={16} /></IconButton>
            {!overview && <IconButton label={direction === 'TB' ? 'Arrange left to right' : 'Arrange top to bottom'} onClick={() => setDirection(direction === 'TB' ? 'LR' : 'TB')}>{direction === 'TB' ? <ArrowRight size={17} /> : <ArrowDown size={17} />}</IconButton>}
          </div>
        </div>
      ) : (
        <ol className="step-list" aria-label="Process steps">
          {blueprint.nodes.map((node, index) => (
            <li className={dim(node.id)?'map-dim':undefined} key={node.id}><button data-clash={clashSteps?.has(node.id) || undefined} className={`step-list-button ${selectedId === node.id ? 'is-selected' : ''}`} onClick={() => onSelect(node.id)} aria-pressed={selectedId === node.id}>
              <span className="step-number mono">{String(index + 1).padStart(2, '0')}</span><KindIcon kind={node.kind} size={19} />
              <span><strong>{node.label}</strong>{clashSteps?.has(node.id) && <small>{clashSteps.get(node.id)}</small>}<small>{node.lane} <span aria-hidden="true">/</span> {nodeKinds[node.kind].label}</small><span className="step-description">{node.description}</span>
                {node.kind === 'agent' && <small>{agentModelSummary(blueprint, node)}</small>}
                {blueprint.edges.filter(edge => edge.from === node.id).map(edge => <span className="step-connection" key={edge.id}><ArrowRight size={12} />{edge.label ? `${edge.label}: ` : ''}{blueprint.nodes.find(target => target.id === edge.to)?.label ?? 'Unresolved step'}</span>)}
              </span>
            </button></li>
          ))}
        </ol>
      )}
      <footer className="canvas-footer"><span><span className="source-indicator is-linked" /> Source-linked step</span><Badge tone={blueprint.reviewStatus === 'reviewed' ? 'success' : 'neutral'}>{blueprint.reviewStatus === 'reviewed' ? 'Model reviewed' : 'Draft model'}</Badge></footer>
    </section>
  )
}

export function BlueprintCanvas(props: { clashSteps?:ReadonlyMap<string,string>; embedded?:boolean; studio?:boolean; blueprint: Blueprint; selectedId: string; onSelect: (id: string) => void }) {
  return <ReactFlowProvider><FlowTool {...props} /></ReactFlowProvider>
}
