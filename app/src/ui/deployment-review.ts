import type { Blueprint } from '../domain/contracts'
import type { Origin } from '../domain/lineage'
import { studioWorkflowIdentity, type ManagedProcess } from '../domain/process-catalog'
import { reviewAgentGuidance } from '../domain/review-agents'
import type { StudioConnectionStatus } from './studio-mcp-client'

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
  if (!ready || !status?.ready || !status.signedIn || !status.account || !status.signInKey ||
      !status.contractVerified || !env || !env.id || !selected || selected.toLowerCase() !== env.id.toLowerCase() ||
      !['sandbox', 'developer'].includes(env.type?.toLowerCase() ?? '') ||
      env.isDefault || env.canAuthor === false || status.environmentAllowed !== true) return undefined
  return JSON.stringify([status.account, status.signInKey, env.id, env.type, status.contractCapturedAt])
}

export function inspectDesign(design: Design, pin: string, environmentId?: string) {
  const { process: p, blueprint: b } = design
  const receipts = environmentId ? p.workflows.filter(w =>
    studioWorkflowIdentity(w.url)?.environmentId === environmentId.toLowerCase()) : []
  const guidance = b && reviewAgentGuidance(b)
  const blocked = !b || b.id !== p.blueprintId ? 'The linked blueprint is missing.'
    : pin !== revisionKey(design) ? 'This selection changed. Remove it and select the current revision.'
    : design.companyId !== 'shared' && !design.companyVersion ? 'Company profile unavailable. Refresh the portfolio before review.'
    : !guidance?.usable ? guidance?.reason
    : receipts.length ? 'Inspect the existing workflow before creating another draft.'
    : p.workflows.length >= 30 ? 'This process has reached its workflow link limit.'
    : undefined
  return {
    blocked, receipts,
    controls: b?.nodes.filter(n => ['action','approval','read','decision','rule'].includes(n.kind)) ?? [],
    agents: b?.nodes.filter(n => n.kind === 'agent') ?? [],
  }
}
