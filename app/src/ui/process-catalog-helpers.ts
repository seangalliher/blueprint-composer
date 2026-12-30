import { z } from 'zod'
import type { Blueprint } from '../domain/contracts'
import { buildStudioDraftHistory, canonicalArtifactJson, generationArtifactSchema, studioDraftHistoryEntrySchema, type GenerationArtifact, type GenerationPreflight, type StudioDraftHistoryEntry } from '../domain/capabilities'
import { studioWorkflowIdentity, type ManagedProcess, type WorkflowLink } from '../domain/process-catalog'
import { studioDraftJobSchema, type StudioDraftJob } from '../domain/studio-draft'
import type { RevisionReference, WorkflowReference } from './navigation'
import { requestJson } from './workbench'

export type ProcessHistory = {
  jobs: StudioDraftJob[]
  artifacts: GenerationArtifact[]
  entries: StudioDraftHistoryEntry[]
  processId?: string
  page?: { limit: number; offset: number; total: number; hasMore: boolean }
  executionClaim?: 'NOT_INFERRED'
}

export const studioOperationSchema = z.strictObject({
  processId: z.string().min(1),
  pending: z.boolean(),
  monitoring: z.boolean().optional(),
  rechecking: z.boolean().optional(),
  startedAt: z.iso.datetime({ offset: true }).optional(),
  processVersion: z.number().int().positive().optional(),
  blueprintId: z.string().min(1).optional(),
  blueprintVersion: z.number().int().positive().optional(),
  message: z.string().optional(),
  error: z.string().optional(),
  workflowUrl: z.string().optional(),
  jobId: z.string().min(1).optional(),
})

export type ProcessCatalogCreationState = z.infer<typeof studioOperationSchema>
export type ProcessCatalogPresentation = 'catalog' | 'overview' | 'workflows' | 'workflow'
export type ProcessCatalogWorkspace = {
  loaded: boolean
  loading: boolean
  error: string | null
  observedAt?: string
  drafts: { process: ManagedProcess; blueprint?: RevisionReference; isNew: boolean }[]
}

export function groupProcessWorkflows(process?: ManagedProcess, blueprint?: Blueprint): { current: WorkflowLink[]; otherVersions: { version: number; count: number }[] } {
  if (!process || !blueprint || process.blueprintId !== blueprint.id) return { current: [], otherVersions: [] }
  const otherVersions = new Map<number, number>()
  for (const link of process.workflows) {
    if (link.blueprintVersion !== blueprint.version) otherVersions.set(link.blueprintVersion, (otherVersions.get(link.blueprintVersion) ?? 0) + 1)
  }
  return {
    current: process.workflows.filter(link => link.blueprintVersion === blueprint.version),
    otherVersions: [...otherVersions].sort(([left], [right]) => right - left).map(([version, count]) => ({ version, count })),
  }
}

export function resolveProcessWorkflow(process: ManagedProcess | undefined, blueprint: Blueprint | undefined, reference?: WorkflowReference): WorkflowLink | undefined {
  if (!reference) return undefined
  return groupProcessWorkflows(process, blueprint).current.find(link => {
    const identity = studioWorkflowIdentity(link.url)
    return identity?.environmentId === reference.environmentId.toLowerCase() && identity.workflowId === reference.workflowId.toLowerCase()
  })
}

export type AttemptHistory = Pick<ProcessHistory, 'processId' | 'jobs' | 'page'>

export function processHistoryComplete(history?: AttemptHistory): boolean {
  return !!history?.processId && !!history.page && history.page.offset === 0 &&
    !history.page.hasMore && history.page.total === history.jobs.length &&
    history.jobs.every(job => job.processId === history.processId) &&
    new Set(history.jobs.map(job => job.id)).size === history.jobs.length
}

export function parseProcessHistory(value: unknown, processId: string): ProcessHistory {
  const history = z.strictObject({
    jobs: z.array(studioDraftJobSchema),
    artifacts: z.array(generationArtifactSchema),
    entries: z.array(studioDraftHistoryEntrySchema),
    processId: z.literal(processId).optional(),
    page: z.strictObject({ limit: z.number().int().min(1).max(100), offset: z.number().int().nonnegative(), total: z.number().int().nonnegative(), hasMore: z.boolean() }).optional(),
    executionClaim: z.literal('NOT_INFERRED').optional(),
  }).parse(value)
  if (history.jobs.some(job => job.processId !== processId)
    || history.artifacts.some(artifact => artifact.manifest.process.id !== processId || !history.jobs.some(job => job.id === artifact.jobId))
    || canonicalArtifactJson(history.entries) !== canonicalArtifactJson(buildStudioDraftHistory(history.jobs, history.artifacts))) {
    throw new Error('The API returned history for a different process or inconsistent retained records.')
  }
  return history
}

export async function loadProcessHistory(processId: string, pages = 1, signal?: AbortSignal): Promise<ProcessHistory> {
  const readPage = async (limit: number, offset: number) => parseProcessHistory(await requestJson<unknown>(`/api/processes/${encodeURIComponent(processId)}/history?limit=${limit}&offset=${offset}`, { signal, cache: 'no-store' }), processId)
  let history = await readPage(50, 0)
  if (history.page && (history.page.offset !== 0 || history.page.hasMore && !history.jobs.length || history.jobs.length > history.page.limit || history.jobs.length > history.page.total
    || !history.page.hasMore && history.jobs.length !== history.page.total || history.page.hasMore && history.jobs.length >= history.page.total)) {
    throw new Error('History changed or paging is incomplete. Refresh retained history before drawing conclusions.')
  }
  for (let pageIndex = 1; pageIndex < pages && history.page?.hasMore; pageIndex += 1) {
    const next = await readPage(100, history.jobs.length)
    const jobs = [...history.jobs, ...next.jobs]
    if (!next.page || next.processId !== processId || next.page.offset !== history.jobs.length || next.page.total !== history.page.total || !next.jobs.length
      || new Set(jobs.map(job => job.id)).size !== jobs.length || next.jobs.length > next.page.limit || jobs.length > next.page.total
      || !next.page.hasMore && jobs.length !== next.page.total || next.page.hasMore && jobs.length >= next.page.total) {
      throw new Error('History changed or paging is incomplete. Refresh retained history before drawing conclusions.')
    }
    const artifacts = [...history.artifacts, ...next.artifacts]
    history = { ...history, jobs, artifacts, entries: buildStudioDraftHistory(jobs, artifacts), page: { ...next.page, offset: 0 } }
  }
  return history
}

export function studioOperationFromJob(current: ProcessCatalogCreationState, job: StudioDraftJob): ProcessCatalogCreationState {
  if (job.processId !== current.processId || current.jobId && job.id !== current.jobId
    || current.processVersion !== undefined && job.processVersion !== current.processVersion
    || current.blueprintId !== undefined && job.blueprintId !== current.blueprintId
    || current.blueprintVersion !== undefined && job.blueprintVersion !== current.blueprintVersion) {
    throw new Error('The retained job does not match the original operation and pinned revisions.')
  }
  const running = job.status === 'queued' || job.status === 'running'
  const failedWithoutUrl = job.status === 'failed' && !job.workflowUrl
  const uncertain = failedWithoutUrl && !job.reconciliation
  const reconciled = failedWithoutUrl && !!job.reconciliation
  return {
    ...current, jobId: job.id, processVersion: job.processVersion, blueprintId: job.blueprintId, blueprintVersion: job.blueprintVersion,
    pending: running || uncertain, monitoring: !!current.monitoring && running, rechecking: false,
    workflowUrl: job.workflowUrl,
    message: reconciled ? 'You recorded that no draft was found for this attempt. Creating another draft needs a fresh preflight and your confirmation.' : job.stage,
    error: uncertain ? `${job.error ?? 'Authoring failed.'} No retained URL does not prove that no draft was created. Operation status remains unknown.` : reconciled ? undefined : job.error,
  }
}

export function reconcileStudioOperation(current: ProcessCatalogCreationState, history: ProcessHistory, worker?: { available: boolean; busy: boolean }): ProcessCatalogCreationState {
  const startedAt = Date.parse(current.startedAt ?? '')
  const candidates = history.jobs.filter(job => job.processId === current.processId
    && (current.jobId ? job.id === current.jobId : Date.parse(job.createdAt) >= startedAt))
  const complete = history.processId === current.processId && history.page?.offset === 0
    && !history.page.hasMore && history.page.total === history.jobs.length
  if ((current.jobId || complete) && candidates.length === 1) return studioOperationFromJob(current, candidates[0])
  if (!current.jobId && Number.isFinite(startedAt) && complete && !candidates.length && worker?.available && !worker.busy
    && history.jobs.every(job => Date.parse(job.createdAt) < startedAt && job.status !== 'queued' && job.status !== 'running')) {
    return { ...current, pending: false, monitoring: false, rechecking: false, error: undefined, message: 'No operation was recorded since this attempt began. The worker is available and idle. Any new creation requires a fresh preflight and your confirmation.' }
  }
  return { ...current, pending: true, monitoring: false, rechecking: false, message: 'Operation status remains unknown. No new creation is allowed until retained history and worker status can be reconciled.' }
}

export async function recheckStudioOperation(current: ProcessCatalogCreationState, signal?: AbortSignal): Promise<ProcessCatalogCreationState> {
  const workerSchema = z.strictObject({ available: z.boolean(), busy: z.boolean() })
  const options = { signal, cache: 'no-store' as const }
  const before = workerSchema.parse(await requestJson<unknown>('/api/studio-drafts', options))
  const history = parseProcessHistory(await requestJson<unknown>(`/api/processes/${encodeURIComponent(current.processId)}/history?limit=100&offset=0`, options), current.processId)
  const after = workerSchema.parse(await requestJson<unknown>('/api/studio-drafts', options))
  return reconcileStudioOperation(current, history, { available: before.available && after.available, busy: before.busy || after.busy })
}

export function preflightAllowsCreation(preflight: GenerationPreflight): boolean {
  const verified = preflight.accessValidation === 'verified' && preflight.readiness.authentication === 'verified' && preflight.readiness.authorization === 'verified'
  const checkedAtAuthoring = preflight.accessValidation === 'at-authoring'
    && [preflight.readiness.authentication, preflight.readiness.authorization].every(state => state === 'unknown' || state === 'verified')
  return preflight.operation === 'create-review-draft' && preflight.artifactType === 'tool-free-review-draft'
    && preflight.canProceed && !preflight.blockers.length && preflight.capabilities.review.canGenerate && !!preflight.targetScope
    && preflight.readiness.configuration === 'configured' && preflight.readiness.workerReady
    && preflight.requiresAccessCheck && ['pinned-review-scope', 'unknown-cost', 'check-access-before-creation'].every(code => preflight.requiredConsent.some(consent => consent.code === code))
    && (verified || checkedAtAuthoring)
}
