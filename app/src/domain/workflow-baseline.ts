import { starts } from './workflow-start.js'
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

export function checkedHistory(value:unknown,target:BaselineTarget) {
  const rows=z.array(baseline).max(10).parse(value)
  if(new Set(rows.map(row=>row.id)).size!==rows.length ||
    rows.some(row=>mapKey(row.target)!==mapKey(target))) throw Error('Unexpected map history')
  return rows
}

type Change={title:string; earlier?:string; later?:string}
type Step=CurrentState['steps'][number]

function pathIndex(map:CurrentState) {
  const paths=new Map<number,string>()
  const rows=new Map<string,Step[]>()
  for(const step of map.steps){
    const prefix=step.parent ? [...JSON.parse(paths.get(step.parent)!),step.branch] : []
    const key=JSON.stringify([...prefix,step.label])
    paths.set(step.id,key)
    const group=rows.get(key) ?? []
    group.push(step)
    rows.set(key,group)
  }
  function compare(step:Step) {
    const after=step.after.map(p=>JSON.stringify([paths.get(p.id),[...p.states].sort()])).sort()
    return JSON.stringify([step.role,after])
  }
  function ambiguous(step:Step) {
    return step.after.some(p=>rows.get(paths.get(p.id)!)!.length>1)
  }
  function describe(step:Step) {
    const after=step.after.map(p=>pathLabel(paths.get(p.id)!)+' ('+p.states.join(' or ')+')')
    return step.role+(after.length ? ' · After '+after.join(' and ') : ' · No predecessor in this branch')
  }
  return {rows,compare,ambiguous,describe}
}

function pathLabel(key:string) {
  return (JSON.parse(key) as string[]).join(' → ')
}

export function differences(before:CurrentState,after:CurrentState) {
  if (before.workflowId!==after.workflowId || before.environmentId!==after.environmentId) throw Error('Different workflow')
  const changes:Change[]=[]
  const start=(s:CurrentState['start'])=>[s.kind==='manual'?'Manual':s.kind==='unknown'?'Unknown':starts[s.kind],
    s.interval,...(s.scheduleLimits ?? []).slice().sort()].filter(Boolean).join(' · ')
  const earlier=start(before.start),later=start(after.start)
  if(earlier!==later) changes.push({title:'Start or schedule summary changed',earlier,later})
  const old=pathIndex(before),next=pathIndex(after)
  for(const key of new Set([...old.rows.keys(),...next.rows.keys()])) {
    const a=old.rows.get(key) ?? [],b=next.rows.get(key) ?? []
    const label=pathLabel(key)
    if(a.length>1 || b.length>1) {
      changes.push({title:'Check repeated step name · '+label,earlier:a.length+' occurrences',later:b.length+' occurrences'})
    } else if(!a.length) changes.push({title:'Added · '+label,later:next.describe(b[0])})
    else if(!b.length) changes.push({title:'Removed · '+label,earlier:old.describe(a[0])})
    else {
      const uncertain=old.ambiguous(a[0]) || next.ambiguous(b[0])
      if(uncertain || old.compare(a[0])!==next.compare(b[0])) changes.push({
        title:(uncertain?'Check repeated predecessor':'Operation or dependency changed')+' · '+label,
        earlier:old.describe(a[0]),later:next.describe(b[0]),
      })
    }
  }
  return changes
}
