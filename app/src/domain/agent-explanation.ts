import {openManifest} from './company-manifest.js'
import {resolveTerm,vocabularyFor} from './business-vocabulary.js'
import {portableHash,type ProcessPack} from './process-packs.js'
import {advance,readScenario,snapshot,type Stage} from './summit-scenario.js'

// Find one possible path per reachable node. Never infer order from layout
// or claim a conditional route actually ran.
function routes(edges:{from:string;to:string}[],start:string){
  const next=new Map<string,string[]>()
  for(const {from,to} of edges){
    const targets=next.get(from)??[]
    targets.push(to)
    next.set(from,targets)
  }
  const paths=new Map([[start,[start]]])
  for(const [id,path] of paths){
    for(const target of next.get(id)??[]){
      if(!paths.has(target))paths.set(target,[...path,target])
    }
  }
  return paths
}

export async function explainAgent(text:string,inputs:ProcessPack[],code:string,scenario?:string){
  const source=await openManifest(text,inputs)
  const view=vocabularyFor(source)
  const selected=resolveTerm(view,{...view.origin,code})
  if(selected.status!=='found')throw Error('Agent reference is '+selected.status)
  if(selected.term.kind!=='agent')throw Error('Select an agent code.')
  const agent=selected.term
  const objects=new Map(view.objects.map(o=>[o.id,o]))
  const term=(id:string)=>objects.get(id)!
  const {relations}=view
  const incoming=(id:string,type:'guards'|'measures'|'approves')=>
    relations.filter(r=>r.type===type && r.to===id).map(r=>term(r.from))
  const requires=relations.filter(r=>r.type==='requires')
  const dependencies=routes(requires,agent.id)
  const records=[...dependencies].filter(([id])=>term(id).kind==='core')
    .map(([id,path])=>({record:term(id),path}))
  const uses=new Set(relations.filter(r=>r.type==='uses' && r.to===agent.id).map(r=>r.from))
  const designs=view.designs.filter(pin=>pin.slots.agent===agent.id).map(pin=>{
    const {collection,pack}=source.sources.find(s=>s.hash===pin.digest)!
    const process=pack.processes[0].process
    const blueprint=pack.blueprints[0]
    const task=collection.assets.agent.agentStep
    const possible=routes(blueprint.edges,task)
    const objectsByNode=new Map(pin.steps.map(s=>[s.node,s.object]))
    const step=(id:string)=>{
      const node=blueprint.nodes.find(n=>n.id===id)!
      return {object:term(objectsByNode.get(id)!),node:id,kind:node.kind,
        references:node.evidenceIds.map(key=>{
          const evidence=blueprint.sources.find(s=>s.id===key)
          return {id:key,title:evidence?.title??null,kind:evidence?.kind??null}
        })}
    }
    const approvals=pin.steps.filter(s=>s.kind==='approval' && possible.has(s.node)).map(s=>({
      step:step(s.node),possiblePath:possible.get(s.node)!.map(id=>objectsByNode.get(id)!),
      reviewers:incoming(s.object,'approves'),controls:incoming(s.object,'guards'),
    }))
    const measures=incoming(pin.slots.process,'measures')
    const reviewerNames=[...new Set(approvals.flatMap(a=>a.reviewers.map(role=>role.name)))]
    const summary=agent.name+' · '+step(task).object.name+' · '+term(pin.slots.workflow).name+
      (reviewerNames.length?' · Human review by '+reviewerNames.join(', '):' · Human review unknown')
    const gaps=['No company strategy objective in the public model.']
    if(approvals.some(a=>!a.controls.length) && !incoming(pin.slots.process,'guards').length)
      gaps.push('No explicit control for one or more review steps.')
    if(approvals.some(a=>a.reviewers.length>1))
      gaps.push('Several roles can review. Decision order and voting rules are unknown.')
    if(!records.length)gaps.push('No required core records linked to this agent.')
    if(!approvals.length)gaps.push('No downstream human approval found.')
    if(!measures.length)gaps.push('No outcome object linked to this process.')
    return {
      summary,process:term(pin.slots.process),workflow:term(pin.slots.workflow),
      source:{pack:pin.pack,revision:pin.revision,digest:pin.digest,collection:pin.collection,
        collectionRevision:pin.collectionRevision,blueprint:pin.blueprint,process:process.id,processVersion:process.version},
      agentTask:step(task),purpose:collection.assets.agent.purpose,
      otherUses:pin.steps.filter(s=>s.node!==task && uses.has(s.object)).map(s=>step(s.node)),
      skill:{asset:term(pin.slots.skill),step:step(collection.assets.skill.ruleStep)},
      businessSkill:{asset:term(pin.slots.businessSkill),step:step(collection.assets.businessSkill.readStep)},
      approvals,processControls:incoming(pin.slots.process,'guards'),
      objective:null,intended:process.outcome,measures,gaps,
    }
  })
  const result={
    format:'composer.agent-explanation/v1' as const,agent,identity:selected.identity,code,
    evidence:view.evidence,author:view.author,license:view.license,records,designs,
    gaps:designs.length?[]:['No pinned agent task for this object.'],
    deployment:null,ownerReports:null,observed:null,
    authority:'Design only. A recommendation cannot release a hold, authorize payment or start a connected action.',
  }
  if(scenario===undefined)return {...result,simulation:null}
  if(agent.id!=='discrepancy-analyst'||!designs.some(d=>d.agentTask.object.id==='invoice-explain'))
    throw Error('The example does not cover this agent.')
  // The rehearsal text names the AP owner and assumes a specific review path.
  // A replacement model cannot opt in by editing the scenario's digest.
  if(view.origin.digest!=='sha256:f78bf1bc9c17787d215162d881a134c7e85e7eda0ee98c89d5598dd0023fd7a9')
    throw Error('The rehearsal requires the original Summit Pumps design.')
  const data=readScenario(source,scenario)
  const moments=[]
  let stage:Stage='hold'
  for(const action of ['', 'find','confirm','check','review','accept','reverse']){
    if(action)stage=advance(stage,action)
    moments.push({stage,...snapshot(data,stage)})
  }
  return {...result,simulation:{kind:data.kind,asOf:data.asOf,digest:await portableHash(scenario),
    invoice:data.invoice,billed:data.billed,receipts:data.receipts,moments}}
}
