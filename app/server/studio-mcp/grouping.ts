import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { studioWorkflowIdentity, type ManagedProcess } from '../../src/domain/process-catalog.js'
import type { Blueprint } from '../../src/domain/contracts.js'
import type { StudioDraftPlan } from '../../src/domain/studio-draft.js'
import { ApiError, DetailedApiError } from '../errors.js'
import { standaloneReferences } from './standalone-references.js'
import { previewGrouping } from './process-preview.js'

export const agentSelection = z.strictObject({
  agentId: z.guid().toLowerCase(), sourceNodeId: z.string().min(1).max(160),
})
export type AgentReference = { agentId: string; schemaName: string; fingerprint: string }

export const groupRequest = z.strictObject({
  processId: z.string().min(1).max(160),
  companyId: z.union([z.uuid(), z.literal('shared')]),
  processVersion: z.int().positive(),
  blueprintVersion: z.int().positive(),
  environment: z.guid().toLowerCase(),
  workflowIds: z.array(z.guid().toLowerCase()).min(1).max(10),
  displayName: z.string().trim().min(1).max(30),
  agentId: z.guid().toLowerCase().optional(),
  includeAssetStates: z.literal(true).optional(),
  inspectPerformance: z.literal(true).optional(),
  agents: z.array(agentSelection).min(1).max(4).optional(),
  prepareDraft: z.literal(true).optional(),
  reconcile: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).refine(input => !input.prepareDraft || !input.agentId)
  .refine(input => !!input.agentId || (!input.includeAssetStates && !input.inspectPerformance && !input.reconcile))

const savedDefinition = z.object({
  revision: z.string().min(1).max(500).regex(/\S/),
  displayName: z.string().min(1).max(500),
  definition: z.looseObject({
    schemaVersion: z.string().min(1),
    name: z.string().min(1),
    goal: z.string().min(1),
    steps: z.array(z.looseObject({id:z.string().min(1)})).max(500),
    assets: z.array(z.looseObject({kind:z.string().min(1)})).max(500),
  }),
})

// Studio expands omitted empty collections and labels workflow references on read.
// Only remove the observed defaults. Keep all other fields for exact comparison,
// including non-empty knowledge sources and unrecognized asset properties.
export function normalizeProcessReadback<T extends { definition: unknown }>(
  saved: T,
  links: readonly { id: string; name: string }[],
): T {
  const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
  if (!record(saved.definition)) return saved
  const definition = { ...saved.definition }
  if (Array.isArray(definition.workIqSources) && definition.workIqSources.length === 0) delete definition.workIqSources
  if (Array.isArray(definition.steps)) definition.steps = definition.steps.map((step: unknown) => {
    if (!record(step) || step.mode !== 'manual' || !Array.isArray(step.assets) || step.assets.length) return step
    const copy = { ...step }
    delete copy.assets
    return copy
  })
  if (Array.isArray(definition.assets)) definition.assets = definition.assets.map((asset: unknown) => {
    if (!record(asset) || asset.kind !== 'Workflow' || typeof asset.displayName !== 'string' ||
      !links.some(link => link.id === asset.id && link.name === asset.displayName)) return asset
    const copy = { ...asset }
    delete copy.displayName
    return copy
  })
  return { ...saved, definition }
}

// Diagnostics only. Never use a subset comparison to authorize or recover a write.
// Walk local fields only. Neither new property names nor service values leave the server.
function containsPreview(expected: unknown, actual: unknown): boolean {
  if (Array.isArray(expected)) {
    return Array.isArray(actual) && actual.length === expected.length &&
      expected.every((item, index) => containsPreview(item, actual[index]))
  }
  if (!expected || typeof expected !== 'object') return expected === actual
  if (!actual || typeof actual !== 'object' || Array.isArray(actual)) return false
  return Object.entries(expected).every(([key, value]) =>
    Object.hasOwn(actual, key) && containsPreview(value, (actual as Record<string, unknown>)[key]))
}

export function compareSavedProcess(draft: ReturnType<typeof previewGrouping>['draft'], input: unknown) {
  const saved = savedDefinition.safeParse(input)
  if (!saved.success) return groupingRefused()
  const expected = draft.definition
  const actual = saved.data.definition
  const standalone = standaloneReferences(actual, expected.steps)
  const changedSteps = expected.steps.flatMap((step, index) =>
    isDeepStrictEqual(step, actual.steps[index]) ? [] : [index + 1])
  return {
    ...(!isDeepStrictEqual(actual, expected) ? { details: {
      additionsOnly: containsPreview(expected, actual),
      referencesPreserved: containsPreview(expected.assets, actual.assets),
      changedFields: changedSteps.map(position => {
        const step = expected.steps[position - 1]
        const remote = actual.steps[position - 1]
        const fields = ['id', 'label', 'mode', 'assets'].filter(key =>
          Object.hasOwn(step, key) && !containsPreview({ [key]: Reflect.get(step, key) }, remote))
        return { position, fields }
      }),
    } } : {}),
    ...(standalone ? { standalone } : {}),
    displayName: saved.data.displayName === draft.displayName,
    name: actual.name === expected.name,
    goal: actual.goal === expected.goal,
    references: isDeepStrictEqual(actual.assets, expected.assets),
    structure: actual.schemaVersion === expected.schemaVersion &&
      isDeepStrictEqual(Object.keys(actual).sort(), Object.keys(expected).sort()),
    changedSteps, extraSteps: Math.max(0, actual.steps.length - expected.steps.length),
    checkedAt: new Date().toISOString(),
  }
}

export function groupingRefused(): never {
  throw new DetailedApiError(
    'STUDIO_CALL_REFUSED',
    'Check the sandbox, process guidance and verified workflow revisions before previewing this group.',
  )
}

export function linkedWorkflows(
  process: ManagedProcess,
  blueprint: Blueprint,
  request: z.infer<typeof groupRequest>,
) {
  if (
    process.id !== request.processId ||
    process.version !== request.processVersion ||
    process.blueprintId !== blueprint.id ||
    blueprint.version !== request.blueprintVersion
  )
    throw new ApiError('VERSION_CONFLICT')
  if (new Set(request.workflowIds).size !== request.workflowIds.length) groupingRefused()
  return request.workflowIds.map((id) => {
    const link = process.workflows.find((w) => {
      const identity = studioWorkflowIdentity(w.url)
      return identity?.environmentId === request.environment && identity.workflowId === id
    })
    if (
      link?.verification !== 'service-verified' ||
      !link.ownedFieldsHash ||
      !link.serviceRevision ||
      link.blueprintVersion !== blueprint.version
    )
      groupingRefused()
    return { id, revision: link.serviceRevision, name: link.name }
  })
}

// A workflow covers only its compiled actions. A link by itself proves no step coverage.
// The ID in the projected definition is a portable sequence key, never a source node identifier.
export function workflowGroupingPlan(
  process: ManagedProcess,
  blueprint: Blueprint,
  request: z.infer<typeof groupRequest>,
  plans: readonly StudioDraftPlan[],
  verifiedAgents: AgentReference[] = [],
) {
  const links = linkedWorkflows(process, blueprint, request)
  if (plans.length !== links.length) groupingRefused()
  const remaining = new Map(blueprint.nodes.map((node) => [node.id, node]))
  const ordered: Blueprint['nodes'][number][] = []
  while (remaining.size) {
    const ready = [...remaining.values()].filter(
      (node) => !blueprint.edges.some((edge) => edge.to === node.id && remaining.has(edge.from)),
    )
    if (!ready.length) groupingRefused()
    for (const node of ready) {
      remaining.delete(node.id)
      if (node.kind !== 'trigger' && node.kind !== 'end') ordered.push(node)
    }
  }
  const keys = new Map(ordered.map((n, index) => [n.id, 'step-' + (index + 1)]))
  const workflowAssets = links.map(({ id, revision }, index) => {
    const plan = plans[index]
    if (
      plan.processId !== process.id ||
      plan.blueprintId !== blueprint.id ||
      plan.blueprintVersion !== blueprint.version
    )
      groupingRefused()
    const sources = [
      ...plan.agents.map((a) => a.sourceNodeId),
      ...(plan.decisions ?? []).filter((d) => d.rule !== undefined).map((d) => d.sourceNodeId),
    ]
    return {
      environment: request.environment,
      revision,
      status: 'verified',
      reference: { kind: 'Workflow', id },
      steps: sources.map((source) => keys.get(source) ?? groupingRefused()),
    }
  })
  const agentAssets = (request.agents ?? []).map(({agentId,sourceNodeId}, index) => {
    const verified = verifiedAgents[index]
    if (agentId !== verified?.agentId || !plans.some(plan => plan.agents.some(a => a.sourceNodeId === sourceNodeId)) ||
        ordered.find(n => n.id === sourceNodeId)?.kind !== 'agent') return groupingRefused()
    return { environment: request.environment, status: 'verified', revision: verified.fingerprint,
      reference: {kind:'Agent', schemaName:verified.schemaName}, steps:[keys.get(sourceNodeId) ?? groupingRefused()] }
  })
  const assets = [...workflowAssets,...agentAssets]
  const steps = ordered.map((n) => {
    const id = keys.get(n.id)!
    const mapped = assets.some((a) => a.steps.includes(id))
    return { id, label: n.label, mode: !mapped ? 'manual' : n.kind === 'agent' ? 'assisted' : 'automated' }
  })
  try {
    const { scope, draft } = previewGrouping({
      environment: request.environment,
      environmentType: 'Sandbox',
      companyId: request.companyId,
      processId: process.id,
      processRevision: process.version,
      blueprintId: blueprint.id,
      blueprintRevision: blueprint.version,
      name: process.name,
      displayName: request.displayName,
      goal: process.outcome.description,
      steps,
      assets,
    })
    const agents = request.agents?.map((a, i) => ({ ...a, fingerprint:verifiedAgents[i].fingerprint }))
    return { scope, preview: { draft, links, sourceIds: ordered.map((n) => n.id), ...(agents ? {agents} : {}) } }
  } catch {
    return groupingRefused()
  }
}

// Only the server and Studio need the schema names. Keep public bindings separate.
export function visibleGrouping(preview: ReturnType<typeof workflowGroupingPlan>['preview']) {
  if (!preview.agents) return preview
  const {definition} = preview.draft
  return {...preview, draft:{...preview.draft, definition:{...definition,
    assets:definition.assets.filter(a => a.kind === 'Workflow'),
    steps:definition.steps.map(s => 'assets' in s ? {...s,assets:s.assets.filter(a => a.kind === 'Workflow')} : s),
  }}}
}

export function projectWorkflowGroup(...args: Parameters<typeof workflowGroupingPlan>) {
  return workflowGroupingPlan(...args).preview
}
