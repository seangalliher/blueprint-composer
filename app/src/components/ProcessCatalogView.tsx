/* oxlint-disable react/only-export-components -- this module also exports helpers that tests and sibling views use, so Fast Refresh reloads it instead of hot-updating */
import { useDeferredValue, useEffect, useEffectEvent, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowUpRight, Check, CircleAlert, ClipboardCheck, ExternalLink, GitBranch, Link2, List, ListTree, LoaderCircle, Network, Pause, Pencil, Play, Plus, RefreshCw, RotateCcw, Save, Search, Target, Unlink, Workflow, X } from 'lucide-react'
import { z } from 'zod'
import type { Blueprint } from '../domain/contracts'
import { buildStudioDraftHistory, canonicalArtifactJson, generationArtifactSchema, generationPreflightSchema, studioDraftHistoryEntrySchema, type ArtifactObservation, type GenerationArtifact, type GenerationPreflight, type GenerationPreflightRequest, type StudioDraftHistoryEntry } from '../domain/capabilities'
import { managedProcessSchema, studioWorkflowIdentity, type ManagedProcess, type WorkflowLink } from '../domain/process-catalog'
import { studioDraftJobSchema, type StudioDraftJob } from '../domain/studio-draft'
import { Badge, EmptyState, IconButton, Modal } from '../ui/Controls'
import { resolveRevision, sameRevision, type RevisionReference, type WorkflowReference } from '../ui/navigation'
import { dateTime, errorMessage, requestJson } from '../ui/workbench'
import { addProcessWorkflow, saveManagedProcess, type WorkflowInput } from '../ui/process-links'
import { WorkflowPicker, type VerifyWorkflow } from './WorkflowPicker'
import { LazyBoundary } from './LazyBoundary'
import { ReconcileCreationDialog, type ReconcileTarget } from './ReconcileCreationDialog'
import { WorkflowMcpObservationSection } from './WorkflowMcpObservationSection'
import { retryableLazy } from '../ui/retryable-lazy'
import './ProcessCatalogView.css'

const ProcessCatalogMap = retryableLazy(() => import('./ProcessCatalogMap').then(module => ({ default: module.ProcessCatalogMap })))
const StudioMcpPanel = retryableLazy(() => import('./StudioMcpPanel').then(module => ({ default: module.StudioMcpPanel })))

export { addProcessWorkflow, saveManagedProcess } from '../ui/process-links'
type ProcessFeedback = { id: string; message: string }
export type ProcessHistory = {
  jobs: StudioDraftJob[]; artifacts: GenerationArtifact[]; entries: StudioDraftHistoryEntry[]
  processId?: string
  page?: { limit: number; offset: number; total: number; hasMore: boolean }
  executionClaim?: 'NOT_INFERRED'
}

export const studioOperationSchema = z.strictObject({
  processId: z.string().min(1), pending: z.boolean(), monitoring: z.boolean().optional(), rechecking: z.boolean().optional(),
  startedAt: z.iso.datetime({ offset: true }).optional(), processVersion: z.number().int().positive().optional(),
  blueprintId: z.string().min(1).optional(), blueprintVersion: z.number().int().positive().optional(),
  message: z.string().optional(), error: z.string().optional(), workflowUrl: z.string().optional(), jobId: z.string().min(1).optional(),
})
export type ProcessCatalogCreationState = z.infer<typeof studioOperationSchema>
export type ProcessCatalogPresentation = 'catalog' | 'overview' | 'workflows' | 'workflow'
export type ProcessCatalogWorkspace = {
  loaded: boolean; loading: boolean; error: string | null; observedAt?: string
  drafts: { process: ManagedProcess; blueprint?: RevisionReference; isNew: boolean }[]
}
export type ProcessCatalogViewProps = {
  blueprints: Blueprint[]
  creationBlueprints?: Blueprint[]
  studioMode?: 'native-browser' | 'native-mcp' | 'not-configured'
  presentation?: ProcessCatalogPresentation
  workflow?: WorkflowReference
  newProcessRequest?: { id: string; blueprint: Blueprint }
  selection?: RevisionReference | null
  contextProcess?: ManagedProcess
  contextBlueprint?: Blueprint
  onSelectProcess?: (process: ManagedProcess | undefined, presentation?: ProcessCatalogPresentation) => void
  onCatalogChange?: (processes: ManagedProcess[]) => void
  onWorkspaceChange?: (workspace: ProcessCatalogWorkspace) => void
  refreshRequest?: number
  onOpenBlueprint: (blueprint: Blueprint, process?: ManagedProcess) => void
  onOpenOutcomeScorecard?: (blueprint: Blueprint, process: ManagedProcess) => void
  onBackToCatalog?: () => void
  onOpenWorkflows?: (blueprint: Blueprint, process: ManagedProcess) => void
  onOpenWorkflow?: (blueprint: Blueprint, process: ManagedProcess, workflow: WorkflowLink) => void
  onOpenWorkflowRevision?: (version: number) => void
  onCreateStudioDraft?: (process: ManagedProcess, preflight: GenerationPreflight) => void | Promise<void>
  onVerifyStudioDraft?: (process: ManagedProcess, jobId: string) => void | Promise<void>
  onStopMonitoring?: (processId: string) => void
  onRecheckOperation?: () => void
  onHistoryChange?: (history: ProcessHistory) => void
  creationState?: ProcessCatalogCreationState
}

export function createProcessDraft(blueprint: Blueprint, id = `process-${crypto.randomUUID()}`): ManagedProcess {
  return {
    id, version: 1, name: blueprint.name, businessArea: blueprint.bpc?.bpcAreaTitle ?? blueprint.domain, ownerRole: '', blueprintId: blueprint.id,
    outcome: { description: '', metric: '', direction: 'reduce' },
    ...(blueprint.bpc ? { bpc: blueprint.bpc } : {}),
    workflows: [],
  }
}

export function isCreationBlueprintEligible(blueprint: Blueprint | undefined, creationBlueprints: Blueprint[]): boolean {
  const current = blueprint && creationBlueprints.find(item => item.id === blueprint.id)
  return !!blueprint && !!current && (blueprint.version < current.version
    || blueprint.version === current.version && canonicalArtifactJson(blueprint) === canonicalArtifactJson(current))
}

export function consumeNewProcessRequest(request: ProcessCatalogViewProps['newProcessRequest'], consumed: Set<string>, ready: boolean, creationBlueprints?: Blueprint[]): Blueprint | undefined {
  if (!ready || !request || consumed.has(request.id)) return undefined
  consumed.add(request.id)
  if (creationBlueprints && !isCreationBlueprintEligible(request.blueprint, creationBlueprints)) {
    throw new Error('Creation unavailable. This template request is no longer eligible. Choose a saved blueprint without unsaved changes and try again.')
  }
  return request.blueprint
}

export function resolveProcessBlueprint(process: ManagedProcess | undefined, blueprints: Blueprint[], contextBlueprint?: Blueprint, draftBlueprint?: Blueprint): Blueprint | undefined {
  if (!process) return undefined
  if (draftBlueprint?.id === process.blueprintId) return draftBlueprint
  if (contextBlueprint?.id === process.blueprintId) return contextBlueprint
  return blueprints.find(blueprint => blueprint.id === process.blueprintId)
}

export function processRevisionState(process?: ManagedProcess, savedProcess?: ManagedProcess, blueprint?: Blueprint, currentBlueprint?: Blueprint) {
  return {
    processHistorical: !!process && !!savedProcess && !sameRevision(process, savedProcess),
    blueprintHistorical: !!blueprint && !!currentBlueprint && !sameRevision(blueprint, currentBlueprint),
    workflowLinksChanged: !!process && !!savedProcess && canonicalArtifactJson(process.workflows) !== canonicalArtifactJson(savedProcess.workflows),
  }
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

export function parseProcessCatalogResponse(value: unknown): ManagedProcess[] {
  const result = managedProcessSchema.array().safeParse(value)
  if (!result.success || new Set(result.data.map(process => process.id)).size !== result.data.length) {
    throw new Error('The API returned an invalid process catalog. The last loaded catalog is retained.')
  }
  return result.data
}

export function parseProcessHistory(value: unknown, processId: string): ProcessHistory {
  const history = z.strictObject({
    jobs: z.array(studioDraftJobSchema), artifacts: z.array(generationArtifactSchema), entries: z.array(studioDraftHistoryEntrySchema),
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

export function historyForBlueprint(history: ProcessHistory | undefined, process?: ManagedProcess, blueprint?: Blueprint): StudioDraftHistoryEntry[] {
  if (!process || !blueprint || process.blueprintId !== blueprint.id) return []
  return history?.entries.filter(entry => entry.job.processId === process.id && entry.job.blueprintId === blueprint.id && entry.job.blueprintVersion === blueprint.version) ?? []
}

/** What a person needs in order to look for a leftover draft: the name this attempt would have used and where. */
export function reconcileDetails(history: ProcessHistory | undefined, job: StudioDraftJob): ReconcileTarget {
  const artifact = history?.artifacts.find(candidate => candidate.jobId === job.id)
  return { job, draftName: artifact?.snapshot.plan.name, environmentId: artifact?.manifest.targetScope?.environmentId }
}

export function processHistoryComplete(history?: ProcessHistory): boolean {
  return !!history?.processId && !!history.page && history.page.offset === 0 && !history.page.hasMore && history.page.total === history.jobs.length
}

export function latestWorkflowHistory(history: ProcessHistory | undefined, process: ManagedProcess | undefined, blueprint: Blueprint | undefined, link: WorkflowLink | undefined): { job?: StudioDraftJob; observation?: ArtifactObservation } {
  const identity = link && studioWorkflowIdentity(link.url)
  if (!identity || resolveProcessWorkflow(process, blueprint, identity) !== link) return {}
  const matches = (url: string) => {
    const candidate = studioWorkflowIdentity(url)
    return candidate?.environmentId === identity.environmentId && candidate.workflowId === identity.workflowId
  }
  const entries = historyForBlueprint(history, process, blueprint).filter(entry => entry.artifactUrl && matches(entry.artifactUrl))
  const observations = entries.flatMap(entry => entry.observations.filter(observation => observation.processId === process?.id && observation.manifestId === entry.manifestId && matches(observation.artifactUrl)))
  return {
    job: [...entries].sort((left, right) => Date.parse(right.job.updatedAt) - Date.parse(left.job.updatedAt))[0]?.job,
    observation: observations.sort((left, right) => Date.parse(right.checkedAt) - Date.parse(left.checkedAt))[0],
  }
}

export async function loadProcessHistory(processId: string, pages = 1, signal?: AbortSignal): Promise<ProcessHistory> {
  const readPage = async (limit: number, offset: number) => parseProcessHistory(await requestJson<unknown>(`/api/processes/${encodeURIComponent(processId)}/history?limit=${limit}&offset=${offset}`, { signal, cache: 'no-store' }), processId)
  let history = await readPage(50, 0)
  if (history.page && (history.page.offset !== 0 || history.jobs.length > history.page.limit || history.jobs.length > history.page.total
    || !history.page.hasMore && history.jobs.length !== history.page.total || history.page.hasMore && history.jobs.length >= history.page.total)) {
    throw new Error('History changed or paging is incomplete. Refresh retained history before drawing conclusions.')
  }
  for (let pageIndex = 1; pageIndex < pages && history.page?.hasMore; pageIndex += 1) {
    const next = await readPage(100, history.jobs.length)
    const jobs = [...history.jobs, ...next.jobs]
    if (!next.page || next.page.offset !== history.jobs.length || next.page.total !== history.page.total || !next.jobs.length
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

const directionLabels = { reduce: 'Reduce', increase: 'Increase', maintain: 'Maintain' }
const lifecycleLabels = { draft: 'Draft', published: 'Published', unknown: 'Status unknown' }

export async function loadGenerationPreflight(process: ManagedProcess, blueprint: Blueprint, signal?: AbortSignal): Promise<GenerationPreflight> {
  const request: Pick<GenerationPreflightRequest, 'operation' | 'processVersion' | 'blueprintVersion'> = {
    operation: 'create-review-draft', processVersion: process.version, blueprintVersion: blueprint.version,
  }
  const query = new URLSearchParams({ processVersion: String(request.processVersion), blueprintVersion: String(request.blueprintVersion) })
  const preflight = generationPreflightSchema.parse(await requestJson<unknown>(`/api/processes/${encodeURIComponent(process.id)}/preflight?${query}`, { signal }))
  if (preflight.operation !== request.operation || preflight.artifactType !== 'tool-free-review-draft' || preflight.processId !== process.id
    || preflight.processVersion !== process.version || preflight.blueprintId !== blueprint.id || preflight.blueprintVersion !== blueprint.version) {
    throw new Error('The process or blueprint revision changed. Reopen the current context before generation.')
  }
  return preflight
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

function preflightReview(preflight: GenerationPreflight): string {
  return JSON.stringify({
    roles: preflight.includedRoles, omitted: preflight.omittedControls, capability: preflight.capabilities.capability,
    target: preflight.targetScope, review: preflight.reviewState, cost: preflight.costUncertainty,
    accessValidation: preflight.accessValidation, requiresAccessCheck: preflight.requiresAccessCheck, consent: preflight.requiredConsent, token: preflight.preflightToken,
    authentication: preflight.readiness.authentication, authorization: preflight.readiness.authorization,
  })
}

export function ProcessCatalogView({ blueprints, creationBlueprints = blueprints, studioMode, presentation, workflow, newProcessRequest, selection, contextProcess, contextBlueprint, onSelectProcess, onCatalogChange, onWorkspaceChange, refreshRequest = 0, onOpenBlueprint, onOpenOutcomeScorecard, onBackToCatalog, onOpenWorkflows, onOpenWorkflow, onOpenWorkflowRevision, onCreateStudioDraft, onVerifyStudioDraft, onStopMonitoring, onRecheckOperation, onHistoryChange, creationState }: ProcessCatalogViewProps) {
  const [catalog, setCatalog] = useState<ManagedProcess[]>([])
  const catalogRef = useRef<ManagedProcess[]>([])
  const [drafts, setDrafts] = useState<Record<string, ManagedProcess>>({})
  const [newProcessIds, setNewProcessIds] = useState(() => new Set<string>())
  const [editingProcessIds, setEditingProcessIds] = useState(() => new Set<string>())
  const [blueprintPins, setBlueprintPins] = useState<Record<string, Blueprint>>({})
  const consumedNewProcessRequests = useRef(new Set<string>())
  const [localSelection, setLocalSelection] = useState<RevisionReference>()
  const selectedReference = selection === undefined ? localSelection : selection ?? undefined
  const selectedId = selectedReference?.id ?? ''
  const [detailOpen, setDetailOpen] = useState(!!selectedReference)
  const [localPresentation, setLocalPresentation] = useState<ProcessCatalogPresentation>('overview')
  const [localWorkflow, setLocalWorkflow] = useState<WorkflowReference>()
  const activePresentation = presentation ?? (detailOpen ? localPresentation : 'catalog')
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [linkFilter, setLinkFilter] = useState('all')
  const [catalogLayout, setCatalogLayout] = useState<'list' | 'map'>(() => {
    try { return window.localStorage.getItem('pbc.process-catalog-layout') === 'map' ? 'map' : 'list' } catch { return 'list' }
  })
  const [mapArea, setMapArea] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [observedAt, setObservedAt] = useState<string>()
  const [reloadKey, setReloadKey] = useState(0)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [savedResult, setSavedResult] = useState<{ saved: ManagedProcess; base: ManagedProcess; source: Blueprint } | null>(null)
  const [mcpUpdatedProcess, setMcpUpdatedProcess] = useState<{ updated: ManagedProcess; base: ManagedProcess; source?: Blueprint } | null>(null)
  const [mcpBusy, setMcpBusy] = useState(false)
  const [saveError, setSaveError] = useState<ProcessFeedback | null>(null)
  const [newProcessError, setNewProcessError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [discardId, setDiscardId] = useState<string | null>(null)
  const [workflowTargetId, setWorkflowTargetId] = useState<string | null>(null)
  const [creatingId, setCreatingId] = useState<string | null>(null)
  const [creationError, setCreationError] = useState<ProcessFeedback | null>(null)
  const [preflightTarget, setPreflightTarget] = useState<{ process: ManagedProcess; blueprint: Blueprint } | null>(null)
  const [preflight, setPreflight] = useState<GenerationPreflight | null>(null)
  const [preflightError, setPreflightError] = useState<string | null>(null)
  const [checkingPreflight, setCheckingPreflight] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [history, setHistory] = useState<{ processId: string; data?: ProcessHistory; loading: boolean; current: boolean; error?: string }>({ processId: '', loading: false, current: false })
  const [historyRefresh, setHistoryRefresh] = useState(0)
  const [historyPages, setHistoryPages] = useState(1)
  const [historyMonitoring, setHistoryMonitoring] = useState(true)
  const [reconcileTarget, setReconcileTarget] = useState<ReconcileTarget | null>(null)
  const preflightController = useRef<AbortController | null>(null)
  const saveController = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  const records = [...catalog.map(process => drafts[process.id] ?? process), ...Object.values(drafts).filter(process => !catalog.some(saved => saved.id === process.id))]
  const selected = resolveRevision(Object.values(drafts), selectedReference)
    ?? resolveRevision(contextProcess ? [contextProcess, ...catalog] : catalog, selectedReference)
  const savedSelection = catalog.find(process => process.id === selectedId)
  const isNew = !!selected && newProcessIds.has(selected.id)
  const blueprint = resolveProcessBlueprint(selected, blueprints, contextBlueprint?.id === selected?.blueprintId ? contextBlueprint : blueprintPins[selectedId], isNew ? blueprintPins[selectedId] : undefined)
  const currentBlueprint = blueprints.find(item => item.id === selected?.blueprintId)
  const dirty = !!selected && selected === drafts[selected.id]
  const { processHistorical, blueprintHistorical, workflowLinksChanged } = processRevisionState(selected, savedSelection, blueprint, currentBlueprint)
  const editing = !!selected && (isNew || editingProcessIds.has(selected.id))
  const externalCreation = creationState?.processId === selectedId ? creationState : undefined
  const busy = savingId === selectedId || creatingId === selectedId || !!externalCreation?.pending || mcpBusy
  const canMutateMetadata = !processHistorical && loaded && !loading && !loadError && !busy && !!blueprint && (isNew || !!savedSelection)
  const canMutateWorkflows = canMutateMetadata && !isNew && !!currentBlueprint && !blueprintHistorical
  const workflowSaveBlocked = workflowLinksChanged && (!currentBlueprint || blueprintHistorical)
  const saveDisabledReason = workflowSaveBlocked ? 'Pending workflow-link changes require the current blueprint revision before saving. Your metadata and workflow edits are retained.'
    : isNew && !isCreationBlueprintEligible(blueprint, creationBlueprints) ? 'Creation unavailable. Select a saved blueprint without unsaved changes. Your process edits are retained.' : undefined
  const canSaveProcess = canMutateMetadata && !saveDisabledReason
  const newProcessDisabledReason = !loaded || loading ? 'Loading the process catalog.'
    : loadError ? 'The current process catalog is unavailable. Retry loading it before creating a process.'
      : !creationBlueprints.length ? 'Creation unavailable. A saved blueprint without unsaved changes is required to create a process.' : undefined
  const pendingChanges = Object.keys(drafts).length > 0
  const workflowTarget = activePresentation === 'workflows' && canMutateWorkflows && selected?.id === workflowTargetId ? selected : undefined
  const workflowGroups = groupProcessWorkflows(selected, blueprint)
  const selectedWorkflow = resolveProcessWorkflow(selected, blueprint, workflow ?? (presentation === undefined ? localWorkflow : undefined))
  const query = deferredSearch.trim().toLowerCase()
  const filtered = records.filter(process => `${process.name} ${process.businessArea} ${process.ownerRole}`.toLowerCase().includes(query)
    && (linkFilter === 'all' || (linkFilter === 'linked' ? process.workflows.length > 0 : process.workflows.length === 0)))
  const receiveCatalog = useEffectEvent((next: ManagedProcess[]) => onCatalogChange?.(next))
  const publishWorkspace = useEffectEvent(() => onWorkspaceChange?.({
    loaded, loading, error: loadError, observedAt,
    drafts: Object.values(drafts).map(process => {
      const source = resolveProcessBlueprint(process, blueprints, blueprintPins[process.id])
      return { process, blueprint: source ? { id: source.id, version: source.version } : undefined, isNew: newProcessIds.has(process.id) }
    }),
  }))
  useEffect(() => { publishWorkspace() }, [drafts, blueprintPins, newProcessIds, blueprints, loaded, loading, loadError, observedAt])
  const receiveHistory = useEffectEvent((next: ProcessHistory) => {
    onHistoryChange?.(next)
    if (history.data?.jobs.some(job => ['queued', 'running'].includes(job.status)) && next.jobs.every(job => !['queued', 'running'].includes(job.status))) setReloadKey(current => current + 1)
  })
  const selectedHistory = history.processId === selectedId ? history : undefined
  const historyPanel = useRef<HTMLElement>(null)
  const focusedHistory = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (activePresentation !== 'workflows' || window.location.hash !== '#generation-history' ||
        !selectedId || !historyPanel.current || !selectedHistory || selectedHistory.loading) return
    const panel = historyPanel.current
    if (focusedHistory.current === panel || !panel.getClientRects().length) return
    focusedHistory.current = panel
    if (document.activeElement === document.body || document.activeElement === panel) {
      panel.focus({ preventScroll: true })
      panel.scrollIntoView({ block: 'start' })
    }
  }, [activePresentation, selectedId, selectedHistory])
  const historyPending = selectedHistory?.data?.jobs.some(job => job.status === 'queued' || job.status === 'running') ?? false
  const scopedHistory = historyForBlueprint(selectedHistory?.data, selected, blueprint)
  const workflowHistory = latestWorkflowHistory(selectedHistory?.data, selected, blueprint, selectedWorkflow)
  const creationDisabledReason = !selected || !blueprint || !currentBlueprint ? 'The selected process or current blueprint is unavailable.'
    : processHistorical || !sameRevision(blueprint, currentBlueprint) ? 'Creation requires the current process and blueprint versions.'
      : isNew || dirty ? 'Save process changes before reviewing generation.'
        : !onCreateStudioDraft ? 'Copilot Studio draft creation is unavailable.'
          : !loaded || loading || loadError || !savedSelection ? 'The current process catalog is unavailable or refreshing.'
            : savingId || creatingId || creationState?.pending ? 'Resolve the pending save or Copilot Studio operation before creating another draft.'
              : !selectedHistory?.current ? 'Current generation history is unavailable. Refresh history before creating a draft.'
                : historyPending ? 'A retained job for this process may still be running, including on another blueprint version.'
                  : undefined

  function selectProcess(process?: ManagedProcess, nextPresentation: ProcessCatalogPresentation = 'overview') {
    setLocalSelection(process ? { id: process.id, version: process.version } : undefined)
    setDetailOpen(!!process && nextPresentation !== 'catalog')
    setLocalPresentation(nextPresentation)
    onSelectProcess?.(process ? catalog.find(saved => sameRevision(saved, process)) ?? process : undefined, nextPresentation)
    if (process && nextPresentation === 'workflows' && blueprint?.id === process.blueprintId) onOpenWorkflows?.(blueprint, processContext(process))
  }

  function backToCatalog() {
    setLocalSelection(undefined)
    setDetailOpen(false)
    setLocalPresentation('catalog')
    if (onBackToCatalog) onBackToCatalog()
    else onSelectProcess?.(undefined)
  }

  function changeCatalogLayout(layout: 'list' | 'map') {
    setCatalogLayout(layout)
    try { window.localStorage.setItem('pbc.process-catalog-layout', layout) } catch { return }
  }

  function openMapProcess(reference: RevisionReference) {
    const process = resolveRevision(filtered, reference)
    if (!process) return
    selectProcess(process)
    window.requestAnimationFrame(() => document.getElementById('process-workspace-title')?.focus())
  }

  function processContext(process: ManagedProcess): ManagedProcess {
    return contextProcess && sameRevision(contextProcess, process) && contextProcess.blueprintId === process.blueprintId ? contextProcess
      : catalog.find(saved => sameRevision(saved, process) && saved.blueprintId === process.blueprintId) ?? process
  }

  function openWorkflows(process: ManagedProcess, source: Blueprint) {
    if (newProcessIds.has(process.id) || process.blueprintId !== source.id) return
    if (onOpenWorkflows) onOpenWorkflows(source, processContext(process))
    else if (selectedId !== process.id) selectProcess(process, 'workflows')
    setDetailOpen(true)
    setLocalPresentation('workflows')
  }

  function openWorkflow(link: WorkflowLink) {
    if (!selected || !blueprint) return
    const identity = studioWorkflowIdentity(link.url)
    if (!identity || resolveProcessWorkflow(selected, blueprint, identity) !== link) return
    setLocalWorkflow(identity)
    setLocalPresentation('workflow')
    onOpenWorkflow?.(blueprint, processContext(selected), link)
  }

  useEffect(() => {
    setDetailOpen(!!selectedReference)
    // oxlint-disable-next-line react/exhaustive-deps -- the pane follows the selected revision, not the identity of its reference object
  }, [selectedReference?.id, selectedReference?.version])

  useEffect(() => {
    preflightController.current?.abort()
    setPreflightTarget(null)
    setWorkflowTargetId(null)
  }, [selectedReference?.id, selectedReference?.version, blueprint?.id, blueprint?.version, activePresentation])

  useEffect(() => { setHistoryMonitoring(true); setHistoryPages(1) }, [selectedId])

  useEffect(() => {
    if (!selectedId || isNew) return
    const controller = new AbortController()
    setHistory(current => ({ processId: selectedId, data: current.processId === selectedId ? current.data : undefined, loading: true, current: false }))
    void loadProcessHistory(selectedId, historyPages, controller.signal).then(next => {
      if (controller.signal.aborted) return
      receiveHistory(next)
      setHistory({ processId: selectedId, data: next, loading: false, current: true })
    }).catch(error => {
      if (!controller.signal.aborted) setHistory(current => ({ ...current, processId: selectedId, loading: false, current: false, error: `History is unknown. ${errorMessage(error)}` }))
    })
    return () => controller.abort()
  }, [selectedId, isNew, historyPages, historyRefresh, creationState?.jobId, creationState?.pending])

  useEffect(() => {
    if (!historyMonitoring || !historyPending || !selectedHistory?.current) return
    const timer = setTimeout(() => setHistoryRefresh(current => current + 1), 1600)
    return () => clearTimeout(timer)
  }, [historyMonitoring, historyPending, selectedHistory])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    void requestJson<unknown>('/api/process-catalog', { signal: controller.signal }).then(value => {
      const next = parseProcessCatalogResponse(value)
      if (controller.signal.aborted) return
      const existingById = new Map(catalogRef.current.map(item => [item.id, item]))
      const reconciled = next.map(item => {
        const existing = existingById.get(item.id)
        return existing && existing.version > item.version ? existing : item
      })
      catalogRef.current = reconciled
      setCatalog(reconciled)
      receiveCatalog(reconciled)
      setLoaded(true)
      setLoadError(null)
      setObservedAt(new Date().toISOString())
    }).catch(error => {
      if (!controller.signal.aborted) setLoadError(errorMessage(error))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [reloadKey, refreshRequest])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false; saveController.current?.abort(); preflightController.current?.abort() }
  }, [])

  useEffect(() => {
    if (!pendingChanges) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [pendingChanges])

  function changeDraft(next: ManagedProcess) {
    setDrafts(current => {
      const updated = { ...current, [next.id]: next }
      if (JSON.stringify(catalog.find(process => process.id === next.id)) === JSON.stringify(next)) delete updated[next.id]
      return updated
    })
    setNotice(null)
  }

  function addProcess(template = creationBlueprints[0]) {
    if (!template || !loaded || loading || loadError) return
    if (!isCreationBlueprintEligible(template, creationBlueprints)) {
      setNewProcessError('Creation unavailable. Choose a saved blueprint without unsaved changes and try again.')
      return
    }
    setNewProcessError(null)
    const draft = createProcessDraft(template)
    setNewProcessIds(current => new Set(current).add(draft.id))
    setEditingProcessIds(current => new Set(current).add(draft.id))
    setBlueprintPins(current => ({ ...current, [draft.id]: template }))
    changeDraft(draft)
    selectProcess(draft)
  }

  const receiveNewProcessRequest = useEffectEvent((source: Blueprint) => addProcess(source))
  useEffect(() => {
    try {
      const requestedBlueprint = consumeNewProcessRequest(newProcessRequest, consumedNewProcessRequests.current, loaded && !loading && !loadError && !!blueprints.length, creationBlueprints)
      if (requestedBlueprint) receiveNewProcessRequest(requestedBlueprint)
    } catch (error) {
      setNewProcessError(errorMessage(error))
    }
  }, [newProcessRequest, loaded, loading, loadError, blueprints.length, creationBlueprints])

  function cancelEditing() {
    if (!selected || busy) return
    if (dirty) setDiscardId(selected.id)
    else setEditingProcessIds(current => { const next = new Set(current); next.delete(selected.id); return next })
  }

  function discardChanges(id: string) {
    setDrafts(current => { const next = { ...current }; delete next[id]; return next })
    setNewProcessIds(current => { const next = new Set(current); next.delete(id); return next })
    setEditingProcessIds(current => { const next = new Set(current); next.delete(id); return next })
    const saved = catalog.find(process => process.id === id)
    if (saved) selectProcess(saved, activePresentation)
    else backToCatalog()
    if (saveError?.id === id) setSaveError(null)
    setDiscardId(null)
    setNotice('Unsaved process changes discarded.')
  }

  function mergeProcessIntoCatalog(incoming: ManagedProcess): { effective: ManagedProcess; nextCatalog: ManagedProcess[] } {
    const current = catalogRef.current
    const existing = current.find(process => process.id === incoming.id)
    const effective = existing && existing.version > incoming.version ? existing : incoming
    const nextCatalog = existing
      ? current.map(process => (process.id === incoming.id ? effective : process))
      : [...current, effective]
    catalogRef.current = nextCatalog
    setCatalog(nextCatalog)
    return { effective, nextCatalog }
  }

  const completeProcessSave = useEffectEvent((saved: ManagedProcess, base: ManagedProcess, source?: Blueprint) => {
    const { effective, nextCatalog } = mergeProcessIntoCatalog(saved)
    setDrafts(current => { const next = { ...current }; delete next[saved.id]; return next })
    setNewProcessIds(current => { const next = new Set(current); next.delete(saved.id); return next })
    setEditingProcessIds(current => { const next = new Set(current); next.delete(saved.id); return next })
    if (source) setBlueprintPins(current => ({ ...current, [saved.id]: source }))
    if (sameRevision(selected, base)) selectProcess(effective, activePresentation)
    onCatalogChange?.(nextCatalog)
    setNotice(`${effective.name} saved at process version ${effective.version}.`)
  })

  const completeMcpProcessUpdate = useEffectEvent((updated: ManagedProcess, base: ManagedProcess, source?: Blueprint) => {
    const { effective, nextCatalog } = mergeProcessIntoCatalog(updated)
    if (source) setBlueprintPins(current => ({ ...current, [updated.id]: source }))
    if (sameRevision(selected, base)) selectProcess(effective, activePresentation)
    onCatalogChange?.(nextCatalog)
    setHistoryRefresh(current => current + 1)
  })

  useEffect(() => {
    if (!mcpUpdatedProcess) return
    completeMcpProcessUpdate(mcpUpdatedProcess.updated, mcpUpdatedProcess.base, mcpUpdatedProcess.source)
    setMcpUpdatedProcess(null)
  }, [mcpUpdatedProcess])

  useEffect(() => {
    if (!savedResult) return
    completeProcessSave(savedResult.saved, savedResult.base, savedResult.source)
    setSavedResult(null)
    setSavingId(null)
  }, [savedResult])

  async function saveProcess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected || !blueprint || savingId || !canSaveProcess || !dirty) return
    const controller = new AbortController()
    saveController.current = controller
    setSavingId(selected.id)
    setSaveError(null)
    setNotice(null)
    try {
      const saved = await saveManagedProcess(selected, isNew, controller.signal)
      if (controller.signal.aborted) return
      setSavedResult({ saved, base: selected, source: blueprint })
    } catch (error) {
      if (!controller.signal.aborted) {
        setSaveError({ id: selected.id, message: `${errorMessage(error)} Your local edits are retained.` })
        setSavingId(null)
      }
    }
  }

  async function createStudioDraft(process: ManagedProcess, retainedJobId?: string, confirmedPreflight?: GenerationPreflight) {
    if ((retainedJobId ? !onVerifyStudioDraft : !onCreateStudioDraft) || creatingId || savingId || dirty || !canMutateWorkflows || !selectedHistory?.current) return
    setCreatingId(process.id)
    setCreationError(null)
    try {
      if (retainedJobId) await onVerifyStudioDraft!(process, retainedJobId)
      else {
        if (!confirmedPreflight || !preflightAllowsCreation(confirmedPreflight)) throw new Error('A current, confirmed generation preflight is required.')
        await onCreateStudioDraft!(process, confirmedPreflight)
      }
      if (mounted.current) setReloadKey(current => current + 1)
    } catch (error) {
      if (mounted.current) setCreationError({ id: process.id, message: errorMessage(error) })
    } finally {
      if (mounted.current) setCreatingId(null)
    }
  }

  async function openPreflight() {
    if (!selected || !blueprint || creationDisabledReason) return
    const target = { process: structuredClone(selected), blueprint: structuredClone(blueprint) }
    const controller = new AbortController()
    preflightController.current?.abort()
    preflightController.current = controller
    setPreflightTarget(target)
    setPreflight(null)
    setPreflightError(null)
    setAcknowledged(false)
    setCheckingPreflight(true)
    try {
      const result = await loadGenerationPreflight(target.process, target.blueprint, controller.signal)
      if (!controller.signal.aborted) setPreflight(result)
    } catch (error) {
      if (!controller.signal.aborted) setPreflightError(`Preflight unavailable. ${errorMessage(error)} Nothing was created.`)
    } finally {
      if (!controller.signal.aborted) setCheckingPreflight(false)
    }
  }

  function closePreflight() {
    preflightController.current?.abort()
    setPreflightTarget(null)
    setCheckingPreflight(false)
  }

  async function confirmPreflight() {
    if (!preflightTarget || !preflight || !acknowledged || checkingPreflight || !preflightAllowsCreation(preflight)) return
    const controller = new AbortController()
    preflightController.current = controller
    setCheckingPreflight(true)
    setPreflightError(null)
    let rechecked = false
    try {
      if (creationDisabledReason || !sameRevision(selected, preflightTarget.process) || !sameRevision(blueprint, preflightTarget.blueprint)) throw new Error('The selected context changed or creation is unavailable. Reopen preflight.')
      const fresh = await loadGenerationPreflight(preflightTarget.process, preflightTarget.blueprint, controller.signal)
      if (controller.signal.aborted) return
      rechecked = true
      setPreflight(fresh)
      if (!preflightAllowsCreation(fresh)) { setAcknowledged(false); return }
      if (preflightReview(fresh) !== preflightReview(preflight)) {
        setAcknowledged(false)
        throw new Error('Preflight details changed. Review the updated roles, controls, target, and cost uncertainty before confirming again.')
      }
      setPreflightTarget(null)
      await createStudioDraft(preflightTarget.process, undefined, fresh)
    } catch (error) {
      if (!controller.signal.aborted) {
        if (!rechecked) setPreflight(null)
        setAcknowledged(false)
        setPreflightError(errorMessage(error))
      }
    } finally {
      if (!controller.signal.aborted) setCheckingPreflight(false)
    }
  }

  const blueprintSummary = selected && <section className="pc-section" aria-label="Blueprint template">
    <h3><GitBranch size={15} />Blueprint template</h3>
    {isNew && editing ? <div className="field"><label htmlFor="process-blueprint">Blueprint</label><select id="process-blueprint" disabled={!canMutateMetadata} value={selected.blueprintId} onChange={event => {
      const template = creationBlueprints.find(item => item.id === event.target.value)
      if (template) {
        setBlueprintPins(current => ({ ...current, [selected.id]: template }))
        const prevDefaultArea = blueprint?.bpc?.bpcAreaTitle ?? blueprint?.domain
        const nextDefaultArea = template.bpc?.bpcAreaTitle ?? template.domain
        changeDraft({
          ...selected,
          blueprintId: template.id,
          name: selected.name === blueprint?.name ? template.name : selected.name,
          businessArea: selected.businessArea === prevDefaultArea ? nextDefaultArea : selected.businessArea,
          ...(template.bpc ? { bpc: template.bpc } : { bpc: undefined }),
        })
      }
    }}>{!creationBlueprints.some(template => template.id === selected.blueprintId) && <option value={selected.blueprintId} disabled>{blueprint?.name ?? 'Selected blueprint'} / unavailable for creation</option>}{creationBlueprints.map(template => <option key={template.id} value={template.id}>{template.name} / v{template.id === blueprint?.id ? blueprint.version : template.version}</option>)}</select></div>
      : <p className="pc-template-name">{blueprint?.name ?? 'Blueprint unavailable'}{blueprint && <Badge>v{blueprint.version}</Badge>}</p>}
    {blueprint && <>
      <p className="pc-source-note">Source blueprint v{blueprint.version} / Shared reusable blueprint</p>
      <div className="pc-actions"><button type="button" className="text-button" onClick={() => onOpenBlueprint(blueprint, isNew ? undefined : processContext(selected))}><ArrowUpRight size={15} />Open blueprint</button>
        <button type="button" className="text-button" disabled={isNew} title={isNew ? 'Save the new process before opening workflows.' : undefined} onClick={() => openWorkflows(selected, blueprint)}><Workflow size={15} />Open workflows <span className="count">{workflowGroups.current.length}</span></button></div>
      <p className="pc-source-note">{workflowGroups.current.length} registered for blueprint v{blueprint.version}{workflowGroups.otherVersions.length ? ` / ${workflowGroups.otherVersions.reduce((total, group) => total + group.count, 0)} on other blueprint versions` : ''}</p>
      {isNew && <p className="pc-source-note">Workflows are available after this process is saved.</p>}
    </>}
  </section>
  const historyFirst = typeof window !== 'undefined' && window.location.hash === '#generation-history'
  const retainedHistory = activePresentation === 'workflows' && selected && !isNew && <section id="generation-history" ref={historyPanel} tabIndex={-1} className="pc-history pc-section" aria-label="Retained generation history"><div className="pc-section-heading"><h3>Retained generation history</h3><IconButton label="Refresh generation history" disabled={!!selectedHistory?.loading} onClick={() => setHistoryRefresh(current => current + 1)}><RefreshCw size={16} className={selectedHistory?.loading ? 'spin' : ''} /></IconButton></div>
    {selectedHistory?.loading && <p role="status">Loading retained history</p>}
    {selectedHistory?.error && <div className="inline-alert" role="alert">{selectedHistory.error} {selectedHistory.data ? 'Records below are the last observation, not current status.' : 'No fallback jobs or artifacts are shown.'}</div>}
    {blueprint && selectedHistory?.current && !scopedHistory.length && <p>{processHistoryComplete(selectedHistory.data) ? `No retained generation jobs for this blueprint v${blueprint.version} in the complete process history.` : `No jobs for this blueprint v${blueprint.version} in loaded history. Older jobs may remain.`}</p>}
    {selectedHistory?.data && <p className="pc-source-note">{blueprint ? `${scopedHistory.length} jobs for this blueprint v${blueprint.version}` : 'Blueprint scope unavailable'} / {selectedHistory.data.jobs.length}{selectedHistory.data.page ? ` of ${selectedHistory.data.page.total}` : ''} process-wide jobs loaded.</p>}
    {historyPending && <div className="monitoring-control"><p>{historyMonitoring ? 'Monitoring retained jobs for this process, including other blueprint versions.' : 'Monitoring stopped. Last observed jobs may still be running.'} Stopping monitoring does not cancel server work.</p><button type="button" className="button button-secondary" onClick={() => { if (historyMonitoring) onStopMonitoring?.(selectedId); else setHistoryRefresh(current => current + 1); setHistoryMonitoring(current => !current) }}>{historyMonitoring ? <Pause size={14} /> : <Play size={14} />}{historyMonitoring ? 'Stop monitoring' : 'Resume monitoring'}</button></div>}
    <ol className="pc-history-list">{scopedHistory.map(entry => {
      const observations = entry.observations.filter(observation => observation.processId === selected.id && observation.manifestId === entry.manifestId && observation.artifactUrl === entry.artifactUrl).sort((left, right) => Date.parse(right.checkedAt) - Date.parse(left.checkedAt))
      return <li key={entry.job.id}><div className="pc-section-heading"><strong>{entry.job.id}</strong><Badge tone={entry.job.status === 'failed' ? 'warning' : 'neutral'}>{selectedHistory?.current ? entry.job.status : `Last observed: ${entry.job.status}`}</Badge></div><p>Process v{entry.job.processVersion} / blueprint v{entry.job.blueprintVersion}</p><p>{entry.job.stage}</p><p className="muted">Observed {dateTime(entry.job.updatedAt)}</p>{entry.job.error && <p>{entry.job.error}</p>}
        <div className="pc-history-facts"><Badge>Retained artifact observation: {observations[0]?.status ?? 'unknown'}</Badge><span>Test / publication / execution: unknown</span></div>
        {!!observations.length && <details><summary>Retained artifact observations ({observations.length})</summary><ul>{observations.map(observation => <li key={observation.id}><strong>{observation.status}</strong> / {dateTime(observation.checkedAt)}<p>{observation.reasons.join(' ')}</p></li>)}</ul></details>}
        {entry.artifactUrl && entry.actions.includes('inspect-retained') && <a className="text-button" href={entry.artifactUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} />Inspect retained Copilot Studio draft</a>}
        {entry.actions.includes('verify-retained') && <button type="button" className="button button-secondary" disabled={!onVerifyStudioDraft || !selectedHistory?.current || !canMutateWorkflows || dirty || !!creatingId || !!savingId || !!creationState?.pending} onClick={() => void createStudioDraft(selected, entry.job.id)}><RefreshCw size={14} />Verify retained draft</button>}
        {entry.job.status === 'failed' && !entry.artifactUrl && !entry.job.reconciliation && <p className="boundary-note">Creation result requires reconciliation. No retained URL does not prove that no native draft was created.</p>}
        {entry.actions.includes('reconcile-creation') && <button type="button" className="button button-secondary" disabled={!selectedHistory?.current || !!creatingId || !!savingId} title={selectedHistory?.current ? undefined : 'Refresh history before recording a result.'} onClick={() => setReconcileTarget(reconcileDetails(selectedHistory?.data, entry.job))}><ClipboardCheck size={14} />Review interrupted creation</button>}
        {entry.job.reconciliation && <p className="boundary-note">You recorded on {dateTime(entry.job.reconciliation.reconciledAt)} that no draft was found for this attempt. Your note: {entry.job.reconciliation.note}</p>}
      </li>
    })}</ol>
    {selectedHistory?.data?.page?.hasMore && <div className="pc-history-more"><p>More process-wide history remains. Older jobs for this blueprint version may not be loaded.</p><button type="button" className="button button-secondary" disabled={selectedHistory.loading} onClick={() => setHistoryPages(current => current + 1)}><Plus size={15} />Load more history</button></div>}
    {selectedHistory?.data && !selectedHistory.data.page?.hasMore && !processHistoryComplete(selectedHistory.data) && <p className="boundary-note">History completeness is unknown. Loaded records do not establish a complete history.</p>}
  </section>

  const saveBar = selected && <footer className="pc-save-bar"><span>{busy ? savingId === selected.id ? 'Saving process' : 'Copilot Studio creation pending' : dirty ? 'Unsaved changes' : 'Saved record'}</span><div className="pc-actions">
    {activePresentation === 'overview' ? <button type="button" className="button button-secondary" disabled={busy} onClick={cancelEditing}><X size={15} />Cancel editing</button>
      : <IconButton label="Discard process changes" disabled={!dirty || busy} onClick={() => setDiscardId(selected.id)}><RotateCcw size={17} /></IconButton>}
    <button type="submit" className="button button-primary" disabled={!dirty || !canSaveProcess || !!savingId} aria-describedby={saveDisabledReason ? 'process-save-unavailable' : undefined}>{savingId === selected.id ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />}Save process</button>
  </div></footer>

  return (
    <section className="process-catalog-view" data-presentation={activePresentation} aria-labelledby={activePresentation === 'catalog' ? 'process-catalog-title' : 'process-workspace-title'}>
      {activePresentation === 'catalog' && <header className="pc-heading">
        <div><h2 id="process-catalog-title">Business process catalog</h2><p>{loaded ? `${catalog.length} processes / ${catalog.reduce((total, process) => total + process.workflows.length, 0)} registered workflows` : 'Server catalog'}</p></div>
        <div className="pc-actions"><IconButton label="Refresh process catalog" disabled={loading || !!savingId || !!creatingId || !!creationState?.pending || mcpBusy} onClick={() => setReloadKey(current => current + 1)}><RefreshCw size={17} className={loading ? 'spin' : ''} /></IconButton><button type="button" className="button button-primary" onClick={() => addProcess()} disabled={!!newProcessDisabledReason} aria-describedby={newProcessDisabledReason ? 'process-new-unavailable' : undefined}><Plus size={16} />New process</button></div>
      </header>}
      {activePresentation === 'catalog' && newProcessDisabledReason && <p id="process-new-unavailable" className="pc-source-note">{newProcessDisabledReason}</p>}
      {newProcessError && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{newProcessError}</span><IconButton label="Dismiss process creation error" onClick={() => setNewProcessError(null)}><X size={14} /></IconButton></div>}
      {creationState?.pending && <section className="boundary-note studio-operation-status" aria-label="Copilot Studio operation status"><p>{creationState.message ?? 'The native operation may still be running.'}</p><p>Stopping monitoring does not cancel server work. No new creation is allowed while the outcome is unknown.</p><div className="tool-group"><button type="button" className="button button-secondary" disabled={!onRecheckOperation || creationState.rechecking} onClick={onRecheckOperation}><RefreshCw size={15} className={creationState.rechecking ? 'spin' : ''} />Recheck operation status</button>{creationState.monitoring && <button type="button" className="button button-secondary" onClick={() => onStopMonitoring?.(creationState.processId)}><Pause size={15} />Stop operation monitoring</button>}</div></section>}
      {loadError && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{loadError}</span><button type="button" className="text-button" disabled={loading || !!savingId || !!creatingId || mcpBusy} onClick={() => setReloadKey(current => current + 1)}><RefreshCw size={14} />Retry</button></div>}
      {notice && <div className="pc-notice" role="status"><Check size={15} /><span>{notice}</span><IconButton label="Dismiss catalog notice" onClick={() => setNotice(null)}><X size={14} /></IconButton></div>}
      {activePresentation === 'catalog' ? <>
        <div className="pc-filters"><label className="search-field"><Search size={16} /><input type="search" aria-label="Search processes" placeholder="Search process, owner or business area" value={search} onChange={event => setSearch(event.target.value)} />{search && <IconButton label="Clear process search" onClick={() => setSearch('')}><X size={14} /></IconButton>}</label><select aria-label="Filter processes by workflow links" value={linkFilter} onChange={event => setLinkFilter(event.target.value)}><option value="all">All workflow links</option><option value="linked">Linked workflows</option><option value="unlinked">No workflow links</option></select><div className="pc-view-switch" role="group" aria-label="Process catalog view"><button type="button" aria-label="Process list view" title="Process list view" aria-pressed={catalogLayout === 'list'} onClick={() => changeCatalogLayout('list')}><List size={16} />List</button><button type="button" aria-label="Process map view" title="Process map view" aria-pressed={catalogLayout === 'map'} onClick={() => changeCatalogLayout('map')}><Network size={16} />Map</button></div></div>
        <div className={`pc-list${catalogLayout === 'map' ? ' pc-map-active' : ''}`} aria-busy={loading}>
          {loading && <div className="pc-loading" role="status"><LoaderCircle size={17} className="spin" />{loaded ? 'Refreshing process catalog' : 'Loading process catalog'}</div>}
          {catalogLayout === 'map' && loaded && filtered.length > 0 && <LazyBoundary label="process catalog map"><ProcessCatalogMap records={filtered.map(process => ({ process, blueprint: newProcessIds.has(process.id) ? resolveProcessBlueprint(process, blueprints, undefined, blueprintPins[process.id]) : blueprints.find(item => item.id === process.blueprintId), unsaved: !!drafts[process.id], isNew: newProcessIds.has(process.id) }))} area={mapArea} onAreaChange={setMapArea} onOpenProcess={openMapProcess} /></LazyBoundary>}
          {catalogLayout === 'list' && filtered.length > 0 && <table className="pc-table">
            <caption>Business processes, owners, blueprint versions, registered workflows and intended outcomes</caption>
            <colgroup><col className="pc-process-column" /><col className="pc-owner-column" /><col className="pc-blueprint-column" /><col className="pc-workflow-column" /><col className="pc-outcome-column" /></colgroup>
            <thead><tr><th scope="col">Process / Business area</th><th scope="col">Owner</th><th scope="col">Blueprint</th><th scope="col">Workflows</th><th scope="col">Intended outcome</th></tr></thead>
            <tbody>{filtered.map(process => {
              const template = newProcessIds.has(process.id) ? resolveProcessBlueprint(process, blueprints, undefined, blueprintPins[process.id]) : blueprints.find(item => item.id === process.blueprintId)
              const groups = groupProcessWorkflows(process, template)
              const draftCount = groups.current.filter(link => link.lifecycle === 'draft').length
              return <tr key={process.id} className={selectedId === process.id ? 'pc-selected' : ''}>
                <td data-label="Process"><button type="button" className="pc-process-button" onClick={() => selectProcess(process)}><strong>{process.name || 'Untitled process'}</strong><small>{process.businessArea || 'Business area required'}</small>{drafts[process.id] && <span className="pc-unsaved">Unsaved changes</span>}</button></td>
                <td data-label="Owner"><span>{process.ownerRole || 'Owner required'}</span></td>
                <td data-label="Blueprint"><span title={template?.name}>{template?.name ?? 'Blueprint unavailable'}</span>{template && <small className="mono">v{template.version}</small>}</td>
                <td data-label="Workflows"><button type="button" className="text-button pc-workflow-count" disabled={!template || newProcessIds.has(process.id)} title={newProcessIds.has(process.id) ? 'Save the new process before opening workflows.' : undefined} aria-label={`${groups.current.length} linked, open workflows for ${process.name || 'Untitled process'}${template ? `, blueprint v${template.version}` : ''}`} onClick={() => template && openWorkflows(process, template)}><Workflow size={15} /><span>{groups.current.length} linked</span></button><small>{draftCount ? `${draftCount} draft` : 'Selected source version'}</small>{groups.otherVersions.length > 0 && <small>{groups.otherVersions.reduce((total, group) => total + group.count, 0)} on other versions</small>}</td>
                <td data-label="Intended outcome"><span>{process.outcome.description || 'Outcome required'}</span><small>Goal, not measured</small></td>
              </tr>
            })}</tbody>
          </table>}
          {!loading && loaded && !filtered.length && <EmptyState icon={search || linkFilter !== 'all' ? Search : ListTree} title={records.length ? 'No matching processes' : 'No processes yet'} action={records.length ? <button type="button" className="text-button" onClick={() => { setSearch(''); setLinkFilter('all') }}>Clear filters<ArrowUpRight size={14} /></button> : undefined}>{records.length ? 'No process matches these filters.' : 'No managed processes have been registered.'}</EmptyState>}
        </div>
      </> : <section id="process-detail" className="pc-detail" aria-label={activePresentation === 'overview' ? 'Process details' : activePresentation === 'workflows' ? 'Blueprint workflows' : 'Workflow details'}>
        <div className="pc-workspace-content">
          <button type="button" className="text-button pc-detail-back" onClick={() => activePresentation === 'workflow' && selected && blueprint ? openWorkflows(selected, blueprint) : activePresentation === 'workflows' && selected ? selectProcess(selected) : backToCatalog()}><ArrowLeft size={16} />{activePresentation === 'workflow' && selected && blueprint ? 'Back to workflows' : activePresentation === 'workflows' && selected ? 'Back to process' : 'Back to catalog'}</button>
          {selected ? <>
            <header className="pc-detail-heading"><div><div className="eyebrow">{isNew ? 'New business process' : activePresentation === 'overview' ? `Process record v${selected.version}` : `${activePresentation === 'workflows' ? 'Workflows' : 'Workflow'} / Blueprint ${blueprint ? `v${blueprint.version}` : 'unavailable'}`}</div><h2 id="process-workspace-title" tabIndex={-1}>{activePresentation === 'workflow' ? selectedWorkflow?.name ?? 'Workflow not found' : selected.name || 'Untitled process'}</h2></div><div className="pc-actions">{dirty && <Badge tone="accent">Unsaved</Badge>}{activePresentation === 'overview' && !editing && <button type="button" className="button button-primary" disabled={!canMutateMetadata} onClick={() => { if (canMutateMetadata) setEditingProcessIds(current => new Set(current).add(selected.id)) }}><Pencil size={15} />Edit process details</button>}</div></header>
            {processHistorical && <div className="boundary-note pc-revision-note"><p>Retained process revision / read only. Process v{selected.version}.</p>{savedSelection && !dirty && <button type="button" className="text-button" onClick={() => selectProcess(savedSelection, activePresentation)}>Open current revision</button>}</div>}
            {blueprintHistorical && blueprint && currentBlueprint && <div className="boundary-note pc-revision-note"><p>{activePresentation === 'overview' ? 'Viewing an older source blueprint.' : 'Retained revision / read only for workflow changes.'} Source blueprint v{blueprint.version} / current source v{currentBlueprint.version}. Workflow changes and creation require the current blueprint.</p><button type="button" className="text-button" onClick={() => onOpenBlueprint(currentBlueprint, processContext(selected))}><ArrowUpRight size={15} />Open current blueprint</button></div>}
            {saveDisabledReason && <p id="process-save-unavailable" className="boundary-note">{saveDisabledReason}</p>}
            {savedSelection && dirty && savedSelection.version !== selected.version && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>Server version {savedSelection.version} differs from your edit base v{selected.version}. Your edits are retained. Discard changes only after reviewing the latest saved record.</span></div>}
            {activePresentation === 'overview' && (editing ? <form onSubmit={event => void saveProcess(event)}>
              <fieldset className="pc-fields" disabled={!canMutateMetadata}>
                <div className="field"><label htmlFor="process-name">Process name</label><input id="process-name" required maxLength={500} value={selected.name} onChange={event => changeDraft({ ...selected, name: event.target.value })} /></div>
                <div className="pc-field-pair"><div className="field"><label htmlFor="process-business-area">Business area</label><input id="process-business-area" required maxLength={500} value={selected.businessArea} onChange={event => changeDraft({ ...selected, businessArea: event.target.value })} /></div><div className="field"><label htmlFor="process-owner-role">Owner role</label><input id="process-owner-role" required maxLength={500} value={selected.ownerRole} onChange={event => changeDraft({ ...selected, ownerRole: event.target.value })} /></div></div>
                <section className="pc-section" aria-label="Intended outcome"><div className="pc-section-heading"><h3><Target size={15} />Intended outcome</h3><Badge>Goal, not measured</Badge></div>
                  <div className="field"><label htmlFor="process-outcome-description">Outcome description</label><textarea id="process-outcome-description" required rows={3} maxLength={500} value={selected.outcome.description} onChange={event => changeDraft({ ...selected, outcome: { ...selected.outcome, description: event.target.value } })} /></div>
                  <div className="field"><label htmlFor="process-outcome-metric">Outcome metric</label><textarea id="process-outcome-metric" required rows={2} maxLength={500} value={selected.outcome.metric} onChange={event => changeDraft({ ...selected, outcome: { ...selected.outcome, metric: event.target.value } })} /></div>
                  <div className="field"><label htmlFor="process-outcome-direction">Outcome direction</label><select id="process-outcome-direction" value={selected.outcome.direction} onChange={event => changeDraft({ ...selected, outcome: { ...selected.outcome, direction: event.target.value as ManagedProcess['outcome']['direction'] } })}>{Object.entries(directionLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
                </section>
              </fieldset>{blueprintSummary}{saveBar}
            </form> : <>
              {blueprint && !isNew && <section className="pc-contribution" aria-label="Process at a glance">
                <div><h3>Business goal</h3><p>{directionLabels[selected.outcome.direction]} · {selected.outcome.metric}</p></div>
                <div><h3>Linked workflows · {workflowGroups.current.length}</h3>
                  {workflowGroups.current.length ? workflowGroups.current.map(link =>
                    <button type="button" className="text-button" key={link.url} disabled={dirty || loading || !!loadError} onClick={() => openWorkflow(link)}>{link.name} <ArrowUpRight size={15} /></button>)
                    : <button type="button" className="text-button" disabled={dirty || loading || !!loadError} onClick={() => openWorkflows(selected, blueprint)}>Link a workflow <ArrowUpRight size={15} /></button>}
                </div>
                <div><h3>Agent steps in blueprint v{blueprint.version}</h3>
                  {blueprint.nodes.some(node => node.kind === 'agent') ? blueprint.nodes.filter(node => node.kind === 'agent').map(node => <p key={node.id}>{node.label}</p>) : <p>No agent steps yet</p>}
                </div>
              </section>}
              <dl className="pc-summary-facts"><div><dt>Owner role</dt><dd>{selected.ownerRole || 'Owner required'}</dd></div><div><dt>Business area</dt><dd>{selected.businessArea || 'Business area required'}</dd></div></dl>
              <section className="pc-section" aria-label="Intended outcome"><div className="pc-section-heading"><h3><Target size={15} />Intended outcome</h3><Badge>Goal, not measured</Badge></div><p className="pc-outcome-description">{selected.outcome.description || 'Outcome required'}</p><dl className="pc-summary-facts"><div><dt>Outcome metric</dt><dd>{selected.outcome.metric || 'Metric required'}</dd></div><div><dt>Outcome direction</dt><dd>{directionLabels[selected.outcome.direction]}</dd></div></dl>{onOpenOutcomeScorecard && <button type="button" className="text-button" disabled={!blueprint || dirty || isNew || loading || !!loadError} onClick={() => blueprint && onOpenOutcomeScorecard(blueprint, processContext(selected))}><Target size={15} />Outcome scorecard</button>}</section>
              {blueprintSummary}
            </>)}
            {activePresentation === 'workflows' && <>
              {historyFirst && retainedHistory}
              <p className="pc-source-note">{blueprint?.name ?? 'Blueprint unavailable'}{blueprint ? ` / source v${blueprint.version}` : ''} / Process record v{selected.version}</p>
              {dirty && <p className="boundary-note">Unsaved process changes are retained, including details and workflow links. Creation is unavailable until they are saved.</p>}
              <form onSubmit={event => void saveProcess(event)}><section className="pc-section" aria-label="Registered workflows"><div className="pc-section-heading"><h3><Workflow size={15} />Registered workflows<span className="count">{workflowGroups.current.length}</span></h3><button type="button" className="button button-secondary" onClick={() => { if (canMutateWorkflows) setWorkflowTargetId(selected.id) }} disabled={!canMutateWorkflows || selected.workflows.length >= 30}><Plus size={15} />Register workflow link</button></div>
                {!workflowGroups.current.length && <p className="pc-no-workflows">{blueprint ? `No workflows registered for blueprint v${blueprint.version}.` : 'Registered workflow scope is unavailable.'}</p>}
                <ul className="pc-workflows">{workflowGroups.current.map(link => {
                  const persisted = !dirty || savedSelection?.workflows.some(saved => saved.url === link.url)
                  return <li key={link.url}><div className="pc-workflow-heading"><button type="button" className="text-button pc-workflow-name" aria-label={`Open workflow details for ${link.name}`} disabled={!persisted} title={!persisted ? 'Save workflow link changes before opening details.' : undefined} onClick={() => openWorkflow(link)}>{link.name}<ArrowUpRight size={15} /></button><IconButton label={`Remove workflow link ${link.name}`} disabled={!canMutateWorkflows} onClick={() => { if (canMutateWorkflows) changeDraft({ ...selected, workflows: selected.workflows.filter(item => item.url !== link.url) }) }}><Unlink size={15} /></IconButton></div><div className="pc-workflow-badges"><Badge>{lifecycleLabels[link.lifecycle]}</Badge><Badge>{link.verification === 'service-verified' ? 'Service-verified (MCP)' : link.verification === 'browser-verified' ? 'Browser-verified (recorded)' : 'User-linked'}</Badge><Badge>Source blueprint v{link.blueprintVersion}</Badge></div><p className="pc-workflow-time">{persisted ? `Recorded ${dateTime(link.linkedAt)}` : 'Pending save'}</p></li>
                })}</ul>
              </section>{dirty && saveBar}</form>
              {workflowGroups.otherVersions.length > 0 && <section className="pc-section" aria-label="Other blueprint versions"><h3>Other blueprint versions</h3><ul className="pc-version-list">{workflowGroups.otherVersions.map(group => <li key={group.version}><span>Blueprint v{group.version}</span><button type="button" className="text-button" disabled={!onOpenWorkflowRevision} aria-label={`${group.count} registered, open workflows for blueprint v${group.version}`} title={!onOpenWorkflowRevision ? 'Opening retained blueprint revisions is unavailable.' : undefined} onClick={() => onOpenWorkflowRevision?.(group.version)}><Workflow size={15} />{group.count} registered<ArrowUpRight size={14} /></button></li>)}</ul></section>}
              <section className="pc-section" aria-label="Create review draft"><button type="button" className="button button-secondary pc-create-draft" disabled={!!creationDisabledReason} aria-describedby={creationDisabledReason ? 'process-creation-unavailable' : undefined} title={creationDisabledReason ?? 'Review pinned roles, omitted controls, and current checks before creation'} onClick={() => void openPreflight()}>{creatingId === selected.id || externalCreation?.pending ? <LoaderCircle size={15} className="spin" /> : <Workflow size={15} />}Create Copilot Studio draft</button>{creationDisabledReason && <p id="process-creation-unavailable" className="pc-source-note">{creationDisabledReason}</p>}</section>
              {!isNew && <LazyBoundary label="Copilot Studio MCP panel"><StudioMcpPanel
                mode={studioMode}
                process={selected}
                blueprint={blueprint}
                dirty={dirty || !isCreationBlueprintEligible(blueprint, creationBlueprints)}
                canMutate={canMutateWorkflows}
                retainedJobs={selectedHistory?.data?.jobs ?? []}
                onBusyChange={setMcpBusy}
                onProcessUpdated={(updated, base) => setMcpUpdatedProcess({ updated, base, source: blueprint })}
              /></LazyBoundary>}
              {(creatingId === selected.id || externalCreation?.pending) && <p className="pc-loading" role="status">{externalCreation?.message ?? 'Creating Copilot Studio draft'}</p>}
              {externalCreation?.message && !externalCreation.pending && !externalCreation.error && <p className="pc-notice" role="status">{externalCreation.message}</p>}
              {(externalCreation?.error || !externalCreation && creationError?.id === selected.id) && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{externalCreation?.error ?? creationError?.message}</span></div>}
              {externalCreation?.error && externalCreation.workflowUrl && studioWorkflowIdentity(externalCreation.workflowUrl) && <a href={externalCreation.workflowUrl} target="_blank" rel="noopener noreferrer" className="text-button"><ExternalLink size={15} />Inspect retained Copilot Studio draft</a>}
              {!historyFirst && retainedHistory}
            </>}
            {activePresentation === 'workflow' && (selectedWorkflow ? <>
              <p className="pc-source-note">{selected.name} / {blueprint?.name} / Source blueprint v{selectedWorkflow.blueprintVersion}</p>
              <dl className="pc-summary-facts"><div><dt>Environment ID</dt><dd className="mono">{studioWorkflowIdentity(selectedWorkflow.url)?.environmentId}</dd></div><div><dt>Workflow ID</dt><dd className="mono">{studioWorkflowIdentity(selectedWorkflow.url)?.workflowId}</dd></div><div><dt>Recorded lifecycle</dt><dd>{lifecycleLabels[selectedWorkflow.lifecycle]}</dd></div><div><dt>Recorded verification</dt><dd>{selectedWorkflow.verification === 'service-verified' ? 'Service-verified (MCP)' : selectedWorkflow.verification === 'browser-verified' ? 'Browser-verified' : 'User-linked / not browser-verified'}</dd></div>{selectedWorkflow.serviceRevision && <div><dt>Service revision</dt><dd className="mono">{selectedWorkflow.serviceRevision}</dd></div>}<div><dt>Link recorded on</dt><dd>{dateTime(selectedWorkflow.linkedAt)}</dd></div><div><dt>Verification check date</dt><dd>{workflowHistory.observation ? dateTime(workflowHistory.observation.checkedAt) : 'Unknown; no scoped artifact observation loaded'}</dd></div></dl>
              <a className="button button-secondary pc-external-workflow" href={selectedWorkflow.url} target="_blank" rel="noopener noreferrer" aria-label={`Open in Copilot Studio: ${selectedWorkflow.name}`}><ExternalLink size={15} />Open in Copilot Studio</a>
              {studioMode === 'native-mcp' && <WorkflowMcpObservationSection key={`${selected.id}:${selectedWorkflow.url}`} processId={selected.id} workflow={selectedWorkflow} blueprint={blueprint} />}
              <section className="pc-section" aria-label="Workflow observation"><h3>Most recent retained observation</h3>
                {selectedHistory?.loading && <p role="status">Loading retained history</p>}{selectedHistory?.error && <div className="inline-alert" role="alert">{selectedHistory.error} Any record shown is a last observation, not current status.</div>}
                <dl className="pc-summary-facts"><div><dt>Scoped job</dt><dd>{workflowHistory.job?.id ?? 'Unknown; no scoped job loaded'}</dd></div><div><dt>Job status</dt><dd>{workflowHistory.job ? `${workflowHistory.job.status} / ${dateTime(workflowHistory.job.updatedAt)}` : 'Unknown'}</dd></div><div><dt>Artifact observation</dt><dd>{workflowHistory.observation?.status ?? 'Unknown'}</dd></div><div><dt>Test / publication / execution</dt><dd>Unknown / unknown / unknown</dd></div></dl>
                {workflowHistory.observation && <p>{workflowHistory.observation.reasons.join(' ')}</p>}
                <p className="pc-source-note">Recorded link metadata and retained observations are not live native status. No tests are run here.</p>
                {!processHistoryComplete(selectedHistory?.data) && <p className="boundary-note">Only loaded process history is available. Older scoped jobs or observations may remain.</p>}
                {selectedHistory?.data?.page?.hasMore && <button type="button" className="button button-secondary" disabled={selectedHistory.loading} onClick={() => setHistoryPages(current => current + 1)}><Plus size={15} />Load more history</button>}
                <button type="button" className="text-button" disabled={!!selectedHistory?.loading} onClick={() => setHistoryRefresh(current => current + 1)}><RefreshCw size={15} />Refresh generation history</button>
              </section>
            </> : <p className="boundary-note">No registered workflow matches this process, source blueprint version, environment ID and workflow ID. No other workflow has been substituted.</p>)}
            {saveError?.id === selected.id && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{saveError.message}</span></div>}
            {savedSelection && dirty && savedSelection.version !== selected.version && <details className="pc-latest"><summary>Latest saved record / v{savedSelection.version}</summary><dl><dt>Process</dt><dd>{savedSelection.name}</dd><dt>Owner</dt><dd>{savedSelection.ownerRole}</dd><dt>Intended outcome</dt><dd>{savedSelection.outcome.description}</dd><dt>Metric</dt><dd>{directionLabels[savedSelection.outcome.direction]} / {savedSelection.outcome.metric}</dd><dt>Registered workflows</dt><dd>{savedSelection.workflows.map(link => link.name).join(', ') || 'None'}</dd></dl></details>}
          </> : <><h2 id="process-workspace-title">Process unavailable</h2><p className="boundary-note">{loading ? 'Waiting for the exact process revision.' : 'No process matches this revision. No other process has been substituted.'}</p></>}
        </div>
      </section>}
      {preflightTarget && <Modal title="Review Copilot Studio draft creation" titleId="generation-preflight-title" className="generation-preflight-modal" onClose={closePreflight}><div className="modal-body">
        <h3>{preflightTarget.process.name}</h3><p>Process v{preflightTarget.process.version} / {preflightTarget.blueprint.name} v{preflightTarget.blueprint.version}</p>
        <div className="boundary-note">Tool-free review draft only. Business controls are omitted, not implemented. Nothing is run or published.</div>
        {checkingPreflight && <p role="status" className="icon-line"><LoaderCircle size={16} className="spin" />Checking current generation prerequisites</p>}
        {preflightError && <div className="inline-alert" role="alert">{preflightError}</div>}
        {preflight?.accessValidation === 'at-authoring' && <p className="boundary-note">Target access is not yet verified. This confirms a tool-free creation attempt only. The worker must check access before New workflow and stop if the check fails.</p>}
        {preflight && <><dl className="compact-facts preflight-readiness"><div><dt>Configuration</dt><dd>{preflight.readiness.configuration}</dd></div><div><dt>Worker</dt><dd>{preflight.readiness.workerReady ? 'Available' : 'Unavailable'}</dd></div><div><dt>Authentication</dt><dd>{preflight.readiness.authentication}</dd></div><div><dt>Operation authorization</dt><dd>{preflight.readiness.authorization}</dd></div><div><dt>Blueprint review</dt><dd>{preflight.reviewState}</dd></div><div><dt>Credit capacity</dt><dd>{preflight.creditCapacity.status === 'known' ? `${preflight.creditCapacity.available?.toLocaleString('en-US') ?? 'Available'} ${preflight.creditCapacity.unit ?? 'Copilot Credits'}${preflight.creditCapacity.payAsYouGo ? ' (PAYG)' : ''}` : preflight.creditCapacity.status === 'exhausted' ? (preflight.creditCapacity.payAsYouGo ? 'Prepaid exhausted (PAYG active)' : 'Exhausted (blocked)') : 'Unknown (warning)'}</dd></div><div><dt>Native readback</dt><dd>{preflight.readiness.artifactReadback}</dd></div><div><dt>Model binding</dt><dd>{preflight.readiness.modelBinding}</dd></div><div><dt>Test / publication / execution</dt><dd>Unknown / unknown / unknown</dd></div><div><dt>Checked</dt><dd>{dateTime(preflight.checkedAt)}</dd></div></dl>
          <section className="preflight-section" aria-label="Included review roles"><h4>Included review roles ({preflight.includedRoles.length})</h4><ul>{preflight.includedRoles.map(role => <li key={role.sourceNodeId}><strong>{role.name}</strong><span className="mono">{role.sourceNodeId}</span><span>{role.model ? `${role.model.selection === 'selected' ? 'Selected' : 'Recommended'}: ${role.model.label} / ${role.model.complexity} complexity${role.model.experimental ? ' / Experimental' : ''}` : 'Model unavailable or not recorded'}</span></li>)}</ul>{!preflight.includedRoles.length && <p>No supported review roles.</p>}</section>
          {preflight.includedDecisions.length > 0 && <section className="preflight-section" aria-label="Included decision conditions"><h4>Included decision conditions ({preflight.includedDecisions.length})</h4><ul>{preflight.includedDecisions.map(decision => <li key={decision.sourceNodeId}><strong>{decision.name}</strong><span className="mono">{decision.sourceNodeId}</span><span>Logic Apps If condition ({decision.trueBranchLabel} / {decision.falseBranchLabel}) — review-only branch notes</span></li>)}</ul></section>}
          <section className="preflight-section" aria-label="Omitted business controls"><h4>Omitted business controls ({preflight.omittedControls.length})</h4><ul>{preflight.omittedControls.map(control => <li key={control.nodeId}><strong>{preflightTarget.blueprint.nodes.find(node => node.id === control.nodeId)?.label ?? control.nodeId}</strong><span>{control.reason}</span></li>)}</ul></section>
          <section className="preflight-section" aria-label="Cost uncertainty"><h4>Cost unknown</h4><ul>{preflight.costUncertainty.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></section>
          {!!preflight.warnings.length && <ul className="preflight-warnings">{preflight.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul>}
          {!!preflight.blockers.length && <div className="inline-alert" role="alert"><div><strong>Creation blocked</strong><ul>{preflight.blockers.map(blocker => <li key={`${blocker.code}-${blocker.message}`}>{blocker.message} <span>{blocker.nextAction.replaceAll('-', ' ')}</span></li>)}</ul></div></div>}
          {!preflightAllowsCreation(preflight) && !preflight.blockers.length && <div className="inline-alert" role="alert">Creation checks are incomplete. Nothing can be created.</div>}
          <label className="review-acknowledgement"><input type="checkbox" checked={acknowledged} disabled={checkingPreflight || !preflightAllowsCreation(preflight)} onChange={event => setAcknowledged(event.target.checked)} /><span>{preflight.requiredConsent.map(consent => <span className="preflight-consent" key={consent.code}>{consent.message}</span>)}</span></label>
        </>}
      </div><footer className="modal-footer"><button type="button" className="button button-secondary" onClick={closePreflight}>Close</button><button type="button" className="button button-primary" disabled={!preflight || !acknowledged || checkingPreflight || !preflightAllowsCreation(preflight)} onClick={() => void confirmPreflight()}><Workflow size={16} />Confirm draft creation</button></footer></Modal>}
      {workflowTarget && blueprint && <WorkflowRegistration key={`${workflowTarget.id}:${workflowTarget.version}:${blueprint.version}`} process={workflowTarget} blueprintVersion={blueprint.version} onClose={() => setWorkflowTargetId(null)} onAdd={input => {
        if (!canMutateWorkflows || input.blueprintVersion !== blueprint.version) throw new Error('The source revision changed. Reopen workflow registration.')
        changeDraft(addProcessWorkflow(workflowTarget, input))
        setWorkflowTargetId(null)
      }} />}
      {reconcileTarget && <ReconcileCreationDialog key={reconcileTarget.job.id} target={reconcileTarget}
        onRestore={!dirty && savedSelection && savedSelection.id === reconcileTarget.job.processId &&
          savedSelection.version === reconcileTarget.job.processVersion && !processHistorical && !blueprintHistorical &&
          blueprint?.id === reconcileTarget.job.blueprintId && blueprint.version === reconcileTarget.job.blueprintVersion
          ? updated => {
            setReconcileTarget(null)
            setMcpUpdatedProcess({ updated, base: savedSelection, source: blueprint })
            setNotice('Draft link restored locally. Studio was unchanged.')
          } : undefined}
        onClose={() => setReconcileTarget(null)} onReconciled={() => {
        setReconcileTarget(null)
        setNotice('Recorded that no draft was found for that attempt. Creating another draft now needs a fresh preflight and your confirmation.')
        setHistoryRefresh(current => current + 1)
      }} />}
      {discardId && <Modal title="Discard process changes?" titleId="process-discard-title" onClose={() => setDiscardId(null)}><div className="modal-body"><p>Unsaved edits to {records.find(process => process.id === discardId)?.name || 'this process'} will be removed. The saved record will not change.</p></div><footer className="modal-footer"><button type="button" className="button button-secondary" onClick={() => setDiscardId(null)}>Keep editing</button><button type="button" className="button button-primary" onClick={() => discardChanges(discardId)}><RotateCcw size={15} />Discard changes</button></footer></Modal>}
    </section>
  )
}

function WorkflowRegistration({ process, blueprintVersion, onAdd, onClose }: { process: ManagedProcess; blueprintVersion: number; onAdd: (input: WorkflowInput) => void; onClose: () => void }) {
  const nameField = useRef<HTMLInputElement>(null)
  const [input, setInput] = useState<WorkflowInput>({ name: '', url: '', blueprintVersion, lifecycle: 'unknown' })
  const [error, setError] = useState<string | null>(null)
  const [selection, select] = useState<{ environment:string; verify:VerifyWorkflow }>()
  const [checking, check] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(()=>()=>pending.current?.abort(),[])
  function clearSelection() {
    select(undefined)
    setInput({name:'',url:'',blueprintVersion,lifecycle:'unknown'})
    setError(null)
    nameField.current?.focus()
  }
  function close() {
    pending.current?.abort()
    onClose()
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    if (selection) {
      const controller = new AbortController()
      pending.current = controller
      check(true)
      const valid = await selection.verify(controller.signal).catch(()=>false)
      if (controller.signal.aborted) return
      pending.current = null
      check(false)
      if (!valid) {
        clearSelection()
        setError('Could not confirm the same Studio account, workflow and company. Find workflows again before adding this link.')
        return
      }
    }
    try { onAdd(input) } catch (failure) { setError(errorMessage(failure)) }
  }
  return <Modal title="Register workflow link" titleId="process-workflow-title" onClose={close} className="process-link-modal">
    <form onSubmit={submit}>
      <div className="modal-body">
        <p className="pc-link-process">{process.name}</p>
        {selection ? <div className="pc-picker">
          <p>Selected in {selection.environment}. Composer will recheck the workflow before adding this local link.</p>
          <button type="button" disabled={checking} className="button button-secondary" onClick={clearSelection}>Clear selection</button>
        </div> : <WorkflowPicker process={process} blueprintVersion={blueprintVersion} choose={(item,environment,_session,verify) => {
          select({environment,verify})
          setInput({ ...item, blueprintVersion })
          setError(null)
          nameField.current?.focus()
        }}/>}
        <label className="field">Workflow name<input ref={nameField} readOnly={checking} required autoFocus maxLength={500} value={input.name} onChange={event => setInput({ ...input, name: event.target.value })} /></label>
        <label className="field">Canonical Copilot Studio URL<input readOnly={!!selection} required type="url" maxLength={500} autoComplete="off" value={input.url} onChange={event => setInput({ ...input, url: event.target.value })} /></label>
        <label className="field">Workflow blueprint version<input required readOnly type="number" min={1} step={1} value={blueprintVersion} /></label>
        <div className="field"><label htmlFor="process-workflow-lifecycle">Workflow lifecycle</label><select id="process-workflow-lifecycle" disabled={!!selection} value={input.lifecycle} onChange={event => setInput({ ...input, lifecycle: event.target.value as WorkflowLink['lifecycle'] })}>{Object.entries(lifecycleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <Badge>User-linked / Not browser-verified</Badge>
        {error && <div className="inline-alert" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}
      </div>
      <footer className="modal-footer">
        <button type="button" className="button button-secondary" onClick={close}>Cancel</button>
        <button type="submit" disabled={checking} className="button button-primary"><Link2 size={15} />{checking?'Checking Studio…':'Add link to changes'}</button>
      </footer>
    </form>
  </Modal>
}