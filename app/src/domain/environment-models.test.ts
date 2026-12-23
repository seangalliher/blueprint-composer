import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  buildGenerationPreflight,
  createGenerationManifest,
  type GenerationPreflightRequest,
  type TargetAccessCheck,
} from './capabilities'
import {
  evaluateEnvironmentModelAvailability,
  findUnmappedCatalogModels,
  findUnmappedEnvironmentSeries,
  RECORDED_SANDBOX_ENVIRONMENT_MODELS,
  resolveCatalogModelToSeries,
  resolveSeriesToCatalogId,
} from './environment-models'
import { getSeedBlueprints } from './seeds'
import { buildStudioDraftPlan } from './studio-draft'
import type { ManagedProcess } from './process-catalog'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const TARGET_SCOPE = {
  origin: 'https://copilotstudio.preview.microsoft.com' as const,
  environmentId: RECORDED_SANDBOX_ENVIRONMENT_MODELS.environmentId,
  tenantId: null,
}
const CHECKED_AT = '2026-11-08T10:00:00Z'

function makeProcessAndBlueprint(modelId?: string) {
  const blueprint = structuredClone(getSeedBlueprints().find(item => item.nodes.some(node => node.kind === 'agent'))!)
  if (modelId) {
    for (const node of blueprint.nodes) {
      if (node.kind === 'agent') {
        node.agentModel = { mode: 'selected', complexity: 'auto', modelId }
      }
    }
  }
  const process: ManagedProcess = {
    id: `proc-${blueprint.id}`,
    version: 1,
    name: blueprint.name,
    businessArea: 'Plan to produce',
    ownerRole: 'Operations Lead',
    blueprintId: blueprint.id,
    outcome: { description: 'Review exceptions', metric: 'Cycle time', direction: 'reduce' },
    workflows: [],
  }
  return { process, blueprint }
}

function makePreflightRequest(processVersion: number, blueprintVersion: number): GenerationPreflightRequest {
  const check = (permission: TargetAccessCheck['permission']): TargetAccessCheck => ({
    state: 'verified',
    permission,
    targetScope: TARGET_SCOPE,
    observedAt: '2026-11-08T09:58:00Z',
    validUntil: '2026-11-08T10:05:00Z',
    source: 'test-fixture',
  })
  return {
    operation: 'create-review-draft',
    processVersion,
    blueprintVersion,
    checkedAt: CHECKED_AT,
    targetScope: TARGET_SCOPE,
    readiness: {
      configuration: 'configured',
      workerReady: true,
      authentication: check('authentication'),
      authorization: check('create-review-draft'),
    },
    hasUnsavedEdits: false,
    stagedSourceIds: [],
    history: { complete: true, jobs: [] },
    costUncertaintyReasons: [],
  }
}

describe('environment model list and catalog-to-series mapping (#46)', () => {
  it('maps every series in the recorded Sandbox list and every static catalog model, failing on any unmapped series', () => {
    expect(findUnmappedEnvironmentSeries(RECORDED_SANDBOX_ENVIRONMENT_MODELS)).toEqual([])
    expect(findUnmappedCatalogModels()).toEqual([])
    expect(resolveCatalogModelToSeries('claude-sonnet-5')).toBe('Sonnet5')
    expect(resolveCatalogModelToSeries('gpt-5-chat')).toBe('GPT5Chat')
    expect(resolveSeriesToCatalogId('Sonnet55')).toBe('claude-sonnet-5.5')

    // Adding an unmapped series must be detected immediately.
    const withUnmapped = {
      ...RECORDED_SANDBOX_ENVIRONMENT_MODELS,
      models: [
        ...RECORDED_SANDBOX_ENVIRONMENT_MODELS.models,
        { series: 'MysteryModel99', displayName: 'Mystery 99', provider: 'Unknown', publicStatus: 'production' as const },
      ],
    }
    expect(findUnmappedEnvironmentSeries(withUnmapped)).toEqual(['MysteryModel99'])
  })

  it('blocks preflight with the exact model name when the environment does not offer the selected model, and warns on retiring-soon', () => {
    // Claude Fable 5 is in the static catalog but NOT offered by the recorded Sandbox environment.
    const unavailable = makeProcessAndBlueprint('claude-fable-5')
    const blocked = buildGenerationPreflight(unavailable.process, unavailable.blueprint, {
      ...makePreflightRequest(unavailable.process.version, unavailable.blueprint.version),
      environmentModels: RECORDED_SANDBOX_ENVIRONMENT_MODELS,
    })
    expect(blocked.canProceed).toBe(false)
    expect(blocked.blockers.some(b => b.code === 'model-unavailable-in-environment' && b.message.includes('Claude Fable 5'))).toBe(true)

    // Environment marking a current catalog model as retiring-soon warns without blocking.
    const retiringEnv = {
      ...RECORDED_SANDBOX_ENVIRONMENT_MODELS,
      models: RECORDED_SANDBOX_ENVIRONMENT_MODELS.models.map(item =>
        item.series === 'Sonnet5' ? { ...item, publicStatus: 'retiring-soon' as const, retiresOn: '2027-06-01' } : item,
      ),
    }
    const retiring = makeProcessAndBlueprint('claude-sonnet-5')
    const warned = buildGenerationPreflight(retiring.process, retiring.blueprint, {
      ...makePreflightRequest(retiring.process.version, retiring.blueprint.version),
      environmentModels: retiringEnv,
    })
    expect(warned.canProceed).toBe(true)
    expect(warned.warnings.some(w => w.includes('Claude Sonnet 5') && w.includes('retiring soon'))).toBe(true)

    // Disabling Anthropic in the environment blocks Claude models cleanly even if provider metadata is omitted ('Unknown').
    const noAnthropic = { ...RECORDED_SANDBOX_ENVIRONMENT_MODELS, anthropicAllowed: false }
    expect(evaluateEnvironmentModelAvailability('claude-sonnet-5', noAnthropic).status).toBe('unavailable')
    const missingProviderNoAnthropic = {
      ...RECORDED_SANDBOX_ENVIRONMENT_MODELS,
      anthropicAllowed: false,
      models: [{ series: 'Sonnet5', displayName: 'Sonnet5', provider: 'Unknown', publicStatus: 'production' as const }],
    }
    expect(evaluateEnvironmentModelAvailability('claude-sonnet-5', missingProviderNoAnthropic).status).toBe('unavailable')

    // Cross-environment model list must be rejected at preflight.
    const wrongEnv = { ...RECORDED_SANDBOX_ENVIRONMENT_MODELS, environmentId: '99999999-9999-4999-8999-999999999999' }
    const mismatchPreflight = buildGenerationPreflight(retiring.process, retiring.blueprint, {
      ...makePreflightRequest(retiring.process.version, retiring.blueprint.version),
      environmentModels: wrongEnv,
    })
    expect(mismatchPreflight.canProceed).toBe(false)
    expect(mismatchPreflight.blockers.some(b => b.code === 'environment-model-list-mismatch')).toBe(true)

    // Passed retiresOn date must block authoring on or after the retirement date.
    const expiredEnv = {
      ...RECORDED_SANDBOX_ENVIRONMENT_MODELS,
      models: RECORDED_SANDBOX_ENVIRONMENT_MODELS.models.map(item =>
        item.series === 'Sonnet5' ? { ...item, publicStatus: 'retiring-soon' as const, retiresOn: '2026-11-01' } : item,
      ),
    }
    expect(evaluateEnvironmentModelAvailability('claude-sonnet-5', expiredEnv, { asOf: '2026-11-08T10:00:00Z' }).status).toBe('unavailable')

    // Unknown lifecycle status must fail closed rather than becoming production.
    const unknownStatusEnv = {
      ...RECORDED_SANDBOX_ENVIRONMENT_MODELS,
      models: RECORDED_SANDBOX_ENVIRONMENT_MODELS.models.map(item =>
        item.series === 'Sonnet5' ? { ...item, publicStatus: 'unknown' as const } : item,
      ),
    }
    expect(evaluateEnvironmentModelAvailability('claude-sonnet-5', unknownStatusEnv).status).toBe('unavailable')

    // Live environment availability authorizes documented regional/FedRAMP exceptions (e.g. GPT-5 Chat offered in production after 2026-11-12).
    const fedrampEnv = {
      ...RECORDED_SANDBOX_ENVIRONMENT_MODELS,
      models: RECORDED_SANDBOX_ENVIRONMENT_MODELS.models.map(item =>
        item.series === 'GPT5Chat' ? { series: 'GPT5Chat', displayName: 'GPT-5 Chat', provider: 'OpenAI', publicStatus: 'production' as const } : item,
      ),
    }
    const gpt5Chat = makeProcessAndBlueprint('gpt-5-chat')
    const liveExceptionPreflight = buildGenerationPreflight(gpt5Chat.process, gpt5Chat.blueprint, {
      ...makePreflightRequest(gpt5Chat.process.version, gpt5Chat.blueprint.version),
      checkedAt: '2026-12-13T10:00:00Z',
      readiness: {
        ...makePreflightRequest(gpt5Chat.process.version, gpt5Chat.blueprint.version).readiness,
        authentication: { state: 'verified', permission: 'authentication', targetScope: TARGET_SCOPE, observedAt: '2026-12-13T09:58:00Z', validUntil: '2026-12-13T10:05:00Z', source: 'test-fixture' },
        authorization: { state: 'verified', permission: 'create-review-draft', targetScope: TARGET_SCOPE, observedAt: '2026-12-13T09:58:00Z', validUntil: '2026-12-13T10:05:00Z', source: 'test-fixture' },
      },
      environmentModels: fedrampEnv,
    })
    expect(liveExceptionPreflight.canProceed).toBe(true)
    expect(liveExceptionPreflight.includedRoles[0]?.model?.id).toBe('gpt-5-chat')
  })

  it('falls back to the static catalog when offline and keeps reopening a retained draft tolerant after its model leaves the list', () => {
    // Offline fallback (no environmentModels supplied) still allows Claude Fable 5 from static catalog.
    const offline = makeProcessAndBlueprint('claude-fable-5')
    const offlinePreflight = buildGenerationPreflight(
      offline.process,
      offline.blueprint,
      makePreflightRequest(offline.process.version, offline.blueprint.version),
    )
    expect(offlinePreflight.canProceed).toBe(true)
    expect(evaluateEnvironmentModelAvailability('claude-fable-5', undefined).status).toBe('offline-fallback')

    // Retained draft recorded under a model that subsequently retired / left the environment list still reopens cleanly.
    const { process, blueprint } = makeProcessAndBlueprint('gpt-5-chat')
    const basePlan = buildStudioDraftPlan(process, blueprint, { pinModels: false })
    const plan = {
      ...basePlan,
      agents: basePlan.agents.map(agent => ({
        ...agent,
        model: {
          id: 'gpt-5-chat',
          label: 'GPT-5 Chat',
          selection: 'selected' as const,
          catalogVersion: 'copilot-workflows-picker-2026-09-13',
        },
      })),
    }
    const manifest = createGenerationManifest({
      id: 'manifest-retained-retired',
      createdAt: '2026-11-08T10:00:00Z',
      process,
      blueprint,
      plan,
      targetScope: TARGET_SCOPE,
      compiler: { id: 'buildStudioDraftPlan', version: '1', contentHash: hash('c') },
      prompt: { id: 'p', version: '1', contentHash: hash('p') },
    }, hash, { retained: true })
    expect(manifest.expectedArtifact.agents[0]?.modelLabel).toBe('GPT-5 Chat')
  })
})
