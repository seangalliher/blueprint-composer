import { expectation,type CheckReceipt } from '../../src/domain/invoice-check-receipt.js'
import { readRegistration } from '../erp-mcp.js'
import { SwitchCheckError } from './invoice-replay.js'
import { fixedFrequency, validateSchedule } from './schedule-check.js'
import { payablesEvents } from './payables-events.js'
import { checkColumns, compileLedgerCheck, ledgerEvidence } from './ledger-check.js'
import { ledgerScope, ledgerSelection, type LedgerScope } from '../../src/domain/ledger-check.js'
import { inspectFinance } from './finance-discovery.js'
import { financeTarget } from '../../src/domain/finance-discovery.js'
import { randomUUID, createHash } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { isDeepStrictEqual as equal } from 'node:util'
import type { Express } from 'express'
import { z } from 'zod'
import { createExactScopeApproval } from '../../src/domain/service-evaluation.js'
import { procedureContextSchema, procedureDefaults, studioWorkflowIdentity } from '../../src/domain/process-catalog.js'
import { matchesStructure, structureSchema } from '../../src/domain/source-structure.js'
import { modelApprovals } from '../../src/domain/procedure-approvals.js'
import { parseRequirementDocument } from '../../src/domain/blueprint.js'
import { REPO_ROOT } from '../paths.js'
import type { BlueprintStore } from '../store.js'
import type { StudioConnection } from './connection.js'
import { assertUsedToolsUnchanged, unwrapMcpEnvelope, type ContractSnapshot } from './contract.js'
import { bridgeStatus } from './bridge.js'
import { StudioMcpEvaluator } from './evaluate.js'
import { compileInvoiceCheck } from './invoice-note.js'
import { invoicePilot, buildMappedStudioPlan } from './invoice-pilot.js'
import { approvedPublishGrants, approvedTestExecutionGrants, type Grant } from './policy.js'
import { StudioMcpPublisher } from './publish.js'

export const pilotGrants: readonly Grant[] = [
  ...approvedPublishGrants, ...approvedTestExecutionGrants,
  { tool: 'discover_resources', actions: ['get_operation_schema', 'resolve_parameter_values', 'resolve_dynamic_schema'], sideEffect: 'read' },
  { tool: 'manage_workflows', actions: ['set_enabled'], sideEffect: 'publish' },
]
const str = z.string().min(1)
const targetSchema = z.object({ environment: str, signInKey: str, account: str, company: str, order: str, invoice: str }).strict()
const ledgerRequest = financeTarget.extend({ selection: ledgerScope })
const token = z.object({ id: str }).strict()
const definition = z.object({ actions: z.unknown() }).passthrough()
const revision = z.object({ workflowId: str, revision: str })
const details = revision.extend({ environmentId: str, displayName: str, editUrl: str, definition, connections: z.unknown() })
const summary = z.object({ summary: z.object({ state: str, workflowId: str, displayName: str }) })
function runEvidence(environmentId: string, workflowId: string, runId?: string) {
  const sameId = (expected: string) => str.refine(value => value.toLowerCase() === expected.toLowerCase())
  const identity = z.object({
    environmentId: sameId(environmentId).optional(),
    workflowId: sameId(workflowId).optional(),
  })
  const execution = identity.extend({ runId: runId ? z.literal(runId).optional() : str.optional() })
  return {
    history: identity.extend({ items: z.array(identity.extend({ runId: runId ? z.literal(runId) : str, status: str })) }),
    actions: execution.extend({ actions: z.array(execution.extend({ actionName: str, status: str })) }),
  }
}
const sop = () => readFileSync(join(REPO_ROOT, 'samples/process-documents/source-to-pay/invoice-exception-triage.md'), 'utf8')
const strip = (value: Record<string, unknown>) => ({ ...value, metadata: undefined })
function ensure(value: unknown): asserts value {
  if (!value) throw new Error('Guide check failed')
}

type RunAction = { actionName: string; status: string }

// A partial list cannot establish uniqueness or the absence of earlier activity.
export function requireCompletePage(value: unknown) {
  if (!value || typeof value !== 'object') return
  const page = value as Record<string, unknown>
  for (const key of ['hasMore', 'truncated', 'isTruncated']) {
    ensure(page[key] == null || page[key] === false)
  }
  for (const key of ['nextLink', '@odata.nextLink', 'continuationToken', 'nextPageToken', 'nextCursor']) {
    ensure(page[key] == null || page[key] === '')
  }
}

function confirmed(actions: RunAction[], key: string, expected: string) {
  const matches = actions.filter(a => a.actionName === key)
  return matches.length === 1 && matches[0]?.status === expected
}

export function markerEvidence(actions: RunAction[]): 'present' | 'absent' | undefined {
  const reads = ['Invoice', 'Status', 'Order', 'Existing', 'Check_request_passed', 'Check_identity_passed', 'Check_marker_passed']
  if (!reads.every(key => confirmed(actions, key, 'Succeeded'))) return
  const allowed = new Set([...reads, 'Already_recorded', 'No_prior_note', 'Check_duplicate',
    ...['Check_request', 'Check_identity', 'Check_marker'].flatMap(k => [k, k + '_passed', k + '_stop'])])
  if (new Set(actions.map(a => a.actionName)).size !== actions.length || actions.some(a =>
    !allowed.has(a.actionName) || (a.status !== 'Succeeded' && a.status !== 'Skipped') ||
    (a.actionName.endsWith('_stop') ? a.status !== 'Skipped' :
      !['Already_recorded','No_prior_note'].includes(a.actionName) && a.status !== 'Succeeded'))) return
  const present = confirmed(actions,'Already_recorded','Succeeded')
  const absent = confirmed(actions,'No_prior_note','Succeeded')
  return present === absent ? undefined : present ? 'present' : 'absent'
}

export function triageEvidence(actions:RunAction[]){
  const required=['Check_sample_passed','Receipts','Check_receipts_passed']
  const optional=['Check_sample','Check_receipts','Route_review']
  const branches=['Confirm_delivery','Review_receipt']
  const stops=['Check_sample_stop','Check_receipts_stop']
  const extra=new Set([...required,...optional,...branches,...stops])
  if(new Set(actions.map(a=>a.actionName)).size!==actions.length ||
    !required.every(key=>confirmed(actions,key,'Succeeded')))return
  for(const {actionName:key,status} of actions){
    if(!extra.has(key))continue
    if(stops.includes(key)?status!=='Skipped':status!=='Succeeded' && !(branches.includes(key) && status==='Skipped'))return
  }
  const marker=markerEvidence(actions.filter(a=>!extra.has(a.actionName)))
  const missing=confirmed(actions,'Confirm_delivery','Succeeded')
  if(!marker || missing===confirmed(actions,'Review_receipt','Succeeded'))return
  return {marker,routing:missing?'confirmDelivery':'reviewReceipt'} as const
}

type ReviewedConnection = { connectorId: string; connectionId: string; reference: string }
export async function invoiceConnections(environmentName: string, discover: (key:string,args?:object)=>Promise<unknown>, expected?: ReviewedConnection[]) {
  const { connections } = z.object({ connections: z.array(z.object({
    connectorId: str, connectionId: str, connectionReferenceLogicalName: z.string().nullish(), isOwner: z.boolean(), status: str,
  }).passthrough()) }).parse(await discover('list_connections'))
  const bindings = connections.map(x => ({ ...x, connectionReferenceLogicalName: x.connectionReferenceLogicalName ?? '' }))
  const connectorId = 'shared_dynamicsax'
  const operationId = 'GetItems'
  const selected = [connectorId].map(id => {
    const matches = bindings.filter(x => x.connectorId === id && x.isOwner && x.status === 'Connected')
    const binding = matches[0]
    ensure(matches.length === 1 && binding?.connectionReferenceLogicalName)
    return { connectorId: id, connectionId: binding.connectionId, reference: binding.connectionReferenceLogicalName }
  })
  if (expected) ensure(equal(expected, selected))
  const connectionId = selected[0]!.connectionId
  const schema = await discover('get_operation_schema', { connectorId, operationId }) as {
    result: { Properties: { InputsDefinition: { properties: { dataset: Record<string, unknown> } } } } }
  const descriptor = schema.result.Properties.InputsDefinition.properties.dataset['x-ms-dynamic-list']
  ensure(descriptor)
  const lookup = await discover('resolve_parameter_values', { connectorId, operationId, connectionId, descriptor, parameterValues: {} })
  const dataset = environmentName.toLowerCase() + '.operations.dynamics.com'
  ensure(z.object({ result: z.object({ value: z.array(z.object({ value: str })) }) }).parse(lookup).result.value.some(x => x.value === dataset))
  return {bindings, dataset, selected}
}

export function registerGuide(app: Express, store: BlueprintStore, c: StudioConnection | undefined,
  baseline: () => Promise<ContractSnapshot | undefined>, directory: string) {
  const marker = join(directory, 'guided-operation.json')
  let busy = false
  const drain = async () => { while (busy) await pause(200) }
  const session = randomUUID()
  const referenceFor = (bytes: Buffer) => createHash('sha256').update(session).update(bytes).digest('hex')
  app.get('/api/guide/recovery', (_, res) => {
    res.set('Cache-Control', 'no-store')
    if (!existsSync(marker)) return res.json({ pending: false })
    const bytes = readFileSync(marker)
    let operation = 'workflow change'
    let name: string | undefined
    let url: string | undefined
    try {
      const entry = JSON.parse(bytes.toString('utf8'))
      if (entry.operation === 'create' || entry.operation === 'test') {
        operation = entry.operation === 'create' ? 'draft creation' : 'activation and test'
        if (typeof entry.name === 'string' && /^(?:PBC Finance marker check|Company Composer invoice check) [a-f0-9]{8}$/.test(entry.name)) name = entry.name
        if (entry.operation === 'test' && typeof entry.url === 'string' && studioWorkflowIdentity(entry.url)) {
          url = new URL(entry.url).href
        }
      }
    } catch { /* A truncated journal still requires manual reconciliation. */ }
    return res.json({ pending: true, busy, operation, name, url, reference: busy ? undefined : referenceFor(bytes) })
  })
  app.post('/api/guide/recovery/acknowledge', (req,res) => {
    res.set('Cache-Control', 'no-store')
    if (busy || req.body?.checkedInStudio !== true || !existsSync(marker) ||
      req.body.reference !== referenceFor(readFileSync(marker))) {
      return res.status(409).json({ message: 'Refresh and check the current operation in Studio before continuing.' })
    }
    unlinkSync(marker)
    return res.json({ pending: false })
  })
  app.get('/api/guide', (_, response) => response.json({ source: sop(), enabled: Boolean(c), bridge: bridgeStatus().state }))
  app.post('/api/guide/company-invoice-rule',(req,response)=>{
    const input=z.strictObject({company:z.uuid(),version:z.int().positive(),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),
      process:z.string().min(1).max(160),percent:z.union([z.literal(1),z.literal(2)])}).safeParse(req.body)
    if(!input.success) return response.status(400).json({message:'Check the saved company and invoice rule.'})
    try { response.json(store.alignInvoice(sop(),input.data)) }
    catch(error) {
      if(error instanceof SwitchCheckError)return response.status(409).json({code:'INVOICE_CHECK_FAILED',message:error.message})
      response.status(409).json({message:'Check the saved design and both invoice variants before switching.'})
    }
  })
  app.post('/api/guide/invoice-alternative', (req,response)=>{
    const input=z.strictObject({strict:z.boolean(),version:z.int().positive(),blueprintVersion:z.int().positive(),targetVersion:z.int().nonnegative()}).safeParse(req.body)
    if(!input.success)return response.status(400).json({message:'Review the saved invoice process.'})
    const {strict,version,blueprintVersion,targetVersion}=input.data
    response.json(store.invoiceAlternative(sop(),strict,version,blueprintVersion,targetVersion))
  })
  app.post('/api/guide/save', (req, response) => {
    const { source, title, strictPrice, structure, approvals, context } = z.object({ context: procedureContextSchema.optional(), approvals: z.array(z.strictObject({step:z.number().int().min(1).max(200),role:str.max(160),action:str.max(240)})).min(1).max(200).optional(), structure: structureSchema.optional(), source: str.max(200000), title: str.max(300), strictPrice: z.boolean().optional() }).parse(req.body)
    if (!matchesStructure({ text: source, structure })) return response.status(400).json({ message: 'Source structure does not match its text. Reimport the original document.' })
    const isSample = source.replaceAll('\r\n', '\n').trim() === sop().replaceAll('\r\n', '\n').trim()
    if (context && isSample) return response.status(400).json({message:'The invoice pilot uses its own process details.'})
    if (approvals && (isSample || structure)) return response.status(400).json({message:'Approval routes require a reviewed procedure table.'})
    if (strictPrice && !isSample) return response.status(400).json({ message: 'This policy requires the reviewed invoice example.' })
    if (isSample) {
      const { process, blueprint } = invoicePilot(source, undefined, undefined, strictPrice)
      const current = store.getProcess(process.id)
      const saved = store.getBlueprint(blueprint.id)
      ensure(!current || saved)
      buildMappedStudioPlan(current ?? process, saved ?? blueprint, { includeDecisions: true })
      if (!saved) store.saveEditedBlueprint(blueprint)
      if (!current) store.saveProcess(process)
      response.json({ pilot: !strictPrice, name: process.name, processId: process.id })
    } else {
      const parsed = parseRequirementDocument(title, source, structure)
      const draft = approvals ? modelApprovals(parsed, approvals) : parsed
      if (!draft) return response.status(400).json({message:'Check the approval steps and roles against the procedure table.'})
      const id = 'guided-' + randomUUID()
      store.saveStartingDesign({ blueprint: { ...draft, id }, process: { id, version: 1, name: draft.name, ...(context ?? procedureDefaults),
        blueprintId: id, workflows: [] } })
      response.json({ pilot: false, name: draft.name, processId: id })
    }
  })
  app.post('/api/finance/discovery', async (req, res) => {
    req.socket.setTimeout(180000)
    res.set('Cache-Control', 'no-store')
    const input = financeTarget.safeParse(req.body)
    if (!input.success) return res.status(400).json({ message: 'Check the Finance URL and sandbox selection.' })
    if (!c || busy || existsSync(marker)) return res.status(409).json({ message: 'Open a connected sandbox in the desktop app and finish any pending operations first.' })
    busy = true
    let message = 'Check the sandbox, Studio account and connector contract before continuing.'
    try {
      return res.json(await inspectFinance(c, baseline, input.data, requireCompletePage, m => { message = m }))
    } catch {
      return res.status(409).json({ message })
    } finally {
      busy = false
    }
  })
  app.post('/api/finance/check-history', (req,res) => {
    res.set('Cache-Control','no-store')
    const input = ledgerScope.safeParse(req.body)
    if (!input.success) return res.status(400).json({message:'Select a saved company design.'})
    return res.json(store.financeHistory(input.data))
  })
  app.post('/api/finance/last-check', (req,res) => {
    res.set('Cache-Control','no-store')
    const input = ledgerScope.safeParse(req.body)
    if (!input.success) return res.status(400).json({message:'Select a saved company design.'})
    return res.json({receipt:store.latestFinanceCheck(input.data) ?? null})
  })
  if (!c) return drain
  const call = async (action: string, parameters: object = {}, tool = 'manage_workflows') => {
    await c.clearReadCache()
    const result = await c.callOnlineTool(tool, { action, parameters, responseMode: 'inline' }, { timeoutMs: 90000 })
    const data = unwrapMcpEnvelope(result.json)
    ensure(!result.isError && !data.failed)
    if (action === 'list_connections' && (data.payload as {connectionsComplete?:boolean})?.connectionsComplete === false)
      throw Error('Incomplete connection list')
    if (['list_connections', 'list_runs', 'list_run_actions', 'resolve_parameter_values', 'get_operation_schema'].includes(action)) {
      requireCompletePage(result.json)
      requireCompletePage(data.payload)
    }
    return data.payload
  }
  const discover = (key: string, args?: object) => call(key, args, 'discover_resources')
  const guard = async (target: Pick<z.infer<typeof targetSchema>, 'environment'|'account'|'signInKey'>, cleanup = false) => {
    const s = await c.status()
    const env = s.environment
    ensure(s.ready && !s.signingIn && s.environmentAllowed !== false && s.signInKey === target.signInKey && s.account === target.account && env?.id === target.environment && env.type?.toLowerCase() === 'sandbox')
    // Keep same-target deactivation available if maker rights change after activation.
    if (!cleanup) ensure(!env.isDefault && env.canAuthor !== false)
    const b = await baseline()
    ensure(b)
    assertUsedToolsUnchanged(b.onlineTools, await c.onlineToolDescriptors(), ['manage_workflows', 'discover_resources'])
    return env
  }
  app.post('/api/guide/check-schedule',async (req,res)=>{
    res.set('Cache-Control','no-store')
    const input = targetSchema.pick({environment:true,account:true,signInKey:true})
      .extend({frequency:fixedFrequency}).strict().safeParse(req.body)
    if (!input.success || busy || existsSync(marker)) return res.status(409).json({message:'Check the sandbox and any pending changes.'})
    busy = true
    try {
      const target = input.data
      const report = await c.runExclusive(async () => {
        const env = await guard(target)
        const result = await validateSchedule(target.frequency,payload=>call('validate',payload))
        ensure((await guard(target)).name === env.name)
        return result
      })
      return res.json(report)
    } catch {
      return res.status(409).json({message:'Studio could not verify this interval.'})
    } finally {
      busy = false
    }
  })
  app.post('/api/finance/payables-events', async (req,res) => {
    res.set('Cache-Control','no-store')
    const input = targetSchema.pick({environment:true,account:true,signInKey:true})
      .extend({event:str.max(512).optional()}).strict().safeParse(req.body)
    if (!input.success || busy || existsSync(marker)) return res.status(409).json({message:'Check the sandbox and any pending changes.'})
    busy = true
    try {
      const target = input.data
      const report = await c.runExclusive(async () => {
        const env = await guard(target)
        const result = await payablesEvents(env,target.event,discover,requireCompletePage)
        ensure((await guard(target)).name === env.name)
        return result
      })
      return res.json(report)
    } catch {
      return res.status(409).json({message:'Check the selected sandbox, Finance instance and owned connection.'})
    } finally {
      busy = false
    }
  })
  const record = () => {
    const process = store.getProcess('procure-to-pay-invoice-review')
    const blueprint = process && store.getBlueprint(process.blueprintId)
    ensure(process && blueprint)
    return { process, blueprint }
  }
  let stage = ''
  async function validate(input: unknown) {
    const target = targetSchema.parse(input)
    await c!.runExclusive(() => guard(target))
    const { process, blueprint } = record()
    stage = 'Check the reviewed AP blueprint.'
    const plan = buildMappedStudioPlan(process, blueprint, { includeDecisions: true })
    return c!.runExclusive(async () => {
      const env = await guard(target)
      stage = 'Check your Finance connection and the matching Finance hostname.'
      const {bindings, dataset, selected} = await invoiceConnections(env.name, discover)
      const flow = compileInvoiceCheck(bindings, { company: target.company, invoice: target.invoice, order: target.order, dataset })
      flow.displayName = 'PBC Finance marker check ' + randomUUID().slice(0, 8)
      stage = 'Studio could not verify the workflow. Check the connection and invoice identifiers.'
      const check = z.object({ valid: z.literal(true), findings: z.array(z.unknown()).max(0), definition, connections: z.unknown() })
        .parse(await call('validate', flow))
      ensure(equal(check.connections, flow.connections) && equal(strip(check.definition), strip(flow.definition)))
      return { target, flow, plan, dataset, selected, snapshot: { process, blueprint } }
    })
  }
  function currentLedger(selection: LedgerScope) {
    return equal(ledgerSelection(store.companyDesign(selection.id), selection.afterSetup), selection)
  }
  async function validateLedger(input:unknown) {
    const target = ledgerRequest.parse(input)
    const scope = target.selection
    return c!.runExclusive(async () => {
      const env = await guard(target)
      stage = 'Reopen the saved company and confirm the matching sandbox and Finance hostname.'
      ensure(scope.environment.toLowerCase() === target.environment.toLowerCase() && currentLedger(scope))
      const {bindings, dataset, selected} = await invoiceConnections(env.name, discover)
      ensure(dataset === target.host && target.environment === env.id)
      stage = 'Confirm Finance exposes the required company and ledger fields.'
      await checkColumns(dataset, selected[0]!.connectionId, discover, target.environment, scope.preflight)
      const flow = compileLedgerCheck(scope, dataset, bindings)
      stage = 'Studio did not validate this exact Finance comparison.'
      const check = z.object({valid:z.literal(true), findings:z.array(z.unknown()).max(0), definition, connections:z.unknown()})
        .parse(await call('validate',flow))
      ensure(equal(check.connections,flow.connections) && equal(strip(check.definition),strip(flow.definition)))
      ensure(currentLedger(scope))
      return {target, flow, dataset, selected, scope, plan:{blueprintId:'ledger-'+scope.id,blueprintVersion:scope.version}}
    })
  }
  type BoundCheck={
    investigate?:true
    binding:Awaited<ReturnType<BlueprintStore['invoiceBinding']>>
    target:z.infer<typeof targetSchema>
    selected:ReviewedConnection[]
    flow:ReturnType<typeof compileInvoiceCheck>
    dataset:string
    plan:{blueprintId:string;blueprintVersion:number}
    receipt?:CheckReceipt
    expected?:z.infer<typeof expectation>
  }
  type Review = Awaited<ReturnType<typeof validate>> | Awaited<ReturnType<typeof validateLedger>> | BoundCheck
  const unchanged = async (r:Review) => {
    if('binding' in r){
      const {selection,process,blueprintVersion}=r.binding
      const {version,fingerprint,id:company}=selection
      return equal(r.binding,await store.invoiceBinding({company,process,version,fingerprint,blueprintVersion},readRegistration(directory)))
    }
    return 'scope' in r ? currentLedger(r.scope) : equal(record(),r.snapshot)
  }
  const recheck = async (r: Review) => {
    const env = await guard(r.target)
    stage = 'Check that the reviewed Finance connection is still available. Validate again.'
    const current = await invoiceConnections(env.name, discover, r.selected)
    ensure(current.dataset === r.dataset)
    if ('scope' in r) {
      ensure(currentLedger(r.scope))
      await checkColumns(r.dataset, current.selected[0]!.connectionId, discover, r.target.environment, r.scope.preflight)
    }
  }
  let review: Review | undefined
  let draft: z.infer<typeof details> | undefined
  let next = ''
  let expires = 0

  const verify = async (r: Review, ref: z.infer<typeof revision>) => {
    const back = details.parse(await call('get_definition', { workflowId: ref.workflowId }))
    const identity = studioWorkflowIdentity(back.editUrl)
    ensure(identity && identity.workflowId === ref.workflowId.toLowerCase() && identity.environmentId === r.target.environment.toLowerCase())
    ensure(back.revision === ref.revision && back.workflowId === ref.workflowId && back.environmentId === r.target.environment
      && back.displayName === r.flow.displayName && equal(strip(back.definition), strip(r.flow.definition))
      && equal(back.connections, r.flow.connections))
    return back
  }
  async function test(r: Review, d: z.infer<typeof details>) {
    const { workflowId, environmentId, displayName } = d
    const scope = { workflowId, expectedEnvironmentId: environmentId, expectedRevision: d.revision,
      blueprintId: r.plan.blueprintId, blueprintVersion: r.plan.blueprintVersion }
    const approve = (operation: 'publish-workflow' | 'run-workflow-test') => createExactScopeApproval({
      operation, workflowId, environmentId, serviceRevision: scope.expectedRevision,
      blueprintId: scope.blueprintId, blueprintVersion: scope.blueprintVersion, id: randomUUID(),
      approvedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 180000).toISOString(),
      note: 'scope' in r ? (r.scope.preflight ? 'Operator confirmed one sandbox preflight and deactivation.'
        : 'Operator confirmed one sandbox company and ledger check followed by deactivation.')
        : 'binding' in r && r.investigate ? 'Operator confirmed one sandbox missing receipt and duplicate check followed by deactivation.'
        : 'Operator confirmed one sandbox duplicate check followed by deactivation.',
    }, x => createHash('sha256').update(x).digest('hex'))
    await c!.runExclusive(async () => {
      await recheck(r)
      await verify(r, d)
      ensure(await unchanged(r))
      stage = 'Could not confirm an empty run history. Check the draft in Studio before continuing.'
      ensure(!store.getStudioUncertainTestStart(environmentId.toLowerCase() + '/' + workflowId.toLowerCase()))
      ensure(!runEvidence(environmentId, workflowId).history.parse(await call('list_runs', { workflowId })).items.length)
      if('binding' in r)ensure(await unchanged(r))
    })
    let checkpoint:ReturnType<BlueprintStore['beginInvoiceAttempt']>|undefined
    if('binding' in r){
      stage='Could not reserve this test against its saved draft. Check Studio before continuing.'
      ensure(r.receipt && r.expected)
      checkpoint=store.beginInvoiceAttempt(r.receipt,r.expected)
    }
    let evidenceRun: string | undefined
    let comparison: ReturnType<typeof ledgerEvidence>
    let routing:NonNullable<CheckReceipt['run']>['routing']='binding' in r && r.investigate?'unknown':undefined
    let observed:'present'|'absent'|'unknown'='unknown'
    let duplicate = false
    let disabled = false
    let outcome = 'Check the run history in Studio before trying again.'
    try {
      stage = 'Studio could not confirm activation. Verify the workflow state before continuing.'
      const pub = await new StudioMcpPublisher(c!, baseline, undefined, store).publishApproved(scope, approve('publish-workflow'))
      ensure(pub.state === 'Activated' && pub.revision && pub.workflowId.toLowerCase() === workflowId.toLowerCase()
        && pub.environmentId.toLowerCase() === environmentId.toLowerCase())
      scope.expectedRevision = pub.revision
      await c!.runExclusive(async () => {
        await recheck(r)
        await verify(r, { workflowId, revision: scope.expectedRevision })
        if ('scope' in r || 'binding' in r) ensure(await unchanged(r))
      })
      const evaluator = new StudioMcpEvaluator(c!, baseline, undefined, store)
      checkpoint?.({executionRequested:new Date().toISOString()})
      const start = await evaluator.executeApprovedTestRun({ ...scope, triggerInputs: { caseDetails: 'scope' in r ? (r.scope.preflight ? 'PREFLIGHT/' : 'LEDGER/') + r.scope.entity : 'CHECK/' + r.target.invoice } },
        approve('run-workflow-test')).catch(() => undefined)
      ensure(start?.status === 'matched' && start.runId && start.workflowId.toLowerCase() === workflowId.toLowerCase()
        && start.environmentId.toLowerCase() === environmentId.toLowerCase()
        && (!start.executedRevision || start.executedRevision === scope.expectedRevision))
      const evidence = runEvidence(environmentId, workflowId, start.runId)
      for (let i = 0; i < 20; i++) {
        const run = await c!.runExclusive(async () => {
          await guard(r.target)
          const list = evidence.history.parse(await call('list_runs', { workflowId })).items
          ensure(list.length <= 1)
          const item = list[0]
          if (!item || !['Succeeded', 'Failed', 'Cancelled', 'Canceled', 'TimedOut'].includes(item.status)) return
          const { actions } = evidence.actions.parse(await call('list_run_actions', { workflowId, runId: item.runId }))
          return { actions, item }
        })
        if (run) {
          evaluator.reconcileUncertainTestStart(environmentId, workflowId)
          await c!.runExclusive(async () => {
            await guard(r.target)
            await verify(r, { workflowId, revision: scope.expectedRevision })
          })
          if ('scope' in r) {
            evidenceRun = start.runId
            comparison = run.item.status === 'Succeeded' && currentLedger(r.scope) ? ledgerEvidence(run.actions, r.scope.preflight) : undefined
            outcome = comparison ? (r.scope.preflight ? 'Preflight complete. Visibility alone cannot confirm a free code or authorize creation.'
              : 'Compared one company and ledger. Finance was read only.')
              : 'No confirmed comparison. Review the run in Studio. Missing records and permissions can look alike.'
            break
          }
          const successful=run.item.status==='Succeeded'
          const evidence=successful && routing ? triageEvidence(run.actions) : undefined
          const finding=routing ? evidence?.marker : successful ? markerEvidence(run.actions) : undefined
          if(evidence)routing=evidence.routing
          if('binding' in r){
            evidenceRun=start.runId
            observed=finding ?? 'unknown'
            checkpoint?.({observed,routing})
          }
          duplicate = finding === 'present'
          const failed = run.actions.find(x => x.status === 'Failed')
          if (duplicate) outcome = 'Existing internal note confirmed. Finance was read only.'
          else {
            outcome = failed ? 'The workflow failed at ' + failed.actionName + '. Inspect the run in Studio.'
              : finding === 'absent'
                ? 'No matching note found.' : 'Duplicate check inconclusive. Inspect run history.'
          }
          break
        }
        if (i === 19) throw Error('Run did not complete within the check window.')
        await pause(2500)
      }
    } finally {
      stage = 'Verify deactivation in Studio immediately. Do not repeat the test.'
      await c!.runExclusive(async () => {
        await guard(r.target, true)
        const state = async () => {
          const s = summary.parse(await call('get_summary', { workflowId })).summary
          ensure(s.workflowId === workflowId && s.displayName === displayName)
          return s.state
        }
        if (await state() === 'Activated') await call('set_enabled', { workflowId, enabled: false }).catch(() => undefined)
        for (let i = 0; i < 8; i++) {
          if (await state() === 'Draft') { disabled = true; break }
          await pause(1500)
        }
      })
      if (disabled) {
        stage = 'Workflow disabled. Inspect the run in Studio before another check.'
        checkpoint?.({disabledAt:new Date().toISOString()})
      }
    }
    ensure(disabled)
    if('binding' in r){
      ensure(evidenceRun && r.expected && r.receipt)
      const run={id:evidenceRun,revision:scope.expectedRevision,checked:new Date().toISOString(),
        expected:r.expected,observed,routing,disabled:true as const}
      store.recordInvoiceCheck({...r.receipt,run})
      return {duplicate,disabled,outcome,run}
    }
    return { duplicate, disabled, outcome, ...(comparison ? { comparison, runId: evidenceRun, revision: scope.expectedRevision, checkedAt: new Date().toISOString() } : {}) }
  }
  // Keep a lost response recoverable without sending a second cloud request.
  let last: { id: string; url: string; result?: Awaited<ReturnType<typeof test>>; message?: string } | undefined
  app.post('/api/guide/result', async (req, res) => {
    const parsed = token.safeParse(req.body)
    if (!last || !parsed.success || parsed.data.id !== last.id) return res.status(404).json({ message: 'Check Studio for the last workflow state.' })
    return res.json({ url: last.url, result: last.result, message: last.message, pending: !last.result && !last.message })
  })
  app.post('/api/guide/:step', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    req.socket.setTimeout(480000)
    if (existsSync(marker)) return res.status(409).json({ message: 'Check the previous operation in Studio before continuing.' })
    if (busy) return res.status(409).json({ message: 'Another check is in progress.' })
    busy = true
    stage = 'Check the selected sandbox and reopen the guide.'
    try {
      if(req.params.step==='company-invoice-validate'){
        next=''
        draft=undefined
        stage='Check the invoice identifiers, company revision and Finance mapping.'
        const reference=z.string().regex(/^[a-zA-Z0-9_-]{1,30}$/)
        const input=financeTarget.extend({
          company:z.uuid(),process:str.max(160),version:z.int().positive(),fingerprint:z.string().length(64),
          blueprintVersion:z.int().positive(),invoice:reference,order:reference,investigate:z.literal(true).optional(),
        }).parse(req.body)
        const bind=()=>store.invoiceBinding(input,readRegistration(directory))
        stage='Review the original invoice blueprint, setup receipts and company dependencies. Compare all four Finance settings again within 15 minutes.'
        const binding=await bind()
        const {selection,target}=binding
        stage='Choose the matching Studio sandbox and Finance connection.'
        ensure(input.environment.toLowerCase()===target.environment.toLowerCase() && input.host===target.host)
        const result=await c.runExclusive(async()=>{
          const env=await guard(input)
          ensure(env.name.toLowerCase()+'.operations.dynamics.com'===target.host)
          const {bindings,dataset,selected}=await invoiceConnections(env.name,discover)
          ensure(dataset===target.host && equal(binding,await bind()))
          const flow=compileInvoiceCheck(bindings,{dataset,company:selection.entity,invoice:input.invoice,order:input.order},input.investigate)
          flow.displayName='Company Composer invoice check '+randomUUID().slice(0,8)
          stage='Studio did not confirm the exact Finance-only check.'
          const validated=z.object({valid:z.literal(true),findings:z.array(z.unknown()).max(0),definition,connections:z.unknown()})
            .parse(await call('validate',flow))
          ensure(equal(validated.connections,flow.connections) && equal(strip(validated.definition),strip(flow.definition)))
          await guard(input)
          await invoiceConnections(env.name,discover,selected)
          ensure(equal(binding,await bind()))
          return {binding,investigate:input.investigate,target:{...input,company:selection.entity},flow,dataset,selected,
            plan:{blueprintId:binding.blueprint,blueprintVersion:binding.blueprintVersion}}
        })
        review=result
        next=randomUUID()
        expires=Date.now()+900000
        return res.json({id:next,name:result.flow.displayName,entity:selection.entity,host:result.dataset,
          reference:result.selected[0]!.reference,version:selection.version,investigate:result.investigate})
      }
      if (req.params.step === 'ledger-validate') {
        next = ''
        draft = undefined
        const checked = await validateLedger(req.body)
        review = checked
        next = randomUUID()
        expires = Date.now() + 900000
        return res.json({id:next,name:checked.flow.displayName,dataset:checked.dataset,selection:checked.scope})
      }
      if (req.params.step === 'validate') {
        next = ''
        draft = undefined
        review = await validate(req.body)
        next = randomUUID()
        expires = Date.now() + 900000
        return res.json({ id: next, name: review.flow.displayName, dataset: review.dataset,
          marker: 'PBC TEST ' + review.target.invoice })
      }
      ensure(review && next && Date.now() < expires)
      const r = review
      const ledger = 'scope' in r
      const bound='binding' in r
      const prefix=bound?'company-invoice-':ledger?'ledger-':''
      if(bound){
        ensure(req.params.step===prefix+(draft?'test':'create'))
        const consent=token.extend({confirm:z.literal(draft?'activate-run-disable':'create-draft')})
        if(draft){
          const data=consent.extend({expected:expectation,expectMissingReceipt:z.literal(true).optional()}).parse(req.body)
          ensure(data.expectMissingReceipt===r.investigate && (!r.investigate || data.expected==='absent'))
          ensure(data.id===next && r.receipt)
          r.expected=data.expected
        }else ensure(consent.parse(req.body).id===next)
      }else ensure(token.parse(req.body).id===next)
      next = ''
      if (req.params.step === prefix+'create' && !draft) {
        draft = await c.runExclusive(async () => {
          await recheck(r)
          ensure(await unchanged(r))
          stage = 'Check Studio for the named draft before creating another.'
          writeFileSync(marker, JSON.stringify({ operation: 'create', id: randomUUID(), name: r.flow.displayName }), { flag: 'wx', flush: true })
          const created = revision.parse(await call('create', r.flow))
          return verify(r, created)
        })
        if(bound){
          const {selection,process,blueprintVersion}=r.binding
          r.receipt={investigate:r.investigate,company:selection.id,process,version:selection.version,fingerprint:selection.fingerprint,
            blueprintVersion,entity:selection.entity,environment:selection.environment,url:draft.editUrl,
            draftRevision:draft.revision,created:new Date().toISOString()}
          store.recordInvoiceCheck(r.receipt)
        }else if (!('scope' in r)) {
          const current = record()
          ensure(equal(current, r.snapshot))
          const process = store.saveProcess({ ...current.process, workflows: [...current.process.workflows,
            { name: draft.displayName, url: draft.editUrl, blueprintVersion: r.plan.blueprintVersion,
              lifecycle: 'draft', verification: 'user-linked', linkedAt: new Date().toISOString() }] })
          r.snapshot = { ...current, process }
        }
        next = randomUUID()
        unlinkSync(marker)
        return res.json({ id: next, url: draft.editUrl })
      }
      ensure(req.params.step === prefix+'test' && draft)
      writeFileSync(marker, JSON.stringify({ operation: 'test', id: randomUUID(), name: draft.displayName, url: draft.editUrl }), { flag: 'wx', flush: true })
      last = { id: req.body.id, url: draft.editUrl }
      // Keep long sandbox reads independent of the original HTTP connection.
      if (ledger) res.status(202).json({pending:true})
      try {
        last.result = await test(r, draft)
        if (last.result.disabled) unlinkSync(marker)
        if ('scope' in r && 'comparison' in last.result && last.result.comparison && last.result.disabled) {
          const { comparison, revision, runId, checkedAt } = last.result
          try {
            store.recordFinanceCheck({selection:r.scope,host:r.dataset,workflow:draft.editUrl,
              comparison,revision,runId,checkedAt,disabled:true})
          } catch {
            last.result.outcome += ' Receipt not saved. Download this result before closing Review.'
          }
        }
        if (ledger) return
        return res.json(last.result)
      } catch (err) {
        last.message = stage
        if (ledger) return
        throw err
      }
    } catch (err) {
      console.warn('Guided pilot', stage, err instanceof z.ZodError ? err.issues.slice(0, 3).map(i => i.path) : (err as Error).stack?.split('\n')[1])
      return res.status(409).json({ message: stage })
    } finally {
      busy = false
    }
  })
  return drain
}
