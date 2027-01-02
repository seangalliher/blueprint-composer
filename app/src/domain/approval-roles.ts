import { roleKey as key, type CoverReport } from './approval-cover.js'
import { controlGraph } from './approval-regression.js'
import { missingOwner } from './control-changes.js'
import type { Blueprint, ProcessNode } from './contracts.js'

export type ApprovalConflict = {
  approval:ProcessNode
  preparers:ProcessNode[]
  absence?:CoverReport
  title:string
}

export type ApprovalRoles = {
  conflicts:ApprovalConflict[]
  unknown?:string
}

type Cover=ReadonlyMap<string,CoverReport>

// This checks responsibilities in the drawing. A lane is neither a principal
// nor proof of independence. An agent's accountable owner is not the agent.
export function approvalRoles(design:Blueprint,cover?:Cover):ApprovalRoles {
  if(!design.nodes.some(n=>n.kind==='approval'))return {conflicts:[]}
  const graph=design.nodes.length<=200 && design.edges.length<=600 && controlGraph(design)
  if(!graph || graph.all.size!==design.nodes.length)
    return {conflicts:[],unknown:'Can’t check all approval paths. Review the workflow before deploying.'}
  const conflicts:ApprovalConflict[]=[]
  let unknown:string|undefined
  for(const id of graph.approvals){
    const approval=graph.nodes.get(id)!
    const preparers:ProcessNode[]=[]
    for(const parent of graph.upstreamWork(id)){
      const node=graph.nodes.get(parent)!
      if(node.kind!=='action' && node.kind!=='agent')continue
      if(missingOwner(node.lane)){
        unknown='Can’t compare approval roles until the work has an assigned role.'
      }else if(key(node.lane)===key(approval.lane))preparers.push(node)
    }
    const report=cover?.get(key(approval.lane))
    if(missingOwner(approval.lane)){
      conflicts.push({approval,preparers:[],title:'This approval has no assigned role'})
    }else if(report?.away){
      conflicts.push({approval,preparers,absence:report,title:report.role+' is away and this approval has no cover'})
    }else if(preparers.length){
      conflicts.push({approval,preparers,title:approval.lane.trim()+' would review its own work'})
    }
  }
  return {conflicts,unknown}
}

// No role suggestion is a permission grant. Check the exact proposed
// revision against every path before offering a local draft.
export function changeReviewer(design:Blueprint,step:string,role:string,cover?:Cover) {
  const lane=role.trim()
  if(missingOwner(lane) || lane.length>200 ||
    design.nodes.some(n=>n.kind==='agent' && key(n.lane)===key(lane)))return
  const draft:Blueprint={...design,reviewStatus:'draft',
    nodes:design.nodes.map(n=>n.id===step && n.kind==='approval'?{...n,lane}:n)}
  const result=approvalRoles(draft,cover)
  if(result.unknown || result.conflicts.some(c=>c.approval.id===step))return
  return draft
}
