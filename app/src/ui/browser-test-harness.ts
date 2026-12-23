import { createHash } from 'node:crypto'
import { buildStudioDraftHistory, canonicalArtifactJson, createGenerationManifest, type GenerationArtifact, type TargetScope } from '../domain/capabilities'
import type { Blueprint, BootstrapData } from '../domain/contracts'
import { managedProcessSchema, type ManagedProcess } from '../domain/process-catalog'
import { seedScenario } from '../domain/recovery'
import { buildStudioDraftPlan, type StudioDraftJob } from '../domain/studio-draft'
import type { ProcessHistory } from '../components/ProcessCatalogView'

export const fixtureScope: TargetScope = {
  origin: 'https://copilotstudio.preview.microsoft.com',
  environmentId: '11111111-1111-4111-8111-111111111111',
  tenantId: null,
}

export const fixtureUrl = `${fixtureScope.origin}/environments/${fixtureScope.environmentId}/flows/22222222-2222-4222-8222-222222222222`
export const fixturePreflightToken = 'c'.repeat(64)

export const emptyHistory = (): ProcessHistory => ({ jobs: [], artifacts: [], entries: [] })

export const bootstrapFixture = (blueprints: Blueprint[]): BootstrapData => ({
  blueprints,
  scenario: seedScenario,
  nativeEvidence: [{
    id: 'workspace-observation',
    title: 'Fixture native read observation',
    kind: 'native-node-test',
    observedAt: new Date().toISOString(),
    details: { scope: 'workspace only', executed: false },
  }],
  capabilities: {
    generatorReady: true,
    mode: 'native-browser',
    message: 'Configuration loaded; target authentication is checked separately.',
  },
})

export function processSaveResponse(
  value: unknown,
  catalog: ManagedProcess[],
  blueprints: Blueprint[],
): { status: number; json: ManagedProcess | { error: string } } {
  const parsed = managedProcessSchema.safeParse(value)
  if (!parsed.success) return { status: 422, json: { error: 'Invalid process record.' } }
  const payload = parsed.data
  const current = catalog.find(record => record.id === payload.id)
  if (payload.version !== (current?.version ?? 1)) return { status: 409, json: { error: 'Process version is stale. Refresh to review the saved record.' } }
  if (current && current.blueprintId !== payload.blueprintId) return { status: 422, json: { error: 'A saved process cannot change its blueprint association.' } }
  const blueprint = blueprints.find(record => record.id === payload.blueprintId)
  if (!blueprint || payload.workflows.some(link => link.blueprintVersion > blueprint.version)) return { status: 422, json: { error: 'The source blueprint or workflow revision is unavailable.' } }
  if (payload.workflows.some(link => link.verification === 'browser-verified'
    && !current?.workflows.some(saved => canonicalArtifactJson(saved) === canonicalArtifactJson(link)))) {
    return { status: 422, json: { error: 'Browser verification cannot be supplied by a user metadata save.' } }
  }
  return { status: current ? 200 : 201, json: { ...payload, version: current ? current.version + 1 : 1 } }
}

export function retainedFixture(
  record: ManagedProcess,
  blueprint: Blueprint,
  status: StudioDraftJob['status'],
  withUrl = true,
): ProcessHistory {
  const plan = buildStudioDraftPlan(record, blueprint)
  const now = new Date().toISOString()
  const job: StudioDraftJob = {
    id: 'studio-fixture-retained',
    processId: record.id,
    processVersion: record.version,
    blueprintId: blueprint.id,
    blueprintVersion: blueprint.version,
    status,
    stage: `Fixture ${status} observation`,
    createdAt: now,
    updatedAt: now,
    sourceNodeIds: plan.agents.map(agent => agent.sourceNodeId),
    unconfiguredNodeIds: plan.unconfiguredNodeIds,
    ...(withUrl ? { workflowUrl: fixtureUrl } : {}),
    ...(status === 'failed' ? { error: 'Fixture authoring interruption' } : {}),
  }
  const artifacts: GenerationArtifact[] = withUrl ? [{
    jobId: job.id,
    snapshot: { process: record, blueprint, plan },
    artifactUrl: fixtureUrl,
    observations: [],
    manifest: createGenerationManifest({
      id: 'manifest-fixture',
      createdAt: now,
      process: record,
      blueprint,
      plan,
      targetScope: fixtureScope,
      compiler: { id: 'fixture-compiler', version: '1', contentHash: 'a'.repeat(64) },
      prompt: { id: 'fixture-prompt', version: '1', contentHash: 'b'.repeat(64) },
    }, text => createHash('sha256').update(text).digest('hex')),
  }] : []
  return { jobs: [job], artifacts, entries: buildStudioDraftHistory([job], artifacts) }
}
