import { enterpriseReports } from './enterprise-reports'
import { effortCheck, effortGap, priorEstimate } from './effort-check'
import { illustrative, levers } from './process-comparison'
import { receiptPattern, receiptProposal, receiptReference } from './receipt-pattern'
import { collectionKey } from './collections'
import { importProcessPack, decodeProcessPack, encodeProcessPack, portableHash } from './process-packs'
import { invoiceStarter } from './library-pack'
import { expect, it } from 'vitest'
import { assess, reviewInput, units } from './outcome-review'
import { sourceDesign, type CompanyChange } from './company-change'
import { componentView, groupCoverage, coverageFor, phases } from './group-coverage'
import { sampleMeasures, reviewHistory, reportedCase, caseDetail, stepWorkload, decisionsForTarget, goalEvidence, workflowEvidence } from './goal-evidence'
import { measure, type Journal } from './improvements'
import { exampleRates } from './invoice-cost'
import { traceExample } from './invoice-trace'
import { initialProcessCatalog } from './process-catalog'
import { getSeedBlueprints } from './seeds'
import type { TreeEntry } from './object-tree'

const b = getSeedBlueprints().find((b) => b.id === 'invoice-exception-triage')!
const env = crypto.randomUUID()
const url = 'https://copilotstudio.microsoft.com/environments/' + env + '/flows/' + crypto.randomUUID()
const p = initialProcessCatalog([b])[0]
p.workflows = [
  {
    name: 'Review',
    url,
    lifecycle: 'published',
    verification: 'service-verified',
    serviceRevision: 'v5',
    blueprintVersion: b.version,
    linkedAt: '2025-12-01T00:00:00Z',
  },
]
const entry: TreeEntry = { p, b, companyId: 'one', name: 'Company', valid: true, links: [] }
const now = Date.parse('2026-03-01T00:00:00Z')

it('scopes reported evidence to a single workflow in a single company and environment', () => {
  const local = structuredClone(entry)
  const link = local.p.workflows[0]
  const journal = fixture()
  expect(workflowEvidence(local, journal, now, url)).toHaveLength(1)
  expect(workflowEvidence(local, fixture(true), now, url)).toEqual([])
  expect(workflowEvidence({...local, companyId:'other'}, journal, now, url)).toEqual([])
  link.verification = 'user-linked'
  link.url = url.replace('copilotstudio.', 'copilotstudio.preview.')
  expect(workflowEvidence(local, journal, now, link.url)[0].revisionCurrent).toBe(false)
  link.url = url.replace(env, crypto.randomUUID())
  expect(workflowEvidence(local, journal, now, link.url)).toEqual([])
  expect(workflowEvidence(local, journal, now, url)).toEqual([])
  link.url = url.slice(0,url.lastIndexOf('/') + 1) + crypto.randomUUID()
  expect(workflowEvidence(local, journal, now, link.url)).toEqual([])
})

it('keeps event spans, effort, repeat cases and unjudged invoices separate', () => {
  const sample = goalEvidence(entry, fixture(), now)[0].sample
  const a = sample.trace.records[0]
  const event = a.events[0]
  const at = (minute:number) => ({...event, at:new Date(now + minute * 60000).toISOString()})
  sample.trace.records = [{...a, correct:false, events:[at(0),at(1),at(4)]},
    {...a, correct:null, events:[at(10),{...at(12),step:'other'}]}]
  sample.summary.count = 2
  expect(sampleMeasures(sample)).toEqual({span:3, effort:null, repeated:1, incorrect:1, unknown:1})
  sample.trace.records[1].events.pop()
  sample.summary.minutes = 0
  expect(sampleMeasures(sample)).toMatchObject({span:null, effort:0})
})

it('requires service verification for a current operating revision', () => {
  const copy = structuredClone(entry)
  copy.p.workflows[0].verification = 'user-linked'
  expect(goalEvidence(copy, fixture(), now)[0].revisionCurrent).toBe(false)
  expect(goalEvidence(entry, fixture(), now)[0].revisionCurrent).toBe(true)
  const old=fixture()
  old.history[0].baseline!.trace.revision='unversioned'
  copy.p.workflows[0].verification='service-verified'
  copy.p.workflows[0].serviceRevision='unversioned'
  expect(goalEvidence(copy,old,now)[0].revisionCurrent).toBe(false)
})

it('pins a proposal to the actual public collection and excludes local context',async()=>{
  const {default:raw}=await import('../../../samples/company-models/invoice-collection-r2.json?raw')
  const {file,brief,rehearsal}=await receiptProposal(raw)
  expect(rehearsal.first).toContain('8 of 10 units, a shortage of 2')
  expect(rehearsal.trials.map(t => t.total)).toEqual([10, 10, 9, null, null, null, null])
  expect(rehearsal.trials.map(t => t.reviewed)).toEqual([true, true, false, false, false, false, false])
  expect(rehearsal.trials[0].route).toContain('approves a draft only')
  expect(rehearsal.trials[1].route).toContain('rejects')
  for (const trial of rehearsal.trials.slice(1)) expect(trial.route).toContain('No draft')
  for (const trial of rehearsal.trials) expect(brief).toContain(trial.name + ' → ' + trial.finding + ' ' + trial.route)
  const pack=decodeProcessPack(file)
  const hash=await portableHash(raw)
  expect(pack.references[0].locator).toBe('parents/'+hash.slice(7))
  expect(pack.revision).toBe(3)
  expect(brief).toContain(hash)
  expect(brief).toContain(await portableHash(file))
  expect(brief).toContain('AP review')
  expect(brief).toContain('independent reproduction pending')
  expect(pack.blueprints[0].nodes.some(n=>n.kind==='approval')).toBe(true)
  expect(pack.processes[0].process.workflows).toEqual([])
  await expect(receiptProposal(raw+' ')).rejects.toThrow('Unknown public starter')
})

it('round trips the generalized receipt design with the public parent only', async () => {
  const file = await receiptPattern()
  const pack = decodeProcessPack(file)
  expect(await receiptPattern()).toBe(file)
  expect(pack.blueprints[0].nodes.some(n => n.id === 'early-gate')).toBe(true)
  expect(pack.processes[0].process.workflows).toEqual([])
  expect(pack.sources[1].rights.basis).toContain('CC-BY-4.0')
  const hash = await portableHash(encodeProcessPack(await invoiceStarter(b)))
  expect(pack.references[0].locator).toBe('parents/' + hash.slice(7))
  const { pack: imported } = await importProcessPack(file, {
    namespace: 'receiving', localOwner: 'Regional controller', importedAt: '2026-05-01T00:00:00Z',
    existingIds: [], allowedClassifications: ['public'],
  })
  const design = imported.blueprints[0]
  const collection = imported.extensions[collectionKey]!
  expect(receiptReference(design, collection)?.seed.id).toBe('invoice-exception-triage')
  expect(receiptReference(design)).toBeUndefined()
  for (const edited of [
    { ...design, edges: design.edges.slice(1) },
    { ...design, edges: design.edges.map((e,i)=>i===1 ? {...e,to:e.from}:e) },
    { ...design, nodes: design.nodes.map(n=>n.kind==='approval'?{...n,lane:'Different role'}:n) },
  ]) expect(receiptReference(edited, collection)).toBeUndefined()
  collection.assets.skill.prompt = 'Changed instructions'
  expect(receiptReference(design, collection)).toBeUndefined()
})

it('limits run comparisons to one reported case on the current published company link',()=>{
  const j=fixture()
  const selection={reference:'test',stage:'baseline' as const,caseId:j.history[0].baseline!.trace.records[0].case}
  expect(reportedCase(entry,j,selection)).toMatchObject({environmentId:env,revision:'v5'})
  expect(reportedCase(entry,fixture(true),selection)).toBeUndefined()
  expect(reportedCase({...entry,companyId:'other'},j,selection)).toBeUndefined()
  expect(reportedCase({...entry,p:{...p,version:p.version+1}},j,selection)).toBeUndefined()
  expect(reportedCase(entry,j,{...selection,stage:'later'})).toBeUndefined()
  expect(reportedCase(entry,j,{...selection,caseId:'absent'})).toBeUndefined()
  expect(reportedCase({...entry,p:{...p,workflows:[]}},j,selection)).toBeUndefined()
  j.history.push(j.history[0])
  expect(reportedCase(entry,j,selection)).toBeUndefined()
})

function fixture(simulation = false) {
  const trace = traceExample('one', p, b)
  if (!simulation) {
    trace.source = 'observed'
    trace.deployment = url
    trace.revision = 'v5'
  }
  const rates = exampleRates()
  trace.records[0].events[0].minutes = null
  const baseline = measure(trace, 'one', p, b, rates)
  const journal: Journal = {
    patterns: [],
    history: [
      {
        company: 'one',
        process: p.id,
        blueprint: b.id,
        id: 'test',
        revision: p.version,
        before: b.version,
        after: b.version + 1,
        owner: 'AP',
        recorded: baseline.recorded,
        action: { kind: 'Optimize', consent: true, share: false, rates, trace },
        baseline,
      },
    ],
  }
  return journal
}
it('counts a repeated step twice for workload but only once for case coverage',()=>{
  const trace=traceExample(entry.companyId,p,b)
  trace.source='observed'
  trace.deployment=url
  trace.revision='v5'
  trace.records=trace.records.slice(0,2)
  trace.population=2
  const repeated=trace.records[1].events[1].step
  trace.records[0].events=trace.records[0].events.filter(e=>e.step!==repeated)
  const journal=fixture()
  journal.history[0].baseline=measure(trace,entry.companyId,p,b,exampleRates())
  const [row]=goalEvidence(entry,journal,now)
  expect(stepWorkload(row,repeated)).toEqual({cases:1,visits:2,total:2})
  expect(stepWorkload(row,'missing')).toBeUndefined()
  expect(stepWorkload({...row,revisionCurrent:false},repeated)).toBeUndefined()
  expect(stepWorkload({...row,identity:undefined},repeated)).toBeUndefined()
  expect(stepWorkload({...row,simulation:true},repeated)).toBeUndefined()
  expect(stepWorkload({...row,gaps:['Partial coverage']},repeated)).toBeUndefined()
})

it('traces visits without borrowing labels from a different blueprint revision',()=>{
  const [row]=goalEvidence(entry,fixture(),now)
  const detail=caseDetail(row,0,b)!
  expect(detail.events[0].minutes).toBeNull()
  expect(detail.events[0].label).toBe(b.nodes.find(n=>n.id===detail.events[0].step)?.label)
  expect(detail.events[0].label).toBeTruthy()
  expect(caseDetail(row,1,b)?.events.filter(e=>e.repeat)).toHaveLength(1)
  expect(caseDetail(row,0,{...b,version:b.version+1})?.events[0].label).toBeUndefined()
  expect(caseDetail(row,0,{...b,id:'other'})?.events[0].label).toBeUndefined()
  expect(caseDetail(row,999,b)).toBeUndefined()
  expect(detail).not.toHaveProperty('case')
})

it('requires case evidence even with a published workflow and successful execution', () => {
  const execution = { ...entry, runs: [{ status: 'Succeeded' }] }
  expect(goalEvidence(execution, { patterns: [], history: [] }, now)).toEqual([])
  const journal = fixture()
  const [row] = goalEvidence(execution, journal, now)
  expect(row.identity?.environmentId).toBe(env)
  expect(row.gaps).toEqual(['Partial coverage', 'Missing effort'])
  expect(row.days).toBeGreaterThan(40)
  expect(row.cost).toBeNull()
  expect(row).not.toHaveProperty('savings')
  expect(goalEvidence({ ...entry, companyId: 'two' }, journal, now)).toEqual([])
  expect(goalEvidence({ ...entry, p: { ...p, id: 'copy' } }, journal, now)).toEqual([])
  journal.history[0].baseline!.trace.company = 'two'
  expect(goalEvidence(entry, journal, now)).toEqual([])
})
const drift = {
  process:p.id, environment:env, workflow:url.split('/').at(-1)!,
  checkedAt:'2026-02-28T00:00:00Z',status:'drifted',lifecycle:'published',revision:'same',
} as const

it('keeps the original report while excluding a contradicted Studio link from target evidence',()=>{
  const journal=fixture()
  const saved=structuredClone(journal.history)
  for (const change of [{}, {status:'missing'}, {status:'aligned',lifecycle:'draft'},
    {status:'aligned',revision:'changed'}, {status:'aligned',revision:'unknown'}] as const) {
    journal.studioChecks=[{...drift,...change}]
    const [row]=goalEvidence(entry,journal,now)
    expect(row.revisionCurrent).toBe(false)
    expect(row.studio?.check?.checkedAt).toBe(drift.checkedAt)
    expect(assess(row,{unit:units[0],aligned:true,start:'2026-01-01',end:'2026-02-01'}).reasons)
      .toContain(row.studio?.discrepancy)
  }
  for (const change of [{status:'aligned'},{workflow:'other'},{process:'other'},{environment:'other'}] as const) {
    journal.studioChecks=[{...drift,...change}]
    expect(goalEvidence(entry,journal,now)[0].revisionCurrent).toBe(true)
  }
  expect(goalEvidence(entry,{...fixture(true),studioChecks:[drift]},now)[0].studio).toBeUndefined()
  expect(journal.history).toEqual(saved)
})

it('checks prior effort estimates against complete scoped reports without claiming savings',()=>{
  const journal=fixture()
  const t=journal.history[0].baseline!.trace
  t.population=t.records.length
  t.records[0].events[0].minutes=1
  journal.history[0].baseline=measure(t,'one',p,b,exampleRates())
  const current=()=>goalEvidence(entry,journal,now)[0]
  expect(effortGap(current(),now)).toMatch(/Studio/)
  journal.studioChecks=[{...drift,status:'aligned'}]
  const row=current()
  const plan={model:1 as const,id:crypto.randomUUID(),savedAt:'2025-12-30T00:00:00Z',
    name:'December',companyId:'one',processId:p.id,blueprintId:b.id,processVersion:p.version,
    blueprintVersion:b.version,estimates:illustrative,edited:levers}
  expect(effortGap(row,now)).toBeUndefined()
  expect(effortGap(goalEvidence(entry,fixture(true),now)[0],now)).toMatch(/Simulations/)
  expect(effortGap(goalEvidence(entry,fixture(),now)[0],now)).toMatch(/gaps/)
  for(const patch of [{companyId:'two'},{processId:'other'},{blueprintId:'other'},
    {processVersion:p.version+1},{blueprintVersion:b.version+1},{savedAt:new Date(row.first).toISOString()}])
    expect(priorEstimate(row,{...plan,...patch})).toBe(false)
  const check=(name:string,confirmed=true)=>effortCheck(row,plan,name,confirmed,now)
  expect(check('Today',false)).not.toHaveProperty('difference')
  expect(check('Other')).toBeUndefined()
  const result=check('Today')
  expect(result?.projected).toBeCloseTo(12)
  expect(result?.difference).toBeCloseTo(row.sample.summary.minutes!/t.records.length-12)
  expect(result).not.toHaveProperty('savings')
  expect(effortCheck(row,{...plan,edited:[]},'Checks + AI',true,now)?.missing).toHaveLength(8)
  const n=row.sample.summary.count
  const priced={...row,rates:{...row.rates,effective:'2025-12-01',currency:'USD' as const,hourly:60,price:0.01},
    sample:{...row.sample,summary:{...row.sample.summary,credits:n*5,minutes:n*13.5}}}
  const costs=effortCheck(priced,plan,'Today',true,now)?.costs
  expect(costs?.projected).toBeCloseTo(9.6)
  expect(costs?.reported).toBeCloseTo(13.55)
  expect(costs?.difference).toBeCloseTo(3.95)
  expect(costs?.timeEffect).toBeCloseTo(1.2)
  expect(costs?.rateEffect).toBeCloseTo(2.7)
  expect(costs?.usageEffect).toBeCloseTo(0.05)
  const ai=effortCheck(priced,plan,'AI briefs',true,now)?.costs
  expect(ai?.ai).toBeCloseTo(0.072)
  expect(ai!.difference).toBeCloseTo(ai!.timeEffect!+ai!.rateEffect!+ai!.usageEffect!)
  expect(effortCheck(priced,plan,'Today',false,now)?.costs).toBeUndefined()
  for(const key of ['price','rate']){
    const draft={...plan,edited:levers.filter(k=>k!==key)}
    expect(effortCheck(priced,draft,'AI briefs',true,now)?.costs?.gap).toMatch(/example/)
  }
  for(const patch of [{currency:'EUR' as const},{effective:'2028-01-01'}]){
    const other={...priced,rates:{...priced.rates,...patch}}
    expect(effortCheck(other,plan,'Today',true,now)?.costs?.gap).toBeTruthy()
  }
  for(const checkedAt of ['2025-12-01T00:00:00Z','2027-01-01T00:00:00Z']){
    journal.studioChecks=[{...drift,status:'aligned',checkedAt}]
    expect(effortGap(current(),now)).toMatch(/Studio/)
  }
  journal.studioChecks=[drift]
  expect(effortCheck(current(),plan,'Today',true,now)).toBeUndefined()
})

it('flags changed process, deployment and clock separately from simulated evidence', () => {
  const changed = {
    ...entry,
    p: { ...p, version: p.version + 1, workflows: [{ ...p.workflows[0], serviceRevision: 'v6' }] },
  }
  const [row] = goalEvidence(changed, fixture(), 0)
  expect(row.gaps).toContain('Published workflow link or service revision changed')
  expect(row.gaps).toContain('Process or blueprint changed')
  expect(row.gaps).toContain('Future events')
  const [sim] = goalEvidence(changed, fixture(true), now)
  expect(sim.simulation).toBe(true)
  expect(sim.identity).toBeUndefined()
  expect(sim.suggestion).toContain('Collect actual cases')
})

it('calculates case readings and preserves reporting boundaries even with confirmed scope', () => {
  const [row] = goalEvidence(entry, fixture(), now)
  const data = {
    start: '2026-01-01',
    end: new Date(row.last).toISOString().slice(0, 10),
    aligned: true,
    unit: units[0],
  }
  expect(assess(row, data).reading).toBeNull()
  const report = {
    ...row,
    gaps: [],
    sample: {
      ...row.sample,
      summary: {
        ...row.sample.summary,
        count: 4,
        population: 4,
        minutes: 8,
        credits: 0,
        correct: 3,
        deviations: 1,
      },
    },
  }
  expect(units.map((unit) => assess(report, { ...data, unit }).reading)).toEqual([2, 0, 75, 25])
  expect(assess(report, data).reasons).toEqual([])
  expect(assess(report, { ...data, aligned: false }).reasons).toContain('Scope unconfirmed')
  expect(assess(report, { ...data, start: '2026-01-02' }).reasons).toContain(
    'Events outside the reporting period',
  )
  expect(assess(report, { ...data, end: '2026-01-01' }).reasons).toContain(
    'Events outside the reporting period',
  )
  expect(assess({ ...report, simulation: true }, data).reasons).toContain('Simulated cases')
  expect(assess(row, data).reasons).toContain('Partial coverage')
})

it('keeps the last decision per cohort for the exact key result and goal revision', () => {
  const journal = fixture(true)
  const item = journal.history[0]
  const result = crypto.randomUUID()
  const review = {
    ...reviewInput.parse({
      reference: crypto.randomUUID(), stage: 'baseline', revision: 2, result, previous: 0,
      unit: units[2], start: '2026-01-01', end: '2026-01-31', aligned: true,
      population: 'Invoices', feedback: '', decision: 'Explore a change', reason: 'Verify',
    }),
    reading: 95, reasons: ['Simulated cases'], recorded: '2026-03-01', owner: 'AP',
    target: { metric: 'Quality', period: 'January', target: 99, baseline: 90 },
  }
  item.later = structuredClone(item.baseline)
  item.reviews = [review, { ...review, previous: 1, reading: null },
    { ...review, stage: 'later', previous: 2 }, { ...review, previous: 3, revision: 1 },
    { ...review, previous: 4, result: crypto.randomUUID() }]
  const rows = goalEvidence(entry, journal, now)
  const changed = { ...review, previous: 5, population: 'Other scope', start: '2026-01-02',
    decision: 'Keep current design' as const, reason: 'New assessment' }
  const history = [...item.reviews, {...review, previous: 4, reference: crypto.randomUUID()}, changed]
  expect(reviewHistory(history, changed)).toMatchObject({
    prior: {previous: 1}, changed: ['decision', 'cases covered', 'reporting period', 'reason'], superseded: false,
  })
  expect(reviewHistory(history, review)).toEqual({prior: undefined, changed: [], superseded: true})
  expect(reviewHistory(history, history[2])).toEqual({prior: undefined, changed: [], superseded: false})
  const list = decisionsForTarget(rows, result, 2)
  expect(list.map(x => x.review.previous)).toEqual([2, 1])
  expect(list[1]).toMatchObject({ source: 'Simulation', context: 'Context only', review: { reading: null } })
  expect(decisionsForTarget(rows, result, 3)).toEqual([])
  expect(decisionsForTarget(rows.map(row => ({ ...row, revisionCurrent: false })), result, 2)[0].context)
    .toBe('Earlier design or deployment')
})

it('requires a dated, reasoned decision and rejects invented readings', () => {
  const input = {
    reference: crypto.randomUUID(),
    stage: 'later',
    revision: 1,
    result: crypto.randomUUID(),
    previous: 0,
    unit: units[1],
    start: '2026-01-01',
    end: '2026-02-28',
    aligned: false,
    population: 'All exceptions',
    feedback: '',
    decision: 'Explore a change',
    reason: 'Compare receipt dates',
  }
  expect(reviewInput.safeParse(input).success).toBe(true)
  for (const change of [
    { end: '2026-02-29' },
    { end: '2025-12-31' },
    { reason: ' ' },
    { population: '' },
    { reading: 44 },
    { aligned: 'true' },
    { decision: 'Deploy' },
    { unit: 'Savings' },
  ]) {
    expect(reviewInput.safeParse({ ...input, ...change }).success).toBe(false)
  }
})

it('requires exact workflow activity on the chosen day, even for a published process in a joint venture', () => {
  const directory = {
    companies: ['parent', 'child', 'one', 'unrelated'].map((id) => ({
      id,
      name: id,
      entity: '',
      version: 1,
    })),
    adoptions: [
      {
        companyId: 'one',
        processId: p.id,
        blueprintId: b.id,
        baseId: b.id,
        sourceId: 'source',
        sourceVersion: 1,
        baseVersion: 1,
        reviewer: 'AP',
        today: '',
        changes: '',
      },
    ],
  }
  const model: import('./business-model').BusinessModel = {
    companyId: 'one',
    companyVersion: 1,
    version: 1,
    strategy: 'Improve',
    objectives: [],
    capabilities: [
      {
        id: 'cap',
        name: 'Pay suppliers',
        processes: [
          { processId: p.id, processVersion: p.version, blueprintId: b.id, blueprintVersion: b.version },
        ],
      },
    ],
  }
  const snapshot = (journal: Journal, date = '2026-01-01') =>
    groupCoverage(
      directory,
      [entry],
      new Map([['one', model]]),
      [
        { owner: 'child', child: 'one', basisPoints: 5000 },
        { owner: 'parent', child: 'child', basisPoints: 10000 },
        { owner: 'parent', child: 'one', basisPoints: 5000 },
      ],
      [],
      [],
      journal.history,
      date,
      new Map(),
      (company,process)=>company==='one' && process.id===p.id ? journal.studioChecks??[] : [],
    )
  const withAgent = {...entry,existing:b.nodes.slice(0,2).map((n,i)=>({
    id:'agent', assignmentId:'link-'+i, title:'Supplier review',kind:'Existing agent',
    mode:'AI agents',detail:'Role '+i,step:n.id,
  }))}
  const coverage=groupCoverage(directory,[withAgent],new Map(),[],[],[],fixture().history,'2026-01-01')
  const uses=coverage.rows[0].components.filter(c=>c.kind==='Existing agent')
  expect(uses).toHaveLength(2)
  expect(uses[0].assetId).toBe(uses[1].assetId)
  expect(uses[0].id).not.toBe(uses[1].id)
  expect(coverageFor(coverage,'one',false,'','',uses[1].assetId).total).toBe(1)
  const onlySecond={...coverage.rows[0],cases:coverage.rows[0].cases.map(c=>({...c,visits:[{step:b.nodes[1].id,cases:1}]}))}
  expect(componentView(onlySecond,uses[0].id)?.reports).toEqual([])
  expect(componentView(onlySecond,uses[1].id)?.reports).toMatchObject([{workflow:false,count:1}])
  const data = snapshot(fixture())
  const row = data.rows[0]
  expect(phases.Build(row)).toBe(true)
  expect(phases.Operate(row)).toBe(true)
  expect(row.cases).toMatchObject([{ environmentId: env, count: 1, current: true }])
  expect(JSON.stringify(data)).not.toContain('scenario')
  expect(row.cases[0].outcomes).toEqual([])
  const result=crypto.randomUUID()
  const target={metric:'Quality',period:'January',target:99,baseline:90}
  model.objectives=[{id:'goal',name:'Improve quality',owner:'Controller',results:[{id:result,...target,capabilities:['cap']}]}]
  const reviewed=fixture()
  const history=reviewed.history[0]
  history.id=crypto.randomUUID()
  const review={
    ...reviewInput.parse({reference:history.id,stage:'baseline',revision:model.version,result,previous:0,
      unit:units[2],start:'2026-01-01',end:'2026-01-31',aligned:true,population:'Local sample',
      feedback:'Private comment',decision:'Explore a change',reason:'Private note'}),
    reading:95,reasons:['Partial coverage'],recorded:'2026-03-01',owner:'Controller',target,
  }
  history.reviews=[{...review,reading:82},review,{...review,stage:'later',reading:10},
    {...review,revision:2,reading:19},{...review,result:'other',reading:13}]
  const outcomes=snapshot(reviewed).rows[0].cases[0].outcomes
  expect(outcomes).toMatchObject([{reading:95,context:'Context only',objective:'Improve quality',
    capabilities:['Pay suppliers'],decision:'Explore a change',end:'2026-01-31',recorded:'2026-03-01'}])
  expect(JSON.stringify(outcomes)).not.toContain('Private')
  expect(snapshot({...reviewed,studioChecks:[drift]}).rows[0].cases[0].outcomes).toEqual([])
  model.companyVersion++
  expect(snapshot(reviewed).rows[0].cases[0].outcomes).toEqual([])
  model.companyVersion--
  const workflow = row.components.find((c) => c.kind === 'Linked workflow')!
  expect(componentView(row, workflow.id)?.reports).toMatchObject([
    { workflow: true, count: 1, service: 'v5' },
  ])
  expect(componentView(row, row.components[0].id)?.reports).toEqual([])
  expect(componentView(row,workflow.id)?.build).toMatchObject({service:'v5',lifecycle:'published',current:true})
  const sameStep = {...row, components:[{...workflow,step:'review'}],
    cases:[{...row.cases[0],workflowId:'other', visits:[{step:'review',cases:1}]}]}
  expect(componentView(sameStep,workflow.id)?.reports).toEqual([])
  const stale = snapshot({...fixture(),studioChecks:[drift]}).rows[0]
  expect(phases.Build(stale)).toBe(false)
  expect(phases.Operate(stale)).toBe(false)
  expect(stale.cases).toMatchObject([{current:false,count:1,conflict:{checkedAt:drift.checkedAt}}])
  expect(componentView(stale,workflow.id)?.reports).toEqual([])
  const twin = {
    ...entry,
    companyId: 'child',
    p: { ...p, id: 'twin', workflows: [{ ...p.workflows[0], name: 'Local review' }] },
  }
  function shared(patch:Partial<typeof p.workflows[number]>,companyId='one',changed=false) {
    const extra = {...twin,companyId,p:{...twin.p,workflows:[{...twin.p.workflows[0],...patch}]}}
    return groupCoverage({...directory,adoptions:[...directory.adoptions,
      {...directory.adoptions[0],companyId,processId:'twin'}]},[entry,extra],
      new Map([['one',model]]),[],[],[],reviewed.history,'2026-01-01',new Map(),
      (_,process)=>changed && process.id==='twin' ? [{...drift,process:'twin'}] : []).rows
  }
  for (const rows of [shared({serviceRevision:'v6'}),shared({lifecycle:'draft',serviceRevision:'unknown'}),
    shared({},'one',true)]) {
    expect(rows.some(phases.Build)).toBe(false)
    expect(rows.some(phases.Operate)).toBe(false)
    expect(rows[0].cases).toMatchObject([{count:1,current:false,outcomes:[],conflict:{discrepancy:expect.stringContaining('Shared workflow')}}])
    expect(componentView(rows[0],workflow.id)?.reports).toEqual([])
  }
  for(const rows of [shared({serviceRevision:'v6'},'child'),shared({lifecycle:'draft',verification:'user-linked'}),
    shared({lifecycle:'draft',blueprintVersion:b.version-1}),shared({serviceRevision:'unknown'}),
    shared({lifecycle:'draft',url:url.replace(env,crypto.randomUUID())})]){
    expect(rows[0].cases[0]).toMatchObject({current:true,outcomes:[{reading:95}]})
    expect(phases.Build(rows[0])).toBe(true)
  }
  model.objectives=[]
  const both = groupCoverage(
    {
      ...directory,
      adoptions: [
        ...directory.adoptions,
        { ...directory.adoptions[0], companyId: 'child', processId: 'twin' },
      ],
    },
    [entry, twin],
    new Map(),
    [],
    [],
    [],
    fixture().history,
    '2026-01-01',
  )
  const other = both.rows[1].components.find((c) => c.kind === 'Linked workflow')!
  expect(other.name).toContain('Local review')
  expect(other.id).not.toBe(workflow.id)
  expect(coverageFor(both, '', true, '', '', other.id).rows.map((r) => r.id)).toEqual(['twin'])
  expect(componentView(both.rows[1], other.id)?.reports).toEqual([])
  const baseline = sourceDesign('one', directory, null, undefined, [p], [b], [])
  const agent = row.components.find((c) => c.kind === 'Agent step')!
  const plan: CompanyChange = {
    id: 'integration',
    version: 1,
    name: 'New division',
    baseline,
    copies: [],
    fingerprint: 'test',
    updated: '2026-01-01',
    edits: [
      { key: JSON.stringify([p.id, b.id, 'task:' + agent.step]), value: 'Explain the discrepancy' },
    ],
  }
  const comparison = () =>
    componentView(
      groupCoverage(directory, [entry], new Map(), [], [], [plan], fixture().history, '2026-01-01', new Map([['one', 'test']]))
        .rows[0],
      agent.id,
    )!
  expect(comparison().plans[0].changes).toContainEqual(
    expect.objectContaining({ label: 'Agent task', to: 'Explain the discrepancy' }),
  )
  const withStep = fixture()
  const sample = withStep.history[0].baseline!
  const first = sample.trace.records[0].events[0]
  first.step = agent.step!
  sample.trace.records[0].events.push({ ...first })
  expect(componentView(snapshot(withStep).rows[0], agent.id)?.reports).toMatchObject([
    { workflow: false, count: 1 },
  ])
  expect(componentView(snapshot(withStep, '2026-03-02').rows[0], agent.id)?.reports).toEqual([])
  baseline.version++
  expect(comparison().plans[0]).toMatchObject({ current: false, changes: [] })
  baseline.version--
  baseline.processes[0].revision++
  expect(comparison().plans[0]).toMatchObject({ current: false, changes: [] })
  const scoped = () => coverageFor(data, 'parent', true, 'source', row.caps[0].id, row.components[0].id)
  expect(scoped().rows).toHaveLength(1)
  expect(coverageFor(data, 'parent', false, '', '', '').rows).toHaveLength(0)
  expect(coverageFor(data, 'unrelated', true, '', '', '').rows).toHaveLength(0)
  expect(phases.Operate(snapshot(fixture(), '2026-02-01').rows[0])).toBe(false)
  const synthetic = snapshot(fixture(true)).rows[0]
  expect(phases.Simulate(synthetic)).toBe(true)
  expect(phases.Operate(synthetic)).toBe(false)
  for (const patch of [
    { revision: 'v6' },
    { deployment: url.replace(env, crypto.randomUUID()) },
    { company: 'other' },
    { version: b.version + 1 },
    { processVersion: p.version + 1 },
    { process: 'other' },
  ]) {
    const journal = fixture()
    Object.assign(journal.history[0].baseline!.trace, patch)
    expect(phases.Operate(snapshot(journal).rows[0])).toBe(false)
    expect(componentView(snapshot(journal).rows[0], workflow.id)?.reports).toEqual([])
  }
  model.capabilities[0].processes[0].processVersion++
  expect(coverageFor(snapshot(fixture()), 'parent', true, 'source', row.caps[0].id, '').total).toBe(0)
})

it('reports affected companies once per topic and retains each local evidence link', () => {
  const journal = fixture()
  const trace = journal.history[0].baseline!.trace
  trace.records[0].events.pop()
  journal.history[0].baseline = measure(trace, 'one', p, b, exampleRates())
  const another = structuredClone(journal.history[0])
  another.id = 'another'
  journal.history.push(another)
  const source = {entry, journal}
  const second = structuredClone(source)
  second.entry.companyId = 'two'
  for (const item of second.journal.history) {
    item.company = 'two'
    item.baseline!.trace.company = 'two'
  }
  const report = enterpriseReports([source, source, second], 0, now)
  expect(report.reportingCompanies).toBe(2)
  expect(report.attentionCompanies).toBe(2)
  expect(report.reports).toHaveLength(4)
  expect(report.themes.map(t => t.topic)).toEqual(['Incorrect outcomes', 'Route differences', 'Incomplete evidence'])
  for (const theme of report.themes) {
    expect(theme.companies).toBe(2)
    expect(theme.matches).toHaveLength(4)
  }
  expect(report.reports[0]).toMatchObject({company:'one',process:p.id,reference:'test',stage:'baseline',environment:env})
  expect(report.reports[0].sample?.population).toBe(20)
  expect(JSON.stringify(report)).not.toContain('demo-0')
  expect(JSON.stringify(report)).not.toContain(url)
})

it('never treats simulated, misplaced, expired or changed evidence as current performance', () => {
  const journal = fixture()
  expect(enterpriseReports([{entry, journal:fixture(true)}, {entry:{...entry,companyId:'other'}, journal}], 0, now).reports).toEqual([])
  expect(enterpriseReports([{entry,journal}], now - 100, now).reports).toEqual([])
  const changed = {...entry, b:{...b, version:b.version+1}}
  const report = enterpriseReports([{entry:changed,journal}], 0, now)
  expect(report.reportingCompanies).toBe(0)
  expect(report.reports[0].sample).toBeNull()
  expect(report.reports[0].historical).toBe(true)
  expect(report.attentionCompanies).toBe(0)
  const drift = structuredClone(entry)
  drift.p.workflows[0].serviceRevision = 'new'
  expect(enterpriseReports([{entry:drift,journal}],0,now).themes.map(t=>t.topic)).toEqual(['Incomplete evidence','Check deployment'])
  const mid = Date.parse('2026-01-02T00:00:00Z')
  for (const [start,end] of [[0,mid],[mid,now]]) {
    expect(enterpriseReports([{entry,journal}],start,end).reports[0].sample).toBeNull()
  }
  expect(()=>enterpriseReports([],now,0)).toThrow(RangeError)
})
