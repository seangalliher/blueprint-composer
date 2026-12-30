import type { BusinessModel, ProcessLink } from './business-model.js'

export type GoalProcess = {
  name:string
  area:string
  owner:string
  workflows:{id:string; name:string; lifecycle:string; version:number}[]
  agents:{id:string; label:string; lane:string}[]
}

export type HistoricalReading = {
  change:ReturnType<typeof import('./operating-impact').reportedChanges>
  rollout:ReturnType<typeof import('./operating-peers').rolloutMarker>
  result:string
  process:string
  number:number
  recorded:string
  baseline:string
  followUp:string
  days:number
  before:string
  after:string
  decision:string
  revisit:string
  warning:string|null
  comparison:{from:number;to:number;percent:boolean;breach:boolean}|null
}

export type GoalSnapshot = {
  readings:HistoricalReading[]
  model:BusinessModel
  recorded:string|null
  company:string|null
  designs:Record<string,GoalProcess|null>
}

export const designKey=(link:ProcessLink)=>JSON.stringify([
  link.processId,link.processVersion,link.blueprintId,link.blueprintVersion,
])

export type GoalItem = { kind:string; label:string; details:string[]; identity?:string; unavailable?:boolean }

export function goalItems({model,designs}:Pick<GoalSnapshot,'model'|'designs'>) {
  const rows=new Map<string,GoalItem>()
  rows.set('strategy',{kind:'Strategy',label:model.strategy,details:[]})
  const labels=new Map(model.capabilities.map(c=>[c.id,c.name]))
  for(const o of model.objectives) {
    rows.set('objective:'+o.id,{kind:'Objective',label:o.name,details:['Owner · '+o.owner]})
    for(const r of o.results) {
      const ids=[...r.capabilities].sort()
      rows.set('result:'+r.id,{kind:'Key result',label:r.metric,
        identity:JSON.stringify([o.id,ids]),
        details:[r.baseline+' → '+r.target+' · '+r.period,o.name+' · '+o.owner,
          ...ids.map(id=>'Capability · '+labels.get(id))]})
    }
  }
  for(const c of model.capabilities) {
    rows.set('capability:'+c.id,{kind:'Capability',label:c.name,
      identity:JSON.stringify(c.processes.map(p=>p.processId).sort()),
      details:[c.processes.length+' linked '+(c.processes.length===1?'process':'processes')]})
    for(const p of c.processes) {
      const design=designs[designKey(p)]
      const versions='Process v'+p.processVersion+' · Blueprint v'+p.blueprintVersion
      const key=JSON.stringify([c.id,p.processId])
      if(!design) {
        rows.set(key,{kind:'Process',label:c.name,details:[versions,'Saved design unavailable'],unavailable:true})
        continue
      }
      const agents=[...design.agents].sort((a,b)=>a.id.localeCompare(b.id))
      const workflows=[...design.workflows].sort((a,b)=>a.id.localeCompare(b.id))
      rows.set(key,{kind:'Process',label:design.name,
        identity:JSON.stringify([p.blueprintId,agents.map(a=>a.id),workflows.map(w=>w.id)]),
        details:[c.name+' · '+design.area,versions,'Owner · '+design.owner,
          ...agents.map(a=>'Agent step · '+a.label+' · '+a.lane),
          ...workflows.map(w=>'Workflow · '+w.name+' · '+w.lifecycle+' · Blueprint v'+w.version),
          ...(!agents.length && !workflows.length?['No agent steps or workflow links']:[])]})
    }
  }
  return rows
}

// Expand just the requested path. Related work does not inflate the change count.
export function traceGoal(snapshot:GoalSnapshot,key:string) {
  const {model}=snapshot
  const index=goalItems(snapshot)
  const row=index.get(key)
  if(!row || (row.kind!=='Process' && row.kind!=='Key result')) return null
  const objectives=model.objectives.flatMap(o=>o.results.map(result=>({objective:o,result})))
  const target=objectives.find(({result})=>'result:'+result.id===key)
  const groups=model.capabilities.flatMap(capability=>{
    const processKey=(p:ProcessLink)=>JSON.stringify([capability.id,p.processId])
    if(target) {
      if(!target.result.capabilities.includes(capability.id)) return []
      return [{name:capability.name,links:capability.processes.map(p=>index.get(processKey(p))!)}]
    }
    if(!capability.processes.some(p=>processKey(p)===key)) return []
    const links=objectives.filter(({result})=>result.capabilities.includes(capability.id))
      .map(({result})=>index.get('result:'+result.id)!)
    return [{name:capability.name,links}]
  })
  return {strategy:model.strategy,groups}
}

export function compareGoals(before:GoalSnapshot,after:GoalSnapshot) {
  if(before.model.companyId!==after.model.companyId || before.model.version>=after.model.version)
    throw Error('Choose two revisions of the same company in chronological order.')
  return compareGoalItems(goalItems(before),goalItems(after))
}

export function compareGoalItems(a:Map<string,GoalItem>,b:Map<string,GoalItem>) {
  return Array.from(new Set([...a.keys(),...b.keys()]),key=>{
    const left=a.get(key), right=b.get(key)
    const status=left?.unavailable || right?.unavailable?'Unknown':!left?'Added':!right?'Removed':
      JSON.stringify(left)===JSON.stringify(right)?'Unchanged':'Changed'
    return {key,left,right,status}
  })
}
