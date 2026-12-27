import { z } from 'zod'
import type { Blueprint, ProcessNode } from './contracts.js'
import { studioWorkflowIdentity, type ManagedProcess } from './process-catalog.js'

const sequence = z.int().nonnegative()
export const reportedDesignRequest = z.strictObject({
  date:z.iso.date(), cutoff:z.iso.date(), compare:z.union([z.iso.date(),z.literal('')]),
  before:sequence.optional(), after:sequence.optional(),
}).refine(x=>(x.before!==undefined || x.after!==undefined) &&
  (!x.compare || x.compare<x.date) && (x.before===undefined || !!x.compare))

export type PinnedDesign={
  process:ManagedProcess; blueprint:Blueprint; processSaved:string; blueprintSaved:string
}

function describe({process:p,blueprint:b,processSaved,blueprintSaved}:PinnedDesign) {
  const nodes=new Map(b.nodes.map(n=>[n.id,n]))
  if(nodes.size!==b.nodes.length)throw Error('Ambiguous step')
  const exits=new Map<string,{label:string;to:string}[]>()
  for(const e of b.edges){
    if(!nodes.has(e.to)||!nodes.has(e.from))throw Error('Unavailable route')
    const routes=exits.get(e.from) ?? []
    routes.push({label:e.label ?? '',to:e.to})
    exits.set(e.from,routes)
  }
  const steps=b.nodes.map(n=>{
    const paths=exits.get(n.id) ?? []
    return {
      id:n.id, label:n.label, lane:n.lane, kind:n.kind,
      paths:paths.map(e=>(e.label?e.label+' → ':'')+nodes.get(e.to)!.label),
      routes:paths.map(e=>JSON.stringify([e.label,e.to])).sort(),
    }
  })
  const links=new Map(p.workflows.map(w=>{
    const id=studioWorkflowIdentity(w.url)
    if(!id)throw Error('Missing workflow identity')
    return [id.environmentId+'/'+id.workflowId,w] as const
  }))
  if(links.size!==p.workflows.length)throw Error('Ambiguous workflow')
  return {
    nodes,steps,links,
    overview:{processSaved,blueprintSaved,name:p.name,version:p.version,revision:b.version,
      area:p.businessArea,owner:p.ownerRole,goal:p.outcome.description,metric:p.outcome.metric,
      direction:p.outcome.direction,review:b.reviewStatus,workflows:p.workflows.map(w=>w.name)},
  }
}

function settings(n:ProcessNode){
  return JSON.stringify([n.description,n.instructions,n.agentModel,n.startPlan,n.evidenceIds])
}

export function reportedDesign(before?:PinnedDesign,after?:PinnedDesign) {
  const left=before && describe(before),right=after && describe(after)
  const paired=!!before && !!after && before.blueprint.id===after.blueprint.id && before.process.id===after.process.id
  type Step=ReturnType<typeof describe>['steps'][number]
  const earlier=new Map(left?.steps.map(n=>[n.id,n]))
  const rows:{before?:Step;after?:Step;changes:string[]}[]=[]
  for(const n of right?.steps ?? []){
    const prior=paired ? earlier.get(n.id) : undefined
    const changes:string[]=[]
    if(prior){
      earlier.delete(n.id)
      if(prior.label!==n.label)changes.push('Renamed')
      if(prior.lane!==n.lane)changes.push('Role changed')
      if(prior.kind!==n.kind)changes.push('Step type changed')
      if(JSON.stringify(prior.routes)!==JSON.stringify(n.routes))changes.push('Routing changed')
      if(settings(left!.nodes.get(n.id)!)!==settings(right!.nodes.get(n.id)!))changes.push('Step details changed')
    }else if(paired)changes.push('Added')
    rows.push({before:prior,after:n,changes})
  }
  for(const n of earlier.values())rows.push({before:n,changes:paired?['Removed']:[]})
  const links:string[]=[]
  if(paired && left && right){
    for(const [key,w] of left.links)if(!right.links.has(key))links.push('Removed link · '+w.name)
    for(const [key,w] of right.links){
      const old=left.links.get(key)
      if(!old)links.push('Added link · '+w.name)
      else if(JSON.stringify(old)!==JSON.stringify(w))links.push('Link details changed · '+w.name)
    }
  }
  // Keep stable IDs, private instructions and connector details on the server.
  const visible=(n?:Step)=>n && ({label:n.label,kind:n.kind,lane:n.lane,paths:n.paths})
  return {before:left?.overview,after:right?.overview,paired,links,
    rows:rows.map(r=>({before:visible(r.before),after:visible(r.after),changes:r.changes}))}
}
export type ReportedDesign=ReturnType<typeof reportedDesign>
