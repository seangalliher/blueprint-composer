import { starts,startSummary } from './workflow-start.js'
import type { Blueprint, ProcessNode } from './contracts'

function model(n:ProcessNode){
  const m=n.agentModel
  return m ? (m.mode==='selected'?m.modelId:'Recommended')+' · '+m.complexity : 'Not set'
}

function order(a:string,b:string){return a===b?0:a<b?-1:1}

function exits(b:Blueprint,id:string){
  return b.edges.filter(e=>e.from===id).map(e=>[e.label??'',e.to] as const)
    .sort((x,y)=>order(x[0],y[0])||order(x[1],y[1]))
}

function describe(b:Blueprint,paths:ReturnType<typeof exits>){
  return paths.map(([label,id])=>{
    const index=b.nodes.findIndex(n=>n.id===id)
    return (label||'Continue')+' → '+(index<0?'Missing destination':(index+1)+'. '+b.nodes[index].label)
  }).join('\n')||'No outgoing route'
}

// Company drafts preserve the source step identifiers. Edge identifiers and
// incoming array order may change without changing where a case goes.
export function designDifferences(left:Blueprint,right:Blueprint){
  const changes:{step:string;title:string;left:string;right:string}[]=[]
  let common=0
  const a=new Map(left.nodes.map(n=>[n.id,n]))
  const b=new Map(right.nodes.map(n=>[n.id,n]))
  for(const id of new Set([...a.keys(),...b.keys()])){
    const x=a.get(id)
    const y=b.get(id)
    if(!x||!y){
      changes.push({step:id,title:'Step',left:x?.label??'Step absent',right:y?.label??'Step absent'})
      continue
    }
    const before=changes.length
    for(const [label,v,w] of [
      ['Step name',x.label,y.label],['Type',x.kind,y.kind],['Responsibility',x.lane,y.lane],
      ['Description',x.description,y.description],['Instructions',x.instructions??'',y.instructions??''],
      ['Agent model',model(x),model(y)],
    ]){
      if(v!==w)changes.push({step:id,title:label+' · '+x.label,left:v||'Not set',right:w||'Not set'})
    }
    const start=(n:ProcessNode)=>JSON.stringify(Object.entries(n.startPlan ?? {}).sort(([a],[b])=>order(a,b)))
    if(start(x)!==start(y)) {
      const before=x.startPlan?startSummary(x.startPlan):starts.manual
      const after=y.startPlan?startSummary(y.startPlan):starts.manual
      changes.push({step:id,title:'Workflow start · '+x.label,left:before===after?start(x):before,right:before===after?start(y):after})
    }
    const from=exits(left,id)
    const to=exits(right,id)
    if(JSON.stringify(from)!==JSON.stringify(to))
      changes.push({step:id,title:'Routing · '+x.label,left:describe(left,from),right:describe(right,to)})
    if(changes.length===before)common++
  }
  return {common,changes}
}
