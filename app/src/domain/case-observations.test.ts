import { expect,it } from 'vitest'
import { sampleObservations, caseObservations, reviewExample } from './case-observations'
import { getSeedBlueprints } from './seeds'
import { initialProcessCatalog } from './process-catalog'
const b=getSeedBlueprints().find(x=>x.id==='invoice-exception-triage')!
const p=initialProcessCatalog([b])[0]
const sample=sampleObservations('north',p,b)
const check=(value:unknown)=>caseObservations(value,'north',p,b)
it('isolates the second company, separates invoices in a batch, normalizes time and preserves retries',()=>{
  const result=check(sample)
  expect(result).toMatchObject({duplicates:1,excluded:1})
  expect(result.paths.map(p=>p.retries)).toEqual([1,0])
  expect(result.paths[0].rows.map(x=>x.id)).toEqual(['received','check','retry','outcome'])
  expect(result.paths[1].gaps).toEqual(['Missing start','Missing end'])
  expect(result.paths[0].rows[1].at).toBe('2026-03-10T10:04:00.000Z')
  expect(check({...sample,events:[sample.events[3]]}).paths[0].gaps).toContain('Missing original attempt')
})
it('shows a missing handoff separately from a limited view of another invoice in the scheduled batch',()=>{
  const partial=reviewExample('north',p,b,false)!
  const full=reviewExample('north',p,b,true)!
  expect(check(partial).paths[0].gaps).toContain('Check missing steps or a different route')
  expect(check(partial).variants).toBe(0)
  const result=check(full)
  expect(result).toMatchObject({variants:1,duplicates:1,excluded:1})
  expect(result.paths[0].rows.filter(r=>r.source==='Owner').map(r=>r.step)).toEqual(['invoice-approval'])
  expect(result.paths[1]).toEqual(check(partial).paths[1])
  expect(reviewExample('north',p,{...b,edges:[]},true)).toBeUndefined()
})
it('rejects missing case keys, unsupported clocks, conflicting deliveries and different revisions',()=>{
  const [a]=sample.events
  for(const change of [{invoice:''},{at:'2026-01-01T00:00:00'},{at:'2026-01-01T12:12:12-00:00'},
    {step:'other'},{invoice:undefined,batch:'batch'},{id:'first',retryOf:'received'},
    {at:'2026-03-10T12:00:00Z'},{unexpected:'text'}])
    expect(()=>check({...sample,events:[a,{...a,...change}]})).toThrow()
  for(const change of [{version:999},{process:'other'},{processVersion:99},{kind:'reported'}])
    expect(()=>check({...sample,...change})).toThrow()
  const concurrent=check({...sample,events:[a,{...a,source:'Owner'}]})
  expect(concurrent.paths[0].gaps).toContain('Same timestamp · order unknown')
  expect(concurrent.variants).toBe(0)
})
it('compares complete paths by step order and separates concurrent and missing intervals',()=>{
  const demo={...b,nodes:b.nodes.slice(0,4).map((n,i)=>({...n,kind:i===0?'trigger' as const:i===3?'end' as const:'read' as const})),
    edges:[[0,1],[1,3],[0,2],[2,3]].map(([from,to])=>({id:from+'-'+to,from:b.nodes[from].id,to:b.nodes[to].id}))}
  const events=[1,2,1].flatMap((via,index)=>[0,via,3].map((i,k)=>({...sample.events[0],id:'e'+k,
    source:k===1?'Owner':'ERP',step:demo.nodes[i].id,invoice:'invoice-'+index,at:'2026-03-10T10:0'+k+':00Z'})))
  const result=caseObservations({...sample,events:events.reverse()},'north',p,demo)
  expect(result.variants).toBe(2)
  expect(result.paths).toHaveLength(3)
})
it('only accepts an exact published revision for reported data',()=>{
  const deployment='https://copilotstudio.microsoft.com/environments/00000000-0000-4000-8000-000000000000/flows/00000000-0000-4000-8000-000000000001'
  const process={...p,workflows:[{name:'Demo',url:deployment,blueprintVersion:b.version,linkedAt:'2026-01-01T00:00:00Z',
    lifecycle:'published' as const,verification:'user-linked' as const,serviceRevision:'r2'}]}
  const data={...sample,kind:'reported',revision:'r2',deployment}
  expect(caseObservations(data,'north',process,b).paths).toHaveLength(2)
  expect(()=>caseObservations({...data,revision:'r3'},'north',process,b)).toThrow()
})
