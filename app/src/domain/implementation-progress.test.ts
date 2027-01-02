import { expect, it } from 'vitest'
import { studioComparison, checkPriceRule, packs, type CompanyView, type Design } from './company-design'
import { stepSetup, deploymentSetup, receiptImpact, financeCoverage } from './deployment-setup'
import { emptyFoundation } from './core-foundation'
import { ledgerScope, checkedReceipt, financeChanges, ledgerSelection, type FinanceReceipt } from './ledger-check'
import { implementation, companyProgress } from './implementation-progress'

const environmentId = crypto.randomUUID()
const id = crypto.randomUUID()
const fingerprint = 'a'.repeat(64)
const draft: Design = {
  ...packs.Acquisition, pack:'Acquisition', owner:'Controller', environment:'Dynamics 365',
  currency:'USD', calendar:'Fiscal',ledger:'Shared',country:'US',
  core:{...emptyFoundation('DEMO'),environmentId},
}
const view:CompanyView = {
  fingerprint,duplicate:false,observations:{},
  current:{company:{id,name:'Sample',entity:'DEMO',version:1},processes:[],issues:[],gaps:[],pack:packs.Acquisition},
  history:[{company:id,previous:0,version:1,fingerprint,draft,reviewed:false,date:'2026-01-01T00:00:00Z'}],
}
const receipt:FinanceReceipt = {
  selection:ledgerSelection(view)!,runId:'test',revision:'v2',host:'demo.operations.dynamics.com',
  workflow:'https://copilotstudio.microsoft.com/environments/'+environmentId+'/flows/'+crypto.randomUUID(),
  disabled:true,checkedAt:'2026-01-02T00:00:00Z',
  comparison:{companyVisible:false,ledgerVisible:false,currency:true,calendar:true,ledger:true},
}
it('requires a complete saved proposal and rejects results from another check type',()=>{
  expect(ledgerSelection(view,true)).toBeUndefined()
  expect(ledgerScope.safeParse({...receipt.selection,afterSetup:true}).success).toBe(false)
  const existing={...receipt.selection,preflight:undefined}
  const after={...existing,afterSetup:true as const}
  const comparison={country:true,currency:false,calendar:true,ledger:true}
  const post={...receipt,selection:after,comparison}
  const prior={...receipt,selection:existing,comparison}
  expect(checkedReceipt(after,post)?.comparison).toEqual(comparison)
  expect(()=>checkedReceipt(existing,post)).toThrow()
  expect(()=>checkedReceipt(after,prior)).toThrow()
  expect(financeChanges(post,prior).boundary).toBe('Check type changed')
  expect(implementation(view,draft,false,post).receipt).toBeUndefined()
})

it('separates a saved preflight from a ledger check and rejects other design evidence',()=>{
  const scope=receipt.selection
  expect(checkedReceipt(scope,null)).toBeUndefined()
  expect(checkedReceipt(scope,receipt)).toEqual(receipt)
  for (const patch of [{version:2},{fingerprint:'f'.repeat(64)},{entity:'X'},{country:'GB'},{currency:'GBP'},
    {ledger:'Alternate'},{calendar:'Fiscal2'},{environment:crypto.randomUUID()},{id:crypto.randomUUID()}])
    expect(()=>checkedReceipt({...scope,...patch},receipt)).toThrow()
  expect(()=>checkedReceipt({...scope,preflight:undefined},receipt)).toThrow()
  expect(()=>checkedReceipt(scope,receipt,Date.parse(receipt.checkedAt)-1)).toThrow()
  expect(()=>checkedReceipt(scope,{...receipt,disabled:false})).toThrow()
  const preflight=financeCoverage(receipt,['entity','currency','payables','matching','companyLedger'])
  expect(preflight.uncovered).toBe(2)
  expect(preflight.results.get('entity')).toBe('No company visible')
  expect(preflight.results.has('country')).toBe(false)
  expect(financeCoverage({...receipt,comparison:{...receipt.comparison,ledgerVisible:true}},[]).message).toMatch(/^Stop/)
  const ledger={...receipt,selection:{...scope,preflight:undefined},comparison:{country:true,currency:false,calendar:true,ledger:true}}
  const report=financeCoverage(checkedReceipt(ledger.selection,ledger)!,['country','matching','currency'])
  expect(report.message).toContain('Accounting currency')
  expect(report.uncovered).toBe(1)
  expect(report.results.get('currency')).toBe('Differed')
  expect(report.results.has('companyLedger')).toBe(false)
})

it('projects only the selected company, target and process prerequisites into deployment review',()=>{
  const process:CompanyView['current']['processes'][number]={
    name:'Review',workflows:[],drift:false,id:'local',steps:[{id:'check',label:'Match',kind:'decision'}],
    foundation:[],sourceVersion:1,baseVersion:1,changes:'',credits:[],area:'Finance',version:2,
    blueprint:'review',revision:3,owner:'AP',reviewer:'Manager',goal:'Reduce delays',metric:'Time',priceRule:2,
  }
  const scoped={...view,current:{...view.current,processes:[{...process,start:{status:'different',message:'Excludes DEMO',review:true}}]}}
  expect(companyProgress(scoped)).toMatchObject({state:'Needs review',evidence:'Review workflow scope'})
  expect(implementation(scoped,draft,false).next.text).toContain('Excludes DEMO')
  expect(implementation(scoped,{...draft,environment:'Independent'},false).next.text).not.toContain('Excludes DEMO')
  const link={process:'local',blueprint:'review',revision:3,step:'check',label:'Match',setting:'tolerance' as const,reason:'Check price'}
  const design={...draft,requirements:[link],core:{...draft.core!,tolerance:'1%'}}
  const sample={...view,current:{...view.current,processes:[process]},history:[{...view.history[0],draft:design}]}
  const pin={company:id,version:1,entity:'DEMO',process:'local',processVersion:2,blueprint:'review',revision:3,environment:environmentId.toUpperCase()}
  const result=deploymentSetup(sample,pin)
  expect(result.subset?.steps.map(s=>s.key)).toContain('payables')
  expect(result.subset?.first.map(s=>s.key)).toContain('country')
  expect(result.subset?.reasons.get('tolerance')).toEqual(['Linked · Match · Check price'])
  expect(result.price?.blocked).toBe(true)
  const bundled:CompanyView={...sample,linkedRequirements:[{process:'local',template:'Distribution',
    file:{schema:'composer.requirements.v1',name:'Controls',version:1,
      rows:[{label:'Match',kind:'decision',setting:'payables',reason:'Review controls'}]}}]}
  const review=deploymentSetup(bundled,pin).subset
  expect(review?.pending).toBe(1)
  const missing=financeCoverage({...receipt,comparison:{...receipt.comparison,currency:false}},[])
  const impact=receiptImpact(missing,review!)
  expect(impact?.affected).toHaveLength(1)
  expect(impact?.affected[0].paths).toEqual([
    'Template suggestion · Accounting currency → Company ledger → Payables controls',
    expect.stringMatching(/^Linked · Accounting currency → Company ledger → Payables controls → Invoice matching policy → /),
  ])
  expect(receiptImpact(financeCoverage(receipt,[]),review!)).toBeUndefined()
  expect(receiptImpact({...missing,conflict:true},review!)).toBeUndefined()
  const branches:CompanyView={...sample,current:{...sample.current,processes:[{...process,
    steps:[...process.steps,{id:'read',label:'Collect',kind:'decision'},{id:'unknown',label:'Other',kind:'decision'}],
    foundation:[{stepId:'check',step:'Match',purpose:'Inspect amount',requires:['currency']},
      {stepId:'read',step:'Collect',purpose:'Inspect order',requires:['procurement']}],
  }]}}
  const split=receiptImpact(missing,deploymentSetup(branches,pin).subset!)
  expect(split?.affected.map(s=>s.id)).toEqual(['check'])
  expect(split?.affected[0].paths).toContain('Suggested · Accounting currency')
  expect(split?.other.map(s=>s.id)).toEqual(['read'])
  expect(review?.reasons.get('payables')).toEqual(['Template suggestion · Match · Review controls'])
  expect(review?.reasons.get('tolerance')).toEqual(['Linked · Match · Check price'])
  expect(deploymentSetup(bundled,{...pin,revision:4}).subset).toBeUndefined()
  expect(design.requirements).toEqual([link])
  const offline={...pin,environment:undefined}
  expect(stepSetup(bundled,offline,'check').subset?.reasons).toEqual(review?.reasons)
  expect(stepSetup(bundled,offline,'missing').subset).toBeUndefined()
  expect(stepSetup(bundled,offline,'').subset).toBeUndefined()
  expect(stepSetup(bundled,{...pin,company:'other'},'check').subset).toBeUndefined()
  expect(stepSetup({...bundled,fingerprint:'changed'},pin,'check').subset).toBeUndefined()
  for(const patch of [{company:'other'},{version:2},{entity:'X'},{process:'other'},{processVersion:1},
    {blueprint:'other'},{revision:4},{environment:undefined},{environment:crypto.randomUUID()}])
    expect(deploymentSetup(sample,{...pin,...patch}).subset).toBeUndefined()
  for(const patch of [{fingerprint:'invalid'},{duplicate:true},{history:[]},
    {current:{...sample.current,processes:[{...process,drift:true}]}}])
    expect(deploymentSetup({...sample,...patch},pin).subset).toBeUndefined()
  const independent={...draft,environment:'Independent' as const,core:undefined}
  expect(deploymentSetup({...sample,history:[{...sample.history[0],draft:independent}]},pin).message).toContain('Independent')
})

it('separates shared reference checks, partial setup and legal entity creation',()=>{
  const result = implementation(view,draft,false,receipt)
  expect(result.references).toBe(3)
  expect(result.next.action).toBe('Review legal entity')
  expect(result.events[0].text).toContain('preflight')
  const partial = implementation(view,draft,false,{...receipt,comparison:{...receipt.comparison,ledgerVisible:true}})
  expect(partial.collision).toBe(true)
  expect(partial.next.text).toContain('reconcile')
  const missing = implementation(view,draft,false,{...receipt,comparison:{...receipt.comparison,calendar:false}})
  expect(missing.next.text).toContain('Fiscal calendar')
})
it('distinguishes changed plans from observed differences without inferring creation',()=>{
  const prior={...receipt,selection:{...receipt.selection,currency:'EUR'},comparison:{...receipt.comparison,currency:false,companyVisible:true}}
  const result=financeChanges(receipt,prior)
  expect(result.changes).toBe(2)
  expect(result.rows.find(r=>r.label==='Currency')).toMatchObject({previous:'EUR',planned:'USD',change:'Design changed'})
  expect(result.rows.find(r=>r.label==='Legal entity')).toMatchObject({
    oldResult:'Visible · stop',result:'No record visible',change:'Result changed',
  })
  expect(financeChanges(receipt,receipt).changes).toBe(0)
  for(const other of [
    {...prior,host:'other.operations.dynamics.com'},
    ...[{id:crypto.randomUUID()},{entity:'EAST'},{environment:crypto.randomUUID()},{preflight:undefined}]
      .map(change=>({...prior,selection:{...prior.selection,...change}})),
  ]){
    const comparison=financeChanges(receipt,other)
    expect(comparison.boundary).toBeTruthy()
    expect(comparison.changes).toBe(0)
    expect(comparison.rows.every(r=>r.previous===undefined && r.oldResult===undefined)).toBe(true)
  }
})

it('drops unrelated, dirty and outdated evidence',()=>{
  for (const change of [{version:2},{environment:crypto.randomUUID()},{id:crypto.randomUUID()},{preflight:undefined}])
    expect(implementation(view,draft,false,{...receipt,selection:{...receipt.selection,...change}}).receipt).toBeUndefined()
  expect(implementation(view,draft,true,receipt).receipt).toBeUndefined()
  expect(implementation({...view,fingerprint:'b'.repeat(64)},draft,false,receipt).next.action).toBe('Review dependencies')
  expect(implementation(view,draft,false).next.action).toBe('Review preflight')
})
it('keeps the ERP stages optional and checks linked workflow target and service revision',()=>{
  const independent:Design={...draft,environment:'Independent',core:undefined}
  const link={name:'Flow',stage:'published' as const,verification:'service-verified' as const,serviceRevision:'s1',
    version:1,current:true,environment:environmentId,workflowId:crypto.randomUUID(),linkedAt:receipt.checkedAt}
  const process:CompanyView['current']['processes'][number]={name:'Review',workflows:[link],drift:false,
    id:'sample',steps:[],foundation:[],sourceVersion:1,baseVersion:1,changes:'',credits:[],area:'Finance',version:1,
    blueprint:'review',revision:1,owner:'AP',reviewer:'Manager',goal:'Reduce delays',metric:'Time'}
  const current={...view.current,processes:[process]}
  const independentView={...view,current,history:[{...view.history[0],draft:independent}]}
  expect(implementation(independentView,independent,false,receipt)).toMatchObject({erp:false,receipt:undefined})
  expect(implementation({...view,current},draft,false).processes[0].published).toBe(true)
  const shared=(patch:Partial<typeof process.workflows[number]>, checks:CompanyView['studioChecks']=[])=>{
    const second={...process,id:'second',name:'Resolve',owner:'Buyer',workflows:[{...link,name:'Different name',...patch}]}
    const both={...view,current:{...current,processes:[process,second]},studioChecks:checks}
    return {plan:implementation(both,draft,false),summary:companyProgress(both,receipt)}
  }
  const different=shared({serviceRevision:'s2',environment:environmentId.toUpperCase()})
  const alternate = {...process,id:'alternate',workflows:[{...link,serviceRevision:'s2'},{...link,workflowId:crypto.randomUUID()}]}
  expect(companyProgress({...view,current:{...current,processes:[process,alternate]}},receipt).published).toBe(1)
  expect(different.summary).toMatchObject({state:'Needs review',published:0})
  expect(different.plan.next.action).toBe('Review shared workflow')
  expect(different.plan.shared[0].uses.map(u=>u.owner)).toEqual(['AP','Buyer'])
  expect(shared({stage:'draft'}).summary.published).toBe(0)
  for(const serviceRevision of [undefined,'unknown',' UNVERSIONED ']) {
    expect(shared({stage:'draft',serviceRevision}).summary).toMatchObject({state:'Needs review',published:0})
    expect(shared({stage:'draft',serviceRevision,verification:'user-linked'}).summary.published).toBe(1)
  }
  expect(shared({stage:'unknown'}).summary.published).toBe(1)
  expect(shared({stage:'unknown',serviceRevision:'s2'}).summary.published).toBe(0)
  expect(shared({}).summary.published).toBe(2)
  expect(shared({serviceRevision:'unknown'}).summary.published).toBe(1)
  expect(shared({serviceRevision:'s2',verification:'user-linked'}).summary.published).toBe(1)
  for (const patch of [{environment:crypto.randomUUID()},{workflowId:crypto.randomUUID()},{current:false},{workflowId:undefined}]) {
    expect(shared({...patch,serviceRevision:'s2'}).plan.shared).toEqual([])
  }
  const other={...link,environment:crypto.randomUUID()}
  const compare=(workflows:typeof process.workflows)=>implementation({...view,current:{...current,processes:[{...process,workflows}]}},draft,false).processes[0]
  expect(compare([other]).targets).toMatchObject([{id:environmentId,items:[],selected:true},{items:[{status:'Other environment'}]}])
  const grouped=compare([other,link,{...link,workflowId:crypto.randomUUID(),environment:environmentId.toUpperCase()}])
  expect(grouped.targets.map(t=>t.items.length)).toEqual([2,1])
  expect(grouped.targets[0].items[0].workflowId).toBe(link.workflowId)
  expect(implementation(independentView,independent,false).processes[0].targets[0].label).toBe('Studio environment')
  const check=studioComparison(process.id,link.serviceRevision,{workflowId:link.workflowId,environmentId,
    checkedAt:receipt.checkedAt,status:'aligned',revision:'s1',lifecycle:'published'})
  expect(shared({},[{...check,status:'missing'}]).summary).toMatchObject({published:0,state:'Needs review'})
  expect(shared({},[{...check,status:'missing',environment:'other'}]).summary.published).toBe(2)
  expect(shared({serviceRevision:undefined},[{...check,process:'second',status:'missing'}]).summary.published).toBe(0)
  const count=(patch:Partial<typeof check>)=>implementation({...view,current,studioChecks:[{...check,...patch}]},draft,false).processes[0].published
  expect(count({})).toBe(true)
  for(const patch of [{status:'missing'},{status:'drifted'},{lifecycle:'draft'},{lifecycle:'unknown'},
    {revision:'changed'},{revision:'unknown'}] as const) expect(count(patch)).toBe(false)
  for(const patch of [{environment:'other'},{workflow:'other'},{process:'other'}])
    expect(count({...patch,status:'missing'})).toBe(true)
  for(const patch of [{environment:'other'},{current:false},{serviceRevision:undefined},{serviceRevision:' Unknown '},{serviceRevision:'UNVERSIONED'},{verification:'user-linked' as const}]){
    const updated={...current,processes:[{...process,workflows:[{...link,...patch}]}]}
    expect(implementation({...view,current:updated},draft,false).processes[0].published).toBe(false)
  }
})

it('requires an exact step and percentage only for the explicitly linked company workflow',()=>{
  const process={id:'local',blueprint:'local-b',revision:3,priceRule:1,steps:[{id:'step-4',label:'Match',kind:'decision'}]}
  const requirements=[{process:'local',blueprint:'local-b',revision:3,step:'step-4',label:'Match',setting:'tolerance' as const,reason:'Match the price'}]
  const design = {...draft,requirements,core:{...draft.core!,tolerance:'1.00%'}}
  expect(checkPriceRule(process,design)).toMatchObject({blocked:false,linked:true})
  const task={...process.steps[0],kind:'task'}
  expect(checkPriceRule({...process,steps:[task]},design)?.blocked).toBe(true)
  const wrong={...requirements[0],step:'other'}
  const two={...process,steps:[...process.steps,{id:'other',label:'Match'}]}
  for(const links of [[wrong],[...requirements,wrong]]) {
    expect(checkPriceRule(two,{...design,requirements:links})).toMatchObject({blocked:true,currentInvoiceStep:false})
  }
  expect(checkPriceRule({...process,revision:4},design)?.blocked).toBe(true)
  expect(checkPriceRule({...process,priceRule:2},design)?.blocked).toBe(true)
  expect(checkPriceRule({...process,priceRule:2,id:'other'},design)).toMatchObject({blocked:false,linked:false})
  expect(checkPriceRule(process,{...design,environment:'Independent'})).toBeUndefined()
  expect(checkPriceRule({...process,priceRule:undefined},design)).toBeUndefined()
})

it('keeps progress comparable without treating preflight or a missing design as deployment',()=>{
  expect(companyProgress(view,receipt)).toMatchObject({state:'Creation pending',evidence:'3/3 shared settings found',checked:receipt.checkedAt})
  expect(companyProgress(view,{...receipt,comparison:{...receipt.comparison,companyVisible:true}}).state).toBe('Needs review')
  expect(companyProgress(view).state).toBe('Check needed')
  expect(companyProgress({...view,history:[]},receipt).state).toBe('Not started')
  expect(companyProgress({...view,fingerprint:'c'.repeat(64)},receipt)).toMatchObject({state:'Needs review',checked:undefined,published:0})
  expect(companyProgress({...view,history:[{...view.history[0],draft:{...draft,environment:'Independent',core:undefined}}]},receipt))
    .toMatchObject({state:'Draft',target:'Independent',checked:undefined})
})
