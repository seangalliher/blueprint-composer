import type { Blueprint, ProcessNode } from './contracts'
import type { Assumptions } from './process-comparison'

// One possible case, never branch probabilities or a claim of actual execution.
export function caseRoute(b: Blueprint, choices: ReadonlyMap<string,string>) {
  const starts = b.nodes.filter(n=>n.kind==='trigger')
  const nodes = new Map(b.nodes.map(n=>[n.id,n]))
  const steps: ProcessNode[] = []
  const visited = new Set<string>()
  if(starts.length!==1 || nodes.size!==b.nodes.length)
    return {steps,stop:'Check the start and step identifiers.'}
  let n:ProcessNode|undefined=starts[0]
  while(n){
    if(visited.has(n.id))return {steps,stop:'This route repeats a step. The estimate stops before the repeat.'}
    visited.add(n.id)
    steps.push(n)
    const id=n.id
    const routes=b.edges.filter(e=>e.from===id)
    if(n.kind==='end')return {steps,stop:routes.length?'This end has an outgoing route. Check the blueprint.':''}
    if(!routes.length)return {steps,stop:'A route is missing before the end.'}
    if(n.kind==='trigger'&&routes.length>1)return {steps,stop:'A branching start requires a separate decision step.'}
    const choice=choices.get(n.id)
    const next=routes.length===1?routes[0]:routes.find(e=>e.id===choice)
    if(!next)return {steps,stop:'Choose a route at '+n.label,branch:n,routes}
    n=nodes.get(next.to)
  }
  return {steps,stop:'A destination is missing from the blueprint.'}
}

// Compare the queue to the expected gain from assistance on this route only.
export function routeInsight(rows: {n:ProcessNode;wait:number;work:number;assisted:number}[],target:string) {
  if(!rows.length)return ''
  const queue=rows.reduce((a,b)=>a.wait>=b.wait?a:b)
  if(!queue.wait)return ''
  const index=rows.indexOf(queue)
  const prior=rows[index-1]?.n
  const lane=(n:ProcessNode)=>n.lane.trim().toLowerCase()
  const assigned=(n:ProcessNode)=>!!lane(n)&&lane(n)!=='unassigned'
  const handoff=prior&&assigned(prior)&&assigned(queue.n)&&lane(prior)!==lane(queue.n)
  const prompt=handoff
    ? 'Check the handoff from '+prior.lane+' to '+queue.n.lane+'. Could the first team send a complete case sooner?'
    : 'Could the case reach “'+queue.n.label+'” sooner?'
  const review=queue.n.kind==='approval'?' Keep the approval in place.':''
  const brief=rows.find(r=>r.n.id===target&&canAssist(r.n))
  if(!brief)return prompt+review
  const gain=brief.work-brief.assisted
  if(gain<=0)return prompt+review+' The brief saves no time after verification and fallback.'
  const needed=Math.ceil(100*gain/queue.wait)
  if(needed>100)return prompt+review+' Even removing this wait would save less time than the brief alone.'
  return prompt+review+' Cutting this wait by '+needed+'% would save at least as much elapsed time as the brief alone.'
}

export type Timing={work:number;wait:number}
export const canAssist=(n:ProcessNode)=>['action','read','agent'].includes(n.kind)
export function estimateRoute(steps:ProcessNode[],times:ReadonlyMap<string,Timing>,target:string,a:Assumptions,waitReduction=0) {
  if(!Number.isFinite(waitReduction)||waitReduction<0||waitReduction>100)
    throw Error('Wait reduction must be between 0 and 100 percent.')
  const items=steps.filter(n=>n.kind!=='trigger'&&n.kind!=='end')
  const missing=items.filter(n=>{
    const t=times.get(n.id)
    return !t || [t.work,t.wait].some(x=>!Number.isFinite(x)||x<0||x>100000)
  })
  if(missing.length||!items.length)return {missing}
  const rows=items.map(n=>{
    const t=times.get(n.id)!
    const test=n.id===target&&canAssist(n)
    // A single eligible investigation. Review all briefs. Rejected briefs need full work.
    const assisted=test?a.review+t.work*(1-a.success/100):t.work
    return {n,...t,assisted}
  })
  const work=rows.reduce((sum,r)=>sum+r.work,0)
  const wait=rows.reduce((sum,r)=>sum+r.wait,0)
  const assisted=rows.reduce((sum,r)=>sum+r.assisted,0)
  const longest=rows.reduce((x,y)=>x.wait>=y.wait?x:y)
  // Change only one queue. Never convert elapsed waiting into labor savings.
  const savedWait=longest.wait*waitReduction/100
  const otherWait=wait-savedWait
  return {missing,rows,work,wait,assisted,longest,savedWait,
    quicker:work+otherWait,combined:assisted+otherWait}
}

export function routeMix(b:Blueprint,first:ReadonlyMap<string,string>,second:ReadonlyMap<string,string>,
  times:ReadonlyMap<string,Timing>,target:string,a:Assumptions,reduction:number,share:number) {
  if(!Number.isFinite(share)||share<0||share>100)return
  const left=caseRoute(b,first)
  const right=caseRoute(b,second)
  if(left.stop||right.stop)return
  const split=left.steps.find(n=>first.get(n.id)!==second.get(n.id)&&b.edges.filter(e=>e.from===n.id).length>1)
  if(!split)return
  const current=estimateRoute(right.steps,times,target,a,reduction)
  const pinned=estimateRoute(left.steps,times,target,a)
  if(!current.rows||!pinned.rows)return
  // A routing change at one queue must never shorten a different queue on another path.
  const queue=current.longest.n
  const saved=pinned.rows.some(r=>r.n.id===queue.id)?current.savedWait:0
  const blend=(x:number,y:number)=>(x*share+y*(100-share))/100
  const work=blend(pinned.work,current.work)
  const wait=blend(pinned.wait,current.wait)
  const revisedWork=blend(pinned.assisted,current.assisted)
  const revisedWait=blend(pinned.wait-saved,current.wait-current.savedWait)
  function branch(choices:ReadonlyMap<string,string>){
    const edge=b.edges.find(e=>e.from===split!.id&&e.id===choices.get(split!.id))
    return edge?.label||b.nodes.find(n=>n.id===edge?.to)?.label||'Continue'
  }
  return {split,first:branch(first),second:branch(second),queue,work,wait,revisedWork,revisedWait,
    before:work+wait,after:revisedWork+revisedWait,
    pinned:pinned.work+pinned.wait,current:current.work+current.wait}
}
