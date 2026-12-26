import { expect, it } from 'vitest'
import { compareProposal, proposalQueries, type Proposal } from './proposal-comparison'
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
