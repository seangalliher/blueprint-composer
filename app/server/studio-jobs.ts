import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { buildGenerationPreflight, canonicalArtifactJson, targetScopeSchema, type GenerationPreflight } from '../src/domain/capabilities.js'
import type { EnvironmentModelList } from '../src/domain/environment-models.js'
import { studioWorkflowIdentity } from '../src/domain/process-catalog.js'
import { studioDraftRequestSchema, type StudioDraftJob, type StudioDraftPlan } from '../src/domain/studio-draft.js'
import { validateBrowserEndpoint, validateGeneratorUrl, type NativeConfiguration } from './config.js'
import { abortable, settlesWithin } from './deadline.js'
import { ApiError, safeError } from './errors.js'
import { type StudioAuthor, type StudioDraftAccess, validateStudioDraftPlan } from './studio-author.js'
import { draftPlanFailure } from './studio-draft-failure.js'
import { BlueprintStore, ProcessCatalogError } from './store.js'

export const studioDraftEnqueueRequestSchema = studioDraftRequestSchema.extend({ preflightToken: z.string().regex(/^[a-f0-9]{64}$/).optional() })
export type StudioDraftPreflightRequest = { processId: string; processVersion?: number; blueprintVersion?: number }
export type StudioDraftPreflight = GenerationPreflight & { preflightToken: string }
export type StudioAccessEvidence = GenerationPreflight['accessEvidence']

export class StudioDraftPreflightError extends Error {
  readonly status = 409
  constructor(readonly preflight: StudioDraftPreflight, readonly code: 'STUDIO_PREFLIGHT_BLOCKED' | 'STUDIO_PREFLIGHT_CHANGED' = 'STUDIO_PREFLIGHT_BLOCKED') {
    super(code === 'STUDIO_PREFLIGHT_CHANGED' ? 'The confirmed review scope changed. Refresh preflight and confirm its versions, roles, and unknown costs again.' : 'Review-draft preflight is blocked. Resolve its blockers before another creation attempt.')
  }
}

export class StudioDraftWorker {
  private operation: Promise<void> = Promise.resolve()
  private controller?: AbortController
  private closed = false
  private blocked = false

  constructor(
    private readonly store: BlueprintStore,
    private readonly author: StudioAuthor | undefined,
    private readonly configuration: NativeConfiguration | undefined,
    private readonly deadlineMs = 480000,
    private readonly accessEvidence: () => StudioAccessEvidence = () => ({ authentication: null, authorization: null }),
    private readonly environmentModelsProvider: (environmentId: string) => EnvironmentModelList | undefined = () => undefined,
    private readonly includeDecisions = false,
  ) {}

  get available(): boolean { return Boolean(this.author && this.configuration && validateGeneratorUrl(this.configuration.workflowUrl) && validateBrowserEndpoint(this.configuration.browserEndpoint)) && !this.closed && !this.blocked }
  get busy(): boolean { return this.blocked || Boolean(this.controller) || this.store.studioPendingCount() > 0 }

  preflight(request: StudioDraftPreflightRequest): StudioDraftPreflight {
    return this.buildPreflight(request)
  }

  private buildPreflight(request: StudioDraftPreflightRequest, currentJobId?: string, checkedAccess?: StudioDraftAccess): StudioDraftPreflight {
    const process = this.store.getProcess(request.processId)
    const blueprint = process && this.store.getBlueprint(process.blueprintId)
    if (!process || !blueprint) throw new ApiError('NOT_FOUND')
    this.store.checkStudioDesign(process.id)
    const configuredUrl = this.configuration && validateGeneratorUrl(this.configuration.workflowUrl)
    const identity = configuredUrl && studioWorkflowIdentity(configuredUrl)
    const targetScope = identity && validateBrowserEndpoint(this.configuration!.browserEndpoint)
      ? targetScopeSchema.parse({ origin: new URL(configuredUrl!).origin, environmentId: identity.environmentId, tenantId: null }) : null
    const history = this.store.listStudioDraftJobs(process.id, 1000)
    const evidence = checkedAccess ?? this.accessEvidence()
    const environmentModels = targetScope ? this.environmentModelsProvider(targetScope.environmentId) : undefined
    const preflight = buildGenerationPreflight(process, blueprint, {
      operation: 'create-review-draft', accessValidation: checkedAccess ? 'verified' : this.author?.accessValidation,
      processVersion: request.processVersion ?? process.version, blueprintVersion: request.blueprintVersion ?? blueprint.version,
      checkedAt: new Date().toISOString(), targetScope,
      readiness: {
        configuration: targetScope ? 'configured' : 'missing',
        workerReady: this.available && this.author?.accessValidation === 'at-authoring' && !this.store.pendingCount() && (currentJobId ? this.store.studioPendingCount() <= 1 : !this.busy),
        authentication: evidence.authentication, authorization: evidence.authorization,
      },
      hasUnsavedEdits: false, stagedSourceIds: [], history: { complete: history.complete, jobs: history.jobs.filter(job => job.id !== currentJobId) }, costUncertaintyReasons: [],
      ...(this.includeDecisions ? { includeDecisions: true } : {}),
      ...(environmentModels ? { environmentModels } : {}),
    })
    const preflightToken = createHash('sha256').update(canonicalArtifactJson({
      process, blueprint, operation: preflight.operation, artifactType: preflight.artifactType, targetScope,
      includedRoles: preflight.includedRoles, includedDecisions: preflight.includedDecisions, omittedControls: preflight.omittedControls, capabilities: preflight.capabilities,
      warnings: preflight.warnings, requiredConsent: preflight.requiredConsent, creditCapacity: preflight.creditCapacity,
      costUncertainty: preflight.costUncertainty, requiresAccessCheck: preflight.requiresAccessCheck,
      environmentModels: environmentModels ?? null,
    })).digest('hex')
    return { ...preflight, preflightToken }
  }

  enqueue(suppliedRequest: z.infer<typeof studioDraftEnqueueRequestSchema>): StudioDraftJob {
    const request = studioDraftEnqueueRequestSchema.parse(suppliedRequest)
    if (!this.available) throw new ApiError('WORKER_UNAVAILABLE')
    if (this.busy || this.store.pendingCount()) throw new ApiError('NATIVE_BUSY')
    const process = this.store.getProcess(request.processId)
    const blueprint = process && this.store.getBlueprint(process.blueprintId)
    if (!process || !blueprint) throw new ApiError('NOT_FOUND')
    if (process.version !== request.processVersion || blueprint.version !== request.blueprintVersion) throw new ApiError('VERSION_CONFLICT')
    const preflight = this.preflight(request)
    if (!preflight.canProceed) throw new StudioDraftPreflightError(preflight)
    if (request.preflightToken && request.preflightToken !== preflight.preflightToken) throw new StudioDraftPreflightError(preflight, 'STUDIO_PREFLIGHT_CHANGED')
    const environmentModels = preflight.targetScope ? this.environmentModelsProvider(preflight.targetScope.environmentId) : undefined
    let plan
    try {
      plan = this.store.studioPlan(process, blueprint, { includeDecisions: this.includeDecisions, environmentModels, asOf: preflight.checkedAt })
      validateStudioDraftPlan(plan, { environmentModels, asOf: preflight.checkedAt })
    }
    catch { throw draftPlanFailure(blueprint, this.store.directory().adoptions.find(a => a.processId === process.id)?.sourceId) }
    const job = this.store.createRetainedStudioDraft({ process, blueprint, plan }, preflight.targetScope!, { environmentModels, asOf: preflight.checkedAt })
    return this.start(job, plan, undefined, preflight.preflightToken)
  }

  verifyRetained(id: string): StudioDraftJob {
    if (!this.available || !this.author?.verifySaved) throw new ApiError('WORKER_UNAVAILABLE')
    if (this.busy || this.store.pendingCount()) throw new ApiError('NATIVE_BUSY')
    const { job, plan } = this.store.resumeStudioDraft(id)
    return this.start(job, plan, job.workflowUrl)
  }

  private start(job: StudioDraftJob, plan: StudioDraftPlan, retainedUrl?: string, preflightToken?: string): StudioDraftJob {
    const controller = new AbortController()
    this.controller = controller
    this.operation = Promise.resolve().then(async () => {
      const timer = setTimeout(() => controller.abort(new ApiError('STUDIO_DRAFT_TIMEOUT')), this.deadlineMs)
      this.store.updateStudioDraft(job.id, { status: 'running', stage: 'Starting native draft authoring' })
      let accessChecked = false
      const authoring = Promise.resolve().then(() => {
        const context = {
        signal: controller.signal,
        onStage: (stage: string) => {
          if (!controller.signal.aborted) this.store.updateStudioDraft(job.id, { stage: stage.trim().slice(0, 200) || 'Authoring native draft' })
        },
        beforeCreate: (access: StudioDraftAccess) => {
          controller.signal.throwIfAborted()
          if (retainedUrl || accessChecked || !preflightToken || this.author?.accessValidation !== 'at-authoring') throw new ApiError('STUDIO_DRAFT_FAILED')
          const listingUrl = this.configuration!.workflowUrl.replace(/\/flows\/[^/]+$/, '/workflows')
          if (access.listingUrl !== listingUrl) throw new ApiError('STUDIO_DRAFT_FAILED')
          const current = this.buildPreflight(job, job.id)
          if (!current.canProceed) throw new StudioDraftPreflightError(current)
          if (current.preflightToken !== preflightToken) throw new StudioDraftPreflightError(current, 'STUDIO_PREFLIGHT_CHANGED')
          const checked = this.buildPreflight(job, job.id, access)
          if (!checked.canProceed || checked.accessValidation !== 'verified' || !checked.requiresAccessCheck) throw new StudioDraftPreflightError(checked)
          for (const check of [access.authentication, access.authorization]) {
            if (!check.observedAt || !check.validUntil || Date.parse(check.validUntil) - Date.parse(check.observedAt) > 30_000) throw new ApiError('STUDIO_DRAFT_FAILED')
          }
          const process = this.store.getProcess(job.processId)!
          const blueprint = this.store.getBlueprint(job.blueprintId)!
          if (!isDeepStrictEqual(this.store.studioPlan(process, blueprint), plan)) throw new ApiError('VERSION_CONFLICT')
          validateStudioDraftPlan(plan)
          accessChecked = true
          this.store.updateStudioDraft(job.id, { stage: 'Target access checked; creating one unpublished tool-free review draft' })
        },
        onCreated: (url: string) => {
          controller.signal.throwIfAborted()
          if (!accessChecked || retainedUrl) throw new ApiError('STUDIO_DRAFT_FAILED')
          const identity = studioWorkflowIdentity(url)
          const configured = studioWorkflowIdentity(this.configuration!.workflowUrl)!
          if (!identity || identity.environmentId !== configured.environmentId || identity.workflowId === configured.workflowId || new URL(url).origin !== new URL(this.configuration!.workflowUrl).origin) throw new ApiError('STUDIO_DRAFT_FAILED')
          this.store.rememberStudioDraftUrl(job.id, url)
        },
        }
        return retainedUrl ? this.author!.verifySaved!(plan, retainedUrl, context) : this.author!.create(plan, context)
      })
      try {
        const result = await abortable(authoring, controller.signal)
        controller.signal.throwIfAborted()
        if ((!retainedUrl && !accessChecked) || !result || result.verified !== true || result.kind !== plan.kind || !Number.isFinite(Date.parse(result.createdAt))
          || !(result.name === plan.name || result.name.startsWith(`${plan.name} `))
          || !isDeepStrictEqual(result.sourceNodeIds, plan.agents.map(agent => agent.sourceNodeId))) throw new ApiError('STUDIO_DRAFT_FAILED')
        this.store.completeStudioDraft(job.id, result.name, result.url)
      } catch (error) {
        const code = error instanceof ApiError ? error.code : 'STUDIO_DRAFT_FAILED'
        const lastStage = this.store.getStudioDraft(job.id)?.stage ?? 'Authoring'
        const detail = error instanceof ProcessCatalogError || (error instanceof Error && error.message.startsWith('Studio draft refused:'))
          ? error.message.slice(0, 700) : safeError(new ApiError(code)).message
        this.store.updateStudioDraft(job.id, { status: 'failed', stage: `Stopped: ${lastStage}`.slice(0, 200), error: detail })
        if (code === 'STUDIO_DRAFT_TIMEOUT') this.blocked = true
      } finally {
        clearTimeout(timer)
        if (controller.signal.aborted && !await settlesWithin(authoring, 50000)) this.blocked = true
        this.store.recordStudioDraftObservation(job.id)
        this.controller = undefined
      }
    }).catch(() => {
      this.blocked = true
      const current = this.store.getStudioDraft(job.id)
      if (current && ['queued', 'running'].includes(current.status)) this.store.updateStudioDraft(job.id, { status: 'failed', stage: 'Authoring stopped', error: new ApiError('STUDIO_DRAFT_FAILED').message })
    })
    return job
  }

  waitForIdle(): Promise<void> { return this.operation }

  async close(): Promise<void> {
    this.closed = true
    this.controller?.abort(new ApiError('SERVER_SHUTDOWN'))
    await this.operation
  }
}
