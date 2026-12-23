import type { AgentComplexity, AgentModelSelection, Blueprint, ProcessNode } from './contracts'

export interface AgentModel {
  id: string
  label: string
  family: 'general' | 'reasoning' | 'unclassified'
  provider: 'OpenAI' | 'Anthropic' | 'Mistral'
  experimental: boolean
  description: string
  source: 'picker' | 'learn'
  listed: boolean
  retiresOn?: string
  replacementId?: string
}

export interface AgentModelCatalog {
  version: string
  observedOn: string
  scope: string
  guidanceUrl: string
  models: readonly AgentModel[]
}

const learnSilence = 'Microsoft Learn publishes no family or description for this model.'

// Groups: current, retiring, retired or unlisted, then experimental. Microsoft Learn table order within each group.
export const agentModelCatalog: AgentModelCatalog = {
  version: 'copilot-studio-models-2026-11-04',
  observedOn: '2026-11-04',
  scope: 'The list comes from Microsoft Learn, checked on 2026-11-04. Older entries were observed in the Copilot Studio picker on 2026-09-13 and keep the family and description seen there. Treat the list as unverified for any tenant: availability, region and policy must be checked in the target environment.',
  guidanceUrl: 'https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/authoring-agent-model-availability',
  models: [
    { id: 'gpt-6-astra', label: 'GPT-6 Astra', family: 'unclassified', provider: 'OpenAI', experimental: false, description: learnSilence, source: 'learn', listed: true },
    { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol', family: 'unclassified', provider: 'OpenAI', experimental: false, description: 'Microsoft Learn names it the replacement for GPT-5.6 Sol and publishes no family or description for it.', source: 'learn', listed: true },
    { id: 'gpt-6-luna', label: 'GPT-6 Luna', family: 'general', provider: 'OpenAI', experimental: false, description: 'Microsoft Learn names it the replacement for GPT-5 Chat, GPT-5.5 Chat and GPT-5.6 Luna, so it is treated as a general-purpose model. Learn publishes no description for it.', source: 'learn', listed: true },
    { id: 'claude-sonnet-4.6', label: 'Claude Sonnet 4.6', family: 'general', provider: 'Anthropic', experimental: false, description: 'Assist with general tasks and content creation', source: 'picker', listed: true },
    { id: 'claude-sonnet-5', label: 'Claude Sonnet 5', family: 'general', provider: 'Anthropic', experimental: false, description: 'Assist with general tasks and content creation', source: 'picker', listed: true },
    { id: 'claude-fable-5', label: 'Claude Fable 5', family: 'reasoning', provider: 'Anthropic', experimental: false, description: 'Perform deep reasoning and structured problem solving', source: 'picker', listed: true },
    { id: 'claude-fable-5.1', label: 'Claude Fable 5.1', family: 'unclassified', provider: 'Anthropic', experimental: false, description: learnSilence, source: 'learn', listed: true },
    { id: 'claude-opus-4.8', label: 'Claude Opus 4.8', family: 'reasoning', provider: 'Anthropic', experimental: false, description: 'Perform deep reasoning and structured problem solving', source: 'picker', listed: true },
    { id: 'claude-opus-5', label: 'Claude Opus 5', family: 'reasoning', provider: 'Anthropic', experimental: false, description: 'Perform deep reasoning and structured problem solving', source: 'picker', listed: true },
    { id: 'gpt-5-chat', label: 'GPT-5 Chat', family: 'general', provider: 'OpenAI', experimental: false, description: 'Great for most tasks', source: 'picker', listed: true, retiresOn: '2026-11-12', replacementId: 'gpt-6-luna' },
    { id: 'gpt-5.6-sol', label: 'GPT-5.6 Sol', family: 'unclassified', provider: 'OpenAI', experimental: false, description: learnSilence, source: 'learn', listed: true, retiresOn: '2026-11-12', replacementId: 'gpt-6.1-sol' },
    { id: 'gpt-5.6-luna', label: 'GPT-5.6 Luna', family: 'unclassified', provider: 'OpenAI', experimental: false, description: learnSilence, source: 'learn', listed: true, retiresOn: '2026-11-12', replacementId: 'gpt-6-luna' },
    { id: 'gpt-5.5-chat', label: 'GPT-5.5 Chat', family: 'general', provider: 'OpenAI', experimental: false, description: 'Great for most tasks', source: 'picker', listed: false, retiresOn: '2026-10-31', replacementId: 'gpt-6-luna' },
    { id: 'gpt-5.6-reasoning', label: 'GPT-5.6 Reasoning', family: 'reasoning', provider: 'OpenAI', experimental: false, description: 'Maximum depth and accuracy for the most demanding tasks', source: 'picker', listed: false },
    { id: 'mistral-medium-3.5', label: 'Mistral Medium 3.5', family: 'unclassified', provider: 'Mistral', experimental: true, description: `Listed as experimental. ${learnSilence}`, source: 'learn', listed: true },
  ],
}

// Drafts created under these catalogs stay verifiable through readback only. Add the previous version when the catalog version changes.
export const supersededCatalogVersions: readonly string[] = ['copilot-workflows-picker-2026-09-13']

export type AssessedComplexity = Exclude<AgentComplexity, 'auto'>
export type AgentModelStatus = 'available' | 'retiring' | 'retired'

function utcToday(): string {
  return new Date().toISOString().slice(0, 10)
}

function isoDay(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)) throw new RangeError('The as-of date must be an ISO date, such as 2026-11-04.')
  return value.slice(0, 10)
}

// A model is treated as retired on its retirement date, not the day after.
export function agentModelStatus(model: AgentModel, asOf: string = utcToday()): AgentModelStatus {
  const day = isoDay(asOf)
  if (!model.retiresOn) return 'available'
  return day >= model.retiresOn ? 'retired' : 'retiring'
}

export function agentModelLifecycleLabel(model: AgentModel, asOf?: string): string | undefined {
  const status = agentModelStatus(model, asOf)
  return status === 'available' ? undefined : `${status === 'retired' ? 'Retired' : 'Retiring'} ${model.retiresOn}`
}

export function sameAgentModelSelection(left?: AgentModelSelection, right?: AgentModelSelection): boolean {
  const first = left ?? { mode: 'recommended', complexity: 'auto' }
  const second = right ?? { mode: 'recommended', complexity: 'auto' }
  return first.mode === second.mode && first.complexity === second.complexity
    && (first.mode === 'selected' ? first.modelId : undefined) === (second.mode === 'selected' ? second.modelId : undefined)
}

export function agentModelById(id: string): AgentModel | undefined {
  return agentModelCatalog.models.find(model => model.id === id)
}

const defaultModelIds = { low: 'gpt-6-luna', medium: 'claude-sonnet-5', high: 'claude-opus-5' } as const

const retirementExceptions: Record<string, string> = {
  'gpt-5-chat': 'FedRAMP customers and non-US customers whose environments restrict cross-geo data movement keep GPT-5 Chat until further notice.',
}

function selectedModelWarnings(model: AgentModel, status: AgentModelStatus): string[] {
  const replacement = model.replacementId ? agentModelById(model.replacementId) : undefined
  const successor = replacement ? ` Microsoft Learn names ${replacement.label} as the replacement.` : ''
  const exception = retirementExceptions[model.id]
  const documentedException = exception ? ` Microsoft Learn documents an exception: ${exception}` : ''
  if (status === 'retired') {
    const unconfirmed = exception ? `${documentedException} This catalog cannot confirm it for the target.` : ''
    return [`${model.label} reached its retirement date, ${model.retiresOn}. Native authoring is blocked; no substitute is selected.${successor} Choose a current model explicitly.${unconfirmed}`]
  }
  const warnings: string[] = []
  if (status === 'retiring') warnings.push(`${model.label} retires on ${model.retiresOn}.${successor} Choose a replacement before then; no substitute is selected.${documentedException}`)
  if (!model.listed) warnings.push(`${model.label} is not listed in the current Microsoft Learn availability table. Confirm that the target offers it before authoring.`)
  if (model.family === 'unclassified') warnings.push(`Microsoft Learn publishes no use category for ${model.label}. Evaluate it on representative cases before relying on it.`)
  return warnings
}

function informsAction(blueprint: Blueprint, node: ProcessNode): boolean {
  // The graph is indexed once, so that a walk across a long tail does not search every node and every edge at each step: a
  // recommendation is asked for each agent step on each simulated path, and the first node with an id is the one that counts.
  const steps = new Map<string, ProcessNode>()
  for (const step of blueprint.nodes) if (!steps.has(step.id)) steps.set(step.id, step)
  const outgoing = new Map<string, string[]>()
  for (const edge of blueprint.edges) {
    const targets = outgoing.get(edge.from)
    if (targets) targets.push(edge.to)
    else outgoing.set(edge.from, [edge.to])
  }
  const pending = [...(outgoing.get(node.id) ?? [])]
  const visited = new Set<string>([node.id])
  while (pending.length) {
    const nextId = pending.pop()!
    if (visited.has(nextId)) continue
    visited.add(nextId)
    const next = steps.get(nextId)
    if (!next || next.kind === 'agent' || next.kind === 'end') continue
    if (next.kind === 'action') return true
    pending.push(...(outgoing.get(nextId) ?? []))
  }
  return false
}

export function recommendAgentModel(
  blueprint: Blueprint,
  node: ProcessNode,
  selection: AgentModelSelection = node.agentModel ?? { mode: 'recommended', complexity: 'auto' },
  asOf: string = utcToday(),
  liveOverride?: { readonly offeredInEnvironment: boolean },
) {
  if (node.kind !== 'agent') throw new Error('Model recommendations apply only to agent steps.')
  const today = isoDay(asOf)
  const task = `${node.label}\n${node.description}\n${node.instructions ?? ''}`
  const signals: { code: string; reason: string; weight: number }[] = []
  const add = (code: string, reason: string, weight: number) => signals.push({ code, reason, weight })
  if (/\b(compar\w*|reconcil\w*|optimi[sz]\w*|trade[- ]?offs?|multistep|multi[- ]step|root[- ]cause)\b/i.test(task)) add('reasoning', 'Comparison, reconciliation, or multistep reasoning is described.', 2)
  if (/\b(ambig\w*|conflict\w*|exceptions?|missing|uncertain\w*)\b/i.test(task)) add('ambiguity', 'The task includes missing, conflicting, or exceptional information.', 1)
  if (/\b(tools?|MCP|connectors?|metadata|entities|read[- ]?back)\b/i.test(task)) add('tools', 'Tool coordination or independent read-back is described.', 1)
  if (/\b(JSON|schema|structured output)\b/i.test(task)) add('structured-output', 'The task calls for a structured output contract.', 1)
  if (new Set(node.evidenceIds).size >= 3) add('sources', 'Three or more linked sources require synthesis.', 1)
  if (task.length >= 2500) add('task-size', 'The task description and instructions exceed 2,500 characters.', 1)
  if (blueprint.edges.filter(edge => edge.from === node.id).length > 1) add('branches', 'The agent feeds more than one outcome branch.', 1)
  const consequential = informsAction(blueprint, node)
  if (consequential) add('action-context', 'The output informs a downstream action before another agent step.', 4)
  if (task.trim().length < 80) add('limited-context', 'Limited task detail calls for a conservative starting recommendation.', 2)
  if (!signals.length) add('routine', 'A bounded task is described without detected multistep or action dependencies.', 0)
  const score = signals.reduce((total, signal) => total + signal.weight, 0)
  const assessedComplexity: AssessedComplexity = score >= 4 ? 'high' : score >= 2 ? 'medium' : 'low'
  const complexity = selection.complexity === 'auto' ? assessedComplexity : selection.complexity
  const recommendedModel = agentModelById(defaultModelIds[complexity])!
  const selectedModel = selection.mode === 'selected' ? agentModelById(selection.modelId) : undefined
  const status = selectedModel && agentModelStatus(selectedModel, today)
  const effectiveModel = selection.mode === 'selected'
    ? (selectedModel && (status !== 'retired' || liveOverride?.offeredInEnvironment) ? selectedModel : null)
    : recommendedModel
  const warnings: string[] = []
  if (selection.mode === 'selected' && !selectedModel) warnings.push('The saved model is not in this catalog. Native authoring is blocked; no substitute is selected.')
  if (selectedModel && status) {
    if (status === 'retired' && liveOverride?.offeredInEnvironment) {
      warnings.push(`${selectedModel.label} passed its static catalog retirement date (${selectedModel.retiresOn}) but is currently offered by the connected environment.`)
    } else {
      warnings.push(...selectedModelWarnings(selectedModel, status))
    }
  }
  if (effectiveModel?.experimental) warnings.push('Experimental model selected. Confirm target policy and non-production suitability before authoring.')
  if (assessedComplexity === 'high' && (complexity !== 'high' || effectiveModel?.family === 'general')) warnings.push('High-complexity signals remain. Evaluate the selected configuration on exception and failure cases.')
  return {
    basis: 'complexity-heuristic' as const, rulesVersion: 1, catalogVersion: agentModelCatalog.version,
    selection: structuredClone(selection), assessedComplexity, complexity,
    complexitySource: selection.complexity === 'auto' ? 'inferred' as const : 'user' as const,
    signals, recommendedModel, effectiveModel, warnings,
    rationale: complexity === 'high'
      ? 'Deep reasoning is the starting fit for multistep interpretation or consequential output.'
      : complexity === 'medium'
        ? 'A general task and content model is the starting fit for bounded synthesis and structured review.'
        : 'A general-purpose model is the starting fit for routine, well-specified work.',
    benchmarkStatus: 'not-evaluated' as const,
    targetAvailability: 'requires-verification' as const,
    nativeBinding: 'unverified' as const,
    limits: 'Heuristic starting choice, not a measured best model. Cost, latency, target availability, provider policy, and exact model-version pinning are unverified. Model choice does not replace deterministic checks or approval.',
  }
}

export function agentModelSummary(blueprint: Blueprint, node: ProcessNode): string | undefined {
  if (node.kind !== 'agent') return undefined
  const result = recommendAgentModel(blueprint, node)
  const label = result.effectiveModel?.label ?? (result.selection.mode === 'selected' ? result.selection.modelId : 'Unavailable')
  return `${result.selection.mode === 'selected' ? 'Selected' : 'Recommended'}: ${label}`
}