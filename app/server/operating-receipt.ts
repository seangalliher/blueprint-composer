import {createPublicKey,verify} from 'node:crypto'
import {z} from 'zod'
import {operatingReviewerKey} from './reviewer-key.js'
import {spendingScope} from '../src/domain/operating-spending.js'
import {studioWorkflowIdentity} from '../src/domain/process-catalog.js'
import {compareLink,knownRevision} from '../src/domain/studio-evidence.js'
import {start,type SavedImpact} from '../src/domain/operating-impact.js'
import type {PinnedDesign} from '../src/domain/reported-design.js'
import type {StudioComparison} from '../src/domain/company-design.js'

export const operatingRequest=spendingScope.extend({
  receipt:z.strictObject({message:z.string().min(1).max(350000),signature:z.string().regex(/^[a-zA-Z0-9+/]{86}==$/)}).optional(),
})
const alias=z.string().regex(/^[A-Za-z0-9_-]{1,48}$/)
const index=z.int().nonnegative()
const measured=z.strictObject({
  complete:z.literal(true),source:alias,
  cases:z.array(z.strictObject({
    id:alias,day:z.iso.date(),staffSeconds:z.int().min(0).max(1e9),reopened:z.boolean(),
    steps:z.array(index).min(1).max(100),execution:z.strictObject({link:index,run:alias}).nullable(),
  })).min(1).max(2000),
})
const statement=z.strictObject({
  purpose:z.literal('composer.operating-results.v1'),issuedAt:z.iso.datetime(),scope:z.unknown(),
  before:measured,after:measured,
})

export function periodScope(design:PinnedDesign,checks:StudioComparison[],end:string,days:number){
  const {process:p,blueprint:b}=design
  const links=p.workflows.flatMap(w=>{
    const id=studioWorkflowIdentity(w.url)
    if(!id || !knownRevision(w.serviceRevision) || w.blueprintVersion!==b.version ||
      w.verification!=='service-verified' || w.lifecycle!=='published' ||
      compareLink(checks,p.id,id.environmentId,id.workflowId,w.lifecycle).discrepancy)return []
    return [{...id,revision:w.serviceRevision,linkedAt:w.linkedAt}]
  })
  return {start:start(end,days),end,processVersion:p.version,blueprint:b.id,version:b.version,
    steps:b.nodes.map(n=>n.id),links}
}
type Period=ReturnType<typeof periodScope>
export function receiptScope(row:SavedImpact,before:Period,after:Period){
  return {company:row.afterReport.company,process:row.process,review:row.previous,recorded:row.recorded,
    site:row.afterReport.target,population:row.baseline.population,before,after}
}
type Scope=ReturnType<typeof receiptScope>
export async function reconcileReceipt(scope:Scope,row:SavedImpact,
  receipt:NonNullable<z.infer<typeof operatingRequest>['receipt']>){
  const spki=await operatingReviewerKey(scope.company)
  if(!spki)return {status:'unconfigured' as const}
  try{
    const key=createPublicKey({key:Buffer.from(spki,'base64'),type:'spki',format:'der'})
    const signature=Buffer.from(receipt.signature,'base64')
    if(key.asymmetricKeyType!=='ed25519' || signature.toString('base64')!==receipt.signature ||
      !verify(null,Buffer.from(receipt.message),key,signature))return
    const raw:unknown=JSON.parse(receipt.message)
    if(JSON.stringify(raw)!==receipt.message)return
    const signed=statement.parse(raw)
    const issued=Date.parse(signed.issuedAt)
    if(JSON.stringify(signed.scope)!==JSON.stringify(scope) || issued>Date.now() ||
      issued<Date.parse(scope.recorded) || issued<Date.parse(scope.after.end)+86400000)return
    const cases=new Set<string>(),runs=new Set<string>()
    function reconcile(data:z.infer<typeof measured>,period:Period,reported:SavedImpact['after']){
      let seconds=0,reopened=0,linked=0
      const visits=period.steps.map(()=>0),links=period.links.map(()=>0)
      for(const c of data.cases){
        if(c.day<period.start || c.day>period.end || cases.has(c.id) ||
          c.steps.some(i=>!period.steps[i]))throw Error('Invalid case')
        cases.add(c.id)
        for(const step of c.steps)visits[step]++
        if(c.execution){
          const link=period.links[c.execution.link]
          if(!link || link.linkedAt.slice(0,10)>c.day || runs.has(c.execution.run))throw Error('Invalid run')
          runs.add(c.execution.run)
          links[c.execution.link]++
          linked++
        }
        seconds+=c.staffSeconds
        if(c.reopened)reopened++
      }
      const count=data.cases.length
      const matches=reported.eligible===count && reported.cases===count &&
        reported.minutes!==null && reported.minutes===seconds/60 && reopened===reported.reopened
      const missing=Object.values(reported).includes(null)
      return {source:data.source,count,seconds,reopened,linked,matches,missing,
        visits:period.steps.flatMap((step,i)=>visits[i]?[{step,count:visits[i]}]:[]),
        deployments:period.links.flatMap((link,i)=>links[i]?[{...link,count:links[i]}]:[])}

    }
    const before=reconcile(signed.before,scope.before,row.baseline.before)
    const after=reconcile(signed.after,scope.after,row.after)
    return {status:before.missing || after.missing?'missing' as const:
      before.matches && after.matches?'matched' as const:'disputed' as const,
      issuedAt:signed.issuedAt,before,after}
  }catch{return}
}
