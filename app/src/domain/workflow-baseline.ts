import { z } from 'zod'
import { portableTextIssue } from './process-packs.js'
import { currentState, type CurrentState } from './current-state.js'

const version=z.int().positive()
export const baselineTarget=z.strictObject({
  company:z.uuid(),companyVersion:version,process:z.string().min(1).max(500),processVersion:version,
  blueprint:z.string().min(1).max(500),blueprintVersion:version,
  environmentId:z.guid().toLowerCase(),workflowId:z.guid().toLowerCase(),linkedAt:z.iso.datetime(),
})
export type BaselineTarget=z.infer<typeof baselineTarget>
const localText=(limit:number)=>z.string().trim().min(1).max(limit).refine(text=>
  !portableTextIssue(text) && !/[\p{Cc}]/u.test(text) && !/\S+@\S+/.test(text))
export const handoff=z.strictObject({
  role:localText(80),note:localText(320),status:z.enum(['question','confirmed']),
})
export type Handoff=z.infer<typeof handoff>
export const editHandoff=z.strictObject({
  target:baselineTarget,latest:z.uuid(),revision:z.int().nonnegative(),step:z.int().positive().max(200),
  value:handoff.nullable(),
})
const annotations=z.strictObject({
  revision:version,items:z.array(handoff.extend({step:z.int().positive(),recordedAt:z.iso.datetime()})).max(200),
})
export const baseline=z.strictObject({
  review:annotations.optional(),
  id:z.uuid(),savedAt:z.iso.datetime(),target:baselineTarget,map:currentState,
}).refine(({target,map,review})=>target.workflowId===map.workflowId && target.environmentId===map.environmentId &&
  (!review || (new Set(review.items.map(i=>i.step)).size===review.items.length &&
    review.items.every(i=>map.steps.some(s=>s.id===i.step)))))
export type Baseline=z.infer<typeof baseline>

export const mapSummary=z.strictObject({
  target:baselineTarget,checkedAt:z.string().datetime(),steps:z.int().min(1).max(200),
})
export type MapSummary=z.infer<typeof mapSummary>
export function mapKey(t:Pick<BaselineTarget,'process'|'environmentId'|'workflowId'|'linkedAt'|'blueprint'|'company'>) {
  return JSON.stringify([t.company,t.process,t.blueprint,t.environmentId,t.workflowId,t.linkedAt])
}
export function mapStatus(summary:MapSummary|undefined,current:Pick<BaselineTarget,'companyVersion'|'processVersion'|'blueprintVersion'>) {
  if(!summary)return 'No saved map'
  const t=summary.target
  return t.companyVersion===current.companyVersion && t.processVersion===current.processVersion &&
    t.blueprintVersion===current.blueprintVersion ? 'Map saved' : 'Earlier map'
}

export function differences(before:CurrentState,after:CurrentState) {
  if (before.workflowId!==after.workflowId || before.environmentId!==after.environmentId) throw Error('Different workflow')
  const changes:string[]=[]
  const start=(s:CurrentState['start'])=>JSON.stringify([s.kind,s.interval,s.scheduleLimits])
  if (start(before.start)!==start(after.start)) changes.push('Start or schedule summary changed')
  // A step number belongs to one projection. Compare paths using scoped
  // labels and predecessor states so unrelated insertions do not shift IDs.
  function index(map:CurrentState) {
    const paths=new Map<number,string[]>()
    const rows=new Map<string,string[]>()
    for (const step of map.steps) {
      const prefix=step.parent ? [...paths.get(step.parent)!,step.branch!] : []
      const path=[...prefix,step.label]
      paths.set(step.id,path)
      const key=JSON.stringify(path)
      const values=rows.get(key) ?? []
      const after=step.after.map(p=>JSON.stringify([paths.get(p.id),[...p.states].sort()])).sort()
      values.push(JSON.stringify([step.role,after]))
      rows.set(key,values)
    }
    return rows
  }
  const old=index(before)
  const next=index(after)
  for(const key of new Set([...old.keys(),...next.keys()])) {
    const a=old.get(key),b=next.get(key)
    const label=(JSON.parse(key) as string[]).join(' → ')
    if(!a)changes.push('Added · '+label)
    else if(!b)changes.push('Removed · '+label)
    else if(a.length>1 || b.length>1) changes.push('Check repeated step name · '+label)
    else if(a[0]!==b[0]) changes.push('Operation or dependency changed · '+label)
  }
  return changes
}
