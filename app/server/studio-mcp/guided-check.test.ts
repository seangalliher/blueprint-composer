import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import express from 'express'
import { expect, it, vi } from 'vitest'
import { BlueprintStore } from '../store.js'
import { REPO_ROOT } from '../paths.js'
import { contractFingerprint, snapshotTool, type ContractSnapshot } from './contract.js'
import { ledgerSelection } from '../../src/domain/ledger-check.js'
import { profileFields } from '../../src/domain/entity-intent.js'
import { emptyFoundation } from '../../src/domain/core-foundation.js'
import { registerGuide } from './guided.js'
import type { StudioConnection } from './connection.js'
import { StudioMcpPublisher } from './publish.js'
import { StudioMcpEvaluator } from './evaluate.js'

it.each([
  'company check',
  'company receipt',
  'company changed',
  'company stale before create',
  'company stale before run',
  'company unexpected marker',
  'company changed after activation',
  'company lost response',
  'company lost shutdown',
  'present',
  'ledger',
  'ledger drift',
  'ledger after setup',
  'absent',
  'lost response',
  'wrong run',
  'wrong link',
  'changed revision',
  'stale connection',
  'maker denied before creation',
  'default before creation',
  'maker denied after activation',
  'wrong company',
  'wrong history scope',
  'wrong action workflow',
  'wrong action run',
  'wrong action environment',
  'partial connections',
  'partial initial history',
  'partial final history',
  'partial actions',
  'partial envelope',
  'previous activity',
  'readback drift',
])('runs a Finance-only guide through local HTTP with simulated Studio: %s', async (mode) => {
  const dir = mkdtempSync(join(tmpdir(), 'guided-check-'))
  let store = new BlueprintStore(dir, [])
  const environmentId = randomUUID()
  const workflowId = randomUUID()
  const account = 'ap@example.org'
  const target = {
    account,
    environment: environmentId,
    signInKey: 'test',
    invoice: 'DEMO-1',
    order: 'PO-2',
    company: 'DEMO',
  }
  const tools = ['manage_workflows', 'discover_resources'].map((name) => ({
    name,
    inputSchema: { type: 'object' },
  }))
  const snapshot: ContractSnapshot = {
    schemaVersion: 1,
    capturedAt: '2026-12-12T00:00:00.000Z',
    bridge: { version: '1.0.2', protocol: '2025-11-25' },
    ring: 'prod',
    environment: { type: 'Sandbox' },
    localTools: [],
    onlineTools: tools.map(snapshotTool),
    calls: [],
    fingerprint: contractFingerprint(tools),
  }
  let state = 'Draft',
    revision = 'v1',
    started = false,
    disabled = 0,
    stale = false
  const calls: string[] = []
  let flow: Record<string, unknown> = {}
  const answer = (action: string, params: Record<string, unknown>) => {
    calls.push(action)
    switch (action) {
      case 'list_connections':
        return {
          hasMore: stale && mode === 'partial connections',
          connections: [
            {
              connectorId: 'shared_dynamicsax',
              connectionId: stale && mode === 'stale connection' ? 'changed' : 'own',
              connectionReferenceLogicalName: 'ref',
              status: 'Connected',
              isOwner: true,
            },
          ],
        }
      case 'get_operation_schema':
        return {
          result: {
            Properties: { InputsDefinition: { properties: { dataset: { 'x-ms-dynamic-list': {} } } } },
          },
        }
      case 'resolve_parameter_values':
        return { result: { value: [{ value: 'demo.operations.dynamics.com' }] } }
      case 'resolve_dynamic_schema':
        return {environmentId,connectorId:'shared_dynamicsax',operationId:'GetItems',connectionId:'own',
          result:{properties:{LegalEntityId:{},AddressCountryRegionISOCode:{},AccountingCurrency:{},FiscalCalendar:{},ChartOfAccounts:{}}}}
      case 'validate':
        if(mode.startsWith('company '))flow=structuredClone(params)
        return { ...params, valid: true, findings: [] }
      case 'create':
        flow = structuredClone(params)
        return { workflowId, revision }
      case 'get_definition':
        return {
          ...flow,
          workflowId,
          environmentId,
          revision: started && mode === 'readback drift' ? 'other' : revision,
          editUrl:
            'https://copilotstudio.microsoft.com/environments/' + environmentId + '/flows/' + (mode === 'wrong link' ? randomUUID() : workflowId),
        }
      case 'list_runs':
        return {
          workflowId: mode === 'wrong history scope' ? 'another' : workflowId.toUpperCase(),
          nextLink: !started && mode === 'partial initial history' ? 'next' : null,
          truncated: started && mode === 'partial final history',
          items:
            started || mode === 'previous activity'
              ? [{ status: 'Succeeded', runId: mode === 'wrong run' ? 'different' : 'run' }]
              : [],
        }
      case 'list_run_actions':
        return {
          workflowId: mode === 'wrong action workflow' ? 'another' : workflowId,
          runId: mode === 'wrong action run' ? 'another' : 'run',
          continuationToken: mode === 'partial actions' ? 'more' : '',
          actions: mode.startsWith('ledger') ? [
            'Request_check_passed','Company','Ledger','Identity_check_passed','Country_matches',
            'Currency_matches','Calendar_differs','Chart_matches',
          ].map(actionName=>({actionName,status:'Succeeded'})) : [
            'Invoice',
            'Status',
            'Order',
            'Existing',
            'Check_request_passed',
            'Check_identity_passed',
            'Check_marker_passed',
            ...(mode==='company receipt'?['Check_sample_passed','Receipts','Check_receipts_passed','Confirm_delivery']:[]),
            mode === 'absent' || mode==='company receipt' ? 'No_prior_note' : 'Already_recorded',
          ].map((actionName) => ({
            actionName,
            environmentId: mode === 'wrong action environment' ? 'another' : environmentId,
            status:
              mode === 'wrong company' && actionName === 'Check_identity_passed' ? 'Skipped' : 'Succeeded',
          })),
        }
      case 'get_summary':
        if(mode==='company lost shutdown' && disabled)throw Error('No shutdown readback')
        return { summary: { workflowId, state, displayName: flow.displayName } }
      case 'set_enabled':
        if (params.enabled !== false) throw Error('Unexpected activation')
        disabled++
        state = 'Draft'
        return {}
      default:
        throw Error('Unexpected operation ' + action)
    }
  }
  const connection = {
    runExclusive: async (fn: () => Promise<unknown>) => fn(),
    status: async () => ({
      ready: true,
      account,
      signInKey: 'test',
      environment: { id: environmentId, type: 'Sandbox', name: 'Demo',
        isDefault: stale && mode === 'default before creation',
        canAuthor: !(stale && mode === 'maker denied before creation' ||
          state === 'Activated' && mode === 'maker denied after activation'),
      },
    }),
    onlineToolDescriptors: async () => tools,
    clearReadCache: async () => {},
    callOnlineTool: async (_name: string, args: { action: string; parameters: Record<string, unknown> }) => ({
      json: mode === 'partial envelope' && args.action === 'list_run_actions'
        ? { status: 'Succeeded', hasMore: true, data: answer(args.action, args.parameters) }
        : answer(args.action, args.parameters),
    }),
  } as unknown as StudioConnection
  const publish = vi.spyOn(StudioMcpPublisher.prototype, 'publishApproved').mockImplementation(async () => {
    state = 'Activated'
    revision = 'v2'
    return {
      status: 'published',
      state,
      workflowId,
      environmentId,
      revision,
      note: 'fixture',
      checkedAt: new Date().toISOString(),
    }
  })
  const test = vi
    .spyOn(StudioMcpEvaluator.prototype, 'executeApprovedTestRun')
    .mockImplementation(async () => {
      started = true
      if (mode === 'lost response' || mode==='company lost response') throw Error('Lost response')
      return {
        status: mode === 'changed revision' ? 'revision-mismatch' : 'matched',
        environmentId,
        workflowId,
        runId: 'run',
        executedRevision: revision,
        note: 'fixture',
        checkedAt: new Date().toISOString(),
      }
    })
  const app = express()
  app.use(express.json({ limit: '512kb' }))
  registerGuide(app, store, connection, async () => snapshot, dir)
  const server = app.listen(0, '127.0.0.1')
  try {
    await new Promise<void>((done) => server.once('listening', done))
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Missing local server')
    const post = async (path: string, input: object) => {
      const res = await fetch('http://127.0.0.1:' + address.port + '/api/guide/' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      })
      return { status: res.status, data: (await res.json()) as Record<string, unknown> }
    }
    if(mode.startsWith('company ')){
      const registration={environment:environmentId,tenantId:randomUUID(),clientId:randomUUID(),
        companyId:'DAT',sandbox:true as const,host:'demo.operations.dynamics.com'}
      writeFileSync(join(dir,'erp-mcp.json'),JSON.stringify(registration))
      const investigate=mode==='company receipt'?true:undefined
      const input={...target,investigate,company:randomUUID(),host:registration.host,process:'local-ap',version:3,
        blueprintVersion:1,fingerprint:'a'.repeat(64)}
      const binding={target:registration,selection:{id:input.company,version:3,afterSetup:true as const,
        environment:environmentId,entity:'AB02',country:'US',calendar:'Fiscal',currency:'USD',ledger:'Shared',fingerprint:input.fingerprint},
        process:input.process,blueprint:'local-blueprint',blueprintVersion:1,checkedAt:new Date().toISOString()}
      vi.spyOn(store,'invoiceBinding').mockImplementation(async()=>{
        if(mode==='company changed' && calls.includes('validate') ||
          mode==='company changed after activation' && state==='Activated')throw Error()
        return structuredClone(binding)
      })
      const path='company-invoice-validate'
      for(const edit of [{host:'other.operations.dynamics.com'},{environment:randomUUID()},{entity:'USMF'},{invoice:"bad'"}])
        expect((await post(path,{...input,...edit})).status).toBe(409)
      expect(calls).toEqual([])
      const checked=await post(path,input)
      expect(checked.status).toBe(mode==='company changed'?409:200)
      if(checked.status===200)expect(checked.data).toMatchObject({entity:'AB02',host:registration.host,reference:'ref',version:3})
      expect(JSON.stringify(flow)).toContain("dataAreaId eq 'ab02'")
      expect(calls.filter(call=>!['list_connections','get_operation_schema','resolve_parameter_values','validate'].includes(call))).toEqual([])
      expect(calls.filter(call=>call==='validate')).toHaveLength(1)
      if(mode==='company changed')return
      expect(checked.data.investigate).toBe(investigate)
      expect(JSON.stringify(flow).includes('VendPackingSlipTransBiEntities')).toBe(!!investigate)
      const create={id:checked.data.id,confirm:'create-draft'}
      expect((await post('create',{id:create.id})).status).toBe(409)
      expect((await post('company-invoice-create',{id:create.id})).status).toBe(409)
      expect(calls).not.toContain('create')
      if(mode==='company stale before create')binding.checkedAt='changed'
      const draft=await post('company-invoice-create',create)
      if(mode==='company stale before create'){
        expect(draft.status).toBe(409)
        expect(calls).not.toContain('create')
        return
      }
      expect(draft.status).toBe(200)
      expect(store.invoiceChecks(input.company)[0]).toMatchObject({url:draft.data.url,process:input.process,entity:'AB02'})
      expect(store.invoiceChecks(input.company)[0].run).toBeUndefined()
      expect((await post('company-invoice-create',create)).status).toBe(409)
      expect(calls.filter(call=>call==='create')).toHaveLength(1)
      const approval={id:draft.data.id,confirm:'activate-run-disable',expectMissingReceipt:investigate,expected:investigate || mode==='company unexpected marker'?'absent':'present'}
      expect((await post('company-invoice-test',{...approval,expectMissingReceipt:investigate?undefined:true})).status).toBe(409)
      if(investigate)expect((await post('company-invoice-test',{...approval,expected:'present'})).status).toBe(409)
      expect((await post('company-invoice-test',{id:draft.data.id})).status).toBe(409)
      expect(publish).not.toHaveBeenCalled()
      if(mode==='company stale before run')binding.checkedAt='changed'
      const tested=await post('company-invoice-test',approval)
      if(mode==='company changed after activation' || mode==='company lost response' || mode==='company lost shutdown'){
        expect(tested.status).toBe(409)
        expect(disabled).toBe(1)
        expect(test).toHaveBeenCalledTimes(mode==='company changed after activation'?0:1)
        store.close()
        store=new BlueprintStore(dir,[])
        const {attempt,...saved}=store.invoiceChecks(input.company)[0]
        expect(saved.run).toBeUndefined()
        expect(attempt?.expected).toBe('present')
        expect(!!attempt?.executionRequested).toBe(mode!=='company changed after activation')
        expect(attempt?.observed).toBe(mode==='company lost shutdown'?'present':undefined)
        expect(!!attempt?.disabledAt).toBe(mode!=='company lost shutdown')
        expect(()=>store.beginInvoiceAttempt(saved,'absent')).toThrow()
        expect(store.invoiceChecks(randomUUID())).toEqual([])
        expect(JSON.stringify(attempt)).not.toMatch(/DEMO-1|PO-2|ap@example/)
        expect((await post('company-invoice-test',approval)).status).toBe(409)
        expect(publish).toHaveBeenCalledOnce()
        expect(existsSync(join(dir,'guided-operation.json'))).toBe(true)
        return
      }
      if(mode==='company stale before run'){
        expect(tested.status).toBe(409)
        expect(publish).not.toHaveBeenCalled()
        return
      }
      expect(tested.status).toBe(200)
      expect(tested.data.run).toMatchObject({id:'run',expected:approval.expected,observed:investigate?'absent':'present',disabled:true})
      if(investigate)expect(tested.data.run).toMatchObject({routing:'confirmDelivery'})
      expect(store.invoiceChecks(input.company)[0].run).toEqual(tested.data.run)
      expect(store.invoiceChecks(randomUUID())).toHaveLength(0)
      expect(test).toHaveBeenCalledOnce()
      expect(test.mock.calls[0][0]).toMatchObject({blueprintId:binding.blueprint,blueprintVersion:1,triggerInputs:{caseDetails:'CHECK/DEMO-1'}})
      store.close()
      store=new BlueprintStore(dir,[])
      const receipt=store.invoiceChecks(input.company)[0]
      expect(receipt.run).toEqual(tested.data.run)
      expect(receipt.attempt).toBeUndefined()
      expect(JSON.stringify(receipt)).not.toMatch(/DEMO-1|PO-2|ap@example/)
      expect(()=>store.recordInvoiceCheck(receipt)).toThrow()
      expect((await post('company-invoice-test',approval)).status).toBe(409)
      expect(publish).toHaveBeenCalledOnce()
      expect(disabled).toBe(1)
      return
    }
    if (mode.startsWith('ledger')) {
      const afterSetup = mode==='ledger after setup'
      const company = store.saveCompany({name:'Test company',entity:'DEMO',version:1})
      const input = {
        company:company.id,previous:0,fingerprint:store.companyDesign(company.id).fingerprint,reviewed:false,
        draft:{environment:'Dynamics 365',pack:'Acquisition',policy:'Policy',owner:'Owner',application:'App',
          technology:'System',foundation:'Foundation',country:'US',currency:'USD',calendar:'Fiscal',ledger:'Chart',
          core:{...emptyFoundation('DEMO'),mode:afterSetup?'New company':'Existing company',environmentId,
            ...(afterSetup ? {profile:Object.fromEntries(profileFields.map(([key])=>[key,'Private proposal']))} : {})}},
      }
      const design = store.saveCompanyDesign(input)
      const selection = ledgerSelection(design,afterSetup)
      if (afterSetup) {
        expect(selection?.afterSetup).toBe(true)
        expect(selection?.preflight).toBeUndefined()
        expect(JSON.stringify(selection)).not.toContain('Private proposal')
        expect(ledgerSelection(design)?.preflight).toBe(true)
      } else expect(ledgerSelection(design,true)).toBeUndefined()
      const validated = await post('ledger-validate',{environment:environmentId,account,signInKey:'test',
        host:'demo.operations.dynamics.com',selection})
      expect(validated.status).toBe(200)
      if(mode==='ledger drift') store.saveCompanyDesign({...input,previous:1})
      const created = await post('ledger-create',{id:validated.data.id})
      if(mode==='ledger drift'){
        expect(created.status).toBe(409)
        expect(calls).not.toContain('create')
        return
      }
      expect(created.status).toBe(200)
      const checked = await post('ledger-test',{id:created.data.id})
      expect(checked.status).toBe(202)
      expect(checked.data).toEqual({pending:true})
      await vi.waitFor(async()=>{
        const read = await post('result',{id:created.data.id})
        expect(read.data).toMatchObject({pending:false,result:{disabled:true,runId:'run',comparison:{country:true,currency:true,calendar:false,ledger:true}}})
      })
      expect(test.mock.calls[0][0].triggerInputs).toEqual({caseDetails:'LEDGER/DEMO'})
      expect(store.latestFinanceCheck(selection!)).toMatchObject({disabled:true,runId:'run',comparison:{calendar:false}})
      if (afterSetup) {
        const before=ledgerSelection(design)!
        const completed=store.latestFinanceCheck(selection!)!
        expect(store.latestFinanceCheck(before)).toBeUndefined()
        store.recordFinanceCheck({...completed,selection:before,runId:'preflight',
          comparison:{companyVisible:true,ledgerVisible:true,currency:true,calendar:true,ledger:true}})
        expect(store.latestFinanceCheck(before)?.runId).toBe('preflight')
        expect(store.latestFinanceCheck(selection!)?.runId).toBe('run')
        expect(store.latestFinanceCheck({...selection!,afterSetup:undefined})).toBeUndefined()
      }
      const current=ledgerSelection(store.saveCompanyDesign({...input,previous:1}),afterSetup)!
      expect(store.latestFinanceCheck(selection!)).toBeUndefined()
      expect(store.latestFinanceCheck(current)).toBeUndefined()
      expect(()=>store.financeHistory(selection!)).toThrow()
      const history=await fetch('http://127.0.0.1:'+address.port+'/api/finance/check-history',{
        method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(current),
      })
      expect(history.headers.get('cache-control')).toBe('no-store')
      expect(await history.json()).toMatchObject([
        ...(afterSetup ? [{selection:{preflight:true,version:1}}] : []),
        {selection:{version:1},comparison:{calendar:false}},
      ])
      const changed=ledgerSelection(store.saveCompanyDesign({...input,previous:2,draft:{
        ...input.draft,core:{...input.draft.core,environmentId:'99999999-9999-4999-8999-999999999999'},
      }}))!
      expect(store.financeHistory(changed)).toEqual([])
      expect(disabled).toBe(1)
      expect((await post('ledger-test',{id:created.data.id})).status).toBe(409)
      expect(test).toHaveBeenCalledTimes(1)
      return
    }
    const source = readFileSync(
      join(REPO_ROOT, 'samples/process-documents/source-to-pay/invoice-exception-triage.md'),
      'utf8',
    )
    expect((await post('save', { source, title: 'Invoice' })).data.pilot).toBe(true)
    const review = await post('validate', target)
    expect(review.data).toMatchObject({ marker: 'PBC TEST DEMO-1', dataset: 'demo.operations.dynamics.com' })
    stale = ['stale connection', 'partial connections', 'maker denied before creation', 'default before creation'].includes(mode)
    const draft = await post('create', { id: review.data.id })
    if (stale) {
      expect(draft.status).toBe(409)
      expect(calls).not.toContain('create')
      return
    }
    if (mode === 'wrong link') {
      expect(draft.status).toBe(409)
      expect(existsSync(join(dir, 'guided-operation.json'))).toBe(true)
      expect(publish).not.toHaveBeenCalled()
      expect(test).not.toHaveBeenCalled()
      return
    }
    expect(draft.status, JSON.stringify(draft.data)).toBe(200)
    expect(JSON.stringify(flow)).not.toMatch(/PostItem|shared_teams|Approval|agentnode/)
    const run = await post('test', { id: draft.data.id })
    if (mode === 'maker denied after activation') {
      expect(run.status).toBe(409)
      expect(publish).toHaveBeenCalledTimes(1)
      expect(test).not.toHaveBeenCalled()
      expect(disabled).toBe(1)
      expect(state).toBe('Draft')
      return
    }
    const uncertain = [
      'wrong history scope',
      'wrong action workflow',
      'wrong action run',
      'wrong action environment',
      'partial initial history',
      'partial final history',
      'partial actions',
      'partial envelope',
      'previous activity',
      'changed revision',
      'lost response',
      'wrong run',
      'readback drift',
    ].includes(mode)
    expect(run.status, JSON.stringify(run.data)).toBe(uncertain ? 409 : 200)
    expect(existsSync(join(dir, 'guided-operation.json'))).toBe(uncertain)
    if (!uncertain) expect(run.data).toMatchObject({ duplicate: mode === 'present', disabled: true })
    if (mode === 'absent') expect(run.data.outcome).toContain('No matching')
    if (mode === 'wrong company') expect(run.data.outcome).toContain('inconclusive')
    expect((await post('test', { id: draft.data.id })).status).toBe(409)
    const expected = ['previous activity', 'partial initial history', 'wrong history scope'].includes(mode) ? 0 : 1
    if (mode.startsWith('partial') || mode.startsWith('wrong action') || mode === 'wrong history scope') {
      expect(run.data).not.toHaveProperty('duplicate')
      expect(run.data.message).toContain(expected ? 'Workflow disabled' : 'empty run history')
      const recovery = await post('result', { id: draft.data.id })
      expect(recovery.data).toMatchObject({ pending: false, message: run.data.message })
      expect(recovery.data).not.toHaveProperty('result')
    }
    expect(publish).toHaveBeenCalledTimes(expected)
    expect(test).toHaveBeenCalledTimes(expected)
    if (expected) expect(test.mock.calls[0][0].triggerInputs).toEqual({ caseDetails: 'CHECK/DEMO-1' })
    expect(disabled).toBe(expected)
    expect(state).toBe('Draft')
  } finally {
    test.mockRestore()
    publish.mockRestore()
    server.closeAllConnections()
    await new Promise<void>((done) => server.close(() => done()))
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
