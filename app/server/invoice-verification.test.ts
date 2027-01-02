import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { createServer, request } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as domain from '../src/domain/index.js'
import { createApp } from './app.js'
import { BlueprintStore } from './store.js'
import * as policy from './reviewer-key.js'
import { checkInvoiceOutcomes, inspectionRequest } from './invoice-verification.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { initialProcessCatalog } from '../src/domain/process-catalog.js'
import { traceExample } from '../src/domain/invoice-trace.js'
import { singleRoleReview } from '../src/domain/company-change.js'
import { decisionsForTarget, goalEvidence, reportedCase } from '../src/domain/goal-evidence.js'
import { exampleRates } from '../src/domain/invoice-cost.js'
import { measure, type Journal } from '../src/domain/improvements.js'

function fixture() {
  const b = getSeedBlueprints().find((b) => b.id === 'invoice-exception-triage')!
  const company = randomUUID()
  const url = 'https://copilotstudio.microsoft.com/environments/' + randomUUID() + '/flows/' + randomUUID()
  const p = {
    ...initialProcessCatalog([b])[0],
    workflows: [
      {
        name: 'Invoice',
        url,
        blueprintVersion: b.version,
        linkedAt: '2025-12-01T00:00:00Z',
        lifecycle: 'published' as const,
        verification: 'service-verified' as const,
        serviceRevision: 'rev1',
      },
    ],
  }
  const trace = traceExample(company, p, b)
  trace.source = 'observed'
  trace.deployment = url
  trace.revision = 'rev1'
  trace.records[2].correct = null
  const rates = exampleRates()
  const baseline = measure(trace, company, p, b, rates)
  const id = randomUUID()
  const journal: Journal = {
    history: [
      {
        id,
        company,
        process: p.id,
        revision: p.version,
        blueprint: b.id,
        before: b.version,
        after: b.version + 1,
        owner: 'Finance',
        recorded: baseline.recorded,
        action: { kind: 'Optimize', share: false, consent: true, trace, rates },
        baseline,
      },
    ],
    patterns: [],
  }
  const select = { reference: id, cohort: 'baseline' as const }
  return { journal, select, trace }
}
async function signedFixture({ journal, select, trace }: {
  journal: Journal
  select: { reference: string; cohort: 'baseline' | 'later' }
  trace: ReturnType<typeof traceExample>
} = fixture()) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const read = async (id: string) =>
    id === trace.company ? publicKey.export({ type: 'spki', format: 'der' }).toString('base64') : undefined
  const scope = (await checkInvoiceOutcomes(journal, select))!.scope!
  const report = {
    purpose: 'composer.invoice-quality.v1',
    issuedAt: '2026-01-31T00:00:00Z',
    scope,
    verdicts: trace.records.map((r, i) => ({ case: r.case, correct: i === 3 ? null : i !== 4 })),
  }
  const signed = () => {
    const message = JSON.stringify(report)
    return inspectionRequest.parse({
      ...select,
      receipt: { message, signature: sign(null, Buffer.from(message), privateKey).toString('base64') },
    })
  }
  return { journal, select, trace, read, scope, report, signed }
}
it('reads only a single machine policy value with the expected format', async () => {
  const { read, trace } = await signedFixture()
  const publicKey = await read(trace.company)
  const value = '    Ed25519SPKI    REG_SZ    ' + publicKey + '\r\n'
  expect(
    policy.parseReviewPolicy('HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\BlueprintComposer\r\n' + value),
  ).toBe(publicKey)
  expect(policy.parseReviewPolicy(value + value)).toBeUndefined()
  expect(policy.parseReviewPolicy(value.replace('REG_SZ', 'REG_EXPAND_SZ'))).toBeUndefined()
  expect(await policy.installedReviewerKey('shared')).toBeUndefined()
})
it('summarizes local case evidence after restart without exposing case IDs or another company', () => {
  const directory = mkdtempSync(join(tmpdir(),'enterprise-reports-'))
  try {
    const { trace, select } = retained(directory)
    const store = new BlueprintStore(directory, getSeedBlueprints())
    try {
      store.saveCompany({ name:'No evidence', entity:'', version:1 })
      const now = Date.parse('2026-03-01T00:00:00Z')
      expect(store.enterpriseInvoiceReports(30, now).reports).toEqual([])
      const report = store.enterpriseInvoiceReports(90, now)
      expect(report.reports).toHaveLength(1)
      expect(report.reports[0]).toMatchObject({
        reference:select.reference, company:trace.company, process:trace.process, stage:'baseline',
      })
      expect(report.attentionCompanies).toBe(0)
      expect(report.reports[0].historical).toBe(true)
      expect(JSON.stringify(report)).not.toContain(trace.records[0].case)
      expect(JSON.stringify(report)).not.toContain(trace.deployment)
      expect(store.enterpriseInvoiceReports(90, now)).toEqual(report)
    } finally {
      store.close()
    }
  } finally {
    rmSync(directory, { recursive:true, force:true })
  }
})

function retained(directory: string) {
  const store = new BlueprintStore(directory, getSeedBlueprints())
  try {
    const company = store.saveCompany({ name: 'Fixture', entity: '', version: 1 })
    const source = store.listProcesses().find((x) => x.blueprintId === 'invoice-exception-triage')!
    const process = store.adoptProcess({
      companyId: company.id,
      companyVersion: company.version,
      processId: source.id,
      processVersion: source.version,
      blueprintVersion: store.getBlueprint(source.blueprintId)!.version,
      owner: 'Finance',
      reviewer: '',
      metric: 'Time',
      goal: 'Resolve invoices',
      today: '',
      changes: '',
      direction: 'reduce',
    })
    const b = store.getBlueprint(process.blueprintId)!
    // Simulate a publication in the disposable database only. No Studio calls.
    const trace = traceExample(company.id, process, b)
    trace.source = 'observed'
    trace.deployment =
      'https://copilotstudio.microsoft.com/environments/' + randomUUID() + '/flows/' + randomUUID()
    trace.revision = 'rev1'
    trace.records[2].correct = null
    store['database'].prepare('UPDATE process_catalog SET record=? WHERE id=?').run(
      JSON.stringify({
        ...process,
        workflows: [
          {
            name: 'Invoice',
            url: trace.deployment,
            blueprintVersion: b.version,
            linkedAt: '2025-12-01T00:00:00Z',
            lifecycle: 'published',
            verification: 'service-verified',
            serviceRevision: trace.revision,
          },
        ],
      }),
      process.id,
    )
    store.reviewInvoiceDesign({
      processId: process.id,
      processVersion: process.version,
      blueprintId: b.id,
      version: b.version,
      owner: process.ownerRole,
      reviewed: true,
      choice: 'Prevention',
      feedback: { kind: 'Optimize', share: false, consent: true, trace, rates: exampleRates() },
    })
    const journal = store.invoiceJournal(process.id)
    return { journal, trace, select: { reference: journal.history[0].id, cohort: 'baseline' as const } }
  } finally {
    store.close()
  }
}
it('creates one local plan per current outcome decision without copying private review details',()=>{
  const directory=mkdtempSync(join(tmpdir(),'outcome-plan-'))
  const {trace,select,review,journal}=qualityFixture(directory)
  const store=new BlueprintStore(directory,getSeedBlueprints())
  try{
    const company=trace.company
    const input={action:'copy',name:'Earlier evidence',policy:'inherit',processes:[trace.process],
      fingerprint:store.companyChanges(company).fingerprint,review:{...review,reference:select.reference,stage:'later'}}
    const create=(patch:object={})=>store.changeCompanyPlan(company,{...input,review:{...input.review,...patch}})
    for(const patch of [{reference:randomUUID()},{stage:'baseline'},{previous:1},{result:randomUUID()},{revision:2}])
      expect(()=>create(patch)).toThrow()
    const peer=store.saveCompany({name:'Other company',entity:'',version:1})
    const source=store.listProcesses().find(x=>x.blueprintId==='invoice-exception-triage')!
    const adopted=store.adoptProcess({companyId:peer.id,companyVersion:peer.version,
      processId:source.id,processVersion:source.version,blueprintVersion:store.getBlueprint(source.blueprintId)!.version,
      owner:'Finance',reviewer:'Manager',metric:'Time',goal:'Resolve invoices',today:'',changes:'',direction:'reduce'})
    expect(()=>store.changeCompanyPlan(peer.id,{...input,processes:[adopted.id],
      fingerprint:store.companyChanges(peer.id).fingerprint})).toThrow()
    expect(store.companyChanges(peer.id).plans).toHaveLength(0)
    const [plan]=create().plans
    expect(plan.origin).toMatchObject({...input.review,simulation:false,contextual:false})
    expect(singleRoleReview(plan,'missing')).toBe(false)
    expect(JSON.stringify(plan)).not.toMatch(/Review incorrect decisions|All exceptions|copilotstudio\.microsoft\.com/)
    expect(()=>create()).toThrow()
    store.changeCompanyPlan(company,{action:'discard',id:plan.id,version:plan.version})
    const r=journal.history[0].reviews![0]
    store.reviewOutcome(trace.process,{...input.review,previous:1,unit:r.unit,aligned:true,
      population:r.population,start:r.start,end:r.end,feedback:'',decision:'Keep current design',reason:'Reconsidered'})
    expect(()=>create()).toThrow()
    expect(()=>create({previous:1})).toThrow()
    expect(store.companyChanges(company).plans).toHaveLength(0)
  }finally{
    store.close()
    rmSync(directory,{recursive:true,force:true})
  }
})

it('keeps a visited step assignment in one proposal tied to the current review',()=>{
  const directory=mkdtempSync(join(tmpdir(),'reviewed-role-'))
  const {trace,select,review}=qualityFixture(directory)
  const store=new BlueprintStore(directory,getSeedBlueprints())
  try{
    const company=trace.company
    const {source,fingerprint}=store.companyChanges(company)
    const process=store.getProcess(trace.process)!
    const design=store.getBlueprint(trace.blueprint)!
    const step=design.nodes.find(n=>n.label==='Read confirmed receipt')!.id
    const input={action:'copy',name:'Review responsibility',policy:'inherit',processes:[trace.process],
      fingerprint,review:{...review,reference:select.reference,stage:'later'},assignment:{step,value:'Controller'}}
    const draft=(patch:object)=>store.changeCompanyPlan(company,{...input,...patch})
    for(const patch of [{review:undefined},{review:{...input.review,previous:4}},
      {assignment:{step:'missing',value:'Controller'}},{assignment:{step,value:' '}},
      {assignment:{step:trace.records[0].events[0].step,value:'Controller'}}])
      expect(()=>draft(patch)).toThrow()
    expect(store.companyChanges(company).plans).toHaveLength(0)
    const [plan]=draft({}).plans
    expect(plan.edits).toEqual([{key:JSON.stringify([trace.process,trace.blueprint,'role:'+step]),value:'Controller'}])
    expect(plan.origin).toMatchObject({...input.review,simulation:false,contextual:false})
    const key=plan.edits[0].key
    expect(singleRoleReview(plan,key)).toBe(true)
    expect(singleRoleReview(plan,'another step')).toBe(false)
    expect(singleRoleReview({...plan,edits:[...plan.edits,{key:'policy',value:'New policy'}]},key)).toBe(false)
    expect(singleRoleReview({...plan,schedule:{owner:'Controller',start:'2026-02-01',end:'2026-03-01'}},key)).toBe(false)
    expect(singleRoleReview({...plan,origin:undefined},key)).toBe(false)
    expect(()=>draft({})).toThrow()
    expect(store.companyChanges(company).plans).toHaveLength(1)
    expect(store.companyChanges(company).source).toEqual(source)
    expect(store.getProcess(trace.process)).toEqual(process)
    expect(store.getBlueprint(trace.blueprint)).toEqual(design)
  }finally{
    store.close()
    rmSync(directory,{recursive:true,force:true})
  }
})

function qualityFixture(directory: string) {
  const initial = retained(directory)
  const store = new BlueprintStore(directory, getSeedBlueprints())
  try {
    const { company, process, blueprint, deployment } = initial.trace
    const p = store.getProcess(process)!
    const b = store.getBlueprint(blueprint)!
    const before = store.getBlueprintRevision(blueprint, initial.trace.version)!.snapshot
    const trace = traceExample(company, p, before, undefined, b)
    trace.source = 'observed'
    trace.population = trace.records.length
    trace.deployment = deployment
    trace.revision = 'rev2'
    trace.records[0].correct = false
    const workflows = [{ ...p.workflows[0], blueprintVersion: b.version, serviceRevision: trace.revision }]
    store['database'].prepare('UPDATE process_catalog SET record=? WHERE id=?').run(
      JSON.stringify({ ...p, workflows }), process,
    )
    const reference = initial.select.reference
    store.recordFollowup(process, { reference, consent: true, trace })
    const cap = randomUUID()
    const result = randomUUID()
    const model = store.saveCompanyModel({
      companyId: company, companyVersion: store.directory().companies[0].version, version: 0,
      strategy: 'Pay accurately',
      objectives: [{ id: randomUUID(), owner: 'AP', name: 'Improve review', results: [
        { id: result, metric: 'Correct cases (%)', baseline: 70, target: 95, period: 'February', capabilities: [cap] },
      ] }],
      capabilities: [{ id: cap, name: 'Review', processes: [{
        processId: process, processVersion: p.version, blueprintId: blueprint, blueprintVersion: b.version,
      }] }],
    })
    const review = { previous: 0, result, revision: 1 }
    const journal = store.reviewOutcome(process, {
      ...review, reference, stage: 'later', unit: 'Correct cases (%)', aligned: true,
      population: 'All exceptions', start: '2026-02-01', end: '2026-02-28', feedback: '',
      decision: 'Explore a change', reason: 'Review incorrect decisions',
    })
    expect(journal.history[0].reviews![0].reasons).toEqual([])
    return { journal, trace, select: { reference, cohort: 'later' as const }, review, model }
  } finally {
    store.close()
  }
}
it('scopes readings and alert counts before aggregation and rejects stale or invalid selections', () => {
  const directory = mkdtempSync(join(tmpdir(), 'enterprise-scope-'))
  try {
    const { trace } = qualityFixture(directory)
    let store = new BlueprintStore(directory, getSeedBlueprints())
    try {
      const west = store.saveCompany({ name:'West', entity:'', version:1 })
      const north = store.saveCompany({ name:'North', entity:'', version:1 })
      const regional = store.changeHomeGroup({name:'Region', members:[west.id,north.id]}).saved!
      const finance = store.changeHomeGroup({name:'Finance', members:[west.id,trace.company]}).saved!
      expect(()=>store.changeHomeGroup({name:'REGION',members:[north.id]})).toThrow()
      expect(()=>store.changeHomeGroup({name:'Empty',members:[]})).toThrow()
      expect(()=>store.changeHomeGroup({name:'Unknown',members:[randomUUID()]})).toThrow()
      expect(()=>store.changeHomeGroup({name:'Duplicate',members:[north.id,north.id]})).toThrow()
      store.close()
      store = new BlueprintStore(directory, [])
      expect(store.homeGroups()).toEqual([regional,finance])
      const report = (scope:string)=>store.enterpriseInvoiceReports(90,Date.parse('2026-03-01T00:00:00Z'),scope)
      expect(report('group/'+regional.id+'/1')).toMatchObject({
        reportingCompanies:0,attentionCompanies:0,hasHistory:false,themes:[],reports:[],
      })
      expect(report('group/'+finance.id+'/1')).toEqual(report(trace.company))
      expect(report(west.id).reports).toEqual([])
      expect(report('enterprise').reportingCompanies).toBe(1)
      expect(()=>report(randomUUID())).toThrow()
      const updated=store.changeHomeGroup({...finance,members:[north.id]}).saved!
      expect(()=>report('group/'+finance.id+'/1')).toThrow()
      expect(report('group/'+finance.id+'/2').reports).toEqual([])
      expect(()=>store.changeHomeGroup({...finance,name:'Old'})).toThrow()
      store.changeHomeGroup({id:updated.id,version:updated.version,remove:true})
      expect(()=>report('group/'+finance.id+'/2')).toThrow()
      expect(store.directory().companies).toHaveLength(3)
    } finally {
      store.close()
    }
  } finally {
    rmSync(directory, { recursive:true, force:true })
  }
})

it('separates historical baselines from follow-up outcomes on Home', () => {
  const directory = mkdtempSync(join(tmpdir(), 'enterprise-followup-'))
  try {
    const { trace } = qualityFixture(directory)
    const store = new BlueprintStore(directory, getSeedBlueprints())
    try {
      const report = store.enterpriseInvoiceReports(90, Date.parse('2026-03-01T00:00:00Z'))
      expect(report.reportingCompanies).toBe(1)
      expect(report.attentionCompanies).toBe(1)
      expect(report.themes).toEqual([{ topic: 'Incorrect outcomes', companies: 1 }])
      expect(report.reports).toMatchObject([
        { stage: 'later', sample: { correct: trace.records.length - 1 }, historical: false },
        { stage: 'baseline', sample: null, historical: true, themes: [] },
      ])
    } finally {
      store.close()
    }
  } finally {
    rmSync(directory, { recursive:true, force:true })
  }
})

it('rechecks shared Studio evidence before comparing quality or planning from a reviewed sample',()=>{
  const directory=mkdtempSync(join(tmpdir(),'shared-outcome-'))
  try {
    const {trace,select,review,journal}=qualityFixture(directory)
    const store=new BlueprintStore(directory,getSeedBlueprints())
    try {
      const company=trace.company
      const source=store.listProcesses().find(p=>p.blueprintId!=='invoice-exception-triage' && p.id!==trace.process)!
      const peer=store.adoptProcess({companyId:company,companyVersion:store.directory().companies[0].version,
        processId:source.id,processVersion:source.version,blueprintVersion:store.getBlueprint(source.blueprintId)!.version,
        owner:'Finance',reviewer:'Manager',metric:'Time',goal:'Review',today:'',changes:'',direction:'reduce'})
      const link=store.getProcess(trace.process)!.workflows[0]
      const update=(serviceRevision:string)=>store['database'].prepare('UPDATE process_catalog SET record=? WHERE id=?').run(
        JSON.stringify({...peer,workflows:[{...link,serviceRevision,name:'Private peer',blueprintVersion:store.getBlueprint(peer.blueprintId)!.version}]}),peer.id)
      const verified=trace.records.map(r=>({case:r.case,status:'matched',verdict:r.correct}))
      const quality=()=>store.compareInvoiceQuality(trace.process,select.reference,'later',review,verified)
      const plan=()=>store.changeCompanyPlan(company,{action:'copy',name:'Test plan',policy:'inherit',processes:[trace.process],
        fingerprint:store.companyChanges(company).fingerprint,review:{...review,reference:select.reference,stage:'later'}})
      update(link.serviceRevision!)
      expect(quality()).toMatchObject({target:95})
      update('different')
      expect(quality()).toBeUndefined()
      expect(()=>plan()).toThrow()
      const disputed=store.invoiceJournal(trace.process)
      expect(disputed.history).toEqual(journal.history)
      const entry={companyId:company,p:store.getProcess(trace.process)!,b:store.getBlueprint(trace.blueprint)!}
      const rows=goalEvidence(entry,disputed,Date.now())
      expect(decisionsForTarget(rows,review.result,review.revision)).toMatchObject([{context:'Review shared workflow'}])
      const selection={reference:select.reference,stage:'later' as const,caseId:trace.records[0].case}
      expect(reportedCase(entry,disputed,selection)).toBeUndefined()
      expect(reportedCase(entry,journal,selection)).toMatchObject({revision:trace.revision})
      expect(JSON.stringify(disputed)).not.toContain('Private peer')
      update(link.serviceRevision!)
      expect(store.invoiceJournal(trace.process)).toEqual(journal)
      expect(quality()).toMatchObject({target:95})
      expect(plan().plans).toHaveLength(1)
    } finally {store.close()}
  } finally {rmSync(directory,{recursive:true,force:true})}
})

async function exercise(managed: boolean, quality = false) {
  const directory = mkdtempSync(join(tmpdir(), 'composer-verification-'))
  try {
    const data = quality ? qualityFixture(directory) : retained(directory)
    const { journal, select, trace, read, signed, scope, report } = await signedFixture(data)
    const runtime = createApp(domain, { dataDirectory: directory })
    const server = createServer(runtime.app)
    const keyRead = managed ? undefined : vi.spyOn(policy, 'installedReviewerKey').mockImplementation(read)
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
      const address = server.address()
      if (!address || typeof address === 'string') throw Error('No test server')
      const post = (value: unknown, path = '/api/invoice-journal/' + trace.process + '/check') =>
        new Promise<{ status: number | undefined; body: unknown }>((resolve, reject) => {
          const req = request(
            {
              host: '127.0.0.1',
              port: address.port,
              method: 'POST',
              path,
              headers: {
                Host: '127.0.0.1:' + runtime.configuration.port,
                'Content-Type': 'application/json',
                Connection: 'close',
              },
            },
            (res) => {
              let raw = ''
              res.on('data', (chunk) => (raw += chunk))
              res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(raw) }))
            },
          )
          req.on('error', reject)
          req.end(JSON.stringify(value))
        })
      expect(await post(select)).toEqual({ status: 200, body: { scope } })
      if (keyRead) expect(keyRead).not.toHaveBeenCalled()
      if ('review' in data) {
        const review = data.review
        report.issuedAt = '2026-03-01T00:00:00Z'
        const compare = () => post({ ...signed(), review })
        expect(await compare()).toMatchObject({ body: { quality: { pending: expect.stringMatching(/disputed/) } } })
        report.verdicts = trace.records.map(r => ({ case: r.case, correct: r.correct }))
        report.verdicts[0].correct = null
        expect(await compare()).toMatchObject({ body: { quality: { pending: expect.stringMatching(/missing/) } } })
        report.verdicts[0].correct = true
        expect(await compare()).toMatchObject({ body: { quality: { pending: expect.stringMatching(/disputed/) } } })
        report.verdicts[0].correct = false
        expect(await post({ ...signed(), review: { ...review, result: randomUUID() } }))
          .toMatchObject({ body: { quality: { pending: expect.stringMatching(/Reopen/) } } })
        const count = trace.records.length
        const percentage = (count - 1) / count * 100
        expect(await compare()).toMatchObject({
          status: 200, body: { quality: { correct: count - 1, count, percentage, target: 95, gap: percentage - 95 } },
        })
        expect(await post({ ...signed(), review: { ...review, target: 0 } })).toMatchObject({ status: 400 })
        data.model.objectives[0].results[0].target = 90
        expect(await post(data.model, '/api/company-model')).toMatchObject({ status: 200 })
        expect(await compare()).toMatchObject({ body: { quality: { pending: expect.stringMatching(/Reopen/) } } })
        return
      }
      if (managed) {
        const unconfigured = { status: 200, body: { unconfigured: true } }
        expect(await post(signed())).toEqual(unconfigured)
        const key = 'HKLM\\SOFTWARE\\Policies\\BlueprintComposer\\InvoiceReview\\' + trace.company
        const reg = (...args: string[]) =>
          execFileSync('C:\\Windows\\System32\\reg.exe', [...args, '/reg:64'], {
            windowsHide: true,
            stdio: 'ignore',
            timeout: 5000,
          })
        const set = async (reader: typeof read) =>
          reg('add', key, '/v', 'Ed25519SPKI', '/t', 'REG_SZ', '/d', (await reader(trace.company))!, '/f')
        expect(() => reg('query', key)).toThrow()
        await set(read)
        try {
          expect(await post(signed())).toMatchObject({ status: 200, body: { results: expect.any(Array) } })
          const rotated = await signedFixture(data)
          await set(rotated.read)
          expect(await post(signed())).toMatchObject({ status: 400 })
          expect(await post(rotated.signed())).toMatchObject({
            status: 200,
            body: { results: expect.any(Array) },
          })
        } finally {
          reg('delete', key, '/f')
        }
        expect(await post(signed())).toEqual(unconfigured)
        return
      }
      const input = signed()
      expect(await post(input)).toMatchObject({
        status: 200,
        body: { results: expect.arrayContaining([expect.objectContaining({ status: 'disputed' })]) },
      })
      expect(await post({ ...input, cohort: 'later' })).toMatchObject({ status: 400 })
      keyRead!.mockResolvedValue(undefined)
      expect(await post(input)).toEqual({ status: 200, body: { unconfigured: true } })
      expect(keyRead).toHaveBeenCalledTimes(2)
    } finally {
      keyRead?.mockRestore()
      await new Promise<void>((done) => server.close(() => done()))
      await runtime.close()
      const reopened = new BlueprintStore(directory, getSeedBlueprints())
      try {
        expect(reopened.invoiceJournal(trace.process)).toEqual(journal)
      } finally {
        reopened.close()
      }
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
it('checks the local API against a retained cohort and re-reads policy after key removal', () =>
  exercise(false))
it('compares only matched signed follow-up cases against a current reviewed quality goal', () =>
  exercise(false, true))
if (process.env.PBC_TEST_REVIEW_POLICY === '1') {
  it('rechecks managed Windows reviewer policy across rotation and removal', async () => {
    expect(process.platform).toBe('win32')
    expect(process.env.GITHUB_ACTIONS).toBe('true')
    expect(process.env.RUNNER_ENVIRONMENT).toBe('github-hosted')
    await exercise(true)
  }, 30000)
}
it('rejects a baseline saved under a different process revision or evidence class', async () => {
  const { journal, select } = fixture()
  const row = journal.history[0]
  row.revision++
  expect(await checkInvoiceOutcomes(journal, select)).toBeUndefined()
  row.revision--
  if (row.action.kind !== 'Optimize') throw Error('Unexpected fixture')
  row.action.trace = { ...row.action.trace, source: 'synthetic' }
  expect(await checkInvoiceOutcomes(journal, select)).toBeUndefined()
})
it('compares independent case decisions with the exact observed cohort without changing stored results', async () => {
  const { journal, scope, read, signed } = await signedFixture()
  const original = structuredClone(journal)
  expect(JSON.stringify(scope)).not.toMatch(/correct|credits|minutes|owner/)
  const response = await checkInvoiceOutcomes(journal, signed(), read)
  expect(response?.results?.map((r) => r.status)).toEqual([
    'matched',
    'disputed',
    'unreported',
    'missing',
    'disputed',
    'matched',
  ])
  expect(response?.results?.[4].verdict).toBe(false)
  expect(journal).toEqual(original)
})
it('requires an external trust anchor for every check and never accepts a client key or altered message', async () => {
  const { journal, signed, read } = await signedFixture()
  const input = signed()
  expect(inspectionRequest.safeParse({ ...input, publicKey: 'from client' }).success).toBe(false)
  expect(await checkInvoiceOutcomes(journal, input, async () => undefined)).toEqual({ unconfigured: true })
  const other = generateKeyPairSync('ed25519')
    .publicKey.export({ type: 'spki', format: 'der' })
    .toString('base64')
  expect(await checkInvoiceOutcomes(journal, input, async () => other)).toBeUndefined()
  input.receipt!.message = input.receipt!.message.replace('true', 'false')
  expect(await checkInvoiceOutcomes(journal, input, read)).toBeUndefined()
})
it('refuses mismatched signed scopes, timelines, duplicate and incomplete case sets and synthetic cohorts', async () => {
  const { journal, scope, read, report, signed, trace } = await signedFixture()
  const attempt = () => checkInvoiceOutcomes(journal, signed(), read)
  for (const key of ['company', 'process', 'blueprint', 'revision', 'deployment'] as const) {
    const was = scope[key]
    scope[key] += 'x'
    expect(await attempt()).toBeUndefined()
    scope[key] = was
  }
  for (const key of ['processVersion', 'version', 'population'] as const) {
    scope[key]++
    expect(await attempt()).toBeUndefined()
    scope[key]--
  }
  const events = scope.records[0].events
  events.reverse()
  expect(await attempt()).toBeUndefined()
  events.reverse()
  const last = report.verdicts.pop()!
  expect(await attempt()).toBeUndefined()
  report.verdicts.push(report.verdicts[0])
  expect(await attempt()).toBeUndefined()
  report.verdicts[report.verdicts.length - 1] = last
  for (const invalid of ['2025-01-01T00:00:00Z', '2099-01-01T00:00:00Z']) {
    report.issuedAt = invalid
    expect(await attempt()).toBeUndefined()
  }
  report.issuedAt = '2026-01-31T00:00:00Z'
  expect(await attempt()).toBeDefined()
  trace.source = 'synthetic'
  expect(await attempt()).toBeUndefined()
})
