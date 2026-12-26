import { knownRevision } from './studio-evidence'
import { studioWorkflowIdentity, type ManagedProcess, type WorkflowLink } from './process-catalog'
import type { StudioInventoryReport } from '../ui/studio-mcp-client'

export type WorkflowTarget = {process: ManagedProcess; company: string; companyId: string; revision?: number}
type Usage = {target:WorkflowTarget; link:WorkflowLink}
export const categories = ['All','Unlinked','Linked','Shared','Review'] as const
export type Category = typeof categories[number]

export function revisionIssue(link:WorkflowLink, revision?:string) {
  if (!link.serviceRevision && link.verification!=='service-verified') return
  const saved=knownRevision(link.serviceRevision)
  const observed=knownRevision(revision)
  if (!saved || !observed) return 'Service revision unconfirmed'
  if (saved!==observed) return 'Service revision differs'
}

export function workflowCoverage(report:StudioInventoryReport,targets:WorkflowTarget[]) {
  const uses = new Map<string,Usage[]>()
  for (const target of targets) for (const link of target.process.workflows) {
    const id = studioWorkflowIdentity(link.url)
    if (!id || id.environmentId !== report.environmentId.toLowerCase()) continue
    const group = uses.get(id.workflowId) ?? []
    group.push({target,link})
    uses.set(id.workflowId,group)
  }
  const frequency = new Map<string,number>()
  for (const w of report.workflows) {
    const id = w.workflowId.toLowerCase()
    frequency.set(id,(frequency.get(id) ?? 0)+1)
  }
  const rows = report.workflows.map(w=>{
    const id = w.workflowId.toLowerCase()
    const url = 'https://copilotstudio.microsoft.com/environments/'+report.environmentId+'/flows/'+w.workflowId
    const valid = !!studioWorkflowIdentity(url) && !!w.name.trim() && w.name.trim().length<=500
    const ambiguous = frequency.get(id)!>1
    const links = uses.get(id) ?? []
    const linked = w.registered || links.length>0
    const shared = new Set(links.map(l=>l.target.process.id)).size>1
    const issues = new Set<string>()
    if (!valid) issues.add('Check identity in Studio')
    if (ambiguous) issues.add('Duplicate Studio ID')
    if (links.length && !w.registered) issues.add('Reload local links')
    for (const {target,link} of links) {
      if (link.name!==w.name) issues.add('Name differs')
      if (link.lifecycle!==w.lifecycle) issues.add('Status differs')
      const revision=revisionIssue(link,w.revision)
      if (revision) issues.add(revision)
      if (link.blueprintVersion!==target.revision) issues.add('Review blueprint revision')
    }
    const selectable = valid && !ambiguous && !(links.length && !w.registered)
    const groups:Category[]=['All']
    if (linked) groups.push('Linked')
    else if (selectable) groups.push('Unlinked')
    if (shared) groups.push('Shared')
    if (issues.size) groups.push('Review')
    const search=[w.name,id,...links.flatMap(({target:t,link})=>[link.name,t.company,t.process.name,
      t.process.businessArea,t.process.ownerRole,...(link.blueprintVersion===t.revision ? [
        t.process.outcome.description,t.process.outcome.metric,link.context?.cowork,link.context?.agent,link.context?.skill,link.context?.app,link.context?.caller] : [])])].join(' ').toLowerCase()
    return {w,url,links,linked,selectable,groups,search,issues:[...issues]}
  })
  const absent=[...uses].filter(([id])=>!frequency.has(id)).flatMap(([,links])=>links)
  const counts=categories.map(category=>({category,count:rows.filter(row=>row.groups.includes(category)).length}))
  return {rows,counts,absent}
}
