import dagre from '@dagrejs/dagre'
import { getNodesBounds, MarkerType, type Edge, type Node, type Rect } from '@xyflow/react'
import { agentModelSummary } from '../domain/agent-models'
import type { Blueprint, ProcessEdge, ProcessNode } from '../domain/contracts'
import { nodeKinds } from './Controls'

export type StepNode = Node<{
  step: ProcessNode
  index: number
  direction: 'LR' | 'TB'
  linked: boolean
  modelSummary?: string
  members?: ProcessNode[]
  onExpand?: () => void
}, 'process'>

export type OverviewEdge = Edge<{
  points: { x: number; y: number }[]
  labelX: number
  labelY: number
  labelWidth: number
  labelHeight: number
}, 'overview'>

export const OVERVIEW_NODE_WIDTH = 152
export const OVERVIEW_NODE_HEIGHT = 180
export const DETAIL_NODE_WIDTH = 244
export const DETAIL_NODE_HEIGHT = 148

const LABEL_MIN_WIDTH = 68
const LABEL_MAX_WIDTH = 164
const LABEL_HORIZONTAL_PADDING = 16
const LABEL_LINE_HEIGHT = 16
const LABEL_VERTICAL_PADDING = 8

function measureGlyphWidth(text: string): number {
  let width = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (char === ' ') width += 4.2
    else if (code > 0x7f) width += 17.5
    else if (/[mwMW@%#&]/.test(char)) width += 10.6
    else if (/[A-Z0-9]/.test(char)) width += 9.2
    else if (/[iljtfr.,:;!'|]/.test(char)) width += 4.6
    else width += 7.6
  }
  return width * 1.08
}

/**
 * Estimates a word-safe box for an overview edge label using glyph-class widths so standard words (including wide
 * lowercase and uppercase words) wrap at spaces instead of splitting mid-word, while clamping unusually long unspaced
 * tokens so they cannot blow out the graph width.
 */
export function estimateStageLabelSize(label: string): { width: number; height: number } {
  const words = label.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return { width: 0, height: 0 }
  const wordWidths = words.map(measureGlyphWidth)
  const longestWordWidth = Math.max(...wordWidths)
  const totalWidth = measureGlyphWidth(words.join(' '))
  const minWordWidth = Math.ceil(longestWordWidth + LABEL_HORIZONTAL_PADDING)
  const preferredTwoLineWidth = Math.ceil((totalWidth / 2) + LABEL_HORIZONTAL_PADDING)
  const width = Math.min(LABEL_MAX_WIDTH, Math.max(LABEL_MIN_WIDTH, minWordWidth, Math.min(118, preferredTwoLineWidth)))
  const innerWidth = Math.max(1, width - LABEL_HORIZONTAL_PADDING)
  const spaceWidth = measureGlyphWidth(' ')
  let lines = 1
  let currentLineWidth = 0
  for (const wordWidth of wordWidths) {
    if (currentLineWidth === 0) {
      lines += Math.max(0, Math.ceil(wordWidth / innerWidth) - 1)
      currentLineWidth = wordWidth % innerWidth || Math.min(wordWidth, innerWidth)
    } else if (currentLineWidth + spaceWidth + wordWidth <= innerWidth) {
      currentLineWidth += spaceWidth + wordWidth
    } else {
      lines += 1
      lines += Math.max(0, Math.ceil(wordWidth / innerWidth) - 1)
      currentLineWidth = wordWidth % innerWidth || Math.min(wordWidth, innerWidth)
    }
  }
  const height = Math.max(24, lines * LABEL_LINE_HEIGHT + LABEL_VERTICAL_PADDING)
  return { width, height }
}

export function arrangeBlueprintGraph(blueprint: Blueprint, direction: 'LR' | 'TB', overview: boolean): { nodes: StepNode[]; edges: Edge[] } {
  const graph = new dagre.graphlib.Graph({ multigraph: true })
  graph.setDefaultEdgeLabel(() => ({}))
  const width = overview ? OVERVIEW_NODE_WIDTH : DETAIL_NODE_WIDTH
  const height = overview ? OVERVIEW_NODE_HEIGHT : DETAIL_NODE_HEIGHT
  graph.setGraph({
    rankdir: direction,
    ...(overview ? { align: 'UL' } : {}),
    nodesep: overview ? 28 : 28,
    ranksep: overview ? 18 : 52,
    marginx: 16,
    marginy: 16,
  })
  const ids = new Set(blueprint.nodes.map(node => node.id))
  const validEdges = blueprint.edges.filter(edge => ids.has(edge.from) && ids.has(edge.to))
  const incoming = (id: string) => validEdges.filter(edge => edge.to === id)
  const outgoing = (id: string) => validEdges.filter(edge => edge.from === id)
  const boundaries = new Set(['decision', 'approval', 'action', 'end'])
  const canFold = (step: ProcessNode) => overview && !boundaries.has(step.kind) && outgoing(step.id).length === 1 && incoming(outgoing(step.id)[0].to).length === 1
  const byId = new Map(blueprint.nodes.map(step => [step.id, step]))
  const assigned = new Map<string, string>()
  const foldedEdges = new Set<string>()
  const groups: ProcessNode[][] = []
  const heads = blueprint.nodes.filter(step => {
    const previous = incoming(step.id)
    return previous.length !== 1 || !canFold(byId.get(previous[0].from)!)
  })
  for (const head of [...heads, ...blueprint.nodes]) {
    if (assigned.has(head.id)) continue
    const members: ProcessNode[] = []
    let step: ProcessNode | undefined = head
    while (step && !assigned.has(step.id)) {
      members.push(step)
      assigned.set(step.id, head.id)
      const nextEdge: ProcessEdge | undefined = canFold(step) ? outgoing(step.id)[0] : undefined
      if (nextEdge && !assigned.has(nextEdge.to)) foldedEdges.add(nextEdge.id)
      step = nextEdge ? byId.get(nextEdge.to) : undefined
    }
    groups.push(members)
    graph.setNode(head.id, { width, height })
  }
  const visibleEdges = validEdges.filter(edge => !foldedEdges.has(edge.id))
  const edgeLabelSizes = new Map<string, { width: number; height: number }>()
  for (const edge of visibleEdges) {
    const size = overview && edge.label ? estimateStageLabelSize(edge.label) : { width: 0, height: 0 }
    edgeLabelSizes.set(edge.id, size)
    graph.setEdge(
      assigned.get(edge.from)!,
      assigned.get(edge.to)!,
      { width: size.width ? size.width + 6 : 0, height: size.height ? size.height + 6 : 0, labelpos: 'c' },
      edge.id,
    )
  }
  dagre.layout(graph)
  const sources = new Set(blueprint.sources.filter(source => source.text.trim()).map(source => source.id))
  const nodes: StepNode[] = groups.map(members => {
    const step = members[0]
    const index = blueprint.nodes.findIndex(node => node.id === step.id)
    const position = graph.node(step.id)
    return {
      id: step.id,
      type: 'process',
      position: { x: position.x - width / 2, y: position.y - height / 2 },
      data: {
        step,
        index,
        direction,
        linked: step.evidenceIds.some(id => sources.has(id)),
        modelSummary: agentModelSummary(blueprint, step),
        ...(overview ? { members } : {}),
      },
      draggable: false,
      ariaLabel: overview && members.length > 1
        ? `Stage: ${step.label}. ${members.length} steps collapsed. ${members.map(member => member.label).join('. ')}.`
        : `Step ${index + 1}: ${step.label}. ${nodeKinds[step.kind].label}. Role: ${step.lane}.${step.kind === 'agent' ? ` ${agentModelSummary(blueprint, step)}.` : ''}`,
      width,
      height,
    }
  })
  const edges: Edge[] = visibleEdges.map(edge => {
    const layoutEdge = graph.edge({ v: assigned.get(edge.from)!, w: assigned.get(edge.to)!, name: edge.id })
    const labelSize = edgeLabelSizes.get(edge.id) ?? { width: 0, height: 0 }
    return {
      id: edge.id,
      source: assigned.get(edge.from)!,
      target: assigned.get(edge.to)!,
      label: edge.label,
      type: overview ? 'overview' : 'smoothstep',
      ...(overview ? {
        data: {
          points: layoutEdge.points,
          labelX: layoutEdge.x,
          labelY: layoutEdge.y,
          labelWidth: labelSize.width,
          labelHeight: labelSize.height,
        },
      } : {}),
      markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--pbc-border-strong)', width: 18, height: 18 },
      style: { stroke: 'var(--pbc-border-strong)', strokeWidth: 1.5 },
      labelStyle: { fill: 'var(--pbc-text-muted)', fontSize: overview ? 12 : 11, fontWeight: 500 },
      labelBgStyle: { fill: 'var(--pbc-surface)' },
      labelBgPadding: [6, 4],
      labelBgBorderRadius: 4,
      ariaLabel: `${blueprint.nodes.find(node => node.id === edge.from)?.label} to ${blueprint.nodes.find(node => node.id === edge.to)?.label}${edge.label ? `: ${edge.label}` : ''}`,
    }
  })
  return { nodes, edges }
}

/**
 * Returns the bounding box covering all nodes plus any rendered overview edge-label rectangles so automatic framing
 * and "Fit overview" never clip tall branch labels.
 */
export function getOverviewBounds(nodes: StepNode[], edges: Edge[]): Rect {
  const base = getNodesBounds(nodes)
  let minX = base.x
  let minY = base.y
  let maxX = base.x + base.width
  let maxY = base.y + base.height
  for (const edge of edges as OverviewEdge[]) {
    if (!edge.label || !edge.data || !edge.data.labelWidth || !edge.data.labelHeight) continue
    minX = Math.min(minX, edge.data.labelX - edge.data.labelWidth / 2)
    maxX = Math.max(maxX, edge.data.labelX + edge.data.labelWidth / 2)
    minY = Math.min(minY, edge.data.labelY - edge.data.labelHeight / 2)
    maxY = Math.max(maxY, edge.data.labelY + edge.data.labelHeight / 2)
  }
  return { x: minX, y: minY, width: Math.max(0, maxX - minX), height: Math.max(0, maxY - minY) }
}
