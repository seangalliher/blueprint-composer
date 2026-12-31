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

export type InventoryRead={report:StudioInventoryReport; signature:string; company:string; ownerId?:string}

function indexed(report:StudioInventoryReport){
  const items=new Map<string,StudioInventoryReport['workflows'][number] | null>()
  let incomplete=report.truncated || report.skippedEntries>0
  for(const item of report.workflows){
    const id=item.workflowId.toLowerCase()
    const key=studioWorkflowIdentity('https://copilotstudio.microsoft.com/environments/'+report.environmentId+'/flows/'+id)
    if(!key || key.workflowId!==id || key.environmentId!==report.environmentId.toLowerCase()){
      incomplete=true
      continue
    }
    if(items.has(id) || !item.name.trim() || item.name.trim().length>500){
      items.set(id,null)
      incomplete=true
    }else items.set(id,item)
  }
  return {items,incomplete}
}

// Visibility is session-specific. Registration is local and says nothing about service drift.
export function inventoryChanges(previous:InventoryRead|undefined,current:InventoryRead){
  if(!previous || !current.signature || previous.signature!==current.signature ||
     previous.ownerId!==current.ownerId || previous.company!==current.company ||
     previous.report.environmentId.toLowerCase()!==current.report.environmentId.toLowerCase())return
  const old=indexed(previous.report)
  const fresh=indexed(current.report)
  const changes:{id:string;name:string;notes:string[];visible:boolean}[]=[]
  for(const id of new Set([...old.items.keys(),...fresh.items.keys()])){
    const a=old.items.get(id), b=fresh.items.get(id)
    if(a===null || b===null)continue
    const notes:string[]=[]
    if(!a)notes.push('Newly visible')
    else if(!b)notes.push('No longer listed')
    else {
      if(a.name!==b.name)notes.push('Previously named '+a.name)
      if(a.lifecycle!==b.lifecycle)notes.push('Status · '+a.lifecycle+' → '+b.lifecycle)
      const before=knownRevision(a.revision), after=knownRevision(b.revision)
      if(before!==after)notes.push('Revision · '+(before ?? 'unconfirmed')+' → '+(after ?? 'unconfirmed'))
    }
    if(notes.length)changes.push({id,name:(b ?? a)!.name,notes,visible:!!b})
  }
  return {changes,incomplete:old.incomplete || fresh.incomplete,checkedAt:previous.report.checkedAt}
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
    const identity = studioWorkflowIdentity(url)
    const valid = identity?.workflowId===id && identity.environmentId===report.environmentId.toLowerCase() &&
      !!w.name.trim() && w.name.trim().length<=500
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
  return {rows,counts,absent,uses}
}
