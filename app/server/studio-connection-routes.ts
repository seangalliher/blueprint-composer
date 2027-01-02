import { studioComparison } from '../src/domain/company-design.js'
import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { Express, Request, RequestHandler } from 'express'
import { z } from 'zod'
import { baselineTarget, type BaselineTarget } from '../src/domain/workflow-baseline.js'
import type { CurrentState } from '../src/domain/current-state.js'
import { reportedCase } from '../src/domain/goal-evidence.js'
import { compareCaseRun } from './case-run.js'
import { targetScopeSchema } from '../src/domain/capabilities.js'
import type { EnvironmentModelList } from '../src/domain/environment-models.js'
import { studioWorkflowIdentity, type ManagedProcess } from '../src/domain/process-catalog.js'
import { inspectionMatch } from '../src/domain/studio-kit.js'
import { prepareProcess } from './studio-mcp/process-create.js'
import { recoverGrouping } from './studio-mcp/process-recovery.js'
import { linkedAvailability } from './studio-mcp/standalone-references.js'
import { normalizeProcessReadback, compareSavedProcess, groupRequest, groupingRefused, linkedWorkflows, projectWorkflowGroup, workflowGroupingPlan, visibleGrouping, type AgentReference } from './studio-mcp/grouping.js'
import { rehearsalGate } from '../src/domain/procedure-approvals.js'
import { previewRequest, type ApprovalDrafts } from './studio-mcp/approval-drafts.js'
import { checkApprovalPreview } from './studio-mcp/approval-preview.js'
import { studioCoverage } from '../src/domain/studio-coverage.js'
import { missingDraftLink, studioDraftRequestSchema } from '../src/domain/studio-draft.js'
import { createExactScopeApproval, generateEvaluationCasesFromBlueprint } from '../src/domain/service-evaluation.js'
import { ApiError, DetailedApiError, safeError } from './errors.js'
import { whileConnected } from './request-signal.js'
import { ProcessCatalogError, type BlueprintStore } from './store.js'
import { draftPlanFailure } from './studio-draft-failure.js'
import { StudioMcpWorkflowAuthor } from './studio-mcp/author.js'
import { CONNECTION_CHANGE_DEADLINES_MS } from './studio-mcp/budgets.js'
import { signInKey, type ConnectionStatus, type StudioConnection } from './studio-mcp/connection.js'
import { compareContracts, type ContractSnapshot } from './studio-mcp/contract.js'
import { StudioMcpEvaluator } from './studio-mcp/evaluate.js'
import { StudioMcpObserver } from './studio-mcp/observe.js'
import { runProbe } from './studio-mcp/probe.js'
import { StudioMcpPublisher, type StudioPublisherOptions } from './studio-mcp/publish.js'

const MAX_PROCESS_WORKFLOW_LINKS = 30
const PUBLISH_APPROVAL_LIFETIME_MS = 5 * 60_000
const selectionSchema = z.object({
  environment: z.string().trim().min(1).max(512),
  signInKey: z.string().regex(/^[a-f0-9]{32}$/).optional(),
}).strict()
const querySchema = z.string().trim().min(1).max(512)
const environmentIdQuerySchema = z.string().trim().min(1).max(160)

function studioReadScope(request:Request) {
  const expectedSignIn = request.get('X-Composer-Sign-In')
  if (expectedSignIn !== undefined && (!/^[a-f0-9]{32}$/.test(expectedSignIn) || !request.query.environmentId))
    throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
  const rawEnvironmentId = request.query.environmentId
  const expectedEnvironmentId = rawEnvironmentId === undefined
    ? undefined
    : typeof rawEnvironmentId === 'string'
      ? environmentIdQuerySchema.safeParse(rawEnvironmentId)
      : { success: false as const }
  if (expectedEnvironmentId && !expectedEnvironmentId.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
  return {expectedEnvironmentId:expectedEnvironmentId?.data, expectedSignIn}
}
const jobIdSchema = z.string().trim().min(1).max(160).regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/)
const workflowGuidSchema = z.string().trim().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
const deploymentTarget = z.strictObject({
  company: z.strictObject({ id: z.uuid(), version: z.number().int().positive() }).nullable(),
  environmentId: workflowGuidSchema,
  signInKey: z.string().regex(/^[a-f0-9]{32}$/),
  blueprintId: z.string().min(1).max(160),
})
// A portfolio selection is a local review boundary. Never send company
// metadata as workflow content or use it to determine ERP access.
function matchesAssignment(store: BlueprintStore, process: ManagedProcess, target: z.infer<typeof deploymentTarget>) {
  const directory = store.directory()
  const adoption = directory.adoptions.find(a => a.processId === process.id)
  const profile = adoption && directory.companies.find(c => c.id === adoption.companyId)
  const wrongCompany = adoption
    ? !profile || adoption.blueprintId !== process.blueprintId ||
      profile.id !== target.company?.id || profile.version !== target.company.version
    : target.company !== null
  return !wrongCompany && target.blueprintId === process.blueprintId
}

function checkDeploymentSelection(store: BlueprintStore, process: ManagedProcess, target?: z.infer<typeof deploymentTarget>) {
  store.checkStudioDesign(process.id)
  if (!target) return
  const linked = process.workflows.some(w =>
    studioWorkflowIdentity(w.url)?.environmentId === target.environmentId.toLowerCase())
  const attempts=store.listStudioDraftJobs(process.id,1000)
  if (!attempts.complete || missingDraftLink(process,attempts.jobs,target.environmentId)) {
    throw new ApiError('STUDIO_DEPLOYMENT_HISTORY')
  }
  if (!matchesAssignment(store, process, target) || linked) {
    throw new DetailedApiError('VERSION_CONFLICT', 'Refresh the portfolio and review the company, blueprint and existing workflow links before continuing.')
  }
}

const mcpValidationSchema = studioDraftRequestSchema.extend({ deployment: deploymentTarget.optional() })
const mcpCreateSchema = studioDraftRequestSchema.extend({
  deployment: deploymentTarget.extend({ ownedFieldsHash: z.string().regex(/^[a-f0-9]{64}$/) }).optional(),
  confirmEnvironmentId: z.string().trim().min(1).max(160),
  confirmDisplayName: z.string().trim().min(1).max(160),
})
const mcpDriftSchema = z.object({
  deployment: deploymentTarget.extend({
    processVersion: z.int().positive(),
    blueprintVersion: z.int().positive(),
  }).optional(),
  review: z.strictObject({
    company: z.uuid(), fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    version: z.int().nonnegative(), signInKey: z.string().regex(/^[a-f0-9]{32}$/),
  }).optional(),
  processId: z.string().trim().min(1).max(160),
  environmentId: workflowGuidSchema,
  workflowId: workflowGuidSchema,
}).strict().refine(v => !(v.deployment && v.review))
const draftScopeSchema = z.object({
  processId: z.string().trim().min(1).max(160),
  processVersion: z.number().int().positive(),
  blueprintVersion: z.number().int().positive(),
  workflowId: workflowGuidSchema,
  confirmEnvironmentId: workflowGuidSchema,
  confirmWorkflowName: z.string().trim().min(1).max(500),
  confirmRevision: z.string().trim().min(1).max(160),
}).strict()
const mcpPublishSchema = draftScopeSchema.extend({ confirmScope: z.literal('review-only') })
const mcpPublishReconcileSchema = z.object({
  processId: z.string().trim().min(1).max(160),
  workflowId: workflowGuidSchema,
  confirmEnvironmentId: workflowGuidSchema,
}).strict()
const mcpReverifySchema = z.object({
  processId: z.string().trim().min(1).max(160),
  workflowId: workflowGuidSchema,
  environmentId: workflowGuidSchema,
  recordedRevision: z.string().trim().min(1).max(160),
}).strict()
const mcpImportSchema = z.object({
  workflowId: workflowGuidSchema,
  expectedEnvironmentId: environmentIdQuerySchema,
  signInKey: z.string().regex(/^[a-f0-9]{32}$/),
  expectedRevision: z.string().min(1).max(512).optional(),
}).strict()
const mcpEvalCasesSchema = z.object({
  blueprintId: z.string().trim().min(1).max(160),
  blueprintVersion: z.number().int().positive().optional(),
}).strict()
const runIdParamSchema = z.string().trim().min(1).max(160).regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/)

function isEmptyObject(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0
}

/**
 * Human-driven connection and unpublished draft authoring routes for Copilot Studio MCP.
 * Sign-in is a background operation because the person completes a browser prompt; clients poll the status.
 * Authoring requires an allowed non-production environment, read-only validation, and exact-scope confirmation.
 */
export function registerStudioConnectionRoutes(
  app: Express,
  connection: StudioConnection,
  store?: BlueprintStore,
  loadContractBaseline: () => Promise<ContractSnapshot | undefined> = async () => undefined,
  hooks: {
    contractDirectory?: string
    approvalDrafts?: ApprovalDrafts
    getEnvironmentModels?: (environmentId: string) => EnvironmentModelList | undefined
    onEnvironmentModelsObserved?: (list: EnvironmentModelList) => void
    onDisconnected?: () => void
    publisher?: StudioPublisherOptions
  } = {},
): void {
  const author = new StudioMcpWorkflowAuthor(connection, loadContractBaseline)
  const observer = new StudioMcpObserver(connection, loadContractBaseline)
  const evaluator = new StudioMcpEvaluator(connection, loadContractBaseline, undefined, store)
  const publisher = new StudioMcpPublisher(connection, loadContractBaseline, undefined, store, hooks.publisher)
  let uncertainWriteOwner: { jobId: string; tool: string; at: string } | undefined
  let createInFlight = false

  // Every route that answers with the connection status says the same about the contract, so that a client that replaces its status
  // with the answer to a selection does not lose what the status route would have told it.
  const withContract = async (status: ConnectionStatus, baseline: ContractSnapshot | undefined) => {
    let contractVerified = Boolean(baseline)
    if (baseline && status.ready) {
      try {
        const liveOnline = await connection.onlineToolDescriptors()
        const diff = compareContracts(baseline.onlineTools, liveOnline)
        contractVerified = liveOnline.length > 0
          && diff.changed.length === 0
          && diff.removed.length === 0
          && diff.added.length === 0
      } catch {
        contractVerified = false
      }
    }
    return {
      ...status,
      ...(process.env.PBC_DESKTOP === '1' && process.platform === 'win32'
        ? { rememberStudio: process.env.PBC_STUDIO_PERSIST_SIGN_IN?.trim() === '1' } : {}),
      contractVerified,
      ...(baseline && contractVerified ? { contractCapturedAt: baseline.capturedAt } : {}),
    }
  }
  const reportStatus = async (status: ConnectionStatus) => withContract(status, await loadContractBaseline().catch(() => undefined))

  app.get('/api/studio/connection', async (_request, response) => {
    const [status, baseline] = await Promise.all([
      connection.status(),
      loadContractBaseline().catch(() => undefined),
    ])
    response.json(await withContract(status, baseline))
  })

  app.post('/api/studio/connection/probe', async (request, response) => {
    request.socket.setTimeout(120_000)
    if (!isEmptyObject(request.body)) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    if (!hooks.contractDirectory) throw new DetailedApiError('STUDIO_MCP_UNAVAILABLE', 'Contract snapshot storage is not configured.')
    const controller = new AbortController()
    const onClose = () => { if (!response.writableEnded) controller.abort() }
    response.on('close', onClose)
    try {
      const result = await connection.runExclusive(async () => {
        await connection.requireReady()
        const previous = await loadContractBaseline().catch(() => undefined)
        const probe = await runProbe({
          connection,
          directory: hooks.contractDirectory!,
          signal: controller.signal,
        })
        if (probe.stage !== 'complete') {
          throw new DetailedApiError('STUDIO_ENVIRONMENT_REQUIRED', 'Sign in and select an allowed environment before verifying the service contract.')
        }
        const difference = previous ? compareContracts(previous.onlineTools, probe.snapshot.onlineTools) : undefined
        return {
          capturedAt: probe.snapshot.capturedAt,
          bridgeVersion: probe.snapshot.bridge.version,
          ring: probe.snapshot.ring,
          ...(probe.snapshot.environment?.type ? { environmentType: probe.snapshot.environment.type } : {}),
          onlineTools: probe.snapshot.onlineTools.map(tool => tool.name),
          fingerprint: probe.snapshot.fingerprint,
          ...(difference ? { difference } : {}),
        }
      }, controller.signal)
      response.json(result)
    } finally {
      response.off('close', onClose)
    }
  })

  app.post('/api/studio/connection/sign-in', async (request, response) => {
    if (!isEmptyObject(request.body)) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    connection.beginSignIn()
    response.status(202).json(await reportStatus(await connection.status()))
  })

  app.post('/api/studio/connection/sign-in/cancel', async (request, response) => {
    if (!isEmptyObject(request.body)) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    connection.cancelSignIn()
    response.json(await reportStatus(await connection.status()))
  })

  app.get('/api/studio/connection/environments', async (request, response) => {
    const raw = request.query.query
    const query = raw === undefined ? undefined : querySchema.safeParse(raw)
    if (query && !query.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    if (request.query.checked === 'true') {
      const listing = await whileConnected(request, response, signal => connection.listEnvironmentsAs(query?.data ?? '', signal))
      response.json({ environments: listing.environments, complete: listing.complete, signInKey: signInKey(listing.identity) })
      return
    }
    response.json({ environments: await connection.listEnvironments(query?.data) })
  })

  app.post('/api/studio/connection/environment', async (request, response) => {
    // Both this and the sign-out wait for their turn behind an action that holds the connection, for at most `LOCK_WAIT_MAX_MS`, and then do
    // their own work, so they are given more than the server's default. A page that has gone while they wait is not served later.
    request.socket.setTimeout(CONNECTION_CHANGE_DEADLINES_MS.environment)
    const parsed = selectionSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    response.json(await reportStatus(await whileConnected(request, response, signal => connection.selectEnvironment(parsed.data.environment, signal, parsed.data.signInKey))))
  })

  app.post('/api/studio/connection/disconnect', async (request, response) => {
    request.socket.setTimeout(CONNECTION_CHANGE_DEADLINES_MS.disconnect)
    if (!isEmptyObject(request.body)) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    // What the session had learned is dropped even when the bridge could not remove a sign-in that it remembered: the sign-out itself happened.
    try {
      await whileConnected(request, response, signal => connection.disconnect(signal))
    } finally {
      hooks.onDisconnected?.()
    }
    response.json(await reportStatus(await connection.status()))
  })

  if (!store) return

  const withDisconnectSignal = async <T>(response: import('express').Response, work: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const controller = new AbortController()
    const onClose = () => { if (!response.writableEnded) controller.abort() }
    response.on('close', onClose)
    try {
      return await work(controller.signal)
    } finally {
      response.off('close', onClose)
    }
  }

  app.post('/api/studio/mcp/collection-support', async (request, response) => {
    const parsed = z.strictObject({
      target: deploymentTarget.pick({environmentId:true, signInKey:true}).optional(),
    }).safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    request.socket.setTimeout(120_000)
    response.setHeader('Cache-Control', 'no-store')
    response.json(await withDisconnectSignal(response, signal => observer.collectionSupport(signal, parsed.data.target)))
  })

  app.post('/api/studio/mcp/case-run',async(request,response)=>{
    response.setHeader('Cache-Control','no-store')
    request.socket.setTimeout(60_000)
    const parsed=z.strictObject({
      processId:jobIdSchema,processVersion:z.int().positive(),companyId:z.string().min(1).max(200),
      reference:z.string().min(1).max(200),stage:z.enum(['baseline','later']),caseId:z.string().regex(/^[a-zA-Z0-9_-]{1,48}$/),
      runId:z.string().regex(/^[a-zA-Z0-9_-]{1,160}$/),signInKey:z.string().regex(/^[a-f0-9]{32}$/),
    }).safeParse(request.body)
    if(!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const {processId,processVersion,companyId,signInKey,runId}=parsed.data
    const resolveCase=()=>{
      const p=store.getProcess(processId)
      if(!p||p.version!==processVersion) throw new ApiError('VERSION_CONFLICT')
      const match=reportedCase({p,b:store.getBlueprint(p.blueprintId),companyId},store.invoiceJournal(processId),parsed.data!)
      if(!match) throw new ApiError('NOT_FOUND')
      return match
    }
    const target=resolveCase()
    const report=await withDisconnectSignal(response,signal=>observer.listWorkflowRuns(target.workflowId,50,{
      signal,expectedSignIn:signInKey,expectedEnvironmentId:target.environmentId,
      allowedWorkflowKeys:new Set([target.environmentId+'/'+target.workflowId]),
    }))
    if(!isDeepStrictEqual(target,resolveCase())) throw new ApiError('VERSION_CONFLICT')
    response.json(compareCaseRun(report,runId,target.events))
  })

  const pendingMaps=new Map<string,{target:BaselineTarget;map:CurrentState;previous:string|null;account:string;expires:number}>()
  app.post('/api/studio/mcp/baseline-preview',async (req,res)=>{
    res.setHeader('Cache-Control','no-store')
    req.socket.setTimeout(60_000)
    const parsed=z.strictObject({target:baselineTarget,previous:z.uuid().nullable(),signInKey:z.string().regex(/^[a-f0-9]{32}$/)}).safeParse(req.body)
    if(!parsed.success)throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const {target,previous,signInKey}=parsed.data
    const check=()=>{
      const history=store.workflowBaselines(target,true)
      if((history[0]?.id ?? null)!==previous)throw new ApiError('VERSION_CONFLICT')
    }
    check()
    const map=await withDisconnectSignal(res,signal=>observer.inspectCurrentState(target.workflowId,target.environmentId,signInKey,signal))
    check()
    const ticket=randomUUID()
    if(pendingMaps.size>=12)pendingMaps.delete(pendingMaps.keys().next().value!)
    pendingMaps.set(ticket,{target,map,previous,account:signInKey,expires:Date.now()+300_000})
    setTimeout(()=>pendingMaps.delete(ticket),300_000).unref()
    res.json({map,ticket})
  })
  app.post('/api/studio/mcp/baseline-save',async (req,res)=>{
    res.setHeader('Cache-Control','no-store')
    const parsed=z.strictObject({ticket:z.uuid(),target:baselineTarget,confirmed:z.literal(true)}).safeParse(req.body)
    if(!parsed.success)throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const {ticket,target}=parsed.data
    const item=pendingMaps.get(ticket)
    pendingMaps.delete(ticket)
    if(!item || JSON.stringify(item.target)!==JSON.stringify(target))throw new ApiError('VERSION_CONFLICT')
    const status=await connection.status()
    if(!status.signedIn || !status.ready || status.signInKey!==item.account || status.environment?.id.toLowerCase()!==target.environmentId ||
      item.expires<=Date.now())throw new ApiError('VERSION_CONFLICT')
    res.json(store.saveWorkflowBaseline(item.target,item.map,item.previous))
  })

  app.post('/api/studio/mcp/current-state',async (request,response)=>{
    response.setHeader('Cache-Control','no-store')
    request.socket.setTimeout(60_000)
    const parsed = z.strictObject({
      workflowId:workflowGuidSchema,environmentId:workflowGuidSchema,signInKey:z.string().regex(/^[a-f0-9]{32}$/),
    }).safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const {workflowId,environmentId,signInKey} = parsed.data
    response.json(await withDisconnectSignal(response,signal=>observer.inspectCurrentState(workflowId,environmentId,signInKey,signal)))
  })

  app.post('/api/studio/mcp/linked-start',async (request,response)=>{
    response.setHeader('Cache-Control','no-store')
    request.socket.setTimeout(60_000)
    const parsed = z.strictObject({
      processId:jobIdSchema,processVersion:z.int().positive(),blueprintVersion:z.int().positive(),workflowId:workflowGuidSchema,
      environmentId:environmentIdQuerySchema,signInKey:z.string().regex(/^[a-f0-9]{32}$/),
    }).safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const {processId,processVersion,blueprintVersion,workflowId,environmentId,signInKey} = parsed.data
    const checkLink = () => {
      const process = store.getProcess(processId)
      if (!process || process.version!==processVersion) throw new ApiError('NOT_FOUND')
      const links=process.workflows.filter(item=>{
        const id = studioWorkflowIdentity(item.url)
        return id?.workflowId===workflowId.toLowerCase() && id.environmentId===environmentId.toLowerCase()
      })
      if (!links.length) throw new ApiError('NOT_FOUND')
      const blueprint=store.getBlueprint(process.blueprintId)
      if (!blueprint || blueprint.version!==blueprintVersion) throw new ApiError('VERSION_CONFLICT')
      if (links.length!==1 || links[0].blueprintVersion!==blueprint.version) return
      const triggers=blueprint.nodes.filter(node=>node.kind==='trigger')
      const plan=triggers[0]?.startPlan
      if (triggers.length===1 && plan?.kind==='finance') return {version:blueprint.version,plan}
    }
    const proposal=checkLink()
    const result = await withDisconnectSignal(response,signal=>observer.inspectStart(workflowId,environmentId,signInKey,signal,proposal))
    if (checkLink()?.version!==proposal?.version) throw new ApiError('VERSION_CONFLICT')
    response.json(result)
  })

  app.get('/api/studio/mcp/inventory', async (request, response) => {
    request.socket.setTimeout(60_000)
    const scope = studioReadScope(request)
    const registeredKeys = new Set<string>()
    for (const process of store.listProcesses()) {
      for (const link of process.workflows) {
        const identity = studioWorkflowIdentity(link.url)
        if (identity) registeredKeys.add(`${identity.environmentId}/${identity.workflowId}`)
      }
    }
    response.json(await withDisconnectSignal(response, signal => observer.listInventory(registeredKeys, { ...scope, signal })))
  })

  app.get('/api/studio/mcp/search', async (request, response) => {
    request.socket.setTimeout(60_000)
    const raw = request.query.query
    const parsed = typeof raw === 'string' ? querySchema.safeParse(raw) : { success: false as const }
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const registeredKeys = new Set<string>()
    for (const process of store.listProcesses()) {
      for (const link of process.workflows) {
        const identity = studioWorkflowIdentity(link.url)
        if (identity) registeredKeys.add(`${identity.environmentId}/${identity.workflowId}`)
      }
    }
    response.json(await withDisconnectSignal(response, signal =>
      observer.searchWorkflowsByDisplayName(parsed.data, registeredKeys, signal),
    ))
  })

  const candidateScope = z.strictObject({
    jobId: z.string().min(1).max(160), workflowId: z.guid(), environmentId: z.guid(),
    signInKey: z.string().regex(/^[a-f0-9]{32}$/),
  })
  const previews = new Map<string, {
    ticket: string; expires: number; workflowId: string; environmentId: string; signInKey: string; revision: string
  }>()
  app.post('/api/studio/mcp/compare-candidate', async (request, response) => {
    const parsed = candidateScope.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const { jobId, workflowId, environmentId, signInKey } = parsed.data
    const { plan, binding, target } = store.interruptedCreation(jobId)
    if (target.environmentId?.toLowerCase() !== environmentId.toLowerCase())
      throw new ApiError('VERSION_CONFLICT')
    const { modelSeriesMap, ...connectionBinding } = binding
    request.socket.setTimeout(105_000)
    response.set('Cache-Control', 'no-store')
    const report = await withDisconnectSignal(response, signal =>
      observer.checkWorkflowDrift(workflowId.toLowerCase(), plan, connectionBinding, {
        expectedEnvironmentId: environmentId.toLowerCase(), candidateName: plan.name,
        fresh: true, requireIdentity: true, reviewAccount: signInKey, modelSeriesMap, signal,
      }))
    store.interruptedCreation(jobId)
    previews.delete(jobId)
    let ticket
    if (report.status === 'aligned' && report.lifecycle === 'draft' && report.revision &&
        report.revision.length <= 160 && report.revision.trim() === report.revision) {
      ticket = randomUUID()
      if (previews.size >= 32) previews.delete(previews.keys().next().value!)
      previews.set(jobId, { ticket, expires: Date.now() + 300_000, workflowId, environmentId,
        signInKey, revision: report.revision })
    }
    response.json({
      jobId, workflowId, environmentId, status: report.status, ticket,
      lifecycle: report.lifecycle ?? 'unknown', checkedAt: report.checkedAt,
    })
  })

  app.post('/api/studio/mcp/restore-link', async (request, response) => {
    const parsed = candidateScope.extend({ ticket: z.uuid(), confirmedWorkflowId: z.guid() }).safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const { jobId, workflowId, environmentId, signInKey, ticket, confirmedWorkflowId } = parsed.data
    const preview = previews.get(jobId)
    if (createInFlight || !preview || preview.ticket !== ticket || preview.expires <= Date.now() ||
        preview.environmentId !== environmentId || preview.workflowId !== workflowId ||
        preview.signInKey !== signInKey || confirmedWorkflowId.toLowerCase() !== workflowId.toLowerCase())
      throw new ApiError('VERSION_CONFLICT')
    previews.delete(jobId)
    const { plan, binding, target } = store.interruptedCreation(jobId)
    if (target.environmentId?.toLowerCase() !== environmentId.toLowerCase()) throw new ApiError('VERSION_CONFLICT')
    const { modelSeriesMap, ...connectionBinding } = binding
    request.socket.setTimeout(225_000)
    response.set('Cache-Control', 'no-store')
    createInFlight = true
    try {
      const completed = await withDisconnectSignal(response, async signal => {
        const options = { expectedEnvironmentId: environmentId.toLowerCase(), modelSeriesMap, signal }
        const read = await author.readBackAndVerify(plan, workflowId.toLowerCase(), {
          ...options, recoverySession: signInKey, connectionBinding,
        })
        if (!read.verification.matches || read.revision !== preview.revision) throw new ApiError('VERSION_CONFLICT')
        const report = await observer.checkWorkflowDrift(workflowId.toLowerCase(), plan, connectionBinding, {
          ...options, candidateName: plan.name, fresh: true, requireIdentity: true, reviewAccount: signInKey,
        })
        if (signal.aborted || report.status !== 'aligned' || report.lifecycle !== 'draft' ||
            report.revision !== preview.revision || preview.expires <= Date.now()) throw new ApiError('VERSION_CONFLICT')
        return store.restoreVerifiedLink(jobId, workflowId.toLowerCase(), preview.revision, read.verification.ownedFieldsHash)
      })
      if (uncertainWriteOwner?.jobId === jobId && connection.acknowledgeUncertainWriteIfReconciled(
        { tool: uncertainWriteOwner.tool, at: uncertainWriteOwner.at }, completed.job.updatedAt,
      )) uncertainWriteOwner = undefined
      response.json(completed)
    } finally {
      createInFlight = false
    }
  })

  app.post('/api/studio/mcp/drift', async (request, response) => {
    request.socket.setTimeout(60_000)
    const parsed = mcpDriftSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const process = store.getProcess(parsed.data.processId)
    if (!process) throw new ApiError('NOT_FOUND')
    const targetEnvironmentId = parsed.data.environmentId.toLowerCase()
    const targetWorkflowId = parsed.data.workflowId.toLowerCase()
    const link = process.workflows.find(item => {
      const id = studioWorkflowIdentity(item.url)
      return id?.environmentId === targetEnvironmentId && id.workflowId === targetWorkflowId
    })
    if (!link) throw new ApiError('NOT_FOUND')
    const { review, deployment } = parsed.data
    const account = review?.signInKey ?? deployment?.signInKey
    const checkCompany = () => {
      if (deployment) {
        const latest = store.getProcess(process.id)
        if (!latest || latest.version !== deployment.processVersion ||
            deployment.environmentId.toLowerCase() !== targetEnvironmentId ||
            !matchesAssignment(store, latest, deployment) ||
            store.getBlueprint(latest.blueprintId)?.version !== deployment.blueprintVersion ||
            link.verification !== 'service-verified' ||
            !latest.workflows.some(w => w.url === link.url && w.verification === 'service-verified' &&
              w.serviceRevision === link.serviceRevision && w.blueprintVersion === link.blueprintVersion))
          throw new ApiError('VERSION_CONFLICT')
      }
      if (!review) return
      const view = store.companyDesign(review.company)
      if (view.fingerprint !== review.fingerprint || (view.history[0]?.version ?? 0) !== review.version ||
          !view.current.processes.some(p => p.id === process.id && p.workflows.some(w =>
            w.environment === targetEnvironmentId && w.workflowId === targetWorkflowId && w.verification === 'service-verified')))
        throw new ApiError('VERSION_CONFLICT')
    }
    checkCompany()
    const jobsPage = store.listStudioDraftJobs(process.id, 1000)
    const matchingJob = jobsPage.jobs.find(job => {
      const id = job.workflowUrl ? studioWorkflowIdentity(job.workflowUrl) : undefined
      return id?.environmentId === targetEnvironmentId && id.workflowId === targetWorkflowId
    })
    const retainedPlan = matchingJob ? store.getStudioDraftPlan(matchingJob.id) : undefined
    const retainedBinding = matchingJob ? store.getStudioDraftBinding(matchingJob.id) : undefined
    if (!retainedPlan || !retainedBinding) throw new ApiError('INVALID_STUDIO_DRAFT')
    const { modelSeriesMap, ...connectionBinding } = retainedBinding
    if ((deployment || review) && (retainedPlan.processId !== process.id || retainedPlan.blueprintId !== process.blueprintId ||
        retainedPlan.blueprintVersion !== link.blueprintVersion)) throw new ApiError('VERSION_CONFLICT')
    if (account) request.socket.setTimeout(105_000)
    const report = await withDisconnectSignal(response, signal =>
      observer.checkWorkflowDrift(targetWorkflowId, retainedPlan, connectionBinding, {
        expectedEnvironmentId: targetEnvironmentId,
        ...(account ? { fresh: true, requireIdentity: true, reviewAccount: account } : {}),
        ...(modelSeriesMap ? { modelSeriesMap } : {}),
        signal,
      }),
    )
    checkCompany()
    const company = review?.company ?? deployment?.company?.id
    if (company && account) {
      if (report.environmentId !== targetEnvironmentId || report.workflowId !== targetWorkflowId ||
          link.verification !== 'service-verified') throw new ApiError('VERSION_CONFLICT')
      store.recordStudioComparison(company,process,link,studioComparison(process.id,link.serviceRevision,report),report.revision)
    }
    response.json(report)
  })

  app.post('/api/studio/mcp/import', async (request, response) => {
    request.socket.setTimeout(60_000)
    const parsed = mcpImportSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    response.json(await withDisconnectSignal(response, signal =>
      observer.importWorkflowBlueprint(parsed.data.workflowId, {
        expectedEnvironmentId: parsed.data.expectedEnvironmentId,
        expectedSignIn: parsed.data.signInKey,
        expectedRevision: parsed.data.expectedRevision,
        signal,
      }),
    ))
  })

  app.post('/api/studio/mcp/eval-cases', (request, response) => {
    const parsed = mcpEvalCasesSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const blueprint = parsed.data.blueprintVersion !== undefined
      ? store.getBlueprintRevision(parsed.data.blueprintId, parsed.data.blueprintVersion)?.snapshot
      : store.getBlueprint(parsed.data.blueprintId)
    if (!blueprint) throw new ApiError('NOT_FOUND')
    response.json(generateEvaluationCasesFromBlueprint(blueprint))
  })

  app.get('/api/studio/mcp/workflows/:workflowId/runs/:runId/diagnostics', async (request, response) => {
    request.socket.setTimeout(60_000)
    const workflowId = workflowGuidSchema.safeParse(request.params.workflowId)
    const runId = runIdParamSchema.safeParse(request.params.runId)
    const rawEnv = request.query.environmentId
    const expectedEnv = rawEnv === undefined
      ? undefined
      : typeof rawEnv === 'string'
        ? workflowGuidSchema.safeParse(rawEnv)
        : { success: false as const }
    if (!workflowId.success || !runId.success || (expectedEnv && !expectedEnv.success)) {
      throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    }
    const allowedWorkflowKeys = new Set<string>()
    for (const process of store.listProcesses()) {
      for (const link of process.workflows) {
        if (link.verification !== 'service-verified') continue
        const identity = studioWorkflowIdentity(link.url)
        if (identity) allowedWorkflowKeys.add(`${identity.environmentId}/${identity.workflowId}`)
      }
    }
    response.json(await withDisconnectSignal(response, signal =>
      evaluator.inspectRunDiagnostics(workflowId.data, runId.data, {
        expectedEnvironmentId: expectedEnv?.data,
        allowedWorkflowKeys,
        signal,
      }),
    ))
  })

  app.get('/api/studio/mcp/capacity', async (request, response) => {
    const scope = studioReadScope(request)
    request.socket.setTimeout(60_000)
    response.json(await withDisconnectSignal(response, signal => observer.readEnvironmentCapacity(signal, scope.expectedEnvironmentId, scope.expectedSignIn)))
  })

  app.get('/api/studio/mcp/models', async (request, response) => {
    const scope = studioReadScope(request)
    request.socket.setTimeout(60_000)
    const result = await withDisconnectSignal(response, signal => observer.readEnvironmentModels(signal, scope.expectedEnvironmentId, scope.expectedSignIn))
    if (result.status === 'live' && result.list) {
      hooks.onEnvironmentModelsObserved?.(result.list)
    }
    response.json(result)
  })

  app.get('/api/studio/mcp/workflows/:workflowId/consumption', async (request, response) => {
    request.socket.setTimeout(60_000)
    const workflowId = workflowGuidSchema.safeParse(request.params.workflowId)
    const startDate = typeof request.query.startDate === 'string' ? request.query.startDate.trim() : ''
    const endDate = typeof request.query.endDate === 'string' ? request.query.endDate.trim() : ''
    const rawEnvironmentId = request.query.environmentId
    const expectedEnvironmentId = rawEnvironmentId === undefined
      ? undefined
      : typeof rawEnvironmentId === 'string'
        ? workflowGuidSchema.safeParse(rawEnvironmentId)
        : { success: false as const }
    if (!workflowId.success || !startDate || !endDate || (expectedEnvironmentId && !expectedEnvironmentId.success)) {
      throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    }
    response.json(await withDisconnectSignal(response, signal =>
      observer.readWorkflowConsumption(workflowId.data, startDate, endDate, {
        expectedEnvironmentId: expectedEnvironmentId?.data,
        signal,
      }),
    ))
  })

  app.get('/api/studio/mcp/workflows/:workflowId/runs', async (request, response) => {
    request.socket.setTimeout(60_000)
    const workflowId = workflowGuidSchema.safeParse(request.params.workflowId)
    if (!workflowId.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const rawLimit = request.query.limit
    if (rawLimit !== undefined && typeof rawLimit !== 'string') throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const limit = rawLimit === undefined ? 25 : Number(rawLimit)
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const allowedWorkflowKeys = new Set<string>()
    for (const process of store.listProcesses()) {
      for (const link of process.workflows) {
        if (link.verification !== 'service-verified') continue
        const identity = studioWorkflowIdentity(link.url)
        if (identity) allowedWorkflowKeys.add(`${identity.environmentId}/${identity.workflowId}`)
      }
    }
    response.json(await withDisconnectSignal(response, signal =>
      observer.listWorkflowRuns(workflowId.data, limit, { signal, allowedWorkflowKeys }),
    ))
  })

  const resolveFreshEnvironmentModels = async (signal?: AbortSignal): Promise<EnvironmentModelList | undefined> => {
    const baseline = await loadContractBaseline()
    if (!baseline?.onlineTools.some(t => t.name === 'get_copilot_studio_skills')) return undefined
    const modelsResult = await observer.readEnvironmentModels(signal)
    if (modelsResult.status === 'live' && modelsResult.list) {
      hooks.onEnvironmentModelsObserved?.(modelsResult.list)
      return modelsResult.list
    }
    return undefined
  }

  app.post('/api/studio/mcp/approval-test',async(request,response)=>{
    response.set('Cache-Control','no-store')
    request.socket.setTimeout(360000)
    const parsed=z.strictObject({
      input:previewRequest,key:z.uuid(),revision:z.string().min(1).max(160),
      confirm:z.union([z.literal('inspect-and-disable'),z.strictObject({
        activateAndDisable:z.literal(true),sendOneTestToSelf:z.literal(true),
      })]),
    }).safeParse(request.body)
    if(!hooks.approvalDrafts || !parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const {input,key,revision,confirm}=parsed.data
    try {
      response.json(await hooks.approvalDrafts.test(input,key,revision,confirm==='inspect-and-disable'))
    } catch {
      response.status(409).json({verified:false})
    }
  })

  app.post(['/api/studio/mcp/approval-preview','/api/studio/mcp/approval-draft'], async (request, response) => {
    response.set('Cache-Control', 'no-store')
    request.socket.setTimeout(180_000)
    const creating = request.path.endsWith('/approval-draft')
    const confirmation = creating ? z.strictObject({input:previewRequest,key:z.uuid(),name:z.string().min(1),confirm:z.literal('create-unpublished')}).safeParse(request.body) : undefined
    if (creating && (!hooks.approvalDrafts || !confirmation?.success)) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const parsed = previewRequest.safeParse(confirmation?.data?.input ?? request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const input = parsed.data
    const process = store.getProcess(input.processId)
    const blueprint = process && store.getBlueprint(process.blueprintId)
    if (!process || !blueprint || !rehearsalGate(blueprint)) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const current = () => {
      store.checkStudioDesign(input.processId)
      return store.getProcess(input.processId)?.version === input.processVersion &&
        store.getBlueprint(process.blueprintId)?.version === input.blueprintVersion
    }
    if (!current()) throw new ApiError('VERSION_CONFLICT')
    const validate = async () => {
      const s = await connection.status()
      if (!s.ready || s.environment?.type?.toLowerCase() !== 'sandbox' ||
          s.signInKey !== input.signInKey || s.environment.id !== input.environment) throw Error()
      const environmentModels = await withDisconnectSignal(response, signal => resolveFreshEnvironmentModels(signal))
      const plan = store.studioPlan(process, blueprint, { includeDecisions:true, environmentModels })
      const result = await author.validateDraft(plan)
      if (!current() || !result.valid || result.environmentId !== input.environment ||
        result.ownedFieldsHash !== input.fingerprint) throw Error()
      return checkApprovalPreview(connection, await loadContractBaseline(), result.payload, input, !!blueprint.bpc)
    }
    try {
      if (confirmation?.success && hooks.approvalDrafts) {
        const updated = await hooks.approvalDrafts.create(input,confirmation.data.key,confirmation.data.name,validate)
        return response.json({process:updated})
      }
      const flow = await validate()
      if (!current()) throw new ApiError('VERSION_CONFLICT')
      response.json({verified:true,draft:await hooks.approvalDrafts?.offer(input,flow)})
    } catch {
      return response.status(409).json({verified:false})
    }
  })

  app.post('/api/studio/mcp/validate', async (request, response) => {
    request.socket.setTimeout(90_000)
    const parsed = mcpValidationSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const { processId, processVersion, blueprintVersion, deployment } = parsed.data
    const currentSelection = () => {
      const process = store.getProcess(processId)
      const blueprint = process && store.getBlueprint(process.blueprintId)
      if (!process || !blueprint) throw new ApiError('NOT_FOUND')
      if (process.version !== processVersion || blueprint.version !== blueprintVersion) {
        throw new ApiError('VERSION_CONFLICT')
      }
      checkDeploymentSelection(store, process, deployment)
      return { process, blueprint }
    }
    currentSelection()
    const envModels = await withDisconnectSignal(response, signal => resolveFreshEnvironmentModels(signal))
    const { process, blueprint } = currentSelection()
    let plan
    try { plan = store.studioPlan(process, blueprint, { includeDecisions: true, environmentModels: envModels }) }
    catch { throw draftPlanFailure(blueprint, store.directory().adoptions.find(a => a.processId === process.id)?.sourceId) }
    const result = await author.validateDraft(plan, { deployment })
    // Local edits can still arrive while Studio holds its connection lock.
    currentSelection()
    response.json({
      valid: result.valid,
      environmentId: result.environmentId,
      environmentName: result.environmentName,
      displayName: result.displayName,
      ownedFieldsHash: result.ownedFieldsHash,
      findings: result.findings,
      plan: {
        name: plan.name,
        processId: plan.processId,
        processVersion: plan.processVersion,
        blueprintId: plan.blueprintId,
        blueprintVersion: plan.blueprintVersion,
        agentCount: plan.agents.length,
        handoffs: result.handoffs,
        coverage: studioCoverage(blueprint, plan),
        decisionCount: plan.decisions?.length ?? 0,
        includedDecisions: (plan.decisions ?? []).map(decision => ({
          sourceNodeId: decision.sourceNodeId,
          ...(decision.rule ? {rule:decision.rule} : {}),
          label: decision.label,
          trueBranchLabel: decision.trueBranchLabel,
          falseBranchLabel: decision.falseBranchLabel,
        })),
        omittedControls: plan.unconfiguredNodeIds.map(nodeId => {
          const node = blueprint.nodes.find(entry => entry.id === nodeId)
          return { nodeId, label: node?.label ?? nodeId, kind: node?.kind ?? 'control' }
        }),
        unconfiguredNodeCount: plan.unconfiguredNodeIds.length,
      },
    })
  })

  app.post('/api/studio/mcp/create', async (request, response) => {
    // Cover bounded validate (60s) + create (90s) + readback (60s) deadlines beyond the default 15s server socket timeout.
    request.socket.setTimeout(240_000)
    if (createInFlight) throw new ApiError('NATIVE_BUSY')
    const parsed = mcpCreateSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const process = store.getProcess(parsed.data.processId)
    const blueprint = process && store.getBlueprint(process.blueprintId)
    if (!process || !blueprint) throw new ApiError('NOT_FOUND')
    if (process.version !== parsed.data.processVersion || blueprint.version !== parsed.data.blueprintVersion) {
      throw new ApiError('VERSION_CONFLICT')
    }
    checkDeploymentSelection(store, process, parsed.data.deployment)
    // Reject exhausted link capacity before making any remote Copilot Studio write.
    if (process.workflows.length >= MAX_PROCESS_WORKFLOW_LINKS) {
      throw new ProcessCatalogError('invalid')
    }
    // Never create a second draft while a previous attempt is active or unverified/unreconciled.
    const history = store.listStudioDraftJobs(process.id, 1000)
    const blockingJob = !history.complete || history.jobs.some(entry =>
      entry.status === 'queued'
      || entry.status === 'running'
      || (entry.status === 'failed' && (!entry.reconciliation || Boolean(entry.workflowUrl))),
    )
    if (blockingJob) {
      throw new ApiError('NATIVE_BUSY')
    }
    // Release an uncertain manage_workflows latch only when the exact job that produced the marker was reconciled by a person.
    if (uncertainWriteOwner) {
      const ownerJob = store.getStudioDraft(uncertainWriteOwner.jobId)
      if (ownerJob?.status === 'failed' && ownerJob.reconciliation?.outcome === 'no-draft-found') {
        connection.acknowledgeUncertainWriteIfReconciled(
          { tool: uncertainWriteOwner.tool, at: uncertainWriteOwner.at },
          ownerJob.reconciliation.reconciledAt,
        )
        if (!connection.uncertainWrite) uncertainWriteOwner = undefined
      }
    }
    const abortController = new AbortController()
    const onDisconnect = () => { if (!response.writableEnded) abortController.abort() }
    response.on('close', onDisconnect)

    createInFlight = true
    let jobId: string | undefined
    try {
      const envModels = await resolveFreshEnvironmentModels(abortController.signal)
      let plan
      try { plan = store.studioPlan(process, blueprint, { includeDecisions: true, environmentModels: envModels }) }
      catch { throw draftPlanFailure(blueprint, store.directory().adoptions.find(a => a.processId === process.id)?.sourceId) }

      const targetScope = targetScopeSchema.safeParse({
        origin: 'https://copilotstudio.microsoft.com',
        environmentId: parsed.data.confirmEnvironmentId.toLowerCase(),
        tenantId: null,
      })
      if (!targetScope.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')

      const job = store.createRetainedStudioDraft({ process, blueprint, plan }, targetScope.data, { environmentModels: envModels })
      jobId = job.id
      store.updateStudioDraft(job.id, { status: 'running', stage: 'Validating and authoring draft through Copilot Studio MCP' })
      // Do not pass cached envModels to createDraft so live availability is re-verified inside the exclusive write lock.
      const draft = await author.createDraft(plan, {
        confirmEnvironmentId: parsed.data.confirmEnvironmentId,
        confirmDisplayName: parsed.data.confirmDisplayName,
        deployment: parsed.data.deployment,
        signal: abortController.signal,
        beforeCreate: (connectionBinding, resolvedModelSeriesMap) => {
          const latestProcess = store.getProcess(parsed.data.processId)
          const latestBlueprint = latestProcess && store.getBlueprint(latestProcess.blueprintId)
          if (!latestProcess || !latestBlueprint) throw new ApiError('NOT_FOUND')
          if (latestProcess.version !== parsed.data.processVersion || latestBlueprint.version !== parsed.data.blueprintVersion) {
            throw new ApiError('VERSION_CONFLICT')
          }
          checkDeploymentSelection(store, latestProcess, parsed.data.deployment)
          if (latestProcess.workflows.length >= MAX_PROCESS_WORKFLOW_LINKS) {
            throw new ProcessCatalogError('invalid')
          }
          store.saveStudioDraftBinding(job.id, {
            ...connectionBinding,
            ...(resolvedModelSeriesMap ? { modelSeriesMap: resolvedModelSeriesMap } : {}),
          })
        },
        onUncertainWrite: (marker) => {
          uncertainWriteOwner = { jobId: job.id, tool: marker.tool, at: marker.at }
        },
        onCreated: (receipt) => {
          store.rememberStudioDraftUrl(job.id, receipt.url)
          store.updateStudioDraft(job.id, { stage: 'Draft created; reading back persisted definition from Copilot Studio MCP' })
        },
      })
      const completed = store.completeServiceVerifiedDraft({
        jobId: job.id,
        name: draft.name,
        url: draft.url,
        serviceRevision: draft.revision,
        ownedFieldsHash: draft.ownedFieldsHash,
        linkedAt: draft.verifiedAt,
      })
      response.status(201).json({ draft, job: completed.job, process: completed.process })
    } catch (error) {
      if (jobId) {
        store.updateStudioDraft(jobId, {
          status: 'failed',
          stage: 'MCP draft authoring did not finish cleanly; verify or reconcile before trying again',
          error: safeError(error).message,
        })
      }
      throw error
    } finally {
      createInFlight = false
      response.off('close', onDisconnect)
    }
  })

  /** The retained authoring plan of a draft, which the drift check compares the live definition with. */
  const retainedPlanOf = (processId: string, environmentId: string, workflowId: string) => {
    const retainedJob = store.listStudioDraftJobs(processId, 1000).jobs.find(job => {
      const identity = job.workflowUrl ? studioWorkflowIdentity(job.workflowUrl) : undefined
      return identity?.environmentId === environmentId && identity.workflowId === workflowId
    })
    const plan = retainedJob ? store.getStudioDraftPlan(retainedJob.id) : undefined
    const binding = retainedJob ? store.getStudioDraftBinding(retainedJob.id) : undefined
    if (!plan || !binding) {
      throw new DetailedApiError('STUDIO_CALL_REFUSED', 'The authoring plan retained for this draft is missing, so it cannot be checked for changes.')
    }
    const { modelSeriesMap, ...connectionBinding } = binding
    return { plan, connectionBinding, modelSeriesMap }
  }

  const retainedPlanIfAny = (...args: Parameters<typeof retainedPlanOf>) => {
    try {
      return retainedPlanOf(...args)
    } catch {
      return undefined
    }
  }

  const linkOf = (process: NonNullable<ReturnType<typeof store.getProcess>>, environmentId: string, workflowId: string) => process.workflows.find(item => {
    const identity = studioWorkflowIdentity(item.url)
    return identity?.environmentId === environmentId && identity.workflowId === workflowId
  })

  app.post('/api/studio/mcp/process-inspection', async (request, response) => {
    const parsed = z.object({ signInKey: z.string().regex(/^[a-f0-9]{32}$/), environment: z.guid(), agentId: z.guid() }).strict().safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    response.set('Cache-Control', 'no-store')
    response.json(await withDisconnectSignal(response, signal => observer.inspectProcess(
      parsed.data.environment.toLowerCase(), parsed.data.agentId.toLowerCase(), parsed.data.signInKey, signal,
    )))
  })

  let pendingProcess: ReturnType<typeof prepareProcess> | undefined
  let reviewGeneration = 0
  let expiry: ReturnType<typeof setTimeout> | undefined
  function clearReview() {
    clearTimeout(expiry)
    pendingProcess = undefined
    return ++reviewGeneration
  }
  const processRoute = (dispatch: boolean): RequestHandler => async (request, response) => {
    request.socket.setTimeout(360_000)
    const approval = dispatch ? pendingProcess : undefined
    if (dispatch) {
      clearReview()
      if (!approval) groupingRefused()
      approval.check(request.body)
      if (createInFlight) throw new ApiError('NATIVE_BUSY')
    }
    const parsed = groupRequest.safeParse(approval ? approval.input : request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const input = parsed.data
    const generation = input.prepareDraft && !dispatch ? clearReview() : reviewGeneration
    const current = () => {
      const process = store.getProcess(input.processId)
      const blueprint = process && store.getBlueprint(process.blueprintId)
      if (!process || !blueprint) throw new ApiError('NOT_FOUND')
      const directory = store.directory()
      const assignment = directory.adoptions.find(a => a.processId === process.id)
      const company = directory.companies.find(c => c.id === assignment?.companyId)
      if ((assignment?.companyId ?? 'shared') !== input.companyId || (assignment && (!company || assignment.blueprintId !== blueprint.id))) {
        throw new ApiError('VERSION_CONFLICT')
      }
      const links = linkedWorkflows(process, blueprint, input)
      const retained = links.map(link => {
        if (publisher.hasUnresolvedPublish(input.environment, link.id)) groupingRefused()
        return retainedPlanOf(process.id, input.environment, link.id)
      })
      return { process, blueprint, company, links, retained }
    }
    const initial = current()
    const agents: AgentReference[] = []
    const refresh = () => {
      const fresh = current()
      if (initial.company?.version !== fresh.company?.version ||
          !isDeepStrictEqual(initial.links, fresh.links) || !isDeepStrictEqual(initial.retained, fresh.retained)) {
        throw new ApiError('VERSION_CONFLICT')
      }
      return workflowGroupingPlan(fresh.process, fresh.blueprint, input, fresh.retained.map(r => r.plan), agents)
    }
    const evaluate = () => withDisconnectSignal(response, async signal => {
      const session = async () => {
        const status = await connection.status(signal)
        if (!status.ready || !status.signInKey || status.environment?.id.toLowerCase() !== input.environment
          || status.environment.type?.toLowerCase() !== 'sandbox') groupingRefused()
        return status.signInKey
      }
      const account = await session()
      const guidance = await observer.checkProcessGuidance(input.environment, signal)
      const verifyWorkflows = async () => {
        for (const [index, link] of initial.links.entries()) {
          const { plan, connectionBinding, modelSeriesMap } = initial.retained[index]
          if (account !== await session()) groupingRefused()
          const report = await observer.checkWorkflowDrift(link.id, plan, connectionBinding, {
            expectedEnvironmentId: input.environment, signal, modelSeriesMap, fresh: true, requireIdentity: true,
          })
          if (report.status !== 'aligned' || report.revision !== link.revision) groupingRefused()
        }
        if (account !== await session()) groupingRefused()
      }
      await verifyWorkflows()
      const selected = input.agents ?? []
      if (selected.length + initial.links.length > 10 ||
          new Set(selected.map(a => a.sourceNodeId)).size !== selected.length ||
          new Set(selected.map(a => a.agentId)).size !== selected.length) groupingRefused()
      for (const {agentId, sourceNodeId} of selected) {
        if (agentId === input.agentId || !initial.retained.some(r => r.plan.agents.some(a => a.sourceNodeId === sourceNodeId))) groupingRefused()
        agents.push(await observer.readAgentReference(input.environment,agentId,account,signal))
      }
      const verifyReferences = async () => {
        for (const agent of agents) {
          const checked = await observer.readAgentReference(input.environment, agent.agentId, account, signal)
          if (checked.fingerprint !== agent.fingerprint) groupingRefused()
        }
        await verifyWorkflows()
      }
      const saved = input.agentId
        ? normalizeProcessReadback(await observer.readProcessDefinition(input.environment, input.agentId, account, signal, input.includeAssetStates), initial.links)
        : undefined
      let performance
      if (input.inspectPerformance && input.agentId && saved) {
        const before = projectWorkflowGroup(initial.process, initial.blueprint, input, initial.retained.map(r => r.plan), agents)
        if (inspectionMatch(compareSavedProcess(before.draft, saved))) {
          const report = await observer.inspectProcess(input.environment, input.agentId, account, signal)
          const after = normalizeProcessReadback(await observer.readProcessDefinition(input.environment, input.agentId, account, signal), initial.links)
          if (after.revision !== saved.revision || !inspectionMatch(compareSavedProcess(before.draft, after))) groupingRefused()
          const { complete, checkedAt, coverage, withinTarget } = report
          performance = { complete, checkedAt, coverage, withinTarget }
        }
      }
      if (input.reconcile) await verifyReferences()
      if (account !== await session()) groupingRefused()
      const { scope, preview } = refresh()
      signal.throwIfAborted()
      const recovery = recoverGrouping(store, scope, account,
        saved && input.agentId ? { ...saved, agentId: input.agentId } : undefined, input.reconcile)
      if (input.prepareDraft) {
        if (!guidance || recovery || connection.uncertainWrite || generation !== reviewGeneration) groupingRefused()
        const target = { ...guidance, companyVersion: initial.company?.version }
        if (approval) return approval.send(connection, observer, target, refresh, verifyReferences, signal)
        pendingProcess = prepareProcess(store, input, { scope, preview }, account, target)
        expiry = setTimeout(clearReview, 180_000)
        expiry.unref()
        return { ...visibleGrouping(preview), review: pendingProcess.review }
      }
      const result = { ...visibleGrouping(preview), ...(recovery ? { recovery } : {}) }
      if (!saved) return result
      return {
        ...result, comparison: compareSavedProcess(preview.draft, saved),
        ...(performance ? { performance } : {}),
        ...(input.includeAssetStates ? { availability: linkedAvailability(saved.definition, saved.assets) } : {}),
      }
    })
    response.setHeader('Cache-Control', 'no-store')
    if (dispatch) createInFlight = true
    try {
      response.json(await evaluate())
    } finally {
      if (dispatch) createInFlight = false
    }
  }
  app.post('/api/studio/mcp/process-preview', processRoute(false))
  app.post('/api/studio/mcp/process-create', processRoute(true))

  // Inspect the saved plan locally. Never substitute a freshly generated workflow.
  app.post('/api/studio/mcp/draft-coverage', (request, response) => {
    const parsed = draftScopeSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const s = parsed.data
    const process = store.getProcess(s.processId)
    const blueprint = process && store.getBlueprint(process.blueprintId)
    if (!process || !blueprint) throw new ApiError('NOT_FOUND')
    const environment = s.confirmEnvironmentId.toLowerCase()
    const workflow = s.workflowId.toLowerCase()
    const link = linkOf(process, environment, workflow)
    if (!link || link.lifecycle !== 'draft' || link.verification !== 'service-verified' || !link.ownedFieldsHash ||
        link.name !== s.confirmWorkflowName || link.serviceRevision !== s.confirmRevision ||
        link.blueprintVersion !== blueprint.version || blueprint.version !== s.blueprintVersion ||
        process.version !== s.processVersion) throw new ApiError('VERSION_CONFLICT')
    const { plan } = retainedPlanOf(process.id, environment, workflow)
    if (plan.processId !== process.id || plan.blueprintId !== blueprint.id || plan.blueprintVersion !== blueprint.version)
      throw new ApiError('VERSION_CONFLICT')
    response.set('Cache-Control', 'no-store')
    response.json(studioCoverage(blueprint, plan))
  })

  app.post('/api/studio/mcp/publish', async (request, response) => {
    // Covers the drift read (45s), the state reads, the publish call (90s), the read-back polling and the final drift read.
    request.socket.setTimeout(360_000)
    if (createInFlight) throw new ApiError('NATIVE_BUSY')
    const parsed = mcpPublishSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const process = store.getProcess(parsed.data.processId)
    const blueprint = process && store.getBlueprint(process.blueprintId)
    if (!process || !blueprint) throw new ApiError('NOT_FOUND')
    if (process.version !== parsed.data.processVersion || blueprint.version !== parsed.data.blueprintVersion) {
      throw new ApiError('VERSION_CONFLICT')
    }
    const environmentId = parsed.data.confirmEnvironmentId.toLowerCase()
    const workflowId = parsed.data.workflowId.toLowerCase()
    const link = linkOf(process, environmentId, workflowId)
    if (!link) throw new ApiError('NOT_FOUND')
    // Only a draft that Composer created and read back through the service is published here, and only at the
    // revision and for the blueprint revision that the person confirmed.
    if (link.verification !== 'service-verified' || !link.serviceRevision || !link.ownedFieldsHash) {
      throw new DetailedApiError('STUDIO_CALL_REFUSED', 'Only a draft that Composer created and verified through the service can be published here.')
    }
    // An earlier attempt at this workflow that was never confirmed comes first. It is what the person has to settle, and a
    // conflict that the attempt itself may have caused, such as a new revision after it went through, must not hide it.
    // Another attempt is only considered after that one was checked, which frees it or records the workflow as published.
    if (publisher.hasUnresolvedPublish(environmentId, workflowId)) {
      throw new DetailedApiError('STUDIO_WRITE_UNCERTAIN', 'An earlier publish of this workflow is unconfirmed. Check it first.')
    }
    if (link.blueprintVersion !== blueprint.version || link.name !== parsed.data.confirmWorkflowName || link.serviceRevision !== parsed.data.confirmRevision) {
      throw new ApiError('VERSION_CONFLICT')
    }
    const confirmedRevision = link.serviceRevision
    const retained = retainedPlanOf(process.id, environmentId, workflowId)
    if (retained.plan.kind !== 'tool-free-review-draft' || retained.plan.processId !== process.id ||
        retained.plan.blueprintId !== blueprint.id || retained.plan.blueprintVersion !== blueprint.version)
      throw new ApiError('VERSION_CONFLICT')
    const checkAgainstPlan = (signal: AbortSignal) => observer.checkWorkflowDrift(workflowId, retained.plan, retained.connectionBinding, {
      expectedEnvironmentId: environmentId,
      ...(retained.modelSeriesMap ? { modelSeriesMap: retained.modelSeriesMap } : {}),
      fresh: true,
      signal,
    })
    /** Runs inside the publisher's exclusive section, right before the approval is consumed: saves made while the service was read are caught here. */
    const recheckConfirmedContext = () => {
      const latestProcess = store.getProcess(process.id)
      const latestBlueprint = latestProcess && store.getBlueprint(latestProcess.blueprintId)
      const latestLink = latestProcess && linkOf(latestProcess, environmentId, workflowId)
      if (!latestProcess || !latestBlueprint || !latestLink
        || latestProcess.version !== parsed.data.processVersion || latestBlueprint.version !== parsed.data.blueprintVersion
        || latestLink.verification !== 'service-verified' || latestLink.lifecycle !== 'draft'
        || latestLink.blueprintVersion !== latestBlueprint.version || latestLink.name !== parsed.data.confirmWorkflowName
        || latestLink.serviceRevision !== parsed.data.confirmRevision) {
        throw new ApiError('VERSION_CONFLICT')
      }
    }

    const abortController = new AbortController()
    const onDisconnect = () => { if (!response.writableEnded) abortController.abort() }
    response.on('close', onDisconnect)
    createInFlight = true
    try {
      const before = await checkAgainstPlan(abortController.signal)
      if (before.status !== 'aligned') {
        throw new DetailedApiError(
          'STUDIO_CALL_REFUSED',
          `The draft no longer matches what Composer created (${before.driftReasons.join('; ') || before.status}). Review it in Copilot Studio and verify it again before publishing.`,
        )
      }
      if (before.revision !== confirmedRevision) {
        throw new DetailedApiError('VERSION_CONFLICT', `The draft is at revision "${before.revision ?? 'unknown'}", not the confirmed "${confirmedRevision}". Review it and confirm again.`)
      }
      // The request is the person's confirmation. It becomes a single-use approval that expires in five minutes and
      // names this environment, this workflow, this revision and this blueprint revision, and nothing else.
      const approvedAtMs = Date.now()
      const approval = createExactScopeApproval({
        id: `approval-${randomUUID()}`,
        operation: 'publish-workflow',
        environmentId,
        workflowId,
        serviceRevision: confirmedRevision,
        blueprintId: blueprint.id,
        blueprintVersion: blueprint.version,
        approvedAt: new Date(approvedAtMs - 1000).toISOString(),
        expiresAt: new Date(approvedAtMs + PUBLISH_APPROVAL_LIFETIME_MS).toISOString(),
        note: `Publish confirmed in the Composer for ${link.name.slice(0, 120).replace(/\p{Cc}/gu, ' ')} at revision ${confirmedRevision.slice(0, 60)}.`,
      }, value => createHash('sha256').update(value).digest('hex'))
      const result = await publisher.publishApproved({
        workflowId,
        expectedEnvironmentId: environmentId,
        expectedRevision: confirmedRevision,
        blueprintId: blueprint.id,
        blueprintVersion: blueprint.version,
        beforeDispatch: recheckConfirmedContext,
        signal: abortController.signal,
      }, approval)

      // The service's publish cannot be pinned to a revision, so what it published is read back and compared with
      // the plan. Only a workflow that still matches is recorded as published and verified.
      const after = await checkAgainstPlan(abortController.signal).catch(() => undefined)
      if (after?.status !== 'aligned') {
        response.json({
          result: { ...result, status: 'published-needs-review', note: 'The workflow is published, but it no longer matches what the Composer created, or that could not be checked. Review it in Copilot Studio. The Composer has not recorded it as verified.' },
          process: store.getProcess(process.id),
        })
        return
      }
      // The workflow is published whatever the catalog says by now, so a catalog that changed while it was being published
      // (the link removed or replaced in another tab) must not hide that outcome behind an error.
      let updated: ReturnType<typeof store.markStudioWorkflowPublished>
      try {
        updated = store.markStudioWorkflowPublished({
          processId: process.id,
          environmentId,
          workflowId,
          serviceRevision: after.revision ?? result.revision ?? confirmedRevision,
        })
      } catch {
        response.json({
          result: { ...result, status: 'published-needs-review', note: 'The workflow is published, but the Composer could not record it because the process or its link changed while it was being published. Reload the process and check the workflow in Copilot Studio.' },
          process: store.getProcess(process.id) ?? process,
        })
        return
      }
      response.json({ result, process: updated })
    } finally {
      createInFlight = false
      response.off('close', onDisconnect)
    }
  })

  // What an unconfirmed publish leaves behind is on record in persistent storage. This lists it, so the panel can offer its
  // recovery again after a reload or an environment switch, and when the process no longer links the workflow. It reads
  // storage only and never calls Copilot Studio.
  app.get('/api/studio/mcp/publish/unresolved', (request, response) => {
    const rawEnvironment = request.query.environmentId
    const environment = typeof rawEnvironment === 'string' ? workflowGuidSchema.safeParse(rawEnvironment) : { success: false as const }
    if (!environment.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const environmentId = environment.data.toLowerCase()
    // Every process that links the workflow, the one that created and verified it first, because links are unique only
    // within a process and a reference in another process must not take the attempt away from the one that owns it.
    const linked = new Map<string, { processIds: string[]; name: string | null; verifiedName: string | null }>()
    for (const process of store.listProcesses()) {
      for (const link of process.workflows) {
        const identity = studioWorkflowIdentity(link.url)
        if (identity?.environmentId !== environmentId) continue
        const entry = linked.get(identity.workflowId) ?? { processIds: [], name: null, verifiedName: null }
        if (link.verification === 'service-verified') {
          entry.processIds.unshift(process.id)
          entry.verifiedName ??= link.name
        } else {
          entry.processIds.push(process.id)
        }
        entry.name ??= link.name
        linked.set(identity.workflowId, entry)
      }
    }
    response.json({
      attempts: publisher.listUnresolved(environmentId).map(attempt => {
        const entry = linked.get(attempt.workflowId)
        return {
          environmentId,
          workflowId: attempt.workflowId,
          at: attempt.at,
          processIds: entry?.processIds ?? [],
          name: entry?.verifiedName ?? entry?.name ?? null,
        }
      }),
    })
  })

  // Settles a publish whose outcome could not be confirmed. It reads and never publishes, so it needs no approval, and it
  // works whatever revision the workflow is now at.
  app.post('/api/studio/mcp/publish/reconcile', async (request, response) => {
    request.socket.setTimeout(240_000)
    if (createInFlight) throw new ApiError('NATIVE_BUSY')
    const parsed = mcpPublishReconcileSchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const process = store.getProcess(parsed.data.processId)
    if (!process) throw new ApiError('NOT_FOUND')
    const environmentId = parsed.data.confirmEnvironmentId.toLowerCase()
    const workflowId = parsed.data.workflowId.toLowerCase()
    const link = linkOf(process, environmentId, workflowId)
    const tracked = link?.verification === 'service-verified'
    // A link removed or replaced while a publish was in flight no longer tracks the workflow, but an attempt that is still
    // unconfirmed has to be settled, because it keeps the session's write latch closed.
    if (!tracked && !publisher.hasUnresolvedPublish(environmentId, workflowId)) {
      if (link) throw new DetailedApiError('STUDIO_CALL_REFUSED', 'Only a draft that Composer created and verified through the service is tracked here.')
      throw new ApiError('NOT_FOUND')
    }
    const abortController = new AbortController()
    const onDisconnect = () => { if (!response.writableEnded) abortController.abort() }
    response.on('close', onDisconnect)
    createInFlight = true
    try {
      const reconciliation = await publisher.reconcile({ workflowId, expectedEnvironmentId: environmentId, signal: abortController.signal })
      let updated = store.getProcess(process.id) ?? process
      let aligned: boolean | null = null
      let recorded = false
      // The comparison with the plan, and the record, need a tracked link and the plan retained for it. Without them the
      // answer is only what the service reports.
      const retained = reconciliation.published && tracked ? retainedPlanIfAny(process.id, environmentId, workflowId) : undefined
      if (retained) {
        const after = await observer.checkWorkflowDrift(workflowId, retained.plan, retained.connectionBinding, {
          expectedEnvironmentId: environmentId,
          ...(retained.modelSeriesMap ? { modelSeriesMap: retained.modelSeriesMap } : {}),
          fresh: true,
          signal: abortController.signal,
        }).catch(() => undefined)
        aligned = after?.status === 'aligned'
        if (after && aligned) {
          // A catalog that changed meanwhile does not take the answer away. It says that it could not record it.
          try {
            updated = store.markStudioWorkflowPublished({
              processId: process.id,
              environmentId,
              workflowId,
              serviceRevision: after.revision ?? reconciliation.revision ?? link?.serviceRevision ?? 'unknown',
            })
            recorded = true
          } catch {
            recorded = false
          }
        }
      }
      response.json({ result: { ...reconciliation, aligned, recorded }, process: updated })
    } finally {
      createInFlight = false
      response.off('close', onDisconnect)
    }
  })

  // Records the revision that a verified draft is at now, when the service says that it still matches the plan that Composer retained for
  // it. A draft that was opened and saved in Copilot Studio moves to a new revision, and a publish names the revision that was recorded.
  // This only reads and records. It publishes nothing and makes no approval: the person confirms a publish at the new revision.
  app.post('/api/studio/mcp/reverify', async (request, response) => {
    request.socket.setTimeout(120_000)
    if (createInFlight) throw new ApiError('NATIVE_BUSY')
    const parsed = mcpReverifySchema.safeParse(request.body)
    if (!parsed.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const process = store.getProcess(parsed.data.processId)
    if (!process) throw new ApiError('NOT_FOUND')
    const environmentId = parsed.data.environmentId.toLowerCase()
    const workflowId = parsed.data.workflowId.toLowerCase()
    const link = linkOf(process, environmentId, workflowId)
    if (!link) throw new ApiError('NOT_FOUND')
    if (link.verification !== 'service-verified' || link.lifecycle !== 'draft' || !link.serviceRevision || !link.ownedFieldsHash) {
      throw new DetailedApiError('STUDIO_CALL_REFUSED', 'Only a draft that Composer created and verified through the service can be verified again here.')
    }
    // An unconfirmed publish of this workflow comes first, as it does for publishing: the draft may be published by now, and a revision
    // that moved because of that attempt must not hide it.
    if (publisher.hasUnresolvedPublish(environmentId, workflowId)) {
      throw new DetailedApiError('STUDIO_WRITE_UNCERTAIN', 'An earlier publish of this workflow is unconfirmed. Check it first.')
    }
    if (link.serviceRevision !== parsed.data.recordedRevision) throw new ApiError('VERSION_CONFLICT')
    const retained = retainedPlanOf(process.id, environmentId, workflowId)
    const recordedRevision = link.serviceRevision
    const abortController = new AbortController()
    const onDisconnect = () => { if (!response.writableEnded) abortController.abort() }
    response.on('close', onDisconnect)
    createInFlight = true
    try {
      const report = await observer.checkWorkflowDrift(workflowId, retained.plan, retained.connectionBinding, {
        expectedEnvironmentId: environmentId,
        ...(retained.modelSeriesMap ? { modelSeriesMap: retained.modelSeriesMap } : {}),
        fresh: true,
        signal: abortController.signal,
      })
      if (report.status !== 'aligned') {
        throw new DetailedApiError(
          'STUDIO_CALL_REFUSED',
          `The draft no longer matches what Composer created (${report.driftReasons.join('; ') || report.status}). Review it in Copilot Studio. Nothing was recorded.`,
        )
      }
      // A revision that the process record would refuse could never be confirmed later, so it is not recorded.
      const liveRevision = report.revision
      if (!liveRevision || liveRevision.length > 160) {
        throw new DetailedApiError('STUDIO_CALL_REFUSED', 'The revision that Copilot Studio reports for the draft could not be read or cannot be recorded. Nothing was recorded.')
      }
      const updated = store.recordStudioDraftRevision({
        processId: process.id,
        environmentId,
        workflowId,
        previousRevision: recordedRevision,
        serviceRevision: liveRevision,
      })
      response.json({
        draft: {
          environmentId,
          workflowId,
          previousRevision: recordedRevision,
          revision: liveRevision,
          changed: liveRevision !== recordedRevision,
          checkedAt: report.checkedAt,
        },
        process: updated,
      })
    } finally {
      createInFlight = false
      response.off('close', onDisconnect)
    }
  })

  app.post('/api/studio/mcp/verify/:jobId', async (request, response) => {
    request.socket.setTimeout(90_000)
    if (createInFlight) throw new ApiError('NATIVE_BUSY')
    if (!isEmptyObject(request.body)) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')
    const id = jobIdSchema.safeParse(request.params.jobId)
    if (!id.success) throw new ApiError('INVALID_STUDIO_CONNECTION_REQUEST')

    const abortController = new AbortController()
    const onDisconnect = () => { if (!response.writableEnded) abortController.abort() }
    response.on('close', onDisconnect)

    createInFlight = true
    let resumedJobId: string | undefined
    try {
      const { job, plan } = store.resumeStudioDraft(id.data)
      resumedJobId = job.id
      const identity = job.workflowUrl ? studioWorkflowIdentity(job.workflowUrl) : undefined
      const retainedBinding = store.getStudioDraftBinding(job.id)
      if (!identity || !job.workflowUrl || !retainedBinding) throw new ProcessCatalogError('invalid')
      const { modelSeriesMap, ...connectionBinding } = retainedBinding
      store.updateStudioDraft(job.id, { status: 'running', stage: 'Re-reading persisted draft from Copilot Studio MCP' })
      const readback = await author.readBackAndVerify(plan, identity.workflowId, {
        expectedEnvironmentId: identity.environmentId,
        connectionBinding,
        ...(modelSeriesMap ? { modelSeriesMap } : {}),
        signal: abortController.signal,
      })
      if (!readback.verification.matches) {
        throw new ApiError('STUDIO_CALL_FAILED')
      }
      const verifiedAt = new Date().toISOString()
      const revision = readback.revision ?? '1'
      const completed = store.completeServiceVerifiedDraft({
        jobId: job.id,
        name: plan.name,
        url: job.workflowUrl,
        serviceRevision: revision,
        ownedFieldsHash: readback.verification.ownedFieldsHash,
        linkedAt: verifiedAt,
      })
      response.json({
        draft: {
          workflowId: identity.workflowId,
          environmentId: identity.environmentId,
          environmentName: readback.environmentName,
          url: job.workflowUrl,
          name: plan.name,
          revision,
          lifecycle: 'draft',
          verification: 'service-verified',
          ownedFieldsHash: readback.verification.ownedFieldsHash,
          verifiedAt,
        },
        job: completed.job,
        process: completed.process,
      })
    } catch (error) {
      if (resumedJobId) {
        store.updateStudioDraft(resumedJobId, {
          status: 'failed',
          stage: 'Retained MCP draft verification failed',
          error: safeError(error).message,
        })
      }
      throw error
    } finally {
      createInFlight = false
      response.off('close', onDisconnect)
    }
  })
}
