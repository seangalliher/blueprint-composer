import { expect, it } from 'vitest'
import { recheckSetup, settingEvidence, settingHistory } from './setup-recheck'
import { baselineReport } from './setup-baseline'
import { emptyFoundation } from './core-foundation'
import type { Design, Proposal } from './company-design'

const company = { id: crypto.randomUUID(), entity: 'S1' }
const environmentId = crypto.randomUUID()
const core = { ...emptyFoundation('S1'), environmentId, mode: 'Existing company' as const }
const draft: Design = {
  environment: 'Dynamics 365',
  core,
  pack: 'Acquisition',
  country: 'US',
  currency: 'USD',
  calendar: 'Annual',
  ledger: 'Main',
  owner: 'Controller',
  foundation: 'Finance',
  application: 'AP',
  technology: 'Sandbox',
  policy: 'Review',
}
const base: Proposal = {
  company: company.id,
  draft,
  previous: 0,
  version: 1,
  reviewed: true,
  date: '2025-01-02T12:00:00Z',
  fingerprint: '0'.repeat(64),
}
function check(value?: string | null, calendar = 'Annual', date = '2025-01-03') {
  const current = {
    ...draft,
    calendar,
    core: {
      ...core,
      observation: {
        entity: 'S1',
        environmentId,
        date,
        source: 'Review',
        values: value === undefined ? {} : { calendar: value },
      },
    },
  }
  return baselineReport(company, current, base)?.find((row) => row.key === 'calendar')
}
it('separates local design edits from reported changes without updating the reviewed target', () => {
  expect(baselineReport(company,{...draft,core:{...core,observation:{environmentId,entity:'S1',
    date:'2025-01-03',source:'Audit',values:{calendar:'Retail'}}}},base,'2025-01-04')
    ?.find(r=>r.key==='calendar')).toMatchObject({finding:'Evidence predates effective date',comparable:false})
  expect(check('Annual')?.finding).toBe('Matches baseline')
  expect(check('Annual', 'Retail')?.finding).toBe('Design change only')
  expect(check('Retail')?.finding).toBe('Possible drift')
  expect(check('Retail', 'Retail')?.finding).toBe('Matches changed design')
  expect(check('Retail', 'Quarter')?.finding).toBe('Competing changes')
  expect(check('Annual')?.finding).toBe('Matches baseline')
  expect(base.draft.calendar).toBe('Annual')
})
it('does not infer alignment or deletion from stale, missing or conflicting evidence', () => {
  expect(check('Annual', 'Annual', '2025-01-01')).toMatchObject({
    finding: 'Evidence predates review',
    comparable: false,
  })
  expect(check(null)).toMatchObject({ finding: 'Reported absent · verify', comparable: false })
  expect(check(undefined, 'Other')).toMatchObject({ finding: 'Unknown', changed: true, comparable: false })
  const record = {
    ...core,
    observation: {
      environmentId,
      entity: 'S1',
      date: '2025-01-03',
      source: 'Review',
      values: { calendar: 'Retail' },
    },
    ledgerImport: {
      host: 'sample.operations.dynamics.com',
      environmentId,
      importedAt: '2025-01-03T12:00:00Z',
      readAt: '2025-01-03T11:00:00Z',
      values: { calendar: 'Annual', ledger: 'Main', currency: 'USD', entity: 'S1', companyLedger: 'Books' },
    },
  }
  const rows = baselineReport(company, { ...draft, core: record }, base)!
  expect(rows.find((row) => row.key === 'calendar')).toMatchObject({
    finding: 'Conflicting evidence',
    comparable: false,
  })
  expect(rows.find((row) => row.key === 'ledger')).toMatchObject({
    finding: 'Matches baseline',
    comparable: true,
  })
  expect(rows.filter((row) => row.comparable).map(row => row.key)).toEqual(['entity','currency','ledger'])
})
it('requires matching reviewed company and environment', () => {
  for (const change of [
    { reviewed: false },
    { company: crypto.randomUUID() },
    { draft: { ...draft, core: undefined } },
    { date: 'invalid' },
  ]) {
    expect(baselineReport(company, draft, { ...base, ...change })).toBeUndefined()
  }
  for (const next of [{ entity: 'S2' }, { environmentId: crypto.randomUUID() }, { environmentId: '' }]) {
    expect(baselineReport(company, { ...draft, core: { ...core, ...next } }, base)).toBeUndefined()
  }
})

it('distinguishes later ledger reads from pastes, changed sources and incomplete scans',()=>{
  function saved(version:number,calendar:string,day:number,host='example.operations.dynamics.com'){
    const ledgerImport={host,environmentId,readAt:'2025-01-0'+day+'T13:00:00Z',importedAt:'2025-01-0'+version+'T14:00:00Z',
      values:{calendar,ledger:'Main',currency:'USD',entity:'S1',companyLedger:'Books'}}
    return {...base,version,draft:{...draft,core:{...core,ledgerImport}}}
  }
  const current={company:{...company,name:'Buyer',version:1}}
  const a=saved(4,'Retail',3)
  function compare(b:Proposal,previous:Proposal=a,effective?:string){
    return recheckSetup({current,history:[b,previous]},base,effective)?.rows.find(r=>r.after.key==='calendar')?.status
  }
  expect(compare(saved(5,'Annual',4))).toBe('Now matches')
  expect(compare(saved(5,'Retail',4))).toBe('Still differs')
  expect(compare(saved(5,'Retail',4),saved(4,'Annual',3))).toBe('New difference')
  expect(compare(saved(5,'Annual',4),saved(4,'Annual',3))).toBe('Still matches')
  expect(compare(saved(5,'Retail',3))).toBe('No newer evidence')
  expect(compare(saved(5,'Annual',3))).toBe('Sequence unconfirmed')
  expect(compare(saved(5,'Annual',2))).toBe('Latest save has older evidence')
  expect(compare(saved(5,'Annual',4,'other.operations.dynamics.com'))).toBe('Source changed')
  expect(compare(saved(5,'Annual',4),a,'2025-01-04')).toBe('Check coverage')
  expect(compare({...base,version:5})).toBe('Evidence missing from latest save')
  expect(compare({...base,version:5,company:crypto.randomUUID()})).toBeUndefined()
  expect(compare({...base,version:5,draft:{...draft,core:{...core,environmentId:crypto.randomUUID()}}})).toBeUndefined()
  expect(compare(saved(6,'Retail',4))).toBeUndefined()
})

it('traces settings across design revisions without bridging gaps or exposing other targets',()=>{
  const save=(version:number,value:string,day:number,patch:Partial<typeof core>={}):Proposal=>({
    ...base,version,previous:version-1,reviewed:false,draft:{...draft,calendar:'Quarterly',core:{...core,
      observation:{environmentId,entity:'S1',date:'2025-01-0'+day,source:'Controller',values:{calendar:value}},...patch}},
  })
  const history=[save(9,'Annual',9),save(7,'Annual',7),{...save(6,'Private',6),company:crypto.randomUUID()},
    save(5,'Annual',5),save(4,'Private',4,{environmentId:crypto.randomUUID()}),save(3,'Annual',3),save(2,'Retail',3),base]
  const trace=settingHistory(history,company,base,'calendar')
  expect(trace.map(entry=>entry.version)).toEqual([1,2,3,5,7,9])
  expect(trace[1]).toMatchObject({changed:true,status:'First evidence in this pair',row:{finding:'Competing changes'}})
  expect(trace[2]).toMatchObject({changed:false,status:'Sequence unconfirmed'})
  for(const entry of trace.slice(3))expect(entry).toMatchObject({gap:true,status:undefined,changed:false})
  expect(JSON.stringify(trace)).not.toContain('Private')
  expect(settingHistory(history,company,base,'calendar','2025-01-04')[2].status).toBe('Check coverage')
  expect(settingHistory(history.slice(0,1),company,base,'calendar')[0].gap).toBe(true)
  expect(history[0].version).toBe(9)
})

it('dates a difference from continuous observations rather than counting duplicate saves',()=>{
  const save=(version:number,value:string|undefined,day:number,source='Controller'):Proposal=>({
    ...base,version,previous:version-1,reviewed:false,draft:{...draft,core:{...core,
      observation:{environmentId,entity:'S1',date:'2025-01-0'+day,source,values:value===undefined?{}:{calendar:value}}}},
  })
  const inspect=(...history:Proposal[])=>settingEvidence(settingHistory(history,company,base,'calendar'),history[0]?.version)
  const latest=save(5,'Retail',6)
  const earlier=save(4,'Retail',5)
  const start=save(3,'Retail',5)
  expect(inspect(latest,earlier,start,save(2,'Annual',4),base)).toMatchObject({
    kind:'difference',first:{date:'2025-01-05',version:3},last:{date:'2025-01-06',version:5},observations:2,
  })
  for(const change of [save(4,'Retail',5,'Buyer'),save(4,'Retail',7),save(4,'Monthly',6),
    save(4,undefined,5),save(4,'Monthly',5),save(4,'Retail',1),start])
    expect(inspect(latest,change)).toMatchObject({kind:'difference',first:{version:5},observations:1})
  expect(inspect(save(5,undefined,6),save(4,undefined,5),start)).toEqual({
    kind:'missing',version:3,prior:{date:'2025-01-05',version:3,value:'Retail'},
  })
  expect(inspect(save(5,undefined,6),start)).toEqual({kind:'missing'})
  expect(inspect(save(5,'Annual',6),earlier)).toMatchObject({kind:'match'})
  expect(inspect(save(5,'Retail',1),earlier)).toEqual({kind:'review'})
  expect(inspect({...latest,company:crypto.randomUUID()},earlier)).toBeUndefined()
  expect(inspect()).toBeUndefined()
})

it('uses the reported read instant even if a ledger was pasted after review',()=>{
  const inspect=(readAt?:string,manual?:string)=>{
    const ledgerImport={host:'example.operations.dynamics.com',environmentId,readAt,
      importedAt:'2025-01-04T12:00:00Z',
      values:{calendar:'Retail',ledger:'Main',currency:'USD',entity:'S1',companyLedger:'Books'}}
    const observation=manual?{entity:'S1',environmentId,date:'2025-01-03',source:'Owner',values:{calendar:manual}}:undefined
    return baselineReport(company,{...draft,core:{...core,ledgerImport,observation}},base)!
      .find(r=>r.key==='calendar')
  }
  expect(inspect()).toMatchObject({finding:'Ledger read time unknown',comparable:false})
  expect(inspect('2025-01-02T11:59:59Z')).toMatchObject({finding:'Evidence predates review',comparable:false})
  expect(inspect('2025-01-02T12:00:00Z')).toMatchObject({finding:'Possible drift',comparable:true})
  expect(inspect(undefined,'Retail')?.finding).toBe('Possible drift')
  expect(inspect(undefined,'Annual')?.finding).toBe('Conflicting evidence')
})
