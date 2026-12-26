import { z } from 'zod'
import type { Blueprint } from './contracts'
import type { ManagedProcess } from './process-catalog'
import { knownRevision } from './studio-evidence'

const key=z.string().min(1).max(200)
const alias=z.string().regex(/^[A-Za-z0-9_-]{1,48}$/)
const activity=z.strictObject({
  company:key, invoice:alias, id:alias, source:z.enum(['ERP','Studio','Owner']),
  at:z.iso.datetime({offset:true}).refine(t=>/T\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(t) &&
    !t.endsWith('-00:00') && Number.isFinite(Date.parse(t))),
  step:key, batch:alias.optional(),retryOf:alias.optional(),
})
const evidence=z.strictObject({
  kind:z.enum(['synthetic','reported']),process:key,processVersion:z.int().positive(),blueprint:key,
  version:z.int().positive(),deployment:z.string().min(1).max(500),revision:key,
  events:z.array(activity).min(1).max(1000),
})
type Activity=z.infer<typeof activity>
export function sampleObservations(company:string,p:ManagedProcess,b:Blueprint) {
  const first=b.nodes.find(n=>n.kind==='trigger')!
  const last=b.nodes.find(n=>n.kind==='end')!
  const work=b.nodes.find(n=>n.kind!=='trigger' && n.kind!=='end')!
  const event={company,invoice:'example-A',source:'ERP' as const,id:'received',at:'2026-03-10T10:00:00Z',step:first.id}
  const action={...event,source:'Studio' as const,batch:'morning',step:work.id,id:'check',at:'2026-03-10T05:04:00-05:00'}
  return {kind:'synthetic',process:p.id,processVersion:p.version,blueprint:b.id,version:b.version,deployment:'local',
    revision:'fixture',events:[event,action,action,
      {...action,retryOf:action.id,id:'retry',at:'2026-03-10T10:05:00Z'},
      {...event,id:'outcome',step:last.id,at:'2026-03-10T10:45:00Z'},
      {...action,invoice:'example-B'},
      {...event,company:company==='sample-other'?'sample-second':'sample-other'}]} satisfies z.infer<typeof evidence>
}

// Generate a teaching example only where the blueprint has this exact route.
// Do not fill gaps in reported records from the design.
export function reviewExample(company:string,p:ManagedProcess,b:Blueprint,includeOwner:boolean) {
  const route=['trigger','read','rule','decision','agent','rule','approval','action','end']
  const steps=b.nodes.slice(0,route.length)
  if(steps.length!==route.length || steps.some((node,i)=>node.kind!==route[i] ||
    (i>0 && !b.edges.some(e=>e.from===steps[i-1].id && e.to===node.id))))return
  const sample=sampleObservations(company,p,b)
  const [start,check,duplicate,retry,,limited,other]=sample.events
  const remaining:Activity[]=steps.slice(2).map((node,i)=>({
    company,invoice:start.invoice,id:'entry-'+i,step:node.id,
    at:new Date(Date.UTC(2026,2,10,10,6+i*5)).toISOString(),
    ...(node.kind==='approval'?{source:'Owner' as const}:node.kind==='end'?{source:'ERP' as const}:
      {source:'Studio' as const,batch:'morning'}),
  }))
  return {...sample,events:[start,check,duplicate,retry,
    ...remaining.filter(e=>includeOwner || e.source!=='Owner'),limited,other]}
}

export function caseObservations(raw:unknown,company:string,p:ManagedProcess,b:Blueprint) {
  const t=evidence.parse(raw)
  if(!company || t.process!==p.id || t.processVersion!==p.version || t.blueprint!==b.id ||
    t.version!==b.version || b.id!==p.blueprintId)throw Error('Different revision')
  if(t.kind==='reported' && (company==='shared' || !knownRevision(t.revision) ||
    !p.workflows.some(w=>w.url===t.deployment && w.serviceRevision===t.revision &&
      w.lifecycle==='published' && w.blueprintVersion===b.version)))throw Error('Deployment mismatch')

  const steps=new Map(b.nodes.map(n=>[n.id,n]))
  const cases=new Map<string,Map<string,Activity>>()
  let excluded=0,duplicates=0
  for(const row of t.events) {
    if(row.company!==company){excluded++;continue}
    if(!steps.has(row.step))throw Error('Unknown activity')
    const events=cases.get(row.invoice) ?? new Map<string,Activity>()
    const id=row.source+'/'+row.id
    const normalized={...row,at:new Date(row.at).toISOString()}
    const old=events.get(id)
    if(old) {
      if(JSON.stringify(old)!==JSON.stringify(normalized))throw Error('Conflicting event')
      duplicates++
      continue
    }
    events.set(id,normalized)
    cases.set(row.invoice,events)
  }
  if(!cases.size)throw Error('No matching cases')
  const paths=Array.from(cases,([invoice,events])=>{
    const rows=[...events.values()].sort((a,b)=>a.at.localeCompare(b.at))
    const gaps=new Set<string>()
    if(steps.get(rows[0].step)?.kind!=='trigger')gaps.add('Missing start')
    if(steps.get(rows.at(-1)!.step)?.kind!=='end')gaps.add('Missing end')
    let retries=0
    for(const [i,row] of rows.entries()) {
      if(row.retryOf) {
        const prior=events.get(row.source+'/'+row.retryOf)
        if(!prior)gaps.add('Missing original attempt')
        else if(prior.at>=row.at || prior.step!==row.step)throw Error('Invalid retry')
        retries++
      }
      const prev=rows[i-1]
      if(!prev)continue
      if(row.at===prev.at)gaps.add('Same timestamp · order unknown')
      else if(!row.retryOf && !b.edges.some(e=>e.from===prev.step && e.to===row.step))
        gaps.add('Check missing steps or a different route')
    }
    return {invoice,retries,gaps:[...gaps],rows:rows.map(r=>({...r,label:steps.get(r.step)!.label}))}
  })
  const variants=new Set(paths.filter(p=>!p.gaps.length).map(p=>JSON.stringify(p.rows.map(r=>r.step))))
  return {kind:t.kind,paths,duplicates,excluded,variants:variants.size}
}
