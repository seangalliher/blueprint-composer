import { knownRevision } from '../domain/studio-evidence'
import type { WorkflowLink } from '../domain/process-catalog'
import { studioWorkflowIdentity } from '../domain/process-catalog'
import { type Design, deploymentScope } from './deployment-review'
import {
  checkStudioMcpWorkflowDrift, fetchStudioConnectionStatus, type StudioWorkflowDrift,
} from './studio-mcp-client'

export function linkCheck(d: Design, link: WorkflowLink, environmentId: string, signInKey: string) {
  const identity = studioWorkflowIdentity(link.url)
  if (!identity || identity.environmentId !== environmentId.toLowerCase() ||
    link.verification !== 'service-verified' || !d.blueprint || d.process.blueprintId !== d.blueprint.id ||
    (d.companyId !== 'shared' && !d.companyVersion)) return
  return {
    ...identity,
    processId: d.process.id,
    deployment: {
      signInKey, environmentId, processVersion: d.process.version,
      company: d.companyId === 'shared' ? null : { id: d.companyId, version: d.companyVersion! },
      blueprintId: d.blueprint.id, blueprintVersion: d.blueprint.version,
    },
  }
}

export type LinkedCheck = {
  design: Design
  link: WorkflowLink
  request: ReturnType<typeof linkCheck>
}

function sameTarget(request: LinkedCheck['request'], report: StudioWorkflowDrift) {
  return !!request && report.environmentId === request.environmentId && report.workflowId === request.workflowId &&
    Number.isFinite(Date.parse(report.checkedAt))
}

export function compareLink({ link, request }: LinkedCheck, report: StudioWorkflowDrift) {
  if (!request || !sameTarget(request,report)) return 'Unverified'
  if (report.status === 'missing') return 'Not found'
  if (report.status === 'drifted' || report.driftReasons.length) return 'Definition changed'
  if (request.deployment.blueprintVersion !== link.blueprintVersion) return 'Different blueprint revision'
  if (incompleteRead(link, report)) return 'Unverified'
  if (report.lifecycle !== link.lifecycle) return 'State changed'
  if (report.revision !== link.serviceRevision) return 'Revision changed'
  return 'Matches saved link'
}

type Result = { outcome: ReturnType<typeof compareLink>; checkedAt?: string; conflict?: string; reason?: string }

function incompleteRead(link: WorkflowLink, report: StudioWorkflowDrift) {
  const missing: string[] = []
  if (!knownRevision(report.revision)) missing.push('Studio revision')
  if (!report.lifecycle || report.lifecycle === 'unknown') missing.push('Studio state')
  if (!knownRevision(link.serviceRevision)) missing.push('saved revision')
  if (link.lifecycle === 'unknown') missing.push('saved state')
  if (!missing.length) return
  const fields = missing.length < 3 ? missing.join(' and ') : missing.slice(0,-1).join(', ') + ' and ' + missing.at(-1)
  return 'Check ' + fields + ' before relying on this link.'
}

export function confirmedMatch(result:Result) {
  return !result.conflict && result.outcome==='Matches saved link'
}

// One Studio object can have several names and several business owners.
// Group by exact target, even for manual links without a check request.
export function reuseOptions(selected:SelectedProcess[], rows:LinkedCheck[], results:Result[]) {
  const groups=new Map<string,number[]>()
  const current=new Set(selected.filter(item=>item.state==='current').map(item=>item.id))
  rows.forEach(({link},index)=>{
    const identity=studioWorkflowIdentity(link.url)
    if (!identity) return
    const key=identity.environmentId+'/'+identity.workflowId
    const group=groups.get(key) ?? []
    group.push(index)
    groups.set(key,group)
  })
  const options=new Map<number,number>()
  for (const indices of groups.values()) {
    if (indices.every(i=>{
      const {design,request}=rows[i]
      return request && current.has(design.process.id) && results[i]?.checkedAt && confirmedMatch(results[i])
    })) indices.forEach((index,n)=>options.set(index,n===0?indices.length:0))
  }
  return options
}

// A process can legitimately expect a different definition. Only compare
// observations about the remote object itself, within this one check.
function reconcileObservations(groups:Map<string,{result:Result; report:StudioWorkflowDrift}[]>) {
  for (const group of groups.values()) {
    if (group.length<2) continue
    const missing = new Set(group.map(({report})=>report.status==='missing'))
    const versions = new Set(group.map(({report})=>knownRevision(report.revision)).filter(Boolean))
    const states = new Set(group.map(({report})=>report.lifecycle).filter(s=>s && s!=='unknown'))
    const conflict = missing.size>1 ? 'The shared workflow was found on only some reads.'
      : versions.size>1 ? 'Studio returned different revisions of the shared workflow.'
      : states.size>1 ? 'Studio returned different states for the shared workflow.' : undefined
    if (conflict) for (const {result} of group) result.conflict=conflict
  }
}
export type SelectedProcess = {
  id: string
  name: string
  company?: string
  state: 'current' | 'changed' | 'unavailable'
}

export function processCoverage(selected: SelectedProcess[], rows: LinkedCheck[], results: Result[]) {
  const byProcess = new Map<string, Result[]>()
  rows.forEach(({ design, request }, i) => {
    const id = design.process.id
    const entries = byProcess.get(id) ?? []
    entries.push(request && results[i] ? results[i] : { outcome: 'Unverified' })
    byProcess.set(id, entries)
  })
  return selected.map(item => {
    const links = byProcess.get(item.id) ?? []
    const matched = links.filter(confirmedMatch).length
    const reason = item.state === 'unavailable' ? 'Process unavailable. Remove it and refresh the portfolio.'
      : item.state === 'changed' ? 'Selection changed. Review the current revision before continuing.'
      : !links.length ? 'No link here. Check process history before creating a draft.'
      : links.some(l=>l.conflict) ? 'Shared workflow checks disagree. Check access and compare again.'
      : matched !== links.length ? 'Review the workflow links below before continuing.'
      : undefined
    return { item, matched, total: links.length, reason }
  })
}

export async function checkLinks(
  rows: LinkedCheck[], scope: string, signal: AbortSignal,
  progress: (count: number) => void, fetcher: typeof fetch = fetch,
) {
  const results: Result[] = []
  const groups = new Map<string,{result:Result; report:StudioWorkflowDrift}[]>()
  const assertTarget = async (environment: string) => {
    signal.throwIfAborted()
    const status = await fetchStudioConnectionStatus(fetcher, signal)
    signal.throwIfAborted()
    if (status.signingIn || status.environment?.type?.toLowerCase() !== 'sandbox' ||
        deploymentScope(status, environment, true) !== scope) throw Error('Target changed')
  }
  for (const row of rows) {
    signal.throwIfAborted()
    let result: Result = { outcome: 'Unverified' }
    if (row.request) {
      await assertTarget(row.request.environmentId)
      try {
        const report = await checkStudioMcpWorkflowDrift(row.request, fetcher, signal)
        const outcome = compareLink(row, report)
        // A missing revision cannot prove a match, but a known state may
        // still contradict another read of this workflow (and vice versa).
        if (sameTarget(row.request,report)) {
          result = { outcome, checkedAt: report.checkedAt }
          if (outcome === 'Unverified') result.reason = incompleteRead(row.link, report)
          const key=JSON.stringify([report.environmentId.toLowerCase(),report.workflowId.toLowerCase()])
          const group=groups.get(key) ?? []
          group.push({result,report})
          groups.set(key,group)
        }
      } catch {
        signal.throwIfAborted()
      }
    }
    results.push(result)
    progress(results.length)
  }
  const first = rows.find(r => r.request)?.request
  if (first) await assertTarget(first.environmentId)
  reconcileObservations(groups)
  return results
}
