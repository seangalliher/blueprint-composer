import { z } from 'zod'
import { portableTextIssue } from './process-packs.js'
import type { ManagedProcess } from './process-catalog'
import type { Blueprint } from './contracts'

const version=z.int().positive()
const ref=z.strictObject({
  process:z.string().min(1).max(500),processVersion:version,
  blueprint:z.string().min(1).max(500),blueprintVersion:version,
})
const handoff=z.strictObject({
  companyVersion:version,from:ref,to:ref,
  output:z.string().trim().min(1).max(160).refine(s=>!portableTextIssue(s) && !/[\p{Cc}@]|:\/\//u.test(s)),
})
const revision=z.int().nonnegative()
export const routeBook=z.strictObject({
  company:z.uuid(),revision,items:z.array(handoff.extend({id:z.uuid()})).max(500),
})
export const routeChange=z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('save'),revision,record:handoff,replace:z.uuid().optional()}),
  z.strictObject({action:z.literal('remove'),revision,id:z.uuid()}),
])
export type RouteBook=z.infer<typeof routeBook>
export type RouteChange=z.infer<typeof routeChange>
export type Endpoint=z.infer<typeof ref>

export function endpoint(p:ManagedProcess,b?:Blueprint):Endpoint|undefined {
  return b && p.blueprintId===b.id ? {process:p.id,processVersion:p.version,blueprint:b.id,blueprintVersion:b.version} : undefined
}

export function matchesEndpoint(pin:Endpoint,now?:Endpoint){
  return !!now && pin.process===now.process && pin.processVersion===now.processVersion &&
    pin.blueprint===now.blueprint && pin.blueprintVersion===now.blueprintVersion
}

export function currentRoute(item:z.infer<typeof handoff>,version:number,lookup:(id:string)=>Endpoint|undefined){
  return item.companyVersion===version && item.from.process!==item.to.process &&
    matchesEndpoint(item.from,lookup(item.from.process)) && matchesEndpoint(item.to,lookup(item.to.process))
}
