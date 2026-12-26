import { createHash } from 'node:crypto'
import express, { type ErrorRequestHandler, type Express, type Request } from 'express'
import { z } from 'zod'
import { buildGenerationPreflight, type GenerationPreflight } from '../src/domain/capabilities.js'
import { studioWorkflowIdentity } from '../src/domain/process-catalog.js'
import { canonicalDecisionJson, CaseEvaluationError, DecisionLab, decisionContextSchema, validateCaseBinding, type CaseEvaluationView, type DecisionContext, type EvidenceAccess, type EvaluationConfiguration, type ScenarioInstance } from '../src/domain/decision-lab.js'
import { economicsInputSchema, evaluateEconomics, type EconomicsInput, type ProcessScope } from '../src/domain/economics.js'
import { modelOptimizationInputSchema, rankModelAssignments } from '../src/domain/model-optimization.js'
import { createOutcomeReviewHandoff, outcomePlanSaveSchema, outcomePreviewRequestSchema } from '../src/domain/outcomes.js'
import { buildPurchasePilotInstructions, purchasePilotBindingSchema, purchasePilotCaseSchema } from '../src/domain/purchase-pilot.js'
import { governanceIdSchema } from '../src/domain/governance.js'
import { evaluateProcessDesign, processDesignInputSchema } from '../src/domain/process-design.js'
import { importProcessPack, packSourceSchema, parseBoundedJson, PortableLimitError, PACK_LIMITS } from '../src/domain/process-packs.js'
import { principalSchema, type GovernanceRole, type IsolatedState, type Principal } from '../src/domain/governance.js'
import { AgentInventoryError, type AgentInventoryServiceOptions } from './agent-inventory.js'
import { AUTOMATION_LIMITS, importAutomationSnapshot } from './automation-import.js'
import { EvidenceError, type EvidenceServiceOptions } from './evidence.js'
import { previewOutcomeEvidence } from './outcomes.js'
import { ApiError } from './errors.js'
import { governanceHash, GovernanceError, type GovernanceIdentity, type GovernanceOptions } from './governance.js'
import type { OidcAuthenticator } from './oidc-auth.js'
import { BlueprintStore, PackImportError, revertRequestSchema } from './store.js'
import type { StudioDraftWorker } from './studio-jobs.js'
import { identifierSchema } from './validation.js'

export const LOCAL_WORKSPACE_ID = 'local'
export const MAX_PACK_JSON_BYTES = 5 * 1024 * 1024
export const MAX_AUTOMATION_JSON_BYTES = 7 * 1024 * 1024
const portableLimitCodes: ReadonlySet<string> = new Set([
  'PACK_BYTE_LIMIT', 'PACK_STRING_LIMIT', 'PACK_VALUE_LIMIT', 'PACK_DEPTH_LIMIT', 'PACK_PARAMETER_LIMIT', 'PACK_SCHEMA_LIMIT',
  'AUTOMATION_NESTING_LIMIT', 'AUTOMATION_ACTION_LIMIT', 'AUTOMATION_TRIGGER_LIMIT', 'AUTOMATION_REDACTION_LIMIT', 'AUTOMATION_CONSTRUCT_LIMIT',
])
const namespaceSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/)
const localOwnerSchema = z.string().trim().min(1).max(1000)
export const packPreviewRequestSchema = z.strictObject({ content: z.string().min(1).max(PACK_LIMITS.bytes), namespace: namespaceSchema, localOwner: localOwnerSchema, suppliedSanitized: z.literal(true) })
export const packImportRequestSchema = packPreviewRequestSchema.extend({ workspaceId: z.literal(LOCAL_WORKSPACE_ID), idempotencyKey: identifierSchema })
export const automationPreviewRequestSchema = z.strictObject({
  contentBase64: z.string().min(4).max(Math.ceil(AUTOMATION_LIMITS.archiveBytes / 3) * 4),
  filename: z.string().min(1).max(240), format: z.enum(['power-automate-solution-workflow', 'logic-apps-definition']), entry: z.string().min(1).max(240).optional(),
  mode: z.enum(['ingest', 'coexist']), namespace: namespaceSchema, localOwner: localOwnerSchema, suppliedSanitized: z.literal(true),
  source: packSourceSchema.omit({ system: true, locator: true, contentHash: true }).extend({ classification: z.enum(['public', 'internal']) }),
  sensitivePointers: z.array(z.string().max(1000)).max(AUTOMATION_LIMITS.sensitivePointers).optional(),
})
export type PackPreviewRequest = z.infer<typeof packPreviewRequestSchema>
export type PackImportRequest = z.infer<typeof packImportRequestSchema>
export type AutomationPreviewRequest = z.infer<typeof automationPreviewRequestSchema>
export type PackPreviewResponse = Awaited<ReturnType<typeof importProcessPack>> & { persisted: false; collisionCheck: 'not-performed'; trustMode: 'local-untrusted-intake'; actorAuthenticated: false; declarationsAuthenticated: false; executableCoverage: 0; externalCalls: 0 }
export type PackImportResponse = Awaited<ReturnType<typeof importProcessPack>> & { persisted: true; replayed: boolean; trustMode: 'local-untrusted-intake'; actorAuthenticated: false; declarationsAuthenticated: false; executableCoverage: 0; externalCalls: 0 }
export type AutomationPreviewResponse = Awaited<ReturnType<typeof importAutomationSnapshot>> & { persisted: false; trustMode: 'local-untrusted-intake'; actorAuthenticated: false; declarationsAuthenticated: false; executableCoverage: 0 }
export type ProcessContextResponse = DecisionContext
export type ProcessPreflightResponse = GenerationPreflight
export type ProcessHistoryResponse = ReturnType<BlueprintStore['getProcessHistory']>
export type DecisionLabResponse = CaseEvaluationView & { persistence: 'binding-only'; isolated: true }
const pathVersionSchema = z.string().regex(/^[1-9][0-9]*$/).transform(Number).pipe(z.number().int().positive().max(Number.MAX_SAFE_INTEGER))
const pageNumber = z.string().regex(/^(0|[1-9][0-9]*)$/).transform(Number).pipe(z.number().int().nonnegative().max(100_000))
const scopeQuerySchema = z.strictObject({ workspaceId: z.literal(LOCAL_WORKSPACE_ID).default(LOCAL_WORKSPACE_ID) })
const pageQuerySchema = scopeQuerySchema.extend({ limit: pageNumber.pipe(z.number().min(1).max(100)).optional(), offset: pageNumber.optional() })

export const analysisRequestSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('process'), context: decisionContextSchema, input: z.unknown() }),
  z.strictObject({ mode: z.literal('isolated-sample'), sampleId: identifierSchema, input: z.unknown() }),
])
export type AnalysisRequest = z.infer<typeof analysisRequestSchema>
export interface AnalysisResponse<Result> {
  mode: AnalysisRequest['mode']
  context: DecisionContext | null
  sampleId: string | null
  authority: 'analysis-only'
  externalCalls: 0
  result: Result
}

export interface TrustedWorkspaceRequest extends Partial<Pick<GovernanceOptions, 'currentRevision' | 'sourceRevision' | 'sourceImpact' | 'actionVersions' | 'actionAdapter' | 'clock'>> {
  identity: GovernanceIdentity
  currentProcess?: AgentInventoryServiceOptions['currentProcess']
  currentContext?: EvidenceServiceOptions['currentContext']
  authorizeEvidence?: EvidenceServiceOptions['authorize']
  verifyIndependent?: EvidenceServiceOptions['verifyIndependent']
  processReview?: EvidenceServiceOptions['processReview']
  actionFixture?: { readIdentityId: string; writeIdentityId: string; state: IsolatedState }
  decisionFixture?: (context: DecisionContext) => { configuration: EvaluationConfiguration; scenario: ScenarioInstance } | Promise<{ configuration: EvaluationConfiguration; scenario: ScenarioInstance }>
}

export interface WorkspaceTestDependencies {
  resolveRequest(request: Request): TrustedWorkspaceRequest
}

export class WorkspaceRouteError extends Error {
  constructor(readonly code: string, readonly status = 422) {
    super(`Workspace operation unavailable: ${code}.`)
  }
}

export const handleWorkspaceError: ErrorRequestHandler = (error: unknown, request, response, next) => {
  if ((error instanceof PortableLimitError || error instanceof PackImportError) && portableLimitCodes.has(error.code)) {
    response.status(413).json({ code: error.code, error: error instanceof PortableLimitError ? error.message : 'The supplied portable content exceeds its supported limits.' })
  } else if (error instanceof WorkspaceRouteError || error instanceof GovernanceError || error instanceof AgentInventoryError || error instanceof EvidenceError || error instanceof PackImportError) {
    response.status(error.status).json({ code: error.code, error: error.message })
  } else if (error instanceof z.ZodError) {
    response.status(422).json({ code: 'INVALID_REQUEST', error: 'The request does not match the strict workspace contract.' })
  } else if (error instanceof CaseEvaluationError) {
    response.status(422).json({ code: error.code, error: 'Case evaluation is unavailable for this context.' })
  } else if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.too.large'
    && ['/api/packs/preview', '/api/packs/import', '/api/automation/preview'].includes(request.path)) {
    response.status(413).json({ code: 'INTAKE_BODY_TOO_LARGE', error: 'The intake JSON body exceeds its dedicated route limit.' })
  } else next(error)
}

export function registerIntakeRoutes(app: Express, store: BlueprintStore): void {
  const bodyHashes = new WeakMap<object, string>()
  const parser = (limit: number) => express.json({
    limit, strict: true, inflate: false,
    verify: (request, _response, bytes) => {
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
        const envelope = text.replace(/"(?:\\.|[^"\\])*"/g, token => token.length > PACK_LIMITS.string ? '""' : token)
        parseBoundedJson(envelope)
        bodyHashes.set(request, createHash('sha256').update(bytes).digest('hex'))
      } catch (error) {
        if (error instanceof PortableLimitError) throw error
        throw new ApiError('INVALID_JSON')
      }
    },
  })
  app.post('/api/companies/templates/import', parser(MAX_PACK_JSON_BYTES), async (request,response)=>{
    try { response.status(201).json(await store.importCompanyFile(request.body)) }
    catch { response.status(409).json({message:'Check template name, roles and public design files.'}) }
  })
  app.post('/api/packs/preview', parser(MAX_PACK_JSON_BYTES), async (request, response) => {
    const input = packPreviewRequestSchema.parse(request.body)
    try {
      const result = await importProcessPack(input.content, { namespace: input.namespace, localOwner: input.localOwner, importedAt: new Date().toISOString(), existingIds: [], allowedClassifications: ['public', 'internal'] })
      response.json({ ...result, persisted: false, collisionCheck: 'not-performed', trustMode: 'local-untrusted-intake', actorAuthenticated: false, declarationsAuthenticated: false, executableCoverage: 0, externalCalls: 0 })
    } catch (error) {
      if (error instanceof PortableLimitError) throw error
      throw new WorkspaceRouteError('INVALID_PACK')
    }
  })
  app.post('/api/packs/import', parser(MAX_PACK_JSON_BYTES), async (request, response) => {
    const input = packImportRequestSchema.parse(request.body)
    const requestHash = bodyHashes.get(request)
    if (!requestHash) throw new WorkspaceRouteError('INVALID_JSON', 400)
    const imported = await store.importPack(input.content, { namespace: input.namespace, localOwner: input.localOwner, idempotencyKey: input.idempotencyKey, requestHash })
    response.status(imported.replayed ? 200 : 201).json({ ...imported.result, replayed: imported.replayed, persisted: true, trustMode: 'local-untrusted-intake', actorAuthenticated: false, declarationsAuthenticated: false, executableCoverage: 0, externalCalls: 0 })
  })
  app.post('/api/automation/preview', parser(MAX_AUTOMATION_JSON_BYTES), async (request, response) => {
    const input = automationPreviewRequestSchema.parse(request.body)
    const content = Buffer.from(input.contentBase64, 'base64')
    if (!content.length || content.toString('base64') !== input.contentBase64) throw new WorkspaceRouteError('INVALID_BASE64')
    if (content.length > AUTOMATION_LIMITS.archiveBytes) throw new WorkspaceRouteError('AUTOMATION_TOO_LARGE', 413)
    try {
      const result = await importAutomationSnapshot(content, {
        filename: input.filename, format: input.format, entry: input.entry, mode: input.mode, namespace: input.namespace, localOwner: input.localOwner,
        importedAt: new Date().toISOString(), existingIds: [], allowedClassifications: ['public', 'internal'], source: input.source, sensitivePointers: input.sensitivePointers,
      })
      response.json({ ...result, persisted: false, trustMode: 'local-untrusted-intake', actorAuthenticated: false, declarationsAuthenticated: false, executableCoverage: 0 })
    } catch (error) {
      if (error instanceof PortableLimitError) throw error
      throw new WorkspaceRouteError('INVALID_AUTOMATION')
    }
  })
}

function storedContext(store: BlueprintStore, processId: string, versions?: { processVersion: number; blueprintVersion: number }): DecisionContext {
  const id = identifierSchema.parse(processId)
  const process = versions ? store.getProcessRevision(id, versions.processVersion)?.snapshot : store.getProcess(id)
  const blueprint = process && (versions ? store.getBlueprintRevision(process.blueprintId, versions.blueprintVersion)?.snapshot : store.getBlueprint(process.blueprintId))
  const processRevision = process && store.getProcessRevision(process.id, process.version)
  const blueprintRevision = blueprint && store.getBlueprintRevision(blueprint.id, blueprint.version)
  if (!process || !blueprint || !processRevision || !blueprintRevision) throw new ApiError('NOT_FOUND')
  return {
    workspaceId: LOCAL_WORKSPACE_ID, processId: process.id,
    processRevision: { version: process.version, contentHash: processRevision.contentHash },
    blueprintRevision: {
      blueprintId: blueprint.id, version: blueprint.version, contentHash: blueprintRevision.contentHash,
      revisionId: `revision-${governanceHash({ processId: process.id, processVersion: process.version, blueprintId: blueprint.id, version: blueprint.version })}`,
    },
  }
}

function permits(principal: Principal, context: DecisionContext, role: GovernanceRole, access?: EvidenceAccess | null): boolean {
  if (context.workspaceId !== LOCAL_WORKSPACE_ID) return false
  const grants = principal.grants.filter(grant => grant.workspaceId === context.workspaceId && grant.processIds.includes(context.processId))
  return grants.some(grant => grant.roles.includes('reader')) && grants.some(grant => grant.roles.includes(role))
    && (!access || access.requiredRoles.every(required => grants.some(grant => grant.roles.includes(required)))
      && access.sourceIds.every(sourceId => grants.some(grant => grant.roles.includes('reader') && grant.sourceIds.includes(sourceId))))
}

function boundedInput(input: unknown): void {
  try { canonicalDecisionJson(input) } catch { throw new WorkspaceRouteError('INPUT_LIMIT_OR_INVALID_JSON') }
}

function requireCurrentContext(store: BlueprintStore, input: DecisionContext, processId = input.processId): DecisionContext {
  if (input.workspaceId !== LOCAL_WORKSPACE_ID || input.processId !== processId || input.variantId !== undefined) throw new WorkspaceRouteError('CONTEXT_MISMATCH', 403)
  const current = storedContext(store, processId)
  if (governanceHash(current) !== governanceHash(input)) throw new WorkspaceRouteError('STALE_REVISION', 409)
  return current
}

function processScope(context: DecisionContext): ProcessScope {
  return { processId: context.processId, processRevision: context.processRevision.version, blueprintId: context.blueprintRevision.blueprintId, blueprintRevision: context.blueprintRevision.version }
}

function requireScope(actual: ProcessScope, expected: ProcessScope): void {
  if (governanceHash(actual) !== governanceHash(expected)) throw new WorkspaceRouteError('SCOPE_MISMATCH', 409)
}

function economicsWork(input: EconomicsInput): number {
  return input.scenario.period.count * input.scenario.variants.reduce((sum, variant) => sum + variant.steps.reduce((count, step) => count + 1 + step.humanEffort.length + step.usage.length, 0) + variant.fixedCosts.length, 0)
}

function requireAnalysisBudget(work: number): void {
  if (work > 100_000) throw new WorkspaceRouteError('ANALYSIS_BUDGET_EXCEEDED')
}

function requestServices(store: BlueprintStore, request: Request, test?: WorkspaceTestDependencies, oidc?: OidcAuthenticator) {
  const trusted = test?.resolveRequest(request)
  const oidcActor = !trusted && oidc ? oidc.authenticateAuthorizationHeader(request.headers.authorization) : undefined
  const isOidcMode = Boolean(!trusted && oidc)
  const principal = () => {
    if (isOidcMode) {
      const parsed = principalSchema.safeParse(oidcActor)
      if (!parsed.success || parsed.data.authentication !== 'organization') throw new GovernanceError('AUTHENTICATION_REQUIRED')
      return parsed.data
    }
    const parsed = principalSchema.safeParse(trusted?.identity.current())
    if (!parsed.success || parsed.data.authentication !== 'isolated-local') throw new GovernanceError('AUTHENTICATION_REQUIRED')
    return parsed.data
  }
  const currentRevision: GovernanceOptions['currentRevision'] = (workspaceId, processId, actor) => {
    if (workspaceId !== LOCAL_WORKSPACE_ID) return undefined
    let context: DecisionContext
    try { context = storedContext(store, processId) } catch { return undefined }
    if (!permits(actor, context, 'reader')) return undefined
    const blueprint = store.getBlueprint(context.blueprintRevision.blueprintId)!
    if (blueprint.sources.some(source => !actor.grants.some(grant => grant.workspaceId === workspaceId && grant.processIds.includes(processId) && grant.roles.includes('reader') && grant.sourceIds.includes(source.id)))) return undefined
    const current = { workspaceId, processId, revision: context.blueprintRevision, blueprint }
    if (trusted?.currentRevision && governanceHash(trusted.currentRevision(workspaceId, processId, actor) ?? null) !== governanceHash(current)) return undefined
    return current
  }
  const currentContext = (context: DecisionContext) => {
    if (!currentRevision(context.workspaceId, context.processId, principal())) return undefined
    const current = storedContext(store, context.processId)
    if (trusted?.currentContext && governanceHash(trusted.currentContext(context) ?? null) !== governanceHash(current)) return undefined
    return current
  }
  const currentProcess: NonNullable<AgentInventoryServiceOptions['currentProcess']> = (workspaceId, processId, actor) => {
    const current = currentRevision(workspaceId, processId, actor)
    if (!current) return undefined
    const process = store.getProcess(processId)!
    const resolved = { ...current, processVersion: process.version, workflowReferences: process.workflows.map(workflow => ({ id: `workflow-${governanceHash(studioWorkflowIdentity(workflow.url))}`, version: 'unknown' })) }
    if (trusted?.currentProcess) {
      const supplied = trusted.currentProcess(workspaceId, processId, actor)
      if (!supplied || supplied.workspaceId !== workspaceId || supplied.processId !== processId || supplied.processVersion !== process.version
        || governanceHash(supplied.revision) !== governanceHash(current.revision) || governanceHash(supplied.blueprint) !== governanceHash(current.blueprint)) return undefined
      return supplied
    }
    return resolved
  }
  const services = store.createWorkspaceServices({
    isolatedAction: trusted?.actionFixture,
    governance: isOidcMode
      ? {
          mode: 'production',
          identity: { current: principal, lookup: id => oidc?.lookupPrincipal(id) },
          currentRevision,
        }
      : {
          mode: 'isolated-local', identity: { current: principal, lookup: id => trusted?.identity.lookup(id) }, currentRevision,
          clock: trusted?.clock, sourceRevision: trusted?.sourceRevision, sourceImpact: trusted?.sourceImpact,
          actionVersions: trusted?.actionVersions, actionAdapter: trusted?.actionAdapter,
        },
    inventory: {
      mode: 'isolated-local', clock: trusted?.clock, currentPrincipal: principal, currentProcess,
    },
    evidence: {
      clock: trusted?.clock, currentContext, verifyIndependent: trusted?.verifyIndependent, processReview: trusted?.processReview,
      authorize: (operation, context, access) => {
        const actor = principal()
        return permits(actor, context, operation === 'ingest' ? 'steward' : 'reader', access)
          && governanceHash(currentContext(context) ?? null) === governanceHash(context)
          && trusted?.authorizeEvidence?.(operation, context, access) === true
      },
    },
  })
  const requireProcess = (input: unknown) => {
    const scope = z.object({ workspaceId: identifierSchema, processId: identifierSchema }).parse(input)
    if (!currentProcess(scope.workspaceId, scope.processId, principal())) throw new GovernanceError('FORBIDDEN')
  }
  return { ...services, principal, currentContext, trusted, requireProcess }
}

export function registerWorkspaceRoutes(
  app: Express,
  store: BlueprintStore,
  test?: WorkspaceTestDependencies,
  native?: Pick<StudioDraftWorker, 'preflight'>,
  oidc?: OidcAuthenticator,
): void {
  if (test && process.env.NODE_ENV !== 'test') throw new Error('Workspace injection requires NODE_ENV=test.')
  const status = {
    mode: oidc ? 'production' : 'isolated-local',
    status: 'unavailable',
    authenticated: false,
    organizationAuthentication: oidc ? 'oidc' : 'unconfigured',
    writes: 'denied-by-default',
    liveAdapters: false,
  }
  for (const path of ['/api/workspace/status', '/api/evidence/status', '/api/agent-inventory/status']) {
    app.get(path, (_request, response) => response.json(status))
  }
  app.get('/api/governance/status', (request, response) => {
    if (oidc && !(test && process.env.NODE_ENV === 'test' && test.resolveRequest(request))) {
      const actor = oidc.authenticateAuthorizationHeader(request.headers.authorization)
      if (actor) {
        response.json({ ...status, status: 'available', authenticated: true, principalId: actor.id, writes: 'oidc-governed' })
        return
      }
      response.json(status)
      return
    }
    if (test && process.env.NODE_ENV === 'test') {
      try {
        requestServices(store, request, test, oidc).principal()
        response.json({ ...status, status: 'available', authenticated: true, writes: 'test-fixture-only' })
        return
      } catch (error) {
        if (!(error instanceof GovernanceError) || error.code !== 'AUTHENTICATION_REQUIRED') throw error
      }
    }
    response.json(status)
  })
  app.get('/api/processes/:id/context', (request, response) => {
    scopeQuerySchema.parse(request.query)
    response.json(storedContext(store, request.params.id as string))
  })
  app.get('/api/processes/:id/history', (request, response) => {
    const { limit, offset } = pageQuerySchema.parse(request.query)
    response.json(store.getProcessHistory(identifierSchema.parse(request.params.id), limit, offset))
  })
  app.get('/api/processes/:id/preflight', (request, response) => {
    const query = scopeQuerySchema.extend({ processVersion: pathVersionSchema.optional(), blueprintVersion: pathVersionSchema.optional() }).parse(request.query)
    const context = storedContext(store, request.params.id as string)
    if (native) {
      response.json(native.preflight({ processId: context.processId, processVersion: query.processVersion, blueprintVersion: query.blueprintVersion }))
      return
    }
    const process = store.getProcess(context.processId)!
    const blueprint = store.getBlueprint(context.blueprintRevision.blueprintId)!
    const history = store.listStudioDraftJobs(process.id, 1000)
    response.json(buildGenerationPreflight(process, blueprint, {
      operation: 'create-review-draft', processVersion: query.processVersion ?? process.version, blueprintVersion: query.blueprintVersion ?? blueprint.version,
      checkedAt: new Date().toISOString(), targetScope: null, readiness: { configuration: 'missing', workerReady: false, authentication: null, authorization: null },
      hasUnsavedEdits: false, stagedSourceIds: [], history: { complete: history.complete, jobs: history.jobs }, costUncertaintyReasons: [],
    }))
  })
  const decisionLab = (services: ReturnType<typeof requestServices>) => new DecisionLab({
    clock: services.trusted?.clock,
    authorize: (context, access) => permits(services.principal(), context, 'reader', access)
      && governanceHash(services.currentContext(context) ?? null) === governanceHash(context),
  })
  app.get('/api/processes/:id/decision-lab', async (request, response) => {
    scopeQuerySchema.parse(request.query)
    const context = storedContext(store, request.params.id as string)
    const binding = store.getDecisionBinding(context)
    const lab = decisionLab(requestServices(store, request, test))
    const view = await lab.bind(context, binding?.configuration, binding?.scenario)
    requireCurrentContext(store, context)
    response.json({ ...view, persistence: 'binding-only', isolated: true })
  })
  app.post('/api/processes/:id/decision-lab/bind', async (request, response) => {
    const input = z.strictObject({ context: decisionContextSchema }).parse(request.body)
    const context = requireCurrentContext(store, input.context, identifierSchema.parse(request.params.id))
    const services = requestServices(store, request, test)
    const actor = services.principal()
    if (actor.kind !== 'human' || !permits(actor, context, 'steward')) throw new GovernanceError('FORBIDDEN')
    if (!services.trusted?.decisionFixture) throw new WorkspaceRouteError('SCENARIO_UNCONFIGURED', 503)
    const binding = await services.trusted.decisionFixture(context)
    const authorize = (expected: DecisionContext, access: EvidenceAccess) => permits(services.principal(), expected, 'reader', access)
      && governanceHash(services.currentContext(expected) ?? null) === governanceHash(expected)
    const checked = await validateCaseBinding(context, binding.configuration, binding.scenario, authorize)
    if (checked.status !== 'ready') throw new WorkspaceRouteError(checked.code)
    requireCurrentContext(store, context)
    store.saveDecisionBinding(context, checked.binding.configuration, checked.binding.scenario)
    response.status(201).json({ ...await decisionLab(services).bind(context, checked.binding.configuration, checked.binding.scenario), persistence: 'binding-only', isolated: true })
  })
  app.post('/api/processes/:id/decision-lab/evaluate', async (request, response) => {
    const input = z.strictObject({ context: decisionContextSchema, budget: z.number().nonnegative().max(Number.MAX_SAFE_INTEGER / 100).optional(), selectedPlanId: identifierSchema.optional() }).parse(request.body)
    const context = requireCurrentContext(store, input.context, identifierSchema.parse(request.params.id))
    const services = requestServices(store, request, test)
    services.principal()
    const binding = store.getDecisionBinding(context)
    const lab = decisionLab(services)
    await lab.bind(context, binding?.configuration, binding?.scenario)
    if (input.budget !== undefined) await lab.setBudget(context, input.budget)
    let view = await lab.evaluate(context)
    if (input.selectedPlanId !== undefined) view = await lab.selectAlternative(context, input.selectedPlanId)
    requireCurrentContext(store, context)
    response.json({ ...view, persistence: 'binding-only', isolated: true })
  })

  app.post('/api/processes/:id/purchase-pilot/preview', (request, response) => {
    boundedInput(request.body)
    const input = z.strictObject({ context: decisionContextSchema, binding: purchasePilotBindingSchema, case: purchasePilotCaseSchema }).parse(request.body)
    const context = requireCurrentContext(store, input.context, identifierSchema.parse(request.params.id))
    const process = store.getProcess(context.processId)!
    const blueprint = store.getBlueprint(context.blueprintRevision.blueprintId)!
    let plan
    try { plan = buildPurchasePilotInstructions(process, blueprint, input.binding, input.case) }
    catch { throw new WorkspaceRouteError('PILOT_BINDING_INVALID') }
    response.json({ kind: 'purchase-preparation-pilot-preview', context, case: input.case, binding: input.binding, plan,
      planHash: governanceHash(plan), caseHash: governanceHash(input.case), status: 'configuration-unverified',
      actorAuthenticated: false, persisted: false, externalCalls: 0, executionClaim: 'NOT_INFERRED' })
  })

  app.get('/api/processes/:id/outcome-plans', (request, response) => {
    const query = scopeQuerySchema.extend({ processVersion: pathVersionSchema, blueprintVersion: pathVersionSchema,
      limit: pageNumber.pipe(z.number().min(1).max(50)).optional(), offset: pageNumber.optional() }).parse(request.query)
    const context = storedContext(store, request.params.id as string, query)
    response.json(store.listOutcomePlans(context, query.limit, query.offset))
  })
  app.post('/api/processes/:id/outcome-plans', (request, response) => {
    boundedInput(request.body)
    const input = outcomePlanSaveSchema.parse(request.body)
    if (input.plan.context.processId !== identifierSchema.parse(request.params.id)) throw new EvidenceError('CONTEXT_MISMATCH')
    const saved = store.saveOutcomePlan(input)
    response.status(saved.replayed ? 200 : 201).json(saved)
  })
  app.post('/api/processes/:id/outcome-plans/review-handoff', (request, response) => {
    const input = z.strictObject({ context: decisionContextSchema, version: z.number().int().min(1).max(100_000), proposedReviewerId: governanceIdSchema }).parse(request.body)
    const context = requireCurrentContext(store, input.context, identifierSchema.parse(request.params.id))
    const latest = store.listOutcomePlans(context, 1).currentVersion
    if (input.version > latest) throw new ApiError('NOT_FOUND')
    const revision = store.listOutcomePlans(context, 1, latest - input.version).revisions[0]
    if (!revision || revision.version !== input.version) throw new ApiError('NOT_FOUND')
    response.json(createOutcomeReviewHandoff(revision, input.proposedReviewerId))
  })

  app.post('/api/processes/:id/outcomes/preview', (request, response) => {
    const input = outcomePreviewRequestSchema.parse(request.body)
    boundedInput({ plan: input.plan, suppliedSanitized: input.suppliedSanitized })
    const context = requireCurrentContext(store, input.plan.context, identifierSchema.parse(request.params.id))
    const process = store.getProcess(context.processId)!
    const workflows = process.workflows.filter(link => link.blueprintVersion === context.blueprintRevision.version)
      .flatMap(link => { const identity = studioWorkflowIdentity(link.url); return identity ? [identity] : [] })
    const preview = previewOutcomeEvidence(input.plan, input.content, context, new Date(), workflows)
    requireCurrentContext(store, context)
    response.json(preview)
  })

  for (const kind of ['economics', 'models', 'design'] as const) {
    app.post(`/api/analysis/${kind}`, async (request, response) => {
      boundedInput(request.body)
      const input = analysisRequestSchema.parse(request.body)
      const context = input.mode === 'process' ? requireCurrentContext(store, input.context) : null
      const scope = context && processScope(context)
      let result: unknown
      if (kind === 'economics') {
        const economics = economicsInputSchema.parse(input.input)
        if (scope) requireScope(economics.scenario.scope, scope)
        requireAnalysisBudget(economicsWork(economics))
        result = evaluateEconomics(economics, null, scope ?? undefined)
      } else if (kind === 'models') {
        const models = modelOptimizationInputSchema.parse(input.input)
        if (scope) {
          for (const supplied of [models.economics.scenario.scope, ...models.nodes.flatMap(node => node.affectedProcesses), ...models.candidates.map(candidate => candidate.benchmark.pins.scope), ...models.assignments.flatMap(assignment => [assignment.evidence.scope, ...assignment.evidence.affectedProcesses.map(process => process.scope)])]) requireScope(supplied, scope)
          const blueprint = store.getBlueprint(scope.blueprintId)!
          if (models.nodes.some(node => !blueprint.nodes.some(source => source.id === node.id && source.kind === 'agent'))) throw new WorkspaceRouteError('UNKNOWN_INLINE_AGENT')
        }
        requireAnalysisBudget(economicsWork(models.economics) * Math.max(1, models.assignments.length))
        result = rankModelAssignments(models)
      } else {
        const design = processDesignInputSchema.parse(input.input)
        if (scope) {
          requireScope(design.scope, scope)
          if (governanceHash(design.blueprint) !== context!.blueprintRevision.contentHash) throw new WorkspaceRouteError('BLUEPRINT_SNAPSHOT_MISMATCH', 409)
        }
        requireAnalysisBudget((design.search.maxAttempts + 4) * (design.evaluation ? economicsWork(design.evaluation.economics) * design.evaluation.workloads.length : design.steps.length))
        try { result = await evaluateProcessDesign(design) } catch { throw new WorkspaceRouteError('INVALID_DESIGN') }
      }
      if (context) requireCurrentContext(store, context)
      const output: AnalysisResponse<unknown> = { mode: input.mode, context, sampleId: input.mode === 'isolated-sample' ? input.sampleId : null, authority: 'analysis-only', externalCalls: 0, result }
      response.json(output)
    })
  }
  const scope = (request: Request) => ({ ...scopeQuerySchema.parse(request.query), processId: identifierSchema.parse(request.params.id) })
  app.get('/api/processes/:id/governance', (request, response) => response.json(requestServices(store, request, test, oidc).governance.inspectProcess(scope(request))))
  app.get('/api/processes/:id/reviews', (request, response) => {
    const query = pageQuerySchema.parse(request.query)
    response.json(requestServices(store, request, test, oidc).governance.listReviews({ ...query, processId: identifierSchema.parse(request.params.id) }))
  })
  app.get('/api/processes/:id/reviews/:reviewId', (request, response) => {
    const services = requestServices(store, request, test, oidc)
    const inspection = services.governance.inspectReview({ ...scope(request), reviewId: identifierSchema.parse(request.params.reviewId) })
    const { task } = inspection
    const actor = services.principal()
    const context = storedContext(store, task.processId)
    const now = (services.trusted?.clock?.() ?? new Date()).getTime()
    const canDecide = actor.kind === 'human' && actor.id !== task.requestedBy.id
      && task.scope === 'process-acceptance' && task.subjectType !== 'action-intent'
      && task.status === 'pending' && Date.parse(task.expiresAt) > now
      && governanceHash(task.revision) === governanceHash(context.blueprintRevision)
      && permits(actor, context, 'process-reviewer', { scopeId: task.id, sourceIds: task.sourceIds, requiredRoles: [] })
    response.json({ ...inspection, permissions: canDecide ? { canDecide: true } : {
      canDecide: false, reason: 'A pending, current process-acceptance review requires a different human with direct process-reviewer and source read access.',
    } })
  })
  app.get('/api/processes/:id/actions/:intentId', (request, response) => response.json(requestServices(store, request, test, oidc).governance.inspectAction({ ...scope(request), intentId: identifierSchema.parse(request.params.intentId) })))

  const governanceCommands = {
    '/api/governance/reviews': 'requestReview', '/api/governance/decisions': 'decideReview', '/api/governance/delegations': 'delegateReview',
    '/api/governance/source-proposals': 'proposeSourceChange', '/api/governance/observations': 'observeActionState',
    '/api/governance/policies': 'createStandingPolicy', '/api/governance/policies/disable': 'disablePolicy',
    '/api/governance/actions': 'proposeAction', '/api/governance/actions/execute': 'executeAction', '/api/governance/actions/reconcile': 'reconcileAction',
  } as const
  for (const [path, method] of Object.entries(governanceCommands)) {
    app.post(path, async (request, response) => {
      boundedInput(request.body)
      const services = requestServices(store, request, test, oidc)
      services.principal()
      response.json(await services.governance[method](request.body))
    })
  }
  const inventoryCommands = {
    '/api/agent-inventory/fixtures': 'importFixture', '/api/agent-inventory/shortlist': 'shortlist',
    '/api/agent-inventory/mappings': 'proposeMapping', '/api/agent-inventory/reverse-impact': 'reverseImpact',
  } as const
  for (const [path, method] of Object.entries(inventoryCommands)) {
    app.post(path, (request, response) => {
      boundedInput(request.body)
      const services = requestServices(store, request, test)
      services.principal()
      if (method !== 'reverseImpact') services.requireProcess(request.body)
      else {
        const actor = services.principal()
        const workspaceId = z.object({ workspaceId: identifierSchema }).parse(request.body).workspaceId
        for (const processId of new Set(actor.grants.filter(grant => grant.workspaceId === workspaceId && grant.roles.includes('reader')).flatMap(grant => grant.processIds))) services.requireProcess({ workspaceId, processId })
      }
      response.json(services.inventory[method](request.body))
    })
  }
  app.get('/api/processes/:id/agent-inventory', (request, response) => {
    const services = requestServices(store, request, test)
    const input = scope(request)
    services.requireProcess(input)
    response.json(services.inventory.inventory(input))
  })
  app.get('/api/processes/:id/agent-mappings', (request, response) => {
    const services = requestServices(store, request, test)
    const input = scope(request)
    services.requireProcess(input)
    response.json(services.inventory.listMappings(input))
  })
  app.get('/api/processes/:id/agent-mappings/:mappingId/history', (request, response) => {
    const services = requestServices(store, request, test)
    const input = { ...scope(request), mappingId: identifierSchema.parse(request.params.mappingId) }
    services.requireProcess(input)
    response.json(services.inventory.mappingHistory(input))
  })

  app.post('/api/evidence/fixtures', (request, response) => {
    boundedInput(request.body)
    const services = requestServices(store, request, test)
    services.principal()
    response.json(services.evidence.ingestFixture(request.body))
  })
  app.get('/api/processes/:id/evidence', (request, response) => {
    const { limit, offset } = pageQuerySchema.parse(request.query)
    response.json(requestServices(store, request, test).evidence.listProcessCases(storedContext(store, request.params.id as string), { limit, offset }))
  })
  app.get('/api/processes/:id/evidence/:caseId', (request, response) => {
    const { limit, offset } = pageQuerySchema.parse(request.query)
    response.json(requestServices(store, request, test).evidence.listCaseEvents(storedContext(store, request.params.id as string), identifierSchema.parse(request.params.caseId), { limit, offset }))
  })
  for (const [path, method] of [['/api/evidence/export', 'exportCase'], ['/api/evidence/baseline', 'exportBaselineWorksheet']] as const) {
    app.post(path, (request, response) => {
      const input = z.strictObject({ context: decisionContextSchema, caseId: identifierSchema }).parse(request.body)
      const services = requestServices(store, request, test)
      services.principal()
      response.json(services.evidence[method](input.context, input.caseId))
    })
  }

  for (const kind of ['blueprints', 'processes'] as const) {
    app.get(`/api/${kind}/:id/revisions`, (request, response) => {
      const id = identifierSchema.safeParse(request.params.id)
      if (!id.success) throw new ApiError('NOT_FOUND')
      const { limit, offset } = pageQuerySchema.parse(request.query)
      const history = kind === 'blueprints' ? store.listBlueprintRevisions(id.data, limit, offset) : store.listProcessRevisions(id.data, limit, offset)
      if (!history) throw new ApiError('NOT_FOUND')
      response.json(history)
    })
    app.get(`/api/${kind}/:id/revisions/:version`, (request, response) => {
      const id = identifierSchema.safeParse(request.params.id)
      const version = pathVersionSchema.safeParse(request.params.version)
      if (!id.success || !version.success) throw new ApiError('NOT_FOUND')
      const revision = kind === 'blueprints' ? store.getBlueprintRevision(id.data, version.data) : store.getProcessRevision(id.data, version.data)
      if (!revision) throw new ApiError('NOT_FOUND')
      response.json(revision)
    })
    app.post(`/api/${kind}/:id/revert`, (request, response) => {
      const id = identifierSchema.safeParse(request.params.id)
      const parsed = revertRequestSchema.safeParse(request.body)
      if (!id.success) throw new ApiError('NOT_FOUND')
      if (!parsed.success) throw new ApiError('INVALID_BLUEPRINT')
      const saved = kind === 'blueprints' ? store.revertBlueprint(id.data, parsed.data) : store.revertProcess(id.data, parsed.data)
      response.location(`/api/${kind}/${saved.id}/revisions/${saved.version}`).status(201).json(saved)
    })
  }
}