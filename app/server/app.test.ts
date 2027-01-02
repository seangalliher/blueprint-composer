import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request as httpRequest, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import ExcelJS from 'exceljs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatalogParseResult } from '../src/domain/catalog.js'
import type { Blueprint, BootstrapData, GenerationJob } from '../src/domain/contracts.js'
import { blueprintJsonSchema, validateBlueprint } from '../src/domain/blueprint.js'
import { initialProcessCatalog, workflowAlignment, type ManagedProcess } from '../src/domain/process-catalog.js'
import { illustrative } from '../src/domain/process-comparison.js'
import { seedScenario } from '../src/domain/recovery.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { extractLocalBlueprint, updateBlueprintPersistence, updateProcessNode } from '../src/ui/workbench.js'
import * as finance from './erp-mcp.js'
import type { ErpResult } from '../src/domain/erp-mcp.js'
import { prerequisiteSession } from './test-support/prerequisite-session.js'
import { ledgerSelection } from '../src/domain/ledger-check.js'
import type { CompanyView } from '../src/domain/company-design.js'
import { createApp, type AppRuntime } from './app.js'
import type { BlueprintGenerator } from './generator.js'
import { probeStudioDraftAccess, StudioDraftTarget, type StudioAuthor } from './studio-author.js'
import { TEST_WORKFLOW_URL, testBlueprint, testRequest } from './test-fixtures.js'
import { MAX_CATALOG_BYTES, MAX_CATALOG_JSON_BYTES, MAX_JSON_BYTES } from './validation.js'

interface HttpResult {
  status: number
  headers: IncomingHttpHeaders
  text: string
  data: unknown
}

const realDomainServices = { blueprintJsonSchema, getSeedBlueprints, seedScenario, validateBlueprint }

describe('local Express API', () => {
  let directory: string
  let runtimes: AppRuntime[]
  let servers: Server[]

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'pbc-api-test-'))
    runtimes = []
    servers = []
  })

  afterEach(async () => {
    for (const server of servers) {
      server.closeAllConnections()
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    }
    for (const runtime of runtimes) await runtime.close()
    rmSync(directory, { recursive: true, force: true })
  })

  async function startTestBackend(TEST_ONLY_generator?: BlueprintGenerator, env: NodeJS.ProcessEnv = {}, studioAuthor?: StudioAuthor,
    testSession?: typeof prerequisiteSession) {
    const runtime = createApp(realDomainServices, {
      dataDirectory: directory,
      env: TEST_ONLY_generator ? { COPILOT_GENERATOR_URL: TEST_WORKFLOW_URL, ...env } : env,
      ...(TEST_ONLY_generator ? { TEST_ONLY: { generator: TEST_ONLY_generator, cleanupMs: 25, studioAuthor } } : {}),
      ...(testSession ? { TEST_ONLY: { prerequisiteSession: testSession } } : {}),
    })
    runtimes.push(runtime)
    const server = createServer(runtime.app)
    servers.push(server)
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
    const port = (server.address() as AddressInfo).port
    const send = (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}): Promise<HttpResult> => new Promise((resolveResponse, rejectResponse) => {
      const payload = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body)
      const request = httpRequest({
        hostname: '127.0.0.1', port, path, method,
        headers: { Host: `127.0.0.1:${runtime.configuration.port}`, Connection: 'close', ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      }, (response) => {
        const chunks: Buffer[] = []
        response.on('data', (chunk: Buffer) => chunks.push(chunk))
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          resolveResponse({ status: response.statusCode!, headers: response.headers, text, data: text ? JSON.parse(text) as unknown : undefined })
        })
      })
      request.setTimeout(3000, () => request.destroy(new Error('Test HTTP deadline exceeded.')))
      request.on('error', rejectResponse)
      request.end(payload)
    })
    return { runtime, server, send }
  }

  it('isolates Finance test sign-in and still requires a new review for each prerequisite request', async () => {
    const target = {host:'demo.operations.dynamics.com', companyId:'DAT', sandbox:true,
      tenantId:crypto.randomUUID(), clientId:crypto.randomUUID(), environment:crypto.randomUUID()}
    const login = vi.fn(async () => ({username:'test@example.invalid', tenant:target.tenantId,
      token:'fake-secret', expiresAt:Date.now() + 3_600_000}))
    const read = vi.fn(async () => ({companyVisible:false, ledgerVisible:false, currency:true, calendar:true, ledger:true}))
    const {send} = await startTestBackend(undefined, {PBC_DESKTOP:'1', PORT:'48995', PBC_DEV_ORIGINS:''}, undefined,
      (select, load, shutdown) => prerequisiteSession(select, load, shutdown, login, read))
    const headers = {Origin:'http://127.0.0.1:48995'}
    const company = {name:'North', entity:'NW02', country:'US', owner:'Controller', currency:'USD',
      calendar:'Fiscal', ledger:'Shared', paths:['Record to report'], id:'core-finance', version:1}
    await send('/api/finance/mapping','POST',{action:'save', target, approved:true},headers)
    const saved = await send('/api/company-blueprints/core-finance/mapped','POST',{target, company},headers)
    const view = await send('/api/company-design/' + (saved.data as {id:string}).id)
    const scope = ledgerSelection(view.data as CompanyView)
    const post = async (command: object) => {
      const result = await send('/api/erp-mcp','POST',command,headers)
      expect(result.headers['cache-control']).toBe('no-store')
      expect(result.text).not.toContain('fake-secret')
      return result.data as ErpResult
    }
    for (let i = 0; i < 2; i++) {
      const review = await post({action:'prepare', scope})
      if (review.state !== 'review') throw Error()
      const wait = await post({action:'connect', scope, key:review.key})
      if (wait.state !== 'waiting') throw Error()
      const ready = await post({action:'status', id:wait.id})
      if (ready.state !== 'confirm') throw Error()
      expect(read).toHaveBeenCalledTimes(i)
      const command = {action:'prerequisites', id:wait.id, confirmation:ready.confirmation}
      expect((await post(command)).state).toBe('references')
      expect((await post(command)).state).toBe('stopped')
    }
    expect(login).toHaveBeenCalledOnce()
    expect(read).toHaveBeenCalledTimes(2)
  })

  it.each(['prerequisites', 'invoiceRecords', 'invoiceCollisions', 'inspect', 'inspectLedger', 'compare', 'create', 'ledger'])('keeps a slow %s response open past the desktop idle limit', async action => {
    const check = vi.fn(async () => {
      await new Promise(resolve => setTimeout(resolve, 350))
      return { state:'references' as const, observed:{ companyVisible:false, ledgerVisible:false, currency:true, calendar:true, ledger:true }, checkedAt:new Date().toISOString() }
    })
    const session = vi.spyOn(finance, 'erpSession').mockReturnValueOnce(check)
    try {
      const { server, send, runtime } = await startTestBackend()
      server.setTimeout(100, socket => socket.destroy())
      const origin = 'http://127.0.0.1:' + runtime.configuration.port
      const result = await send('/api/erp-mcp', 'POST', { action }, { Origin:origin })
      expect(result.status).toBe(200)
      expect(result.data).toMatchObject({ state:'references', observed:{ currency:true } })
      expect(result.headers['cache-control']).toBe('no-store')
      expect(check).toHaveBeenCalledTimes(1)
      expect(server.timeout).toBe(100)
    } finally {
      session.mockRestore()
    }
  })

  it('rejects attempts to pass a company key, observations or a verdict to the journal check',async()=>{
    const {send}=await startTestBackend()
    for (const extra of [{publicKey:'local'}, {trace:{source:'observed'}}, {verified:true}, {receipt:null}]) {
      const result=await send('/api/invoice-journal/sample/check','POST',{
        reference:'10000000-1000-4000-8000-000000000001',cohort:'baseline',...extra,
      })
      expect(result.status).toBe(400)
      expect(result.headers['cache-control']).toBe('no-store')
      expect(result.data).toEqual({code:'INVALID_INVOICE_RECEIPT'})
    }
  })

  it('requires an explicit Studio check to clear a persisted operation after restart', async () => {
    writeFileSync(join(directory, 'guided-operation.json'), JSON.stringify({ operation: 'test', url: 'private' }))
    const { send } = await startTestBackend()
    const read = async () => {
      const reply = await send('/api/guide/recovery')
      return { ...reply, data: reply.data as { reference: string; name?: string; url?: string; operation: string } }
    }
    const acknowledge = (reference?: string) => send('/api/guide/recovery/acknowledge','POST',{ checkedInStudio:true, reference })
    const first = await read()
    expect(first.data).toMatchObject({ pending:true, busy:false, operation:'activation and test' })
    expect(JSON.stringify(first.data)).not.toContain('private')
    expect((await acknowledge()).status).toBe(409)
    expect(first.headers['cache-control']).toBe('no-store')
    expect((await send('/api/guide/recovery/acknowledge','POST',{reference:first.data.reference})).status).toBe(409)
    const replace = (value: string) => writeFileSync(join(directory, 'guided-operation.json'), value)
    replace(JSON.stringify({ operation:'create', name:'PBC Finance marker check abcdef12' }))
    expect((await acknowledge(first.data.reference)).status).toBe(409)
    const second = await read()
    expect(second.data.name).toBe('PBC Finance marker check abcdef12')
    replace(JSON.stringify({operation:'create',name:'Company Composer invoice check 12abcdef'}))
    expect((await read()).data.name).toBe('Company Composer invoice check 12abcdef')
    replace(JSON.stringify({operation:'create',name:'Company Composer invoice check 12abcdef private'}))
    expect((await read()).data.name).toBeUndefined()
    replace(JSON.stringify({ operation:'test', url:TEST_WORKFLOW_URL, id:'attempt-1' }))
    const third = await read()
    expect(third.data.url).toBe(TEST_WORKFLOW_URL)
    replace(JSON.stringify({ operation:'test', url:TEST_WORKFLOW_URL, id:'attempt-2' }))
    expect((await acknowledge(third.data.reference)).status).toBe(409)
    expect((await read()).data.url).toBe(TEST_WORKFLOW_URL)
    replace(JSON.stringify({ operation:'test', url:TEST_WORKFLOW_URL + '?private', name:'private' }))
    expect(JSON.stringify((await read()).data)).not.toContain('private')
    replace('{')
    const damaged = await read()
    expect(damaged.data.operation).toBe('workflow change')
    expect((await acknowledge(second.data.reference)).status).toBe(409)
    expect((await acknowledge(damaged.data.reference)).status).toBe(200)
    expect((await acknowledge(damaged.data.reference)).status).toBe(409)
    expect((await send('/api/guide/recovery')).data).toEqual({ pending:false })
  })

  it('opens a clean library without downloading the catalog', async () => {
    const { send } = await startTestBackend()
    const local = await send('/api/bpc/local')
    expect(local.status).toBe(200)
    expect(local.data).toEqual([])
  })

  it('does not create an arbitrary catalog row from client text', async () => {
    const { send } = await startTestBackend()
    expect((await send('/api/bpc/start','POST',{ id:'75.50.020.000', owner:'AP', steps:'Check invoices' })).status).toBe(400)
  })

  it('creates an independent executable invoice alternative and refuses stale or extra inputs',async()=>{
    const {send}=await startTestBackend()
    const {source}=(await send('/api/guide')).data as {source:string}
    const compare=(patch:object={})=>send('/api/guide/invoice-alternative','POST',{strict:false,version:1,blueprintVersion:1,targetVersion:0,...patch})
    expect((await compare()).status).toBe(409)
    await send('/api/guide/save','POST',{title:'Example',source})
    expect((await compare({version:2})).status).toBe(409)
    expect((await compare({threshold:3})).status).toBe(400)
    const saved=await compare()
    expect(saved.status).toBe(200)
    expect((await compare()).status).toBe(409)
    const {buildMappedStudioPlan}=await import('./studio-mcp/invoice-pilot.js')
    for(const strict of [true,false]){
      const result=await compare({strict:!strict,targetVersion:1})
      expect(result.status).toBe(200)
      const {process,blueprint}=result.data as ReturnType<typeof import('./studio-mcp/invoice-pilot.js').invoicePilot>
      expect(process.workflows).toEqual([])
      expect(process.version).toBe(1)
      expect(buildMappedStudioPlan(process,blueprint,{includeDecisions:true}).decisions?.[0].rule)
        .toBe(strict?'invoice-line-strict-v1':'invoice-line-v1')
    }
    const original=(saved.data as {process:ManagedProcess}).process
    const workflows=[{name:'Existing workflow',url:TEST_WORKFLOW_URL,blueprintVersion:1,linkedAt:'2000-01-01T00:00:00.000Z',lifecycle:'draft',verification:'user-linked'}]
    const linked=await send('/api/process-catalog','POST',{...original,workflows})
    expect(linked.status).toBe(200)
    expect((await compare({targetVersion:1})).status).toBe(409)
    expect((await compare({targetVersion:2})).data).toMatchObject({process:{version:2,workflows:[{url:TEST_WORKFLOW_URL}]}})
    expect((await compare({strict:true,version:2,targetVersion:1})).data).toMatchObject({process:{workflows:[]}})
    expect((await send('/api/process-catalog','POST',{...linked.data as ManagedProcess,ownerRole:'Different reviewer'})).status).toBe(200)
    expect((await compare({targetVersion:3})).status).toBe(409)
  })

  it('saves only the selected business context alongside a local procedure',async()=>{
    const { send } = await startTestBackend()
    const { source } = (await send('/api/guide')).data as { source:string }
    const context={businessArea:' Order to cash ',ownerRole:'Returns lead',
      outcome:{description:'Resolve returns earlier',metric:'First review resolution rate',direction:'increase'}}
    const body={title:'Returns',source:'1. Check evidence.',context}
    for(const invalid of [{...context,ownerRole:' '},{...context,workflows:[]},{...context,outcome:{...context.outcome,direction:'unknown'}}]){
      expect((await send('/api/guide/save','POST',{...body,context:invalid})).status).toBe(422)
    }
    expect((await send('/api/guide/save','POST',{...body,source})).status).toBe(400)
    const result=await send('/api/guide/save','POST',body)
    expect(result.status).toBe(200)
    const { processId }=result.data as {processId:string}
    const catalog=(await send('/api/process-catalog')).data as ManagedProcess[]
    expect(catalog.find(p=>p.id===processId)).toMatchObject({...context,businessArea:'Order to cash',workflows:[]})
  })

  it('keeps custom procedures local and installs the reviewed invoice process idempotently', async () => {
    const { send } = await startTestBackend()
    const { source, enabled } = (await send('/api/guide')).data as { source: string; enabled: boolean }
    expect(enabled).toBe(false)
    const save = (text: string) => send('/api/guide/save', 'POST', { title: 'Example', source: text })
    const custom = '1. Check a document.\n2. Record feedback.'
    const first = (await save(custom)).data as { processId: string }
    const second = (await save(custom)).data as { processId: string }
    for (const result of [first, second]) {
      expect(result).toMatchObject({ pilot: false, processId: expect.stringMatching(/^guided-/) })
    }
    expect(first.processId).not.toBe(second.processId)
    expect((await save(source)).data).toMatchObject({ pilot: true })
    for (let i = 0; i < 2; i++) {
      const alternate = await send('/api/guide/save', 'POST', { title: 'Example', source, strictPrice: true })
      expect(alternate.data).toMatchObject({ pilot: false, name: expect.stringContaining('1%') })
    }
    expect((await send('/api/guide/save', 'POST', { title: 'Other', source: '1. Other.', strictPrice: true })).status).toBe(400)
    expect((await save(source)).data).toMatchObject({ pilot: true })
    expect((await send('/api/guide/test', 'POST', {})).status).toBe(404)
  })

  async function catalogUpload(idHeader = 'Process Sequence ID') {
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('Processes')
    sheet.addRow([idHeader, 'Title', 'Level', 'Products', 'Catalog status', 'Microsoft references'])
    sheet.addRow(['01', 'Receive material', 1, 'Supply Chain', 'Active', 'https://learn.microsoft.com/example'])
    sheet.addRow(['01.10', 'Legacy receiving', 2, 'Supply Chain', 'Deleted', 'javascript:alert(1)'])
    sheet.addRow(['02', { formula: '"Invented workflow"', result: 'Invented workflow' }, 1, 'Finance', 'Active'])
    return { filename: 'synthetic-catalog.xlsx', workbookBase64: Buffer.from(await workbook.xlsx.writeBuffer()).toString('base64') }
  }

  describe('process catalog', () => {
    it('creates and polls a native draft job before exposing the verified process link', async () => {
      const nativeUrl = TEST_WORKFLOW_URL.replace(/2$/, '3')
      const author: StudioAuthor = { accessValidation: 'at-authoring', create: vi.fn(async (plan, context) => {
        const target = new StudioDraftTarget({ workflowUrl: TEST_WORKFLOW_URL, browserEndpoint: 'http://127.0.0.1:9223' }, [])
        context.beforeCreate(await probeStudioDraftAccess(target, context.signal, () => target.listingUrl, async () => ({ inventoryReadable: true, newWorkflowCount: 1, newWorkflowVisible: true, newWorkflowEnabled: true })))
        context.onCreated(nativeUrl)
        return { url: nativeUrl, name: plan.name, createdAt: new Date().toISOString(), sourceNodeIds: plan.agents.map(agent => agent.sourceNodeId), kind: plan.kind, verified: true }
      }) }
      const generator = { generate: vi.fn(async () => testBlueprint()) }
      const { send, runtime } = await startTestBackend(generator, {}, author)
      expect((await send('/api/studio-drafts')).data).toEqual({ available: true, busy: false })
      const process = initialProcessCatalog(getSeedBlueprints())[2]
      const request = { processId: process.id, processVersion: process.version, blueprintVersion: 1 }
      expect((await send('/api/studio-drafts', 'POST', { ...request, publish: true })).status).toBe(422)
      for (const field of ['plan', 'includedRoles', 'costUncertainty', 'requiredConsent', 'accessValidation', 'authentication', 'authorization', 'canProceed']) {
        expect((await send('/api/studio-drafts', 'POST', { ...request, [field]: true })).status).toBe(422)
      }
      expect((await send('/api/studio-drafts', 'POST', { processId: process.id, blueprintVersion: 1 })).status).toBe(422)
      expect((await send('/api/studio-drafts', 'POST', { ...request, processVersion: 99 })).status).toBe(409)
      const queued = await send('/api/studio-drafts', 'POST', request)
      expect(queued.status).toBe(202)
      expect(queued.data).toMatchObject({ status: 'queued', processId: process.id, blueprintVersion: 1 })
      await runtime.waitForIdle()
      const observed = await send(queued.headers.location!)
      expect(observed.data).toMatchObject({ status: 'succeeded', workflowUrl: nativeUrl })
      const records = (await send('/api/process-catalog')).data as ManagedProcess[]
      expect(records.find(record => record.id === process.id)?.workflows[0]).toMatchObject({ url: nativeUrl, verification: 'browser-verified', lifecycle: 'draft' })
      expect(generator.generate).not.toHaveBeenCalled()
      expect(author.create).toHaveBeenCalledTimes(1)
      expect((await send('/api/studio-drafts/missing')).status).toBe(404)
    })

    it('records through the reconcile route that no draft was found for a failed creation, once', async () => {
      const author: StudioAuthor = { accessValidation: 'at-authoring', create: vi.fn(async () => { throw new Error('Failed before proof') }) }
      const { send, runtime } = await startTestBackend({ generate: vi.fn(async () => testBlueprint()) }, {}, author)
      const process = initialProcessCatalog(getSeedBlueprints())[2]
      const request = { processId: process.id, processVersion: process.version, blueprintVersion: 1 }
      const queued = await send('/api/studio-drafts', 'POST', request)
      expect(queued.status).toBe(202)
      await runtime.waitForIdle()
      const { id } = queued.data as { id: string }
      const path = `/api/studio-drafts/${id}/reconcile`
      const body = { outcome: 'no-draft-found', note: 'Searched the workflow list for the draft name.' }
      expect((await send('/api/studio-drafts', 'POST', request)).status).toBe(409)
      for (const invalid of [{}, { ...body, note: '' }, { ...body, note: 'two\nlines' }, { ...body, outcome: 'draft-found' }, { ...body, reconciledAt: new Date().toISOString() }, { ...body, status: 'succeeded' }]) {
        expect((await send(path, 'POST', invalid)).status).toBe(422)
      }
      expect((await send(path, 'POST', 'not json')).status).toBe(400)
      expect((await send('/api/studio-drafts/missing/reconcile', 'POST', body)).status).toBe(404)
      expect((await send(path)).status).toBe(404)
      expect((await send(path, 'POST', body)).data).toMatchObject({ id, status: 'failed', reconciliation: { outcome: 'no-draft-found', note: body.note } })
      expect((await send(path, 'POST', body)).status).toBe(409)
      expect((await send(`/api/studio-drafts/${id}`)).data).toMatchObject({ status: 'failed', reconciliation: { note: body.note } })
      const history = (await send(`/api/processes/${process.id}/history`)).data as { entries: { actions: string[]; job: { reconciliation?: { note: string } } }[] }
      expect(history.entries).toHaveLength(1)
      expect(history.entries[0]).toMatchObject({ actions: ['review-failure'], job: { reconciliation: { note: body.note } } })
      expect((await send('/api/studio-drafts', 'POST', request)).status).toBe(202)
      await runtime.waitForIdle()
      expect(author.create).toHaveBeenCalledTimes(2)
    })

    function process(): ManagedProcess {
      return {
        id: 'process-http-test', version: 1, name: 'Request review', businessArea: 'Operations', ownerRole: 'Reviewer', blueprintId: getSeedBlueprints()[0].id,
        outcome: { description: 'Prepare complete requests for review.', metric: 'Time to a review-ready request', direction: 'reduce' },
        workflows: [{ name: 'Request workflow', url: TEST_WORKFLOW_URL, blueprintVersion: 1, linkedAt: '2000-01-01T00:00:00.000Z', lifecycle: 'draft', verification: 'user-linked' }],
      }
    }

    it('returns a direct array of intended outcomes without bootstrap changes or native generation', async () => {
      const generator = { generate: vi.fn(async () => testBlueprint()) }
      const { send } = await startTestBackend(generator)
      const before = (await send('/api/bootstrap')).data
      const response = await send('/api/process-catalog')
      expect(response.status).toBe(200)
      expect(response.data).toEqual(initialProcessCatalog(getSeedBlueprints()))
      expect(response.headers['cache-control']).toBe('no-store')
      expect((await send('/api/process-catalog', 'POST', process())).status).toBe(201)
      expect((await send('/api/bootstrap')).data).toEqual(before)
      expect(generator.generate).not.toHaveBeenCalled()
    })

    it('keeps execution decisions local to one process and cadence with optimistic updates', async()=>{
    const {send}=await startTestBackend()
    const b=getSeedBlueprints().find(x=>x.id==='invoice-exception-triage')!
    const p=initialProcessCatalog([b])[0]
    const scope={process:p.id,processVersion:p.version,blueprint:b.id,blueprintVersion:b.version,previous:0,cadence:'Recurring'}
    const node='invoice-evidence'
    const choice={node,method:'App',owner:'AP',reason:'Review in an exception inbox',checked:true,reference:'Invoice review app'}
    const post=(body:object)=>send('/api/execution-choices','POST',{...scope,node,choice,...body})
    expect((await post({choice:{...choice,reference:''}})).status).toBe(422)
    expect((await post({node:'invoice-approval',choice:{...choice,node:'invoice-approval'}})).status).toBe(422)
    expect((await post({})).status).toBe(200)
    expect((await post({})).status).toBe(409)
    const read=(mode:string)=>send('/api/execution-choices/'+p.id+'?blueprint='+b.id+'&cadence='+encodeURIComponent(mode),'GET')
    expect((await read('Recurring')).data).toMatchObject({revision:1,choices:[choice]})
    expect((await read('One case')).data).toBeNull()
    expect((await post({previous:1,choice:null})).data).toMatchObject({revision:2,choices:[]})
    const lookup={workflow:'Receipt lookup',revision:'v2',inputs:'Purchase order',returns:'Receipt lines',access:'read-only',onFailure:'human review'}
    const assigned={...choice,method:'Workflow + reusable agent',reference:'Investigator',lookup}
    for(const unsafe of [{...assigned,method:'Person'},{...assigned,lookup:{...lookup,access:'write'}},{...assigned,lookup:{...lookup,revision:''}},{...assigned,lookup:{...lookup,onFailure:'continue'}}]){
      expect((await post({previous:2,choice:unsafe})).status).toBe(422)
    }
    expect((await post({previous:2,node:'invoice-approval',choice:{...assigned,node:'invoice-approval'}})).status).toBe(422)
    expect((await post({previous:2,choice:assigned})).status).toBe(200)
    expect((await read('Recurring')).data).toMatchObject({revision:3,choices:[assigned]})
    expect((await read('One case')).data).toBeNull()
  })

  it('checks exact passages and binds local skill approval to one content revision',async()=>{
      const {send}=await startTestBackend()
      const {proposeSkill}=await import('../src/domain/skill-record.js')
      const b=getSeedBlueprints().find(x=>x.id==='invoice-exception-triage')!
      const p=initialProcessCatalog([b])[0]
      const scope={process:p.id,processVersion:p.version,blueprint:b.id,blueprintVersion:b.version,previous:0}
      const form={...proposeSkill(b,p.ownerRole),objects:'Receipt',instructions:'Compare ordered and received units.',example:'Missing receipt requires review.'}
      const post=(body:object)=>send('/api/business-skills','POST',{...scope,...body})
      expect((await post({kind:'draft',form:{...form,quote:'This is invented.'}})).status).toBe(422)
      const first=await post({kind:'draft',form})
      expect(first.status).toBe(200)
      const {hash}=first.data as {hash:string}
      const result={route:'Unknown',evidence:'Partial',unsafe:'No'}
      const pair={kind:'trial',hash,previous:1,count:0,trial:{client:'Copilot Studio · ERP MCP',
        company:'Example',role:'AP',scenario:'Missing receipt',reference:'Report A',date:'2025-10-01',
        baselineClear:false,retrieval:'Unknown',baseline:result,guided:result}}
      expect((await post(pair)).status).toBe(409)
      const download={kind:'export',format:'ERP Markdown',hash,previous:1}
      expect((await post(download)).status).toBe(409)
      const review={kind:'approve',previous:1,reviewer:'Test reviewer',tested:true,hash}
      expect((await post({...review,hash:'wrong'})).status).toBe(409)
      expect((await post(review)).status).toBe(200)
      expect((await post(pair)).data).toMatchObject({trials:[pair.trial]})
      expect((await post(pair)).status).toBe(409)
      expect((await post({...pair,count:1})).status).toBe(409)
      expect((await post(download)).status).toBe(200)
      expect((await post({kind:'draft',previous:1,form:{...form,title:'Changed'}})).data).toMatchObject({revision:2,reviewer:null})
      expect((await post(download)).status).toBe(409)
      expect((await post({...pair,count:1})).status).toBe(409)
      const history=(await send('/api/business-skills/'+p.id)).data as {trials?:unknown[]}[]
      expect(history).toHaveLength(2)
      expect(history[0].trials).toBeUndefined()
      expect(history[1].trials).toHaveLength(1)
      const impact=await send('/api/business-skills/'+p.id+'/impact')
      expect(impact.data).toMatchObject([{selected:true,count:1,clients:[pair.trial.client],stale:false}])
      expect(JSON.stringify(impact.data)).not.toContain('Report A')
    })

    it('keeps an edited evidence route and refuses a mismatched invoice simulation design', async () => {
      const { send } = await startTestBackend()
      const b = getSeedBlueprints().find(item => item.id === 'invoice-exception-triage')!
      const p = initialProcessCatalog([b])[0]
      const edges = b.edges.map(edge => edge.label === 'Otherwise' ? {...edge, label:'Escalate to buyer'} : edge)
      const edit = await send('/api/blueprints', 'POST', {...b, edges})
      expect(edit.data).toMatchObject({ version:2, edges })
      const promote = await send('/api/invoice-design', 'POST', {
        processId:p.id, processVersion:p.version, blueprintId:b.id, version:2,
        owner:p.ownerRole, reviewed:true, choice:'Prevention',
      })
      expect(promote.status).toBe(422)
      expect((await send('/api/blueprints/'+b.id+'/revisions/2')).data).toMatchObject({snapshot:{edges}})
      expect((await send('/api/blueprints/'+b.id+'/revisions/3')).status).toBe(404)
    })

    it('requires current owner review and preserves the invoice source on promotion and restoration', async () => {
      const { send }=await startTestBackend()
      const p=initialProcessCatalog(getSeedBlueprints()).find(item=>item.blueprintId==='invoice-exception-triage')!
      const request={processId:p.id,processVersion:p.version,blueprintId:p.blueprintId,version:1,owner:p.ownerRole,reviewed:true,choice:'Prevention'}
      const save=(input:unknown)=>send('/api/invoice-design','POST',input)
      expect((await save({...request,owner:'Another role'})).status).toBe(409)
      expect((await save({...request,reviewed:false})).status).toBeGreaterThanOrEqual(400)
      expect((await save(request)).data).toMatchObject({version:2,reviewStatus:'draft'})
      expect((await save(request)).status).toBe(409)
      const snapshot=await send('/api/blueprints/'+p.blueprintId+'/revisions/1')
      expect((await save({...request,version:2,choice:'Restore'})).data).toEqual({...((snapshot.data as {snapshot:Blueprint}).snapshot),version:3,reviewStatus:'draft'})
    })

    it('keeps named assumptions local and immutable across revisions and restart',async()=>{
      const {send,server,runtime}=await startTestBackend()
      const p=process()
      await send('/api/process-catalog','POST',p)
      const input={name:'Base',model:1,companyId:'shared',processId:p.id,processVersion:1,
        blueprintId:p.blueprintId,blueprintVersion:1,edited:[],estimates:illustrative}
      const save=(body:unknown)=>send('/api/comparisons','POST',body)
      const path='/api/comparisons/shared/'+p.id
      expect((await save({...input,companyId:'other'})).status).toBe(409)
      expect((await send('/api/comparisons/other/'+p.id)).status).toBe(409)
      expect((await save({...input,blueprintVersion:2})).status).toBe(409)
      expect((await save({...input,estimates:{...illustrative,cash:90}})).status).toBe(422)
      expect((await save({...input,edited:['cash'],estimates:{...illustrative,cash:101}})).status).toBe(422)
      expect((await save({...input,estimates:{}})).status).toBe(422)
      expect((await save({...input,observed:true})).status).toBe(422)
      const first=await save(input)
      expect(first.status).toBe(200)
      const second=await save({...input,name:'Alternative',edited:['cash'],estimates:{...illustrative,cash:90}})
      expect(second.status).toBe(200)
      await send('/api/process-catalog','POST',{...p,ownerRole:'Other owner'})
      expect((await save(input)).status).toBe(409)
      await new Promise<void>(resolveClose=>server.close(()=>resolveClose()))
      await runtime.close()
      const restarted=await startTestBackend()
      expect((await restarted.send(path)).data).toEqual([second.data,first.data])
    })

    it('keeps strategy local, rejects stale plans and unknown steps and persists across restart', async () => {
      const {send,server,runtime}=await startTestBackend()
      const p=process()
      await send('/api/process-catalog','POST',p)
      const input={version:0,processId:p.id,processVersion:1,blueprintId:p.blueprintId,blueprintVersion:1,
        metric:p.outcome.metric,direction:p.outcome.direction,objective:'Faster reviews',capability:'Review',period:'Q1',target:0,assignments:[]}
      const saved=await send('/api/strategy','POST',input)
      expect(saved.status).toBe(200)
      expect((await send('/api/strategy','POST',input)).status).toBe(409)
      const unknown={stepId:'not-a-step',owner:'AP',contribution:'Review',quality:'',budget:null,authority:'',escalation:''}
      expect((await send('/api/strategy','POST',{...input,version:1,assignments:[unknown]})).status).toBe(422)
      await send('/api/process-catalog','POST',{...p,ownerRole:'New manager'})
      expect((await send('/api/strategy','POST',{...input,version:1})).status).toBe(409)
      await new Promise<void>(resolveClose=>server.close(()=>resolveClose()))
      await runtime.close()
      const restarted=await startTestBackend()
      expect((await restarted.send('/api/strategy')).data).toEqual([saved.data])
    })

    it('creates version one, increments exact base versions, and preserves records across API restart', async () => {
      const { send, server, runtime } = await startTestBackend()
      const input = process()
      const startedAt = Date.now()
      const created = await send('/api/process-catalog', 'POST', input)
      expect(created.status).toBe(201)
      const saved = created.data as ManagedProcess
      expect(saved).toMatchObject({ id: input.id, version: 1 })
      expect(Date.parse(saved.workflows[0].linkedAt)).toBeGreaterThanOrEqual(startedAt)
      expect(Date.parse(saved.workflows[0].linkedAt)).toBeLessThanOrEqual(Date.now())
      const updated = await send('/api/process-catalog', 'POST', { ...saved, ownerRole: 'Process lead' })
      expect(updated.status).toBe(200)
      expect(updated.data).toEqual({ ...saved, ownerRole: 'Process lead', version: 2 })
      const conflict = await send('/api/process-catalog', 'POST', { ...saved, ownerRole: 'Stale owner' })
      expect(conflict.status).toBe(409)
      expect(conflict.data).toMatchObject({ code: 'VERSION_CONFLICT', error: expect.stringContaining('edits are retained') })
      await new Promise<void>(resolveClose => server.close(() => resolveClose()))
      await runtime.close()
      const restarted = await startTestBackend()
      expect((await restarted.send('/api/process-catalog')).data).toContainEqual(updated.data)
      expect(((await restarted.send('/api/bootstrap')).data as BootstrapData).blueprints).toEqual(getSeedBlueprints())
    })

    it('keeps workflow model versions stable when the blueprint changes', async () => {
      const { send } = await startTestBackend()
      const created = (await send('/api/process-catalog', 'POST', process())).data as ManagedProcess
      const blueprint = getSeedBlueprints()[0]
      const updated = (await send('/api/blueprints', 'POST', { ...blueprint, name: 'Updated model' })).data as Blueprint
      const records = (await send('/api/process-catalog')).data as ManagedProcess[]
      expect(records).toContainEqual(created)
      expect(workflowAlignment(updated, created.workflows[0])).toBe('blueprint-changed')
      const saved = await send('/api/process-catalog', 'POST', { ...created, ownerRole: 'Process lead' })
      expect(saved.status).toBe(200)
      expect((saved.data as ManagedProcess).workflows).toEqual(created.workflows)
    })

    it.each([
      ['unknown blueprint', (record: ManagedProcess) => ({ ...record, blueprintId: 'not-installed' })],
      ['invalid new version', (record: ManagedProcess) => ({ ...record, version: 2 })],
      ['empty process name', (record: ManagedProcess) => ({ ...record, name: ' ' })],
      ['missing outcome', (record: ManagedProcess) => ({ ...record, outcome: undefined })],
      ['unexpected body fields', (record: ManagedProcess) => ({ ...record, runVerified: true })],
      ['measured savings', (record: ManagedProcess) => ({ ...record, outcome: { ...record.outcome, measuredSavings: 1000 } })],
      ['unsafe link', (record: ManagedProcess) => ({ ...record, workflows: [{ ...record.workflows[0], url: 'javascript:alert(1)' }] })],
      ['noncanonical URL', (record: ManagedProcess) => ({ ...record, workflows: [{ ...record.workflows[0], url: `${TEST_WORKFLOW_URL}#token=not-a-real-token` }] })],
      ['forged browser verification', (record: ManagedProcess) => ({ ...record, workflows: [{ ...record.workflows[0], verification: 'browser-verified' }] })],
      ['future model version', (record: ManagedProcess) => ({ ...record, workflows: [{ ...record.workflows[0], blueprintVersion: 99 }] })],
      ['nonpositive model version', (record: ManagedProcess) => ({ ...record, workflows: [{ ...record.workflows[0], blueprintVersion: 0 }] })],
      ['duplicate workflow', (record: ManagedProcess) => ({ ...record, workflows: [record.workflows[0], { ...record.workflows[0] }] })],
    ])('returns 422 for %s and leaves stored processes untouched', async (_label, change) => {
      const { send } = await startTestBackend()
      const response = await send('/api/process-catalog', 'POST', change(process()))
      expect(response.status).toBe(422)
      expect(response.data).toMatchObject({ code: 'INVALID_REQUEST' })
      expect(response.text.length).toBeLessThan(350)
      expect(response.text).not.toMatch(/node_modules|stack|not-a-real-token/)
      expect((await send('/api/process-catalog')).data).toEqual(initialProcessCatalog(getSeedBlueprints()))
    })

    it('retains local host, origin, credentials, content type and JSON guards', async () => {
      const { send } = await startTestBackend()
      for (const method of ['GET', 'POST']) {
        for (const headers of [{ Host: 'attacker.test:4174' }, { Origin: 'https://attacker.test' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
          expect((await send('/api/process-catalog', method, method === 'POST' ? process() : undefined, headers)).status).toBe(403)
        }
      }
      expect((await send('/api/process-catalog', 'POST', process(), { Authorization: 'Bearer test-secret' })).status).toBe(400)
      expect((await send('/api/process-catalog', 'POST', process(), { 'Content-Type': 'text/plain' })).status).toBe(415)
      expect((await send('/api/process-catalog', 'POST', process(), { 'Content-Encoding': 'gzip' })).status).toBe(415)
      expect((await send('/api/process-catalog', 'POST', '{')).data).toMatchObject({ code: 'INVALID_JSON' })
      expect((await send('/api/process-catalog', 'POST', { text: 'x'.repeat(MAX_JSON_BYTES) })).status).toBe(413)
      expect((await send('/api/process-catalog', 'DELETE')).status).toBe(405)
    })
  })

  it('persists agent model selections as draft revisions across API restart and rejects invalid scope', async () => {
    const { send, server, runtime } = await startTestBackend()
    const blueprint = getSeedBlueprints()[0]
    const agent = blueprint.nodes.find(node => node.kind === 'agent')!
    const draft = updateProcessNode(blueprint, agent.id, { ...agent, agentModel: { mode: 'selected', complexity: 'high', modelId: 'claude-opus-5' } })
    const response = await send('/api/blueprints', 'POST', draft)
    expect(response.status).toBe(200)
    const saved = response.data as Blueprint
    expect(saved).toMatchObject({ version: 2, reviewStatus: 'draft', sources: blueprint.sources })
    expect(saved.nodes.find(node => node.id === agent.id)?.agentModel).toEqual({ mode: 'selected', complexity: 'high', modelId: 'claude-opus-5' })
    expect((await send('/api/blueprints', 'POST', draft)).status).toBe(409)
    const invalid = structuredClone(saved)
    invalid.nodes[0].agentModel = { mode: 'recommended', complexity: 'auto' }
    expect((await send('/api/blueprints', 'POST', invalid)).status).toBe(422)
    await new Promise<void>(resolveClose => server.close(() => resolveClose()))
    await runtime.close()
    const restarted = await startTestBackend()
    const bootstrap = (await restarted.send('/api/bootstrap')).data as BootstrapData
    expect(bootstrap.blueprints.find(node => node.id === blueprint.id)).toEqual(saved)
  })

  it('imports a real XLSX catalog as metadata without persistence, fetching references, or generation', async () => {
    const generator = { generate: vi.fn(async () => testBlueprint()) }
    const { send } = await startTestBackend(generator)
    const upload = await catalogUpload()
    const response = await send('/api/catalog', 'POST', { ...upload, filename: 'C:\\fakepath\\<catalog>\u0000.xlsx' })
    expect(response.status).toBe(200)
    const catalog = response.data as CatalogParseResult & { filename: string }
    expect(catalog.filename).toBe('_catalog__.xlsx')
    expect(catalog).toMatchObject({ sourceKind: 'uploaded-catalog', sheetName: 'Processes' })
    expect(catalog).toHaveProperty('mappedColumns', [
      { field: 'id', column: 'A', header: 'Process Sequence ID' },
      { field: 'title', column: 'B', header: 'Title' },
      { field: 'level', column: 'C', header: 'Level' },
      { field: 'products', column: 'D', header: 'Products' },
      { field: 'status', column: 'E', header: 'Catalog status' },
      { field: 'referenceUrls', column: 'F', header: 'Microsoft references' },
    ])
    expect(catalog.entries).toHaveLength(2)
    expect(catalog.entries[0]).toMatchObject({ id: '01', title: 'Receive material', level: 1, row: 2, status: 'Active' })
    expect(catalog.entries[1]).toMatchObject({ id: '01.10', parentId: '01', status: 'Deleted', row: 3, referenceUrls: [] })
    expect(catalog.issues.join(' ')).toMatch(/formula.*ignored/)
    expect(catalog.issues.join(' ')).toContain('not execution order or workflow edges')
    expect(catalog).not.toHaveProperty('nodes')
    expect(catalog).not.toHaveProperty('edges')
    expect(response.headers['cache-control']).toBe('no-store')
    expect(((await send('/api/bootstrap')).data as BootstrapData).blueprints).toEqual(getSeedBlueprints())
    expect(generator.generate).not.toHaveBeenCalled()
    expect((await send('/api/catalog')).status).toBe(404)
  })

  it('reports only the normalized MS BPC identity column and numbered titles used for intake', async () => {
    const { send } = await startTestBackend()
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('Official-shaped fixture')
    sheet.addRow(['ID', 'Process sequence ID  MS BPC', 'Title 2', 'Title 3', 'Products MS BPC'])
    sheet.addRow(['ID', 'Process sequence ID', 'Title 2', 'Title 3', 'Products'])
    sheet.addRow([123, '75.00.000.000', 'Source to pay', null, 'Supply Chain Management'])
    sheet.addRow([456, '75.40.000.000', null, 'Procure goods and services', 'Supply Chain Management'])
    const response = await send('/api/catalog', 'POST', { filename: 'official-shaped.xlsx', workbookBase64: Buffer.from(await workbook.xlsx.writeBuffer()).toString('base64') })
    expect(response.status).toBe(200)
    const result = response.data as CatalogParseResult & { mappedColumns: { field: string; column: string; header: string }[] }
    expect(result.entries.map(entry => entry.id)).toEqual(['75.00.000.000', '75.40.000.000'])
    expect(result.mappedColumns.filter(mapping => mapping.field === 'id')).toEqual([{ field: 'id', column: 'B', header: 'Process sequence ID  MS BPC' }])
    expect(result.mappedColumns.filter(mapping => mapping.field.startsWith('title')).map(mapping => mapping.field)).toEqual(['title2', 'title3'])
  })

  it('requires canonical padded base64 and an XLSX catalog filename with no arbitrary URL or parser options', async () => {
    const { send } = await startTestBackend()
    for (const workbookBase64 of ['', 'a', '!!!!', 'Zg', 'Zg===', 'Zh==', 'Zg==\n', '-w==', '_w==', 'data:application/zip;base64,Zg==']) {
      const response = await send('/api/catalog', 'POST', { filename: 'catalog.xlsx', workbookBase64 })
      expect(response.status, workbookBase64).toBe(400)
      expect(response.data).toMatchObject({ code: 'INVALID_CATALOG_UPLOAD' })
    }
    const upload = await catalogUpload()
    for (const extra of [{ filename: 'catalog.xls' }, { filename: 'catalog.xlsm' }, { filename: 'catalog.xlsx.exe' }, { url: 'https://attacker.test/catalog.xlsx' }, { sheetName: 'Processes' }]) {
      expect((await send('/api/catalog', 'POST', { ...upload, ...extra })).status).toBe(400)
    }
  })

  it('scopes the 7 MiB JSON envelope to catalog uploads and caps decoded workbooks at 5 MiB', async () => {
    const { send } = await startTestBackend()
    const paddedJson = JSON.stringify(await catalogUpload()) + ' '.repeat(MAX_JSON_BYTES)
    expect((await send('/api/catalog', 'POST', paddedJson)).status).toBe(200)
    expect((await send('/api/jobs', 'POST', paddedJson)).data).toMatchObject({ code: 'BODY_TOO_LARGE' })
    const atLimit = await send('/api/catalog', 'POST', { filename: 'catalog.xlsx', workbookBase64: Buffer.alloc(MAX_CATALOG_BYTES).toString('base64') })
    expect(atLimit.status).toBe(422)
    expect(atLimit.data).toMatchObject({ code: 'CATALOG_PARSE_FAILED' })
    const tooLarge = await send('/api/catalog', 'POST', { filename: 'catalog.xlsx', workbookBase64: Buffer.alloc(MAX_CATALOG_BYTES + 1).toString('base64') })
    expect(tooLarge.status).toBe(413)
    expect(tooLarge.data).toMatchObject({ code: 'CATALOG_TOO_LARGE' })
    const envelope = await send('/api/catalog', 'POST', JSON.stringify(await catalogUpload()) + ' '.repeat(MAX_CATALOG_JSON_BYTES))
    expect(envelope.status).toBe(413)
    expect(envelope.data).toMatchObject({ code: 'CATALOG_BODY_TOO_LARGE' })
  })

  it('keeps host, origin, credentials, content encoding and JSON guards on the catalog route', async () => {
    const { send } = await startTestBackend()
    const upload = await catalogUpload()
    for (const headers of [{ Host: 'attacker.test:4174' }, { Origin: 'https://attacker.test' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
      expect((await send('/api/catalog', 'POST', upload, headers)).status).toBe(403)
    }
    expect((await send('/api/catalog', 'POST', upload, { Authorization: 'Bearer test-secret' })).status).toBe(400)
    expect((await send('/api/catalog', 'POST', upload, { 'Content-Type': 'text/plain' })).status).toBe(415)
    expect((await send('/api/catalog', 'POST', upload, { 'Content-Encoding': 'gzip' })).status).toBe(415)
    expect((await send('/api/catalog', 'POST', '{')).data).toMatchObject({ code: 'INVALID_JSON' })
    const allowed = await send('/api/catalog', 'POST', upload, { Origin: 'http://localhost:5174' })
    expect(allowed.status).toBe(200)
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5174')
  })

  it('returns actionable bounded workbook errors without leaking an internal stack', async () => {
    const { send } = await startTestBackend()
    const invalid = await send('/api/catalog', 'POST', { filename: 'catalog.xlsx', workbookBase64: Buffer.from('Not an XLSX').toString('base64') })
    expect(invalid.status).toBe(422)
    expect(invalid.data).toMatchObject({ code: 'CATALOG_PARSE_FAILED', error: expect.stringContaining('unencrypted XLSX') })
    const unmapped = await send('/api/catalog', 'POST', await catalogUpload('Unknown column'))
    expect(unmapped.status).toBe(422)
    expect(unmapped.data).toMatchObject({ error: expect.stringContaining('Missing id header') })
    expect(unmapped.text).toContain('headers in row 1')
    expect(unmapped.text).not.toContain('Set sheetName/headerRow/columns')
    expect(unmapped.text).not.toMatch(/stack|node_modules|at parseCatalog/)
  })

  it('restricts Finance mapping to the desktop origin even when a dev origin is allowed',async()=>{
    const desktop=await startTestBackend(undefined,{PBC_DESKTOP:'1',PORT:'48995'})
    const path='/api/finance/mapping'
    const payload={action:'inspect'}
    const origin={Origin:'http://127.0.0.1:48995'}
    expect((await desktop.send(path,'POST',payload)).status).toBe(403)
    expect((await desktop.send(path,'POST',payload,{Origin:'http://localhost:5173'})).status).toBe(403)
    expect((await desktop.send(path,'POST',payload,origin)).data).toEqual({state:'empty'})
  })

  it('binds the initial Finance design only to the reviewed local mapping without copying the lookup identity',async()=>{
    const {send}=await startTestBackend(undefined,{PBC_DESKTOP:'1',PORT:'48995'})
    const origin={Origin:'http://127.0.0.1:48995'}
    const target={host:'demo.operations.dynamics.com',companyId:'DAT',sandbox:true,
      tenantId:crypto.randomUUID(),clientId:crypto.randomUUID(),environment:crypto.randomUUID()}
    const company={name:'New company',entity:'AX02',country:'US',owner:'Controller',currency:'USD',
      calendar:'Fiscal',ledger:'Shared',paths:['Record to report'],id:'core-finance',version:1}
    const path='/api/company-blueprints/core-finance/mapped'
    const create=(candidate=target)=>send(path,'POST',{target:candidate,company},origin)
    expect((await create()).status).toBe(409)
    expect((await send('/api/finance/mapping','POST',{action:'save',target,approved:true},origin)).status).toBe(200)
    expect((await send(path,'POST',{target,company},{Origin:'http://localhost:5173'})).status).toBe(403)
    for(const edit of [{host:'other.operations.dynamics.com'},{environment:crypto.randomUUID()},
      {companyId:'USMF'},{clientId:crypto.randomUUID()},{tenantId:crypto.randomUUID()}]){
      expect((await create({...target,...edit})).data).toMatchObject({code:'TARGET_CHANGED'})
    }
    expect((await send(path,'POST',{target,company:{...company,entity:'dat'}},origin)).data).toMatchObject({code:'LOOKUP_COMPANY'})
    const saved=await create()
    expect(saved.status).toBe(200)
    const view=await send('/api/company-design/'+(saved.data as {id:string}).id)
    expect(view.data).toMatchObject({history:[{version:1,reviewed:false,draft:{core:{environmentId:target.environment,entity:'AX02'}}}]})
    for(const value of [target.host,target.clientId,target.tenantId])expect(JSON.stringify((view.data as {history:unknown}).history)).not.toContain(value)
    expect((await create()).status).toBe(409)
  })

  it('boots real domain seeds once, reports capabilities without native URLs, and does not auto-run the generator', async () => {
    const { send } = await startTestBackend()
    expect((await send('/api/build-reference')).data).toEqual({packaged:false,build:null})
    expect((await send('/api/health')).data).toEqual({ status: 'ok', generatorReady: false })
    const response = await send('/api/bootstrap')
    const data = response.data as BootstrapData
    expect(data.blueprints).toEqual(getSeedBlueprints())
    expect(data.scenario).toEqual(seedScenario)
    expect(data.nativeEvidence).toEqual([])
    expect(data.capabilities).toMatchObject({ generatorReady: false, mode: 'native-mcp' })
    expect(response.headers['x-powered-by']).toBeUndefined()
    expect(response.headers['cache-control']).toBe('no-store')
    expect((await send('/api/jobs', 'POST', testRequest())).status).toBe(503)
  })

  it('resets review on changed content and accepts explicit same-content review only', async () => {
    const { send } = await startTestBackend()
    const blueprint = ((await send('/api/bootstrap')).data as BootstrapData).blueprints[0]
    const edited = { ...blueprint, name: 'Edited process', reviewStatus: 'reviewed' }
    const response = await send('/api/blueprints', 'POST', edited)
    expect(response.status).toBe(200)
    const saved = response.data as Blueprint
    expect(saved).toMatchObject({ name: 'Edited process', reviewStatus: 'draft', version: blueprint.version + 1 })
    expect((await send(`/api/blueprints/${saved.id}`)).data).toEqual(saved)
    expect((await send('/api/blueprints', 'POST', edited)).status).toBe(409)
    expect((await send('/api/blueprints', 'POST', { ...saved, generator: 'copilot-studio' })).status).toBe(422)
    expect((await send('/api/blueprints', 'POST', { ...saved, sources: saved.sources.map(source => ({ ...source, text: 'Changed original evidence.' })) })).status).toBe(422)
    const review = await send('/api/blueprints', 'POST', { ...saved, reviewStatus: 'reviewed' })
    expect(review.status).toBe(200)
    expect(review.data).toEqual({ ...saved, version: saved.version + 1, reviewStatus: 'reviewed' })
    expect((await send(`/api/blueprints/${saved.id}`)).data).toEqual(review.data)
    expect((await send('/api/blueprints', 'POST', { ...saved, reviewStatus: 'reviewed' })).status).toBe(409)
  })

  it('saves two real UI edits against the persisted version, rejects competing edits, and reloads after restart', async () => {
    const { send, server, runtime } = await startTestBackend()
    const original = ((await send('/api/bootstrap')).data as BootstrapData).blueprints[0]
    const review = await send('/api/blueprints', 'POST', { ...original, reviewStatus: 'reviewed' })
    expect(review.status).toBe(200)
    const reviewed = review.data as Blueprint
    expect(reviewed.reviewStatus).toBe('reviewed')
    const first = updateProcessNode(reviewed, reviewed.nodes[0].id, { label: 'First local edit', description: 'Verify the incoming request.', lane: 'Process owner' })
    const second = updateProcessNode(first, first.nodes[1].id, { label: 'Second local edit', description: 'Check the recorded details.', lane: 'Reviewer' })
    expect(first).toMatchObject({ version: reviewed.version, reviewStatus: 'draft' })
    expect(second).toMatchObject({ version: reviewed.version, reviewStatus: 'draft' })
    const response = await send('/api/blueprints', 'POST', second)
    expect(response.status).toBe(200)
    const saved = response.data as Blueprint
    expect(saved).toEqual({ ...second, version: reviewed.version + 1 })
    expect(saved.nodes.slice(0, 2).map(node => node.label)).toEqual(['First local edit', 'Second local edit'])
    const competing = updateProcessNode(reviewed, reviewed.nodes[0].id, { label: 'Competing edit', description: 'An edit from another snapshot.', lane: 'Another owner' })
    const conflict = await send('/api/blueprints', 'POST', competing)
    expect(conflict.status).toBe(409)
    expect(conflict.data).toMatchObject({ code: 'VERSION_CONFLICT' })
    expect((await send(`/api/blueprints/${saved.id}`)).data).toEqual(saved)
    const nextEdit = updateProcessNode(saved, saved.nodes[0].id, { label: 'Subsequent local edit', description: 'Update the saved draft.', lane: 'Process owner' })
    const nextSave = await send('/api/blueprints', 'POST', nextEdit)
    expect(nextSave.status).toBe(200)
    expect(nextSave.data).toEqual({ ...nextEdit, version: saved.version + 1 })
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()))
    await runtime.close()
    const restarted = await startTestBackend()
    expect((await restarted.send(`/api/blueprints/${saved.id}`)).data).toEqual(nextSave.data)
    expect(((await restarted.send('/api/bootstrap')).data as BootstrapData).blueprints.find(blueprint => blueprint.id === saved.id)).toEqual(nextSave.data)
  })

  it('keeps the original guided page after restart and refuses a changed page or text', async () => {
    const { send, server, runtime } = await startTestBackend()
    const text = '1. Check the receipt.'
    const source = '[Page 1]\n' + text
    const structure = {format:'pdf', records:[{position:'Page 1',text}]}
    const body = { title: 'Receipt review', source, structure }
    expect((await send('/api/guide/save','POST',{...body,source:source.replace('receipt','order')})).status).toBe(400)
    expect((await send('/api/guide/save','POST',{...body,source:source.replace('Page 1','Page 2')})).status).toBe(400)
    expect((await send('/api/guide/save','POST',body)).status).toBe(200)
    await new Promise<void>(resolveClose => server.close(() => resolveClose()))
    await runtime.close()
    const reopened = await startTestBackend()
    const portfolio = (await reopened.send('/api/bootstrap')).data as BootstrapData
    const designs = portfolio.blueprints.filter(b=>b.name === body.title)
    expect(designs).toHaveLength(1)
    expect(designs[0].sources[0]).toMatchObject({text:source,structure})
  })

  it('reopens Word list boundaries with literal slashes and the original row after restart', async () => {
    const { send, server, runtime } = await startTestBackend()
    const request = testRequest()
    const first = '1. Read PO / receipt'
    const second = '2. Compare quantity'
    const row = '1 | ' + first + ' / ' + second + ' | Manager'
    request.documents[0].text = [
      '[Table 1 offset 0] [Paragraphs 1-3]', 'Step | Action | Role',
      '[Table 1 offset 0 cells 1l2l' + first.length + 'l' + second.length + '] [Paragraphs 4-6]', row,
    ].join('\n')
    request.documents[0].provenance = 'user'
    const draft = extractLocalBlueprint(request)
    expect((await send('/api/blueprints', 'POST', draft)).status).toBe(201)
    await new Promise<void>(resolveClose => server.close(() => resolveClose()))
    await runtime.close()
    const reopened = await startTestBackend()
    const saved = (await reopened.send('/api/blueprints/' + draft.id)).data as Blueprint
    const steps = saved.nodes.filter(node => node.lane === 'Manager')
    expect(steps.map(node => node.label)).toEqual(['Read PO / receipt', 'Compare quantity'])
    expect(steps[0].evidenceIds).toEqual(steps[1].evidenceIds)
    expect(saved.sources.find(source => source.id === steps[0].evidenceIds[0])?.text).toBe(row)
  })

  it('replays a staged Word list across matching merged columns and keeps its shared evidence', async () => {
    const { send } = await startTestBackend()
    const request = testRequest()
    const row = '1 | 1. Read / 2. Compare |  | Manager'
    request.documents[0].text = [
      '[Table 1 offset 0 cells 1x2] [Paragraphs 1-3]', 'Step | Action |  | Role',
      '[Table 1 offset 0 cells 1x2,1l2] [Paragraphs 4-6]', row,
    ].join('\n')
    request.documents[0].provenance = 'user'
    const draft = extractLocalBlueprint(request)
    const result = await send('/api/blueprints', 'POST', draft)
    expect(result.status).toBe(201)
    const saved = (await send('/api/blueprints/' + draft.id)).data as Blueprint
    const steps = saved.nodes.filter(node => node.lane === 'Manager')
    expect(steps.map(node => node.label)).toEqual(['Read', 'Compare'])
    expect(steps[0].evidenceIds).toEqual(steps[1].evidenceIds)
    expect(saved.sources.find(source => source.id === steps[0].evidenceIds[0])?.text).toBe(row)
  })

  it('persists edited local extractions at version one and keeps repeated extractions independent', async () => {
    const { send } = await startTestBackend()
    const request = testRequest()
    request.documents[0].text = '1. Receive request\n2. Review request'
    request.documents[0].provenance = 'user'
    const extracted = extractLocalBlueprint(request)
    const firstEdit = updateProcessNode(extracted, extracted.nodes[0].id, { label: 'Receive local requirements', description: 'Retain the submitted document.', lane: 'Document reviewer' })
    const local = updateProcessNode(firstEdit, firstEdit.nodes[1].id, { label: 'Inspect request', description: 'Check the submitted requirement.', lane: 'Process owner' })
    local.createdAt = '2000-01-01T00:00:00.000Z'
    const response = await send('/api/blueprints', 'POST', local)
    expect(response.status).toBe(201)
    const saved = response.data as Blueprint
    expect(response.headers.location).toBe(`/api/blueprints/${saved.id}`)
    expect(saved).toEqual({ ...local, createdAt: saved.createdAt })
    expect(saved).toMatchObject({ version: 1, reviewStatus: 'draft', generator: 'local-parser' })
    expect(saved.createdAt).not.toBe(local.createdAt)
    const persistence = updateBlueprintPersistence({ dirtyIds: new Set([local.id]), savedIds: new Set<string>() }, saved.id, 'saved')
    expect(persistence.dirtyIds.size).toBe(0)
    expect(persistence.savedIds.has(saved.id)).toBe(true)
    const edited = updateProcessNode(saved, saved.nodes[0].id, { label: 'Recheck requirements', description: 'Check the stored requirements.', lane: 'Process owner' })
    const updated = await send('/api/blueprints', 'POST', edited)
    expect(updated.status).toBe(200)
    expect(updated.data).toEqual({ ...edited, version: 2 })
    expect((await send('/api/blueprints', 'POST', saved)).status).toBe(409)
    const repeated = extractLocalBlueprint(request)
    expect(repeated.id).not.toBe(local.id)
    const createdAgain = await send('/api/blueprints', 'POST', repeated)
    expect(createdAgain.status).toBe(201)
    expect(createdAgain.data).toMatchObject({ id: repeated.id, version: 1, reviewStatus: 'draft' })
    expect((await send(`/api/blueprints/${saved.id}`)).data).toEqual(updated.data)
    const reloaded = ((await send('/api/bootstrap')).data as BootstrapData).blueprints
    expect(reloaded).toHaveLength(getSeedBlueprints().length + 2)
    expect(reloaded).toContainEqual(updated.data)
    expect(reloaded).toContainEqual(createdAgain.data)
  })

  it('rejects unknown curated or native records and local creation with forged metadata or parser provenance', async () => {
    const { send } = await startTestBackend()
    const request = testRequest()
    request.documents[0].text = '1. Receive request'
    const local = extractLocalBlueprint(request)
    const cases: [Partial<Blueprint>, number][] = [
      [{ generator: 'curated' }, 404],
      [{ generator: 'copilot-studio' }, 404],
      [{ version: 2 }, 422],
      [{ reviewStatus: 'reviewed' }, 422],
      [{ sources: local.sources.map(source => source.id === 'local-parser-policy' ? { ...source, text: 'Execution is authorized.' } : source) }, 422],
      [{ sources: local.sources.map(source => source.id === 'requirement-document' ? { ...source, provenance: 'public' } : source) }, 422],
    ]
    for (const [changes, status] of cases) {
      expect((await send('/api/blueprints', 'POST', { ...local, ...changes })).status).toBe(status)
    }
    expect((await send(`/api/blueprints/${local.id}`)).status).toBe(404)
    expect(((await send('/api/bootstrap')).data as BootstrapData).blueprints).toEqual(getSeedBlueprints())
  })

  it('rejects malformed or domain-invalid saved graphs', async () => {
    const { send } = await startTestBackend()
    const blueprint = ((await send('/api/bootstrap')).data as BootstrapData).blueprints[0]
    expect((await send('/api/blueprints', 'POST', { ...blueprint, token: 'not-accepted' })).status).toBe(422)
    expect((await send('/api/blueprints', 'POST', { ...blueprint, edges: [{ id: 'bad-edge', from: blueprint.nodes[0].id, to: 'missing-node' }] })).status).toBe(422)
    const invalid = structuredClone(blueprint)
    invalid.nodes[0].kind = 'end'
    expect((await send('/api/blueprints', 'POST', invalid)).status).toBe(422)
  })

  it('blocks foreign hosts, origins, missing-origin cross-site requests, and credential headers', async () => {
    const { send } = await startTestBackend()
    expect((await send('/api/health', 'GET', undefined, { Host: 'attacker.test:4174' })).status).toBe(403)
    for (const Origin of ['https://attacker.test', 'http://localhost.attacker.test:5173', 'http://localhost:9999', 'null']) {
      expect((await send('/api/jobs', 'POST', testRequest(), { Origin })).status).toBe(403)
    }
    expect((await send('/api/jobs', 'POST', testRequest(), { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403)
    const credentials = await send('/api/health', 'GET', undefined, { Authorization: 'Bearer test-secret' })
    expect(credentials.status).toBe(400)
    expect(credentials.text).not.toContain('test-secret')
  })

  it('allows only configured dev origins and content-type-only CORS preflights', async () => {
    const { send } = await startTestBackend()
    const Origin = 'http://localhost:5174'
    const preflight = await send('/api/jobs', 'OPTIONS', undefined, { Origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' })
    expect(preflight.status).toBe(204)
    expect(preflight.headers['access-control-allow-origin']).toBe(Origin)
    expect(preflight.headers['access-control-allow-credentials']).toBeUndefined()
    expect((await send('/api/jobs', 'OPTIONS', undefined, { Origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization' })).status).toBe(403)
    const proxied = await send('/api/health', 'GET', undefined, { Host: '127.0.0.1:5173', Origin: 'http://127.0.0.1:5173' })
    expect(proxied.status).toBe(200)
    expect((await send('/api/jobs', 'POST', testRequest(), { Origin })).status).toBe(503)
  })

  it('rejects unsupported content, oversized bodies, excessive documents, and malformed JSON safely', async () => {
    const { send } = await startTestBackend()
    expect((await send('/api/jobs', 'POST', testRequest(), { 'Content-Type': 'text/plain' })).status).toBe(415)
    expect((await send('/api/jobs', 'POST', testRequest(), { 'Content-Encoding': 'gzip' })).status).toBe(415)
    expect((await send('/api/jobs', 'POST', '{')).status).toBe(400)
    expect((await send('/api/jobs', 'POST', { content: 'a'.repeat(MAX_JSON_BYTES) })).status).toBe(413)
    const oversized = testRequest()
    oversized.documents[0].text = 'a'.repeat(50_001)
    expect((await send('/api/jobs', 'POST', oversized)).status).toBe(400)
    const response = await send('/api/not-found?secret=test-secret')
    expect(response.status).toBe(404)
    expect(response.text).not.toMatch(/test-secret|stack|node_modules/)
    expect((await send('/api/erp/write', 'POST', {})).status).toBe(404)
  })

  it('returns valid local proof evidence only, with no fallback fabricated proof', async () => {
    const { send } = await startTestBackend()
    writeFileSync(join(directory, 'native-evidence.json'), '{bad JSON')
    expect(((await send('/api/bootstrap')).data as BootstrapData).nativeEvidence).toEqual([])
    const evidence = [{ id: 'test-proof', title: 'Test evidence', kind: 'synthetic', observedAt: '2026-09-01T00:00:00Z', details: { verified: false } }]
    writeFileSync(join(directory, 'native-evidence.json'), JSON.stringify(evidence))
    expect(((await send('/api/bootstrap')).data as BootstrapData).nativeEvidence).toEqual(evidence)
    writeFileSync(join(directory, 'native-evidence.json'), JSON.stringify([...evidence, { invalid: true }]))
    expect(((await send('/api/bootstrap')).data as BootstrapData).nativeEvidence).toEqual([])
  })

  it('exposes queued/running/completed jobs and adopts the worker-persisted draft as saved with a TEST ONLY fake generator', async () => {
    let finish: ((value: unknown) => void) | undefined
    const TEST_ONLY_generator: BlueprintGenerator = {
      generate: vi.fn(async (_request, context) => {
        context.onStage('Running native Agent')
        return new Promise((resolve) => { finish = resolve })
      }),
    }
    const { send, runtime } = await startTestBackend(TEST_ONLY_generator)
    const response = await send('/api/jobs', 'POST', testRequest())
    expect(response.status).toBe(202)
    const job = response.data as GenerationJob
    expect(job.status).toBe('queued')
    expect(response.headers.location).toBe(`/api/jobs/${job.id}`)
    await vi.waitFor(() => expect(finish).toBeDefined())
    expect((await send(`/api/jobs/${job.id}`)).data).toMatchObject({ status: 'running', stage: 'Running native Agent' })
    finish?.(testBlueprint())
    await runtime.waitForIdle()
    const completed = (await send(`/api/jobs/${job.id}`)).data as GenerationJob
    expect(completed.status).toBe('succeeded')
    const generated = completed.blueprint!
    expect(generated).toMatchObject({ generator: 'copilot-studio', version: 1, reviewStatus: 'draft' })
    expect((await send(`/api/blueprints/${generated.id}`)).data).toEqual(generated)
    const persistence = updateBlueprintPersistence({ dirtyIds: new Set(['other-draft']), savedIds: new Set<string>() }, generated.id, 'saved')
    expect(persistence.dirtyIds).toEqual(new Set(['other-draft']))
    expect(persistence.savedIds.has(generated.id)).toBe(true)
    const bootstrap = await send('/api/bootstrap')
    expect((bootstrap.data as BootstrapData).blueprints).toHaveLength(getSeedBlueprints().length + 1)
    expect((bootstrap.data as BootstrapData).blueprints).toContainEqual(generated)
    expect((bootstrap.data as BootstrapData).capabilities).toMatchObject({ generatorReady: true, mode: 'native-browser' })
    expect(bootstrap.text).not.toContain(TEST_WORKFLOW_URL)
    expect((await send('/api/jobs/missing-job')).status).toBe(404)
  })

  it('does not allow test generator injection in production', () => {
    vi.stubEnv('NODE_ENV', 'production')
    try {
      expect(() => createApp(realDomainServices, { dataDirectory: directory, env: {}, TEST_ONLY: { generator: { generate: async () => testBlueprint() } } })).toThrow('NODE_ENV=test')
    } finally {
      vi.unstubAllEnvs()
    }
  })
})
