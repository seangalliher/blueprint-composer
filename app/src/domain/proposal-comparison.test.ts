import { expect, it } from 'vitest'
import { compareProposal, proposalQueries, type Proposal } from './proposal-comparison'
import { financeCoverage, importWarning, reviewPair, sourceWarning, type SourceReading } from './finance-coverage'
import { capture, compareFiles, compareLinks, withLinks, reopen } from './company-snapshot'
import { emptyProfile } from './entity-intent'

const host = 'example.operations.dynamics.com'
const proposal: Proposal = {
  schema:'composer.finance.discovery.v1', intent:'read-only', revision:2, environmentId:crypto.randomUUID(),
  proposed:{...emptyProfile(), entity:'ABC', country:'US'},
  ledgerReferences:{ currency:'USD', calendar:'Fiscal', chart:'Main', dimensions:'Group', structures:'General' },
}
const metadata = 'https://'+host+'/data/$metadata#'
const company = {
  '@odata.context':metadata+'LegalEntities(LegalEntityId,AddressCountryRegionISOCode)',
  value:[{LegalEntityId:'abc',AddressCountryRegionISOCode:'US','@odata.etag':'private'}],
}
const ledger = {
  '@odata.context':metadata+'Ledgers(LegalEntityId,Name,AccountingCurrency,FiscalCalendar,ChartOfAccounts)',
  value:[{LegalEntityId:'ABC',Name:'Internal',AccountingCurrency:'USD',FiscalCalendar:'Fiscal',ChartOfAccounts:'Main'}],
}
const check=(a:unknown,b:unknown)=>compareProposal(proposal,host,JSON.stringify(a),JSON.stringify(b))

it('separates reported Finance read days from import time and rejects extra filters', () => {
  const part: SourceReading = { day: '2024-02-29', scope: 'displayed' }
  const read = (item: SourceReading, minimum = '2024-02-28') =>
    reviewPair(host, 'ABC', JSON.stringify(company), JSON.stringify(ledger), { company: part, ledger: item }, minimum)
  const file = read(part).snapshot!
  expect(file.schema).toBe('composer.private.finance.v2')
  expect(reopen(JSON.stringify(file))).toEqual(file)
  expect(read({ ...part, scope: 'filtered' }, '').message).toMatch(/Ledger · Additional filters/)
  expect(read({ ...part, scope: 'unknown' }).message).toMatch(/Ledger · Unknown filters/)
  expect(read({ ...part, day: '' }).message).toMatch(/Ledger · Unknown source/)
  expect(read({ ...part, day: '2024-02-27' }).message).toMatch(/Ledger · Stale source/)
  expect(read({ ...part, day: '2024-02-30' }, '').snapshot).toBeUndefined()
  expect(read({ ...part, day: '2999-02-01' }).message).toMatch(/future/)
  expect(sourceWarning(file, '2024-03-01')).toMatch(/Legal entity · Stale source/)
  const legacy = capture(host, 'ABC', JSON.stringify(company), JSON.stringify(ledger))!
  expect(sourceWarning(legacy, '2024-01-01')).toMatch(/Unknown source/)
  expect(sourceWarning(legacy, '')).toBeUndefined()
  expect(compareFiles(legacy, file)).toEqual([])
  for (const patch of [{ schema: legacy.schema }, { importedAt: '2024-02-27T00:00:00Z' },
    { coverage: undefined }, { extra: true }])
    expect(reopen(JSON.stringify({ ...file, ...patch }))).toBeUndefined()
  for (const [from, to] of [['coverage.v1','coverage.v2'], ['displayed','filtered'], ['displayed','private']])
    expect(reopen(JSON.stringify(file).replace(from, to))).toBeUndefined()
})

it('compares exact structure and dimension references without asserting assignments', () => {
  const day = '2024-01-01'
  const cost = { structure: 'Expenses', dimension: 'Cost center' }
  const team = { structure: 'Expenses', dimension: 'Team' }
  const sales = { structure: 'Sales', dimension: 'Team' }
  const file = capture(host, 'ABC', JSON.stringify(company), JSON.stringify(ledger))!
  const first = withLinks(file, { day, pairs: [team, cost] })!
  const second = withLinks(file, { day, pairs: [sales, cost] })!
  expect(first).toEqual(withLinks(file, { day, pairs: [cost, team] }))
  expect(reopen(JSON.stringify(first))).toEqual(first)
  expect(compareLinks(first, second)).toEqual({ both: [cost], first: [team], second: [sales] })
  expect(compareFiles(first, second)).toEqual([])
  expect(compareLinks(first, file).warning).toMatch(/unknown/)
  for (const change of [{ entity: 'XYZ' }, { host: 'example2.operations.dynamics.com' },
    { values: { ...second.values, ledger: 'Different' } }])
    expect(compareLinks(first, { ...second, ...change }).warning).toMatch(/same Finance host/)
  for (const pairs of [[], [team, team], [team, { ...team, dimension: 'TEAM' }],
    [{ ...team, structure: ' ' }], [{ ...team, dimension: '\u202eTest' }], [{ ...team, value: 'A1' }],
    Array.from({ length: 21 }, (_,i) => ({ ...team, dimension: String(i) }))])
    expect(withLinks(file, { day, pairs })).toBeUndefined()
  expect(withLinks(file, { day: '2999-01-01', pairs: [team] })).toBeUndefined()
  expect(reopen(JSON.stringify({ ...first, schema: file.schema }))).toBeUndefined()
  expect(sourceWarning(first, day)).toMatch(/Unknown source date/)
})

it('projects only the four compared values and identifies an observed difference',()=>{
  const rows=check(company,ledger)
  expect(rows).toHaveLength(4)
  expect(rows?.every(row=>row.match)).toBe(true)
  expect(JSON.stringify(rows)).not.toMatch(/private|Internal|etag|environmentId/)
  const changed=check(company,{...ledger,value:[{...ledger.value[0],AccountingCurrency:'CAD'}]})
  expect(changed?.filter(row=>!row.match)).toEqual([{label:'Accounting currency',target:'USD',observed:'CAD',match:false}])
})

it('requires one unambiguous response per set, a common source host and the proposed code',()=>{
  for (const body of [company,ledger]) {
    const row=body.value[0]
    for (const invalid of [{...body,value:[]},{...body,value:[row,row]},
      {...body,value:[{...row,LegalEntityId:'DEF'}]},{...body,value:[{...row,Contact:'hidden'}]},
      {...body,'@odata.context':body['@odata.context'].replace('example','other')},
      {...body,'@odata.nextLink':'next'}]) {
      expect(body===company ? check(invalid,ledger) : check(company,invalid)).toBeUndefined()
    }
  }
  const raw=JSON.stringify(ledger)
  expect(compareProposal(proposal,host,JSON.stringify(company),raw.replace('"ABC"','"DEF","LegalEntityId":"ABC"'))).toBeUndefined()
  expect(compareProposal(proposal,host,JSON.stringify(company),raw+' '.repeat(16385))).toBeUndefined()
  expect(compareProposal(proposal,host,'{',raw)).toBeUndefined()
})

it('captures a private observation without any proposal, binding or ledger name', () => {
  const snapshot = capture('https://' + host, 'abc', JSON.stringify(company), JSON.stringify(ledger))!
  expect(snapshot.entity).toBe('ABC')
  expect(snapshot.values).toEqual({ country:'US', currency:'USD', calendar:'Fiscal', ledger:'Main' })
  const file = JSON.stringify(snapshot)
  expect(file).not.toMatch(/Internal|etag|environmentId|Name/)
  expect(reopen(file)).toEqual(snapshot)
  expect(compareFiles(snapshot, reopen(file)!)).toEqual([])
  expect(compareFiles(snapshot, reopen(file.replace('"Fiscal"', '"Local"'))!)).toEqual(['Fiscal calendar'])
  expect(compareFiles(snapshot, {...snapshot,entity:'DEF'})).toBeUndefined()
  expect(compareFiles(snapshot, {...snapshot,host:'other.operations.dynamics.com'})).toBeUndefined()
  for (const invalid of [
    file.replace('v1','v2'), file.replace('ABC','ABCDX'), file.replace(host, host + '/path'),
    file.replace('"USD"', '"CAD","currency":"USD"'), file.replace('"Main"', '"Main","other":1'),
    file.replace('Fiscal', 'Fi\u202Escal'), file + ' '.repeat(16384),
  ]) expect(reopen(invalid)).toBeUndefined()
})

it('blocks incomplete and mixed observations before any settings can be reused', () => {
  const first = JSON.stringify(company)
  const second = JSON.stringify(ledger)
  for (const invalid of [
    second.replace(host, 'other.operations.dynamics.com'), second.replace('ABC','DEF'),
    second.replace('"ABC"', '"DEF","LegalEntityId":"ABC"'),
    JSON.stringify({...ledger,value:[]}), JSON.stringify({...ledger,value:[...ledger.value,...ledger.value]}),
    JSON.stringify({...ledger,'@odata.nextLink':'more'}),
  ]) expect(capture(host, 'ABC', first, invalid)).toBeUndefined()
  expect(capture(host,'ABC',first.replace('abc','def'),second)).toBeUndefined()
})

it('attributes coverage gaps without disclosing the response or permitting partial reuse', () => {
  const left = JSON.stringify(company)
  const right = JSON.stringify(ledger)
  const inspect = (raw:string) => reviewPair(host, 'ABC', left, raw)
  const row = ledger.value[0]
  const cases = [
    ['', 'Choose a file'],
    ['{','Invalid JSON'],
    [right.replace('"ABC"', '"DEF","LegalEntityId":"ABC"'), 'Duplicate or unsafe'],
    [right.replace(host,'other.operations.dynamics.com'), 'Source address differs'],
    [right.replace('ABC','DEF'), 'Company code differs'],
    [JSON.stringify({...ledger,value:[]}), 'Check filters and access'],
    [JSON.stringify({...ledger,value:[row,row]}), 'Duplicate company rows'],
    [JSON.stringify({...ledger,'@odata.nextLink':'sensitive'}), 'Partial response'],
    [JSON.stringify({...ledger,value:[{...row,Name:null}]}), 'Incomplete response'],
    [JSON.stringify({...ledger,value:[{...row,Phone:'sensitive'}]}), 'Unsupported fields'],
    [JSON.stringify({error:{code:'Forbidden',message:'sensitive'}}), 'permission denied'],
    [JSON.stringify({error:{code:'Other',message:'sensitive'}}), 'reports an error'],
  ]
  for (const [raw, detail] of cases) {
    const result = inspect(raw)
    expect(result.snapshot).toBeUndefined()
    expect(result.message).toContain('Ledger ·')
    expect(result.message).toContain(detail)
    expect(result.message).not.toMatch(/sensitive|Internal|private/)
  }
  expect(inspect(right.replace('USD','bad')).snapshot).toBeUndefined()
  expect(reviewPair(host,'ABC',right,left).message).toMatch(/Legal entity .*Ledger /)
  expect(financeCoverage.projections.flatMap(p=>p.covers)).toHaveLength(4)
  const snapshot = inspect(right).snapshot!
  expect(snapshot.values).toEqual(inspect(right).snapshot?.values)
  const now = Date.parse(snapshot.importedAt)
  expect(importWarning(snapshot,snapshot.importedAt.slice(0,10),now)).toBeUndefined()
  expect(importWarning(snapshot,'',now-1)).toMatch(/future/)
  expect(importWarning(snapshot,new Date(now+86400000).toISOString().slice(0,10),now)).toMatch(/Stale/)
})

it('limits both addresses to the proposed company and fields',()=>{
  const queries=proposalQueries('https://'+host+'/','ABC')!
  for (const address of [queries.company,queries.ledger]) {
    const url=new URL(address)
    expect(url.host).toBe(host)
    expect(url.searchParams.get('$filter')).toBe("LegalEntityId eq 'ABC'")
    expect(url.searchParams.get('$top')).toBe('2')
    expect(url.searchParams.get('cross-company')).toBe('true')
  }
  expect(proposalQueries(host+'/path','ABC')).toBeUndefined()
  expect(proposalQueries(host,"A'B")).toBeUndefined()
})
