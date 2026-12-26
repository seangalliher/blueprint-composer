import { z } from 'zod'
import { recommendAgentModel } from './agent-models'
import type { Blueprint, NodeKind, ProcessNode } from './contracts'
import { addMoney, money, multiplyMoney, subtractMoney, type CostValue, type Money } from './economics'

export type SimulationPath = 'normal' | 'missing' | 'rejected' | 'repeat'

export const SIMULATION_PATHS: readonly { id: SimulationPath; label: string }[] = [
  { id: 'normal', label: 'Normal request' },
  { id: 'missing', label: 'Missing information' },
  { id: 'rejected', label: 'Rejected approval' },
  { id: 'repeat', label: 'Repeat / duplicate' },
]

const access = z.enum(['connector', 'mcp'])
export function accessLabel(value: z.infer<typeof access> | undefined, calls: number) {
  return value === 'connector' ? 'Direct connector · one workflow operation per step'
    : 'ERP MCP · ' + calls + ' calls per step' + (value === undefined ? ' (baseline)' : '')
}

const probability = z.number().min(0).max(1)
const nonNegative = z.number().finite().min(0)
const datePattern = /^\d{4}-\d{2}-\d{2}$/

export const creditSimulationAssumptionsSchema = z.strictObject({
  pricingDate: z.string().regex(datePattern),
  billingMode: z.enum(['payg', 'pack']),
  /** Price per Copilot Credit in USD. Null means pricing is unknown (never treated as zero). */
  creditPriceUsd: nonNegative.max(100).nullable(),
  monthlyCases: z.number().int().min(1).max(1_000_000),
  baselineManualMinutesPerCase: nonNegative.max(10_000),
  /** Fully-loaded hourly rate for the human operator/reviewer. Null keeps human cost & ROI unknown. */
  humanHourlyRateUsd: nonNegative.max(10_000).nullable(),
  reviewMinutesPerApproval: nonNegative.max(1_000),
  exceptionMinutesPerStoppedCase: nonNegative.max(1_000),
  outcomeMix: z.strictObject({
    normal: probability,
    missing: probability,
    rejected: probability,
    repeat: probability,
  }).refine(
    mix => Math.abs(mix.normal + mix.missing + mix.rejected + mix.repeat - 1) <= 1e-6,
    'Outcome mix probabilities must sum to 1.0.',
  ),
  agentBaseCreditsPerTurn: nonNegative.max(1_000),
  agentInputTokensPerStep: z.number().int().min(0).max(200_000),
  agentOutputTokensPerStep: z.number().int().min(0).max(100_000),
  readAccess: access.optional(),
  actionAccess: access.optional(),
  erpMcpToolCallsPerReadStep: z.number().int().min(0).max(50),
  erpMcpToolCallsPerActionStep: z.number().int().min(0).max(50),
  erpMcpCreditsPerToolCall: nonNegative.max(1_000),
  erpMcpSchemaTokensPerTool: z.number().int().min(0).max(50_000),
  erpMcpPayloadTokensPerCall: z.number().int().min(0).max(100_000),
  workflowActionCreditsPerDeterministicStep: nonNegative.max(100),
})

export type CreditSimulationAssumptions = z.infer<typeof creditSimulationAssumptionsSchema>

export const DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS: CreditSimulationAssumptions = {
  pricingDate: '2026-12-12',
  billingMode: 'payg',
  creditPriceUsd: 0.01,
  monthlyCases: 500,
  baselineManualMinutesPerCase: 18,
  humanHourlyRateUsd: 65,
  reviewMinutesPerApproval: 4,
  exceptionMinutesPerStoppedCase: 8,
  outcomeMix: { normal: 0.75, missing: 0.10, rejected: 0.10, repeat: 0.05 },
  agentBaseCreditsPerTurn: 2,
  agentInputTokensPerStep: 1800,
  agentOutputTokensPerStep: 650,
  erpMcpToolCallsPerReadStep: 2,
  erpMcpToolCallsPerActionStep: 2,
  erpMcpCreditsPerToolCall: 1,
  erpMcpSchemaTokensPerTool: 450,
  erpMcpPayloadTokensPerCall: 900,
  workflowActionCreditsPerDeterministicStep: 0.2,
}

export interface CreditSimulationInputs {
  readAccess?: string
  actionAccess?: string
  monthlyCases: string
  creditPrice: string
  baselineMinutes: string
  hourlyRate: string
}

export const DEFAULT_CREDIT_SIMULATION_INPUTS: CreditSimulationInputs = {
  monthlyCases: String(DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS.monthlyCases),
  creditPrice: String(DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS.creditPriceUsd),
  baselineMinutes: String(DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS.baselineManualMinutesPerCase),
  hourlyRate: String(DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS.humanHourlyRateUsd),
}

export function parseCreditSimulationInputs(
  inputs: CreditSimulationInputs,
): { assumptions?: CreditSimulationAssumptions; errors: Partial<Record<keyof CreditSimulationInputs, string>> } {
  const errors: Partial<Record<keyof CreditSimulationInputs, string>> = {}
  const casesTrimmed = inputs.monthlyCases.trim()
  const parsedCases = casesTrimmed === '' ? Number.NaN : Number(casesTrimmed)
  if (!Number.isInteger(parsedCases) || parsedCases < 1 || parsedCases > 1_000_000) {
    errors.monthlyCases = 'Monthly cases must be a whole number between 1 and 1,000,000.'
  }

  const creditTrimmed = inputs.creditPrice.trim()
  let parsedCredit: number | null = null
  if (creditTrimmed !== '') {
    const value = Number(creditTrimmed)
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      errors.creditPrice = 'USD per Copilot Credit must be between 0 and 100 (or blank for unknown).'
    } else {
      parsedCredit = value
    }
  }

  const minutesTrimmed = inputs.baselineMinutes.trim()
  const parsedMinutes = minutesTrimmed === '' ? Number.NaN : Number(minutesTrimmed)
  if (!Number.isFinite(parsedMinutes) || parsedMinutes < 0 || parsedMinutes > 10_000) {
    errors.baselineMinutes = 'Manual baseline minutes must be between 0 and 10,000.'
  }

  const rateTrimmed = inputs.hourlyRate.trim()
  let parsedRate: number | null = null
  if (rateTrimmed !== '') {
    const value = Number(rateTrimmed)
    if (!Number.isFinite(value) || value < 0 || value > 10_000) {
      errors.hourlyRate = 'Human hourly rate must be between 0 and 10,000 (or blank for unknown).'
    } else {
      parsedRate = value
    }
  }

  const read = access.optional().safeParse(inputs.readAccess)
  const action = access.optional().safeParse(inputs.actionAccess)
  if (!read.success) errors.readAccess = 'Choose an access method for reads.'
  if (!action.success) errors.actionAccess = 'Choose an access method for actions.'
  if (!read.success || !action.success || Object.keys(errors).length > 0) return { errors }
  return {
    errors,
    assumptions: {
      ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
      ...(read.data && { readAccess: read.data }),
      ...(action.data && { actionAccess: action.data }),
      monthlyCases: parsedCases,
      creditPriceUsd: parsedCredit,
      baselineManualMinutesPerCase: parsedMinutes,
      humanHourlyRateUsd: parsedRate,
    },
  }
}

export interface StepCreditBreakdown {
  readonly nodeId: string
  readonly label: string
  readonly kind: NodeKind
  readonly modelId?: string
  readonly modelLabel?: string
  readonly modelTierMultiplier: number
  readonly inputTokens: number
  readonly outputTokens: number
  readonly mcpSchemaTokens: number
  readonly mcpPayloadTokens: number
  readonly totalTokens: number
  readonly mcpToolCalls: number
  readonly agentCredits: number
  readonly mcpActionCredits: number
  readonly orchestrationCredits: number
  readonly totalCredits: number
  readonly humanMinutes: number
}

export interface PathCreditSimulation {
  readonly path: SimulationPath
  readonly stoppedEarly: boolean
  readonly steps: readonly StepCreditBreakdown[]
  readonly totalCredits: number
  readonly totalAgentCredits: number
  readonly totalMcpActionCredits: number
  readonly totalOrchestrationCredits: number
  readonly totalTokens: number
  readonly totalMcpTokens: number
  readonly totalMcpToolCalls: number
  readonly humanMinutes: number
  /**
   * The credits and the human minutes of the path before they are rounded to 0.01 for display. The monthly figures weight these, so a
   * rounded path is never multiplied by the volume of a month.
   */
  readonly exactCredits: number
  readonly exactHumanMinutes: number
  readonly estimatedCreditCost: CostValue
  readonly estimatedHumanCost: CostValue
  readonly estimatedTotalCaseCost: CostValue
}

export type SignedCostProjection =
  | { readonly state: 'known'; readonly value: Money }
  | { readonly state: 'unknown'; readonly reason: string }

export interface BlueprintCreditOutcomeProjection {
  readonly blueprintId: string
  readonly blueprintVersion: number
  readonly provenance: 'modeled-projection'
  readonly assumptions: CreditSimulationAssumptions
  readonly paths: Readonly<Record<SimulationPath, PathCreditSimulation>>
  readonly expectedCreditsPerCase: number
  readonly expectedTokensPerCase: number
  readonly expectedMcpToolCallsPerCase: number
  readonly expectedHumanMinutesPerCase: number
  /**
   * Hours of human time per month that the workflow frees, or, when negative, adds. It is weighted from the minutes of each path
   * before they are rounded for display, so it agrees with `monthlyResidualHumanCost` and is not derived from
   * `expectedHumanMinutesPerCase`, which is rounded for display.
   */
  readonly monthlyHumanHoursFreed: number
  readonly monthlyCredits: number
  readonly monthlyTokens: number
  readonly monthlyMcpToolCalls: number
  readonly monthlyCreditCost: CostValue
  readonly monthlyBaselineHumanCost: CostValue
  readonly monthlyResidualHumanCost: CostValue
  readonly monthlyCombinedWorkflowCost: CostValue
  readonly monthlyNetSavings: SignedCostProjection
  readonly modeledRoiPercent: number | null
  readonly disclaimers: readonly string[]
}

function roundCredits(value: number): number {
  return Math.round(value * 100) / 100
}

/** Orders two identifiers by their code units, so that the path a process takes never depends on the locale of the machine. */
function ordinal(first: string, second: string): number {
  return first < second ? -1 : first > second ? 1 : 0
}

function modelTierMultiplier(blueprint: Blueprint, node: ProcessNode, asOf?: string): { modelId?: string; modelLabel?: string; multiplier: number } {
  if (node.kind !== 'agent') return { multiplier: 1 }
  const recommendation = recommendAgentModel(blueprint, node, undefined, asOf)
  const model = recommendation.effectiveModel
  const family = model?.family ?? 'unclassified'
  const multiplier = family === 'reasoning' ? 2.0 : family === 'general' ? 1.0 : 1.25
  return {
    ...(model ? { modelId: model.id, modelLabel: model.label } : {}),
    multiplier,
  }
}

const REFUSAL_NOUN_TERM = '(?:duplicates?|repeats?|missing|incomplete|unverified|unapproved|unresolved|unmatched|errors?|issues?|gaps?|conflicts?|exceptions?|problems?|failures?|invalid|ineligible|blocks?)'
const REFUSAL_TERM = `(?:${REFUSAL_NOUN_TERM}|blocked|fail\\w*|reject\\w*|deni\\w*|deny|already\\s+exist\\w*)`
const POSITIVE_STATUS_TERM = '(?:approv\\w*|complete\\w*|verified|eligible|valid|pass\\w*|within\\s+budget|success\\w*|succeed\\w*|accept\\w*|clear\\w*|clean|ok|ready|confirmed|matched)'
const APPROVAL_POSITIVE_TERM = '(?:approv\\w*|clear\\w*|clean|ok|accept\\w*|eligible|within\\s+budget)'
const NEGATOR_PREFIX = '(?:no|not|without|zero|none|never|failed\\s+to)'
// The separator is matched alone, without blanks around it: every token is trimmed where it is read, and a quantifier in front of
// the separator would rescan a long run of blanks from each of its positions (issue 117).
const SEGMENT_SPLIT_PATTERN = /(;|--|—|,|\b(?:but|yet|however|although|though|except|still|otherwise|and|or|nor)\b|\/)/i
const DIRECT_NEGATION_CARRY_SEPARATOR = /^(?:\/|or|nor)$/i
// A leading negator is matched alone: `\s*(.*)$` after it overlaps itself, and on a text with a line break after the first words it
// rescans a long run of blanks from each of its positions (issue 117). `leadingNegatorBody` reads the rest of the text in one pass.
const LEADING_NEGATOR_PATTERN = new RegExp(`^${NEGATOR_PREFIX}\\b`, 'i')
/** What `.` does not match. */
const LINE_TERMINATOR = /[\n\r\u2028\u2029]/

/**
 * The text after a leading negator and the blanks that follow it, when it has no line break, as `^NEGATOR\b\s*(.*)$` read it; or
 * nothing when the text does not start with a negator or the rest of it has a line break. Exported only for a test.
 */
export function leadingNegatorBody(text: string): string | undefined {
  const negator = LEADING_NEGATOR_PATTERN.exec(text)
  if (!negator) return undefined
  const rest = text.slice(negator[0].length).trimStart()
  return LINE_TERMINATOR.test(rest) ? undefined : rest
}
const CARRIED_REFUSAL_PHRASE_PATTERN = new RegExp(`^(?:[a-z0-9_-]+\\s+)?${REFUSAL_NOUN_TERM}(?:\\s+[a-z0-9_-]+){0,2}$`, 'i')
const AUX_VERB = '(?:(?:has|have|had|was|were|is|are|been)\\s+){0,2}'
const NEGATED_REFUSAL_BODY_PATTERN = new RegExp(`^(?:[a-z0-9_-]+\\s+)?${AUX_VERB}${REFUSAL_TERM}(?:\\s+[a-z0-9_-]+){0,2}$`, 'i')
const POSITIVE_STATUS_PATTERN = new RegExp(`\\b${POSITIVE_STATUS_TERM}\\b`, 'i')
const REFUSAL_EDGE_PATTERN = new RegExp(`\\b(?:otherwise|${REFUSAL_TERM}|stop|escalat\\w*|timed?\\s*out|already|cancel\\w*)\\b`, 'i')
const DUPLICATE_EDGE_PATTERN = /\b(duplicate\w*|repeat\w*|already)\b/i
const MISSING_EDGE_PATTERN = /\b(missing|incomplete|invalid|unverified|error\w*|gaps?)\b/i
const REJECTED_EDGE_PATTERN = new RegExp(`\\b(reject\\w*|denied|deny|unapproved|timed?\\s*out|${APPROVAL_POSITIVE_TERM}\\s+${AUX_VERB}(?:fail\\w*|block\\w*|stop\\w*|cancel\\w*)|${NEGATOR_PREFIX}\\s+${APPROVAL_POSITIVE_TERM})\\b`, 'i')
const POSITIVE_EDGE_PATTERN = new RegExp(`\\b(?:${POSITIVE_STATUS_TERM}|continue|yes)\\b`, 'i')

export interface EdgeLabelClassification {
  readonly sentiment: 'refusal' | 'positive' | 'neutral'
  readonly refusalText: string
}

/**
 * For each separator of a split label (the odd indexes), whether it is followed, through further commas only, by `or` or `nor`, which
 * is what lets a negation carry across the commas of a list. Each answer follows from the next one, so one pass from the end gives
 * them all, where reading on from each comma would be quadratic in the number of commas. Exported only for a test.
 */
export function commasBeforeDisjunction(tokens: readonly string[]): boolean[] {
  const precedes: boolean[] = []
  for (let index = tokens.length - 2; index >= 1; index -= 2) {
    const next = index + 2 < tokens.length ? tokens[index + 2].trim().toLowerCase() : undefined
    precedes[index] = next === 'or' || next === 'nor' || (next === ',' && precedes[index + 2] === true)
  }
  return precedes
}

/**
 * Classifies an edge label segment-by-segment so negation never swallows independent clauses or
 * subsequent rejection phrases (e.g. "No errors and not approved", "No missing info, approval rejected").
 * Exported only so that a test can compare the separator pattern with the one that it replaced.
 */
export function readEdgeLabel(label: string | undefined, splitPattern: RegExp = SEGMENT_SPLIT_PATTERN): EdgeLabelClassification {
  const trimmed = label?.trim() ?? ''
  if (!trimmed) return { sentiment: 'neutral', refusalText: '' }

  const tokens = trimmed.split(splitPattern)
  const refusalSegments: string[] = []
  let hasPositive = false
  let carriedNegator = false
  let pendingSep = ''

  // Worked out once, from the last separator back, so that a label with many commas is not read again from each of them.
  const precedesDisjunction = commasBeforeDisjunction(tokens)
  const commaPrecedesDisjunction = (sepIndex: number): boolean => precedesDisjunction[sepIndex] === true

  for (let i = 0; i < tokens.length; i += 1) {
    const raw = tokens[i].trim()
    if (i % 2 === 1) {
      pendingSep = raw.toLowerCase()
      if (/^otherwise$/i.test(raw)) {
        refusalSegments.push(raw)
        carriedNegator = false
      } else if (DIRECT_NEGATION_CARRY_SEPARATOR.test(pendingSep)) {
        // Preserve carriedNegator across `/`, `or`, `nor`.
      } else if (pendingSep === ',' && commaPrecedesDisjunction(i)) {
        // Preserve carriedNegator across Oxford-comma lists like "No missing, incomplete, or invalid fields".
      } else {
        carriedNegator = false
      }
      continue
    }
    if (!raw) continue

    const negatedBody = leadingNegatorBody(raw)
    if (negatedBody !== undefined) {
      const body = negatedBody.trim()
      if (!body) {
        refusalSegments.push(raw)
        carriedNegator = false
      } else if (NEGATED_REFUSAL_BODY_PATTERN.test(body)) {
        hasPositive = true
        carriedNegator = true
      } else if (POSITIVE_STATUS_PATTERN.test(body)) {
        refusalSegments.push(raw)
        carriedNegator = false
      } else if (REFUSAL_EDGE_PATTERN.test(body)) {
        hasPositive = true
        carriedNegator = true
      } else {
        carriedNegator = false
      }
      continue
    }

    // Carry negation only across active disjunctions onto bare refusal noun phrases (never predicates like "rejected").
    if (carriedNegator && CARRIED_REFUSAL_PHRASE_PATTERN.test(raw)) {
      hasPositive = true
      continue
    }
    carriedNegator = false

    if (REFUSAL_EDGE_PATTERN.test(raw) || /^no$/i.test(raw)) {
      refusalSegments.push(raw)
    } else if (POSITIVE_EDGE_PATTERN.test(raw)) {
      hasPositive = true
    }
  }

  if (refusalSegments.length > 0) {
    return { sentiment: 'refusal', refusalText: refusalSegments.join(' ; ') }
  }
  if (hasPositive) return { sentiment: 'positive', refusalText: '' }
  return { sentiment: 'neutral', refusalText: '' }
}

/**
 * A label holds no state, and the same labels are read on each of the four paths and again at each step that is visited from a cycle.
 * A blueprint has at most 2048 edges and a label has at most 4,000 characters, so the cache holds at most about 8 MB.
 */
const MAX_CACHED_EDGE_LABELS = 2048
const edgeLabelClassifications = new Map<string, EdgeLabelClassification>()

/** What `readEdgeLabel` says, read once per label, so that a wide decision is not quadratic in the work on its labels. */
function classifyEdgeLabel(label: string | undefined): EdgeLabelClassification {
  const key = label ?? ''
  const known = edgeLabelClassifications.get(key)
  if (known) return known
  const classification = Object.freeze(readEdgeLabel(label))
  if (edgeLabelClassifications.size >= MAX_CACHED_EDGE_LABELS) edgeLabelClassifications.clear()
  edgeLabelClassifications.set(key, classification)
  return classification
}

function explicitEdgeSentiment(label: string | undefined): 'refusal' | 'positive' | 'neutral' {
  return classifyEdgeLabel(label).sentiment
}

/**
 * The edges of a step that are refusals: those whose label says so and, when no edge to another step says so, an edge to an end
 * step beside an edge to a step that is not one. The facts about the other edges are worked out in one pass, since asking about
 * every other edge for each edge is quadratic in the outcomes of a decision. Exported only for a test.
 */
export function refusalEdgesOf<Edge extends { label?: string; to: string }>(edges: readonly Edge[], byId: Map<string, ProcessNode>): Edge[] {
  const sentiments = edges.map(edge => explicitEdgeSentiment(edge.label))
  const refusalsByTarget = new Map<string, number>()
  let refusals = 0
  let notEnding = 0
  edges.forEach((edge, index) => {
    if (sentiments[index] === 'refusal') {
      refusals += 1
      refusalsByTarget.set(edge.to, (refusalsByTarget.get(edge.to) ?? 0) + 1)
    }
    if (byId.get(edge.to)?.kind !== 'end') notEnding += 1
  })
  return edges.filter((edge, index) => {
    if (sentiments[index] === 'refusal') return true
    if (sentiments[index] === 'positive') return false
    // Only fall back to terminal-end inference when no sibling is already explicitly marked as a refusal.
    if (refusals > (refusalsByTarget.get(edge.to) ?? 0)) return false
    // An edge to an end step shares its target only with edges to an end step, so every step that is not one is another step.
    return byId.get(edge.to)?.kind === 'end' && notEnding > 0
  })
}

/**
 * Computes edge-order-independent downstream work depth for every node via Tarjan's strongly connected
 * components and its acyclic condensation DAG in O(V + E).
 */
function computeDeterministicWorkDepths(
  nodes: ProcessNode[],
  outgoing: Map<string, { from: string; to: string }[]>,
  byId: Map<string, ProcessNode>,
): { sccOf: Map<string, number>; depthOf: Map<string, number> } {
  const indexOf = new Map<string, number>()
  const lowlink = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: string[] = []
  const sccOf = new Map<string, number>()
  const sccMembers: string[][] = []
  let nextIndex = 0

  const strongConnect = (nodeId: string) => {
    indexOf.set(nodeId, nextIndex)
    lowlink.set(nodeId, nextIndex)
    nextIndex += 1
    stack.push(nodeId)
    onStack.add(nodeId)

    for (const edge of outgoing.get(nodeId) ?? []) {
      if (!indexOf.has(edge.to)) {
        strongConnect(edge.to)
        lowlink.set(nodeId, Math.min(lowlink.get(nodeId)!, lowlink.get(edge.to)!))
      } else if (onStack.has(edge.to)) {
        lowlink.set(nodeId, Math.min(lowlink.get(nodeId)!, indexOf.get(edge.to)!))
      }
    }

    if (lowlink.get(nodeId) === indexOf.get(nodeId)) {
      const sccId = sccMembers.length
      const members: string[] = []
      while (stack.length > 0) {
        const member = stack.pop()!
        onStack.delete(member)
        sccOf.set(member, sccId)
        members.push(member)
        if (member === nodeId) break
      }
      sccMembers.push(members)
    }
  }

  for (const node of nodes) {
    if (!indexOf.has(node.id)) strongConnect(node.id)
  }

  const sccWork = sccMembers.map(members => members.filter(id => byId.get(id)?.kind !== 'end').length)
  const condOut: Set<number>[] = sccMembers.map(() => new Set<number>())
  for (const [fromId, edges] of outgoing) {
    const fromScc = sccOf.get(fromId)!
    for (const edge of edges) {
      const toScc = sccOf.get(edge.to)!
      if (fromScc !== toScc) condOut[fromScc].add(toScc)
    }
  }

  const sccDepth = new Map<number, number>()
  const computeSccDepth = (sccId: number): number => {
    const cached = sccDepth.get(sccId)
    if (cached !== undefined) return cached
    let maxChild = 0
    for (const nextScc of condOut[sccId]) {
      const childDepth = computeSccDepth(nextScc)
      if (childDepth > maxChild) maxChild = childDepth
    }
    const depth = sccWork[sccId] + maxChild
    sccDepth.set(sccId, depth)
    return depth
  }

  const depthOf = new Map<string, number>()
  for (const node of nodes) {
    depthOf.set(node.id, node.kind === 'end' ? 0 : computeSccDepth(sccOf.get(node.id)!))
  }
  return { sccOf, depthOf }
}

/**
 * Traverses the blueprint's directed edges (`blueprint.edges`) from its root trigger node along the requested
 * simulation path (`normal`, `missing`, `rejected`, or `repeat`), independent of `blueprint.nodes` or
 * `blueprint.edges` array order, and never visits mutually exclusive end branches on the same run.
 */
export function selectPathNodes(blueprint: Blueprint, path: SimulationPath): { nodes: ProcessNode[]; stoppedEarly: boolean } {
  const byId = new Map(blueprint.nodes.map(node => [node.id, node]))
  if (byId.size === 0) return { nodes: [], stoppedEarly: false }

  const validEdges = blueprint.edges.filter(edge => byId.has(edge.from) && byId.has(edge.to))
  const outgoing = new Map<string, typeof validEdges>()
  const incoming = new Map<string, typeof validEdges>()
  const inDegree = new Map<string, number>()
  for (const node of blueprint.nodes) {
    outgoing.set(node.id, [])
    incoming.set(node.id, [])
    inDegree.set(node.id, 0)
  }
  for (const edge of validEdges) {
    outgoing.get(edge.from)!.push(edge)
    incoming.get(edge.to)!.push(edge)
    inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1)
  }

  const { sccOf, depthOf } = computeDeterministicWorkDepths(blueprint.nodes, outgoing, byId)
  const downstreamWorkDepth = (nodeId: string): number => depthOf.get(nodeId) ?? 0

  const start = blueprint.nodes.find(node => node.kind === 'trigger' && (inDegree.get(node.id) ?? 0) === 0)
    ?? blueprint.nodes.find(node => (inDegree.get(node.id) ?? 0) === 0)
    ?? blueprint.nodes.find(node => node.kind === 'trigger')
    ?? blueprint.nodes[0]

  const result: ProcessNode[] = []
  const visited = new Set<string>()
  let current: ProcessNode | undefined = start
  let stoppedEarly = false

  // Inside a multi-node cycle, prefer targets that can still reach an unvisited `end` node
  // (excluding explicit refusal exits on the normal scenario so normal runs do not enter refusal-only loops).
  const filterViableCycleCandidates = (fromId: string, edges: typeof validEdges): typeof validEdges => {
    if (edges.length <= 1) return edges
    const fromScc = sccOf.get(fromId)
    if (!edges.some(edge => sccOf.get(edge.to) === fromScc)) return edges
    const computeReachable = (allowRefusalEdges: boolean): Set<string> => {
      const canReachEnd = new Set<string>()
      const queue: string[] = []
      for (const node of blueprint.nodes) {
        if (node.kind === 'end' && !visited.has(node.id)) {
          canReachEnd.add(node.id)
          queue.push(node.id)
        }
      }
      for (let i = 0; i < queue.length; i += 1) {
        const target = queue[i]
        for (const edge of incoming.get(target) ?? []) {
          if (visited.has(edge.from) || canReachEnd.has(edge.from)) continue
          if (!allowRefusalEdges && explicitEdgeSentiment(edge.label) === 'refusal') continue
          canReachEnd.add(edge.from)
          queue.push(edge.from)
        }
      }
      return canReachEnd
    }
    if (path === 'normal') {
      const normalReachable = computeReachable(false)
      const normalViable = edges.filter(edge => explicitEdgeSentiment(edge.label) !== 'refusal' && normalReachable.has(edge.to))
      if (normalViable.length > 0) return normalViable
    }
    const anyReachable = computeReachable(true)
    const viable = edges.filter(edge => anyReachable.has(edge.to))
    return viable.length > 0 ? viable : edges
  }

  const classifyOutgoing = (fromId: string, edges: typeof validEdges) => {
    // Preserve ALL refusal branches (including rejection/resubmission loops) before pruning cycles for positive continuations.
    const refusalEdges = refusalEdgesOf(edges, byId)
      .sort((a, b) =>
        downstreamWorkDepth(a.to) - downstreamWorkDepth(b.to)
        || ordinal(a.to, b.to)
        || ordinal(a.id, b.id),
      )
    const refusals = new Set(refusalEdges)
    const positiveCandidates = edges.filter(edge => !refusals.has(edge))
    const rawPool = positiveCandidates.length > 0 ? positiveCandidates : edges
    const viablePool = filterViableCycleCandidates(fromId, rawPool)
    // Break any tie structurally by longest downstream non-end work path, then node/edge ID (never edge-array order, never the locale).
    const positiveEdge = [...viablePool].sort((a, b) =>
      downstreamWorkDepth(b.to) - downstreamWorkDepth(a.to)
      || ordinal(a.to, b.to)
      || ordinal(a.id, b.id),
    )[0]
    return { refusalEdges, positiveEdge }
  }

  while (current && !visited.has(current.id)) {
    visited.add(current.id)
    // On a repeat/duplicate path, idempotency skips duplicate ERP action writes while continuing to read-back/verification.
    if (path === 'repeat' && current.kind === 'action') {
      const actionEdges = (outgoing.get(current.id) ?? []).filter(edge => !visited.has(edge.to))
      if (actionEdges.length === 0) {
        stoppedEarly = true
        break
      }
      const { refusalEdges: actionRefusals, positiveEdge } = classifyOutgoing(current.id, actionEdges)
      if (actionRefusals.includes(positiveEdge)) stoppedEarly = true
      current = byId.get(positiveEdge.to)
      continue
    }

    result.push(current)

    const allEdges = outgoing.get(current.id) ?? []
    if (allEdges.length === 0) {
      if (current.kind !== 'end') stoppedEarly = true
      break
    }

    // Evaluate scenario-specific exception branches against ALL outgoing edges (including loops back to visited nodes)
    // so a rejection/resubmission loop such as `approval -> revise` never falls through to the approved branch.
    const { refusalEdges: allRefusalEdges } = classifyOutgoing(current.id, allEdges)

    const followExceptionEdge = (edge: (typeof allEdges)[number] | undefined): boolean => {
      if (!edge) return false
      stoppedEarly = true
      if (!visited.has(edge.to)) {
        current = byId.get(edge.to)
      } else {
        current = undefined
      }
      return true
    }

    if (path === 'missing' && (current.kind === 'decision' || current.kind === 'rule')) {
      stoppedEarly = true
      const missingEdge = allRefusalEdges.find(edge => MISSING_EDGE_PATTERN.test(classifyEdgeLabel(edge.label).refusalText))
        ?? allRefusalEdges.find(edge => !DUPLICATE_EDGE_PATTERN.test(classifyEdgeLabel(edge.label).refusalText))
        ?? allRefusalEdges[0]
      if (followExceptionEdge(missingEdge)) continue
      break
    }
    if (path === 'missing' && current.kind === 'approval' && allRefusalEdges.length > 0) {
      const missingApprovalEdge = allRefusalEdges.find(edge => MISSING_EDGE_PATTERN.test(classifyEdgeLabel(edge.label).refusalText))
      if (followExceptionEdge(missingApprovalEdge)) continue
    }
    if (path === 'rejected' && current.kind === 'approval' && allRefusalEdges.length > 0) {
      const rejectedEdge = allRefusalEdges.find(edge => REJECTED_EDGE_PATTERN.test(classifyEdgeLabel(edge.label).refusalText)) ?? allRefusalEdges[0]
      if (followExceptionEdge(rejectedEdge)) continue
    }
    if (path === 'rejected' && current.kind === 'decision' && allRefusalEdges.length > 0) {
      const rejectedDecisionEdge = allRefusalEdges.find(edge => REJECTED_EDGE_PATTERN.test(classifyEdgeLabel(edge.label).refusalText))
      if (followExceptionEdge(rejectedDecisionEdge)) continue
    }
    if (path === 'repeat' && (current.kind === 'decision' || current.kind === 'rule')) {
      const duplicateEdge = allRefusalEdges.find(edge => DUPLICATE_EDGE_PATTERN.test(classifyEdgeLabel(edge.label).refusalText))
      if (followExceptionEdge(duplicateEdge)) continue
    }

    const edges = allEdges.filter(edge => !visited.has(edge.to))
    if (edges.length === 0) {
      if (current.kind !== 'end') stoppedEarly = true
      break
    }

    if (edges.length === 1) {
      if (explicitEdgeSentiment(edges[0].label) === 'refusal') stoppedEarly = true
      current = byId.get(edges[0].to)
      continue
    }

    const { refusalEdges, positiveEdge } = classifyOutgoing(current.id, edges)
    if (refusalEdges.includes(positiveEdge)) stoppedEarly = true
    current = byId.get(positiveEdge.to)
  }

  return { nodes: result, stoppedEarly }
}

/** A step as it is shown, with its credits as they were before they were rounded to 0.01. */
interface StepEstimate {
  readonly step: StepCreditBreakdown
  readonly exactCredits: number
}

function estimateNodeStep(
  blueprint: Blueprint,
  node: ProcessNode,
  assumptions: CreditSimulationAssumptions,
  stoppedEarly: boolean,
  isLastStep: boolean,
  asOf?: string,
): StepEstimate {
  const { modelId, modelLabel, multiplier } = modelTierMultiplier(blueprint, node, asOf)
  let inputTokens = 0
  let outputTokens = 0
  let mcpSchemaTokens = 0
  let mcpPayloadTokens = 0
  let mcpToolCalls = 0
  let agentCredits = 0
  let mcpActionCredits = 0
  let orchestrationCredits = 0
  let humanMinutes = 0

  if (node.kind === 'agent') {
    const instructionsTokens = Math.ceil((node.instructions?.length ?? node.description.length) / 4)
    inputTokens = assumptions.agentInputTokensPerStep + instructionsTokens
    outputTokens = assumptions.agentOutputTokensPerStep
    agentCredits = assumptions.agentBaseCreditsPerTurn * multiplier
  } else if ((node.kind === 'read' && assumptions.readAccess === 'connector') ||
             (node.kind === 'action' && assumptions.actionAccess === 'connector')) {
    orchestrationCredits = assumptions.workflowActionCreditsPerDeterministicStep
  } else if (node.kind === 'read') {
    mcpToolCalls = assumptions.erpMcpToolCallsPerReadStep
    mcpSchemaTokens = mcpToolCalls > 0 ? assumptions.erpMcpSchemaTokensPerTool : 0
    mcpPayloadTokens = mcpToolCalls * assumptions.erpMcpPayloadTokensPerCall
    mcpActionCredits = mcpToolCalls * assumptions.erpMcpCreditsPerToolCall
  } else if (node.kind === 'action') {
    mcpToolCalls = assumptions.erpMcpToolCallsPerActionStep
    mcpSchemaTokens = mcpToolCalls > 0 ? assumptions.erpMcpSchemaTokensPerTool : 0
    mcpPayloadTokens = mcpToolCalls * assumptions.erpMcpPayloadTokensPerCall
    mcpActionCredits = mcpToolCalls * assumptions.erpMcpCreditsPerToolCall
  } else if (node.kind === 'approval') {
    orchestrationCredits = assumptions.workflowActionCreditsPerDeterministicStep
    humanMinutes = assumptions.reviewMinutesPerApproval
  } else {
    orchestrationCredits = assumptions.workflowActionCreditsPerDeterministicStep
  }

  if (stoppedEarly && isLastStep) {
    humanMinutes += assumptions.exceptionMinutesPerStoppedCase
  }

  const totalTokens = inputTokens + outputTokens + mcpSchemaTokens + mcpPayloadTokens
  // What is shown is rounded to 0.01 at each amount and at the total. The amounts before rounding are kept for the monthly figures.
  const shownAgentCredits = roundCredits(agentCredits)
  const shownMcpActionCredits = roundCredits(mcpActionCredits)
  const shownOrchestrationCredits = roundCredits(orchestrationCredits)
  const totalCredits = roundCredits(shownAgentCredits + shownMcpActionCredits + shownOrchestrationCredits)

  const step: StepCreditBreakdown = {
    nodeId: node.id,
    label: node.label,
    kind: node.kind,
    ...(modelId ? { modelId } : {}),
    ...(modelLabel ? { modelLabel } : {}),
    modelTierMultiplier: multiplier,
    inputTokens,
    outputTokens,
    mcpSchemaTokens,
    mcpPayloadTokens,
    totalTokens,
    mcpToolCalls,
    agentCredits: shownAgentCredits,
    mcpActionCredits: shownMcpActionCredits,
    orchestrationCredits: shownOrchestrationCredits,
    totalCredits,
    humanMinutes,
  }
  return { step, exactCredits: agentCredits + mcpActionCredits + orchestrationCredits }
}

/**
 * Simulates one execution path of any blueprint and breaks down estimated Copilot Credits, inline-agent tokens,
 * Dynamics 365 ERP MCP Server tool calls & payload token overhead, and human review minutes per step.
 * `asOf` is the ISO date on which the lifecycle of a selected model is judged. It defaults to today, so pass it when the result
 * must not depend on the day it is computed.
 */
export function simulateBlueprintCredits(
  blueprint: Blueprint,
  path: SimulationPath,
  rawAssumptions: CreditSimulationAssumptions = DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
  asOf?: string,
): PathCreditSimulation {
  const assumptions = creditSimulationAssumptionsSchema.parse(rawAssumptions)
  const { nodes, stoppedEarly } = selectPathNodes(blueprint, path)
  const estimates = nodes.map((node, index) =>
    estimateNodeStep(blueprint, node, assumptions, stoppedEarly, index === nodes.length - 1, asOf),
  )
  const steps = estimates.map(estimate => estimate.step)

  const totalAgentCredits = roundCredits(steps.reduce((sum, step) => sum + step.agentCredits, 0))
  const totalMcpActionCredits = roundCredits(steps.reduce((sum, step) => sum + step.mcpActionCredits, 0))
  const totalOrchestrationCredits = roundCredits(steps.reduce((sum, step) => sum + step.orchestrationCredits, 0))
  const totalCredits = roundCredits(totalAgentCredits + totalMcpActionCredits + totalOrchestrationCredits)
  const totalTokens = steps.reduce((sum, step) => sum + step.totalTokens, 0)
  const totalMcpTokens = steps.reduce((sum, step) => sum + step.mcpSchemaTokens + step.mcpPayloadTokens, 0)
  const totalMcpToolCalls = steps.reduce((sum, step) => sum + step.mcpToolCalls, 0)
  const humanMinutes = roundCredits(steps.reduce((sum, step) => sum + step.humanMinutes, 0))
  const exactCredits = estimates.reduce((sum, estimate) => sum + estimate.exactCredits, 0)
  const exactHumanMinutes = steps.reduce((sum, step) => sum + step.humanMinutes, 0)

  const estimatedCreditCost: CostValue = assumptions.creditPriceUsd === null
    ? { state: 'unknown', reason: 'Copilot Credit unit price is not configured.' }
    : { state: 'known', value: multiplyMoney(money(assumptions.creditPriceUsd, 'USD'), [totalCredits]) }

  const estimatedHumanCost: CostValue = assumptions.humanHourlyRateUsd === null
    ? { state: 'unknown', reason: 'Human hourly rate is not configured.' }
    : { state: 'known', value: multiplyMoney(money(assumptions.humanHourlyRateUsd, 'USD'), [humanMinutes], [60]) }

  const estimatedTotalCaseCost: CostValue = estimatedCreditCost.state === 'known' && estimatedHumanCost.state === 'known'
    ? { state: 'known', value: addMoney([estimatedCreditCost.value, estimatedHumanCost.value], 'USD') }
    : {
        state: 'unknown',
        reason: estimatedCreditCost.state !== 'known'
          ? estimatedCreditCost.reason
          : estimatedHumanCost.state !== 'known'
            ? estimatedHumanCost.reason
            : 'Rate configuration incomplete.',
      }

  return {
    path,
    stoppedEarly,
    steps,
    totalCredits,
    totalAgentCredits,
    totalMcpActionCredits,
    totalOrchestrationCredits,
    totalTokens,
    totalMcpTokens,
    totalMcpToolCalls,
    humanMinutes,
    exactCredits,
    exactHumanMinutes,
    estimatedCreditCost,
    estimatedHumanCost,
    estimatedTotalCaseCost,
  }
}

/**
 * Rolls all four simulated paths up by monthly volume and outcome mix into a modeled Outcomes & ROI projection.
 * Keeps missing rates explicitly `unknown` (never zero) and clearly separates modeled estimates from measured billing.
 * `asOf` is the ISO date on which the lifecycle of a selected model is judged (default: today).
 */
export function projectBlueprintCreditOutcomes(
  blueprint: Blueprint,
  rawAssumptions: CreditSimulationAssumptions = DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
  asOf?: string,
): BlueprintCreditOutcomeProjection {
  const assumptions = creditSimulationAssumptionsSchema.parse(rawAssumptions)
  const paths: Record<SimulationPath, PathCreditSimulation> = {
    normal: simulateBlueprintCredits(blueprint, 'normal', assumptions, asOf),
    missing: simulateBlueprintCredits(blueprint, 'missing', assumptions, asOf),
    rejected: simulateBlueprintCredits(blueprint, 'rejected', assumptions, asOf),
    repeat: simulateBlueprintCredits(blueprint, 'repeat', assumptions, asOf),
  }
  const weights: [SimulationPath, number][] = [
    ['normal', assumptions.outcomeMix.normal],
    ['missing', assumptions.outcomeMix.missing],
    ['rejected', assumptions.outcomeMix.rejected],
    ['repeat', assumptions.outcomeMix.repeat],
  ]

  // Weight the paths before rounding, and round only the figures that are shown, so that the volume of a month never multiplies a rounding.
  const rawExpectedCreditsPerCase = weights.reduce((sum, [id, w]) => sum + paths[id].exactCredits * w, 0)
  const rawExpectedTokensPerCase = weights.reduce((sum, [id, w]) => sum + paths[id].totalTokens * w, 0)
  const rawExpectedMcpCallsPerCase = weights.reduce((sum, [id, w]) => sum + paths[id].totalMcpToolCalls * w, 0)
  const rawExpectedHumanMinutesPerCase = weights.reduce((sum, [id, w]) => sum + paths[id].exactHumanMinutes * w, 0)

  const expectedCreditsPerCase = roundCredits(rawExpectedCreditsPerCase)
  const expectedTokensPerCase = Math.round(rawExpectedTokensPerCase)
  const expectedMcpToolCallsPerCase = roundCredits(rawExpectedMcpCallsPerCase)
  const expectedHumanMinutesPerCase = roundCredits(rawExpectedHumanMinutesPerCase)

  const monthlyCredits = roundCredits(rawExpectedCreditsPerCase * assumptions.monthlyCases)
  const monthlyTokens = Math.round(rawExpectedTokensPerCase * assumptions.monthlyCases)
  const monthlyMcpToolCalls = Math.round(rawExpectedMcpCallsPerCase * assumptions.monthlyCases)
  const monthlyHumanHoursFreed = ((assumptions.baselineManualMinutesPerCase - rawExpectedHumanMinutesPerCase) * assumptions.monthlyCases) / 60

  const monthlyCreditCost: CostValue = assumptions.creditPriceUsd === null
    ? { state: 'unknown', reason: 'Copilot Credit unit price is not configured.' }
    : { state: 'known', value: multiplyMoney(money(assumptions.creditPriceUsd, 'USD'), [rawExpectedCreditsPerCase, assumptions.monthlyCases]) }

  const monthlyBaselineHumanCost: CostValue = assumptions.humanHourlyRateUsd === null
    ? { state: 'unknown', reason: 'Human hourly rate is not configured.' }
    : {
        state: 'known',
        value: multiplyMoney(
          money(assumptions.humanHourlyRateUsd, 'USD'),
          [assumptions.baselineManualMinutesPerCase, assumptions.monthlyCases],
          [60],
        ),
      }

  const monthlyResidualHumanCost: CostValue = assumptions.humanHourlyRateUsd === null
    ? { state: 'unknown', reason: 'Human hourly rate is not configured.' }
    : {
        state: 'known',
        value: multiplyMoney(
          money(assumptions.humanHourlyRateUsd, 'USD'),
          [rawExpectedHumanMinutesPerCase, assumptions.monthlyCases],
          [60],
        ),
      }

  const monthlyCombinedWorkflowCost: CostValue = monthlyCreditCost.state === 'known' && monthlyResidualHumanCost.state === 'known'
    ? { state: 'known', value: addMoney([monthlyCreditCost.value, monthlyResidualHumanCost.value], 'USD') }
    : {
        state: 'unknown',
        reason: monthlyCreditCost.state !== 'known'
          ? monthlyCreditCost.reason
          : monthlyResidualHumanCost.state !== 'known'
            ? monthlyResidualHumanCost.reason
            : 'Rate configuration incomplete.',
      }

  let monthlyNetSavings: SignedCostProjection
  let modeledRoiPercent: number | null = null
  if (monthlyBaselineHumanCost.state === 'known' && monthlyCombinedWorkflowCost.state === 'known' && monthlyCreditCost.state === 'known') {
    const savings = subtractMoney(monthlyBaselineHumanCost.value, monthlyCombinedWorkflowCost.value)
    monthlyNetSavings = { state: 'known', value: savings }
    if (monthlyCreditCost.value.micros > 0) {
      modeledRoiPercent = Math.round((savings.micros / monthlyCreditCost.value.micros) * 1000) / 10
    }
  } else {
    monthlyNetSavings = {
      state: 'unknown',
      reason: 'Both Copilot Credit unit price and human hourly rate are required to project net savings and ROI.',
    }
  }

  return {
    blueprintId: blueprint.id,
    blueprintVersion: blueprint.version,
    provenance: 'modeled-projection',
    assumptions,
    paths,
    expectedCreditsPerCase,
    expectedTokensPerCase,
    expectedMcpToolCallsPerCase,
    expectedHumanMinutesPerCase,
    monthlyHumanHoursFreed,
    monthlyCredits,
    monthlyTokens,
    monthlyMcpToolCalls,
    monthlyCreditCost,
    monthlyBaselineHumanCost,
    monthlyResidualHumanCost,
    monthlyCombinedWorkflowCost,
    monthlyNetSavings,
    modeledRoiPercent,
    disclaimers: [
      'Modeled projection from stated assumptions only — not an official Microsoft billing quote or measured Copilot Studio usage.',
      'Dynamics 365 ERP MCP Server tool schemas and response payloads are modeled as explicit token overhead; actual token counts vary with ERP entity size and prompts.',
      'Compare modeled credits against measured aggregate usage from Copilot Studio MCP (`get_consumption`) after deployment.',
    ],
  }
}

export function formatMoneyUsd(value: CostValue | SignedCostProjection): string {
  if (value.state !== 'known') return 'Unknown'
  const dollars = value.value.micros / 1_000_000
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: value.value.currency, maximumFractionDigits: 2 }).format(dollars)
}
