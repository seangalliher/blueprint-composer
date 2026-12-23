import { agentModelSelectionSchema, combineRequirementDocuments, parseRequirementDocument } from '../domain/blueprint'
import { sameAgentModelSelection } from '../domain/agent-models'
import type { Blueprint, GenerationRequest, PlanEvaluation, ProcessNodeEdits, RecoveryScenario } from '../domain/contracts'

export function safeHttpUrl(value?: string): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined
  } catch {
    return undefined
  }
}

export function evidenceCoverage(blueprint: Blueprint) {
  const sources = new Set(blueprint.sources.filter(source => source.text.trim()).map(source => source.id))
  return {
    covered: blueprint.nodes.filter(node => node.evidenceIds.some(id => sources.has(id))).length,
    total: blueprint.nodes.length,
  }
}

export function updateProcessNode(blueprint: Blueprint, nodeId: string, changes: ProcessNodeEdits): Blueprint {
  const current = blueprint.nodes.find(node => node.id === nodeId)
  if (!current) return blueprint
  if (current.kind !== 'agent' && changes.agentModel) throw new Error('Only agent steps can select a model.')
  const agentModel = changes.agentModel === undefined ? current.agentModel : agentModelSelectionSchema.parse(changes.agentModel)
  const modelUnchanged = sameAgentModelSelection(current.agentModel, agentModel)
  const next = { label: changes.label.trim(), description: changes.description.trim(), lane: changes.lane.trim(), ...(agentModel ? { agentModel } : {}) }
  if (current.label === next.label && current.description === next.description && current.lane === next.lane && modelUnchanged) return blueprint
  return {
    ...blueprint,
    reviewStatus: 'draft',
    nodes: blueprint.nodes.map(node => node.id === nodeId ? { ...node, ...next } : node),
  }
}

export function updateBlueprintPersistence(state: { dirtyIds: Set<string>; savedIds: Set<string> }, id: string, status: 'saved' | 'dirty') {
  const dirtyIds = new Set(state.dirtyIds)
  const savedIds = new Set(state.savedIds)
  if (status === 'saved') {
    dirtyIds.delete(id)
    savedIds.add(id)
  } else dirtyIds.add(id)
  return { dirtyIds, savedIds }
}

export function extractLocalBlueprint(request: GenerationRequest): Blueprint {
  const text = combineRequirementDocuments(request.documents)
  const parsed = parseRequirementDocument(request.name, text)
  const sourceIds = new Set(parsed.sources.map(source => source.id))
  return {
    ...parsed,
    id: `local-${crypto.randomUUID()}`,
    domain: request.domain.trim(),
    sources: [...parsed.sources, ...request.documents.filter(source => !sourceIds.has(source.id))],
  }
}

export class ApiResponseError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiResponseError'
    this.status = status
    this.code = code
  }
}

export async function requestJson<Result>(path: string, init: RequestInit = {}): Promise<Result> {
  const timeout = AbortSignal.timeout(20_000)
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout
  const response = await fetch(path, {
    ...init,
    signal,
    headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
  })
  let result: unknown
  try {
    result = await response.json()
  } catch {
    throw new Error(`The API returned no readable JSON (HTTP ${response.status}). Check the local API connection and retry.`)
  }
  if (!response.ok) {
    const body = result as { error?: unknown; message?: unknown; code?: unknown } | null
    const detail = typeof body?.error === 'string' ? body.error : typeof body?.message === 'string' ? body.message : `HTTP ${response.status}`
    if (typeof body?.error === 'string' || typeof body?.message === 'string') throw new ApiResponseError(detail, response.status, typeof body.code === 'string' ? body.code : undefined)
    throw new Error(detail)
  }
  return result as Result
}

export function errorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'The server did not respond within 20 seconds. You can retry.'
  return error instanceof Error ? error.message : 'The request could not be completed.'
}

export function downloadBytes(filename: string, content: Uint8Array, type: string) {
  const bytes = new Uint8Array(content.byteLength)
  bytes.set(content)
  const blob = new Blob([bytes.buffer], { type })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadText(filename: string, content: string, type = 'application/json') {
  const blob = new Blob([content], { type: `${type};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

export function filenameStem(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 96) || 'blueprint'
}

export function money(value: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value)
  } catch {
    return `${value.toLocaleString('en-US')} ${currency}`
  }
}

export function dateTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Time unavailable' : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date)
}

export function actionManifest(scenario: RecoveryScenario, plan: PlanEvaluation, budget: number) {
  const candidate = scenario.candidates.find(item => item.id === plan.planId)
  if (!candidate || !plan.eligible || !plan.withinBudget || candidate.mode === 'wait') {
    throw new Error('Only an eligible, within-budget recovery alternative can have a proposed action pack.')
  }
  return {
    schemaVersion: '1.0',
    status: 'PROPOSED',
    executionStatus: 'NOT_EXECUTED',
    businessApproval: 'NOT_GRANTED',
    preparedAt: new Date().toISOString(),
    dataMode: scenario.dataMode,
    scenarioId: scenario.id,
    incident: scenario.incident,
    budget: { incrementalCostLimit: budget, currency: scenario.incident.currency, cashIsSeparate: true },
    proposedAlternative: candidate,
    forecast: plan,
    actualOutcome: { status: 'NOT_MEASURED', erpWrites: 0 },
    remainingRisk: {
      lateQuantity: plan.lateQuantity,
      remainingOrderValue: plan.orderValueRemaining,
      reasons: plan.reasons,
    },
    prerequisites: [
      'Verify current stock, quality clearance, reservations, and customer demand in the system of record.',
      'Obtain explicit business approval and any required quality and cash authorization.',
      'Execute separately through an authorized operational workflow; this manifest executes nothing.',
    ],
    assumptions: scenario.assumptions,
  }
}