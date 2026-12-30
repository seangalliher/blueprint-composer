import { navigationSearch } from './navigation'
import { processHistoryComplete, type AttemptHistory } from './process-catalog-helpers'
import { draftStart, missingDraftLink } from '../domain/studio-draft'
import type { Blueprint } from '../domain/contracts'
import type { Origin } from '../domain/lineage'
import { studioWorkflowIdentity, type ManagedProcess } from '../domain/process-catalog'
import { reviewAgentGuidance } from '../domain/review-agents'
import type { StudioConnectionStatus } from './studio-mcp-client'

export function historyPath(d:Design) {
  const {process:p,blueprint:b}=d
  return navigationSearch({view:'workflows',process:{id:p.id,version:p.version},
    blueprint:b?{id:b.id,version:b.version}:undefined},location.search+'&from=portfolio')+'#generation-history'
}

export function attemptReview(process:ManagedProcess,history:AttemptHistory,environment?:string) {
  const jobs=history.jobs
  if (history.processId !== process.id || !processHistoryComplete(history) || jobs.length>1000) return 'incomplete'
  if (jobs.some(j=>j.status==='running' || j.status==='queued')) return 'active'
  if (jobs.some(j=>j.status==='failed' && (!j.reconciliation || j.workflowUrl))) return 'uncertain'
  if (missingDraftLink(process,jobs,environment)) return 'detached'
  return 'clear'
}

export interface Design {
  process: ManagedProcess
  blueprint?: Blueprint
  origin?: Origin
  companyId: string
  companyVersion?: number
  entity?: string
  company: string
}

export function revisionKey({ process: p, blueprint: b, origin, companyId, companyVersion }: Design) {
  return JSON.stringify([companyId, companyVersion, p.id, p.version, p.blueprintId, b?.version, origin?.hash, origin?.collection?.revision])
}

// Local selection is independent of the connection. Never pin to a display name.
export function deploymentScope(status: StudioConnectionStatus | null, selected: string, ready: boolean) {
  const env = status?.environment
  if (!ready || !status?.ready || !status.signedIn || status.signingIn || !status.account || !status.signInKey ||
      !status.contractVerified || !env || !env.id || !selected || selected.toLowerCase() !== env.id.toLowerCase() ||
      !['sandbox', 'developer'].includes(env.type?.toLowerCase() ?? '') ||
      env.typeConflict || env.isDefault || env.canAuthor === false || status.environmentAllowed !== true) return undefined
  return JSON.stringify([status.account, status.signInKey, env.id, env.type, status.contractCapturedAt])
}

export function inspectDesign(design: Design, pin: string, environmentId?: string) {
  const { process: p, blueprint: b } = design
  const receipts = environmentId ? p.workflows.filter(w =>
    studioWorkflowIdentity(w.url)?.environmentId === environmentId.toLowerCase()) : []
  const guidance = b && reviewAgentGuidance(b)
  const start = b && b.id === p.blueprintId ? draftStart(b) : undefined
  const blocked = !b || b.id !== p.blueprintId ? 'The linked blueprint is missing.'
    : pin !== revisionKey(design) ? 'This selection changed. Review the current revision before continuing.'
    : design.companyId !== 'shared' && !design.companyVersion ? 'Company profile unavailable. Refresh the portfolio before review.'
    : start?.reason ? start.reason
    : !guidance?.usable ? guidance?.reason
    : receipts.length ? 'Inspect the existing workflow before creating another draft.'
    : p.workflows.length >= 30 ? 'This process has reached its workflow link limit.'
    : undefined
  return {
    blocked, receipts, start,
    controls: b?.nodes.filter(n => ['action','approval','read','decision','rule'].includes(n.kind)) ?? [],
    agents: b?.nodes.filter(n => n.kind === 'agent') ?? [],
  }
}
