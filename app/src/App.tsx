/* oxlint-disable react/only-export-components -- this module also exports helpers that tests and sibling views use, so Fast Refresh reloads it instead of hot-updating */
import { useDeferredValue, useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, BookOpenText, Check, CheckCheck, ChevronRight, CircleAlert, Compass, FileCheck2, FileCode2, FileJson, FileSpreadsheet, FileStack, FileText, FlaskConical, FolderOpen, GitBranch, House, Library, Link2, ListTree, LoaderCircle, Menu, Package, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Save, Search, ShieldCheck, SlidersHorizontal, Workflow, X } from 'lucide-react'
import { processMapReturn } from './ui/navigation'
import { portfolioMenu, menuLabel } from './ui/portfolio-navigation'
import { BPC_END_TO_END_AREAS, BPC_RELEASE_LABEL, COWORK_COOKBOOK_URL } from './domain/bpc-taxonomy'
import { buildAuthoringPack, toMermaid, validateBlueprint } from './domain'
import { DEFAULT_CREDIT_SIMULATION_INPUTS, parseCreditSimulationInputs, type CreditSimulationAssumptions, type CreditSimulationInputs } from './domain/credit-simulation'
import { buildBlueprintReport } from './domain/report'
import type { GenerationPreflight } from './domain/capabilities'
import type { Blueprint, BootstrapData, GenerationJob, GenerationRequest, ProcessNodeEdits } from './domain/contracts'
import { copyWithinJsonBudget, generationDocumentsError, MAX_JSON_BYTES } from './domain/generation-limits'
import { addReviewAgent, type AdvisoryPurpose } from './domain/review-agents'
import { blueprintSchema as persistedBlueprintSchema, hasUnsafeNarrative } from '../server/validation'
import { managedProcessSchema, studioWorkflowIdentity, type ManagedProcess, type WorkflowLink } from './domain/process-catalog'
import { studioDraftJobSchema } from './domain/studio-draft'
import { BlueprintRevisionPicker } from './components/BlueprintRevisionPicker'
import { HomeView, type HomeSessionTask } from './components/HomeView'
import { LazyBoundary } from './components/LazyBoundary'
import type { OutcomeSession } from './ui/outcome-scorecard-helpers'
import { outcomeScopeKey } from './domain/outcomes'
import { NodeInspector } from './components/NodeInspector'
import type { JobObservation, SourceTextDraft } from './components/SourcesDrawer'
import { catalogDrawerRequest, catalogProcessDocuments, isCatalogMetadata, type CatalogUploadResult } from './ui/catalog-panel-helpers'
import { groupProcessWorkflows, preflightAllowsCreation, recheckStudioOperation, resolveProcessWorkflow, studioOperationFromJob, studioOperationSchema, type ProcessCatalogCreationState, type ProcessCatalogWorkspace, type ProcessHistory } from './ui/process-catalog-helpers'
import { Badge, EmptyState, IconButton, Modal } from './ui/Controls'
import { contextForView, independentView, navigationSearch, parseNavigation, resolveRevision, sameRevision, type NavigationContext, type RevisionReference, type WorkspaceView } from './ui/navigation'
import { parseRecentWork, recentWorkKey, recordRecentWork, serializeRecentWork, toggleWorkPin, type RecentWork } from './ui/home'
import { commentNotice } from './domain/blueprint'
import { ApiResponseError, dateTime, downloadBytes, downloadText, errorMessage, evidenceCoverage, extractLocalBlueprint, filenameStem, requestJson, safeHttpUrl, updateBlueprintPersistence, updateProcessNode } from './ui/workbench'
import { retryableLazy } from './ui/retryable-lazy'
import '@xyflow/react/dist/style.css'
import './App.css'

const BlueprintCanvas = retryableLazy(() => import('./components/BlueprintCanvas').then(module => ({ default: module.BlueprintCanvas })))
const CatalogPanel = retryableLazy(() => import('./components/CatalogPanel').then(module => ({ default: module.CatalogPanel })))
const OutcomeScorecard = retryableLazy(() => import('./components/OutcomeScorecard').then(module => ({ default: module.OutcomeScorecard })))
const ProcessCatalogView = retryableLazy(() => import('./components/ProcessCatalogView').then(module => ({ default: module.ProcessCatalogView })))
const SetupCheckPanel = retryableLazy(() => import('./components/SetupCheckPanel').then(module => ({ default: module.SetupCheckPanel })))
const SourcesDrawer = retryableLazy(() => import('./components/SourcesDrawer').then(module => ({ default: module.SourcesDrawer })))
const StudioMcpPanel = retryableLazy(() => import('./components/StudioMcpPanel').then(module => ({ default: module.StudioMcpPanel })))

const fromPortfolio = typeof location !== 'undefined' && new URLSearchParams(location.search).get('from') === 'portfolio'
const views = [
  { id: 'home' as const, label: 'Home', icon: House },
  { id: 'processes' as const, label: 'Processes', icon: ListTree },
  { id: 'templates' as const, label: 'Templates', icon: Library },
  { id: 'demo' as const, label: 'Guided demo', icon: Compass },
]
const generatorLabels: Record<Blueprint['generator'], string> = { curated: 'Curated sample', 'local-parser': 'local-parser', 'copilot-studio': 'Copilot Studio', 'copilot-host': 'Copilot host agent' }
const pendingStudioKey = 'pbc.pending-studio-operation'
const navigationCollapsedKey = 'pbc.navigation-collapsed'
const SampleOutcomeScorecard = retryableLazy(() => import('./components/OutcomeCharts').then(module => ({ default: module.SampleOutcomeScorecard })))
const GuidedDemo = retryableLazy(() => import('./components/GuidedDemo'))

function restoreStudioOperation(): ProcessCatalogCreationState | undefined {
  try {
    const stored = window.sessionStorage.getItem(pendingStudioKey)
    if (!stored) return undefined
    const operation = studioOperationSchema.parse(JSON.parse(stored))
    return { ...operation, pending: true, monitoring: false, rechecking: false, message: 'A previous native operation needs reconciliation. Recheck operation status, or open the process and record the result in its retained generation history, before another creation.' }
  } catch {
    return { processId: 'unknown', pending: true, monitoring: false, error: 'The previous operation context is unreadable. Creation remains blocked until its history can be reconciled.' }
  }
}

export type DecisionLabContext = {
  blueprint: Blueprint
  process: ManagedProcess | undefined
  creditInputs?: CreditSimulationInputs
  onCreditInputsChange?: (inputs: CreditSimulationInputs) => void
}
export type AppProps = { renderDecisionLab?: (context: DecisionLabContext) => ReactNode }
type DocxExportTarget = {
  blueprint: Blueprint
  process: ManagedProcess | undefined
  creditAssumptions?: CreditSimulationAssumptions
  creditErrors: string[]
}
type GenerationReplacement = { request: GenerationRequest; sourceId?: string; fromCatalog?: boolean }

export function generationReplacementNeeded(current: GenerationRequest, textDraft: SourceTextDraft, next: GenerationRequest): boolean {
  if (textDraft.title || textDraft.text) return true
  const hasDraft = current.documents.length > 0 || !!current.name.trim() && current.name !== 'New process blueprint' || current.domain !== 'Operations'
  return hasDraft && (current.name !== next.name || current.domain !== next.domain || JSON.stringify(current.documents) !== JSON.stringify(next.documents))
}

function retainRevisions<Revision extends RevisionReference>(current: Revision[], next: Revision[]): Revision[] {
  return [...current.filter(revision => !next.some(candidate => sameRevision(candidate, revision))), ...next]
}

export function buildDesignContext(context: NavigationContext, blueprint?: Blueprint): NavigationContext {
  const nodeId = blueprint && sameRevision(blueprint, context.blueprint) && context.nodeId && !blueprint.nodes.some(node => node.id === context.nodeId)
    ? blueprint.nodes[0]?.id : context.nodeId
  return { ...context, view: 'blueprint', workflow: undefined, nodeId }
}

export function validateBlueprintForSave(input: unknown): { valid: boolean; errors: string[] } {
  const structure = validateBlueprint(input)
  if (!structure.valid) return structure
  const persisted = persistedBlueprintSchema.safeParse(input)
  if (!persisted.success) return { valid: false, errors: persisted.error.issues.map(issue => `${issue.path.join('.') || 'blueprint'}: ${issue.message}`) }
  if (hasUnsafeNarrative(persisted.data)) return { valid: false, errors: ['Blueprint fields contain URLs, markup, or code-like content. Keep the original wording in source evidence and use descriptive pointers in blueprint fields.'] }
  return structure
}

function assertBlueprint(blueprint: Blueprint) {
  const result = validateBlueprintForSave(blueprint)
  if (!result.valid) throw new Error(`Blueprint validation failed: ${result.errors.join(' ')}`)
}

function App({ renderDecisionLab }: AppProps = {}) {
  const [blueprints, setBlueprints] = useState<Blueprint[]>([])
  const [blueprintRevisions, setBlueprintRevisions] = useState<Blueprint[]>([])
  const [processes, setProcesses] = useState<ManagedProcess[]>([])
  const [processRevisions, setProcessRevisions] = useState<ManagedProcess[]>([])
  const [catalogWorkspace, setCatalogWorkspace] = useState<ProcessCatalogWorkspace>({ loaded: false, loading: true, error: null, drafts: [] })
  const [catalogRefresh, setCatalogRefresh] = useState(0)
  const [catalogMounted, setCatalogMounted] = useState(false)
  const [outcomeSessions, setOutcomeSessions] = useState<Record<string, OutcomeSession>>({})
  const [outcomeTarget, setOutcomeTarget] = useState<{ process: ManagedProcess; blueprint: Blueprint } | null>(null)
  const [sampleScorecardOpen, setSampleScorecardOpen] = useState(false)
  const outcomeTargetKey = outcomeTarget ? outcomeScopeKey(outcomeTarget.process.id, outcomeTarget.process.version, outcomeTarget.blueprint.id, outcomeTarget.blueprint.version) : ''
  const outcomeChanges = Object.values(outcomeSessions).some(session => session.changed)
  const [recentWork, setRecentWork] = useState<{ entries: RecentWork[]; error?: string }>(() => {
    try { return { entries: parseRecentWork(window.localStorage.getItem(recentWorkKey)) } }
    catch { return { entries: [], error: 'Recent work could not be restored from this browser. No saved context was substituted.' } }
  })
  const [navigation, setNavigation] = useState(() => parseNavigation(window.location.search))
  const { context } = navigation
  const contextRef = useRef(context)
  const demoReturnContext = useRef<NavigationContext>({ view: 'home' })
  const lastWorkspaceContext = useRef(context)
  const processBlueprintSelections = useRef(new Map<string, RevisionReference>())
  const view = context.view
  const selectedId = context.blueprint?.id ?? ''
  const [revisionLookup, setRevisionLookup] = useState<{ key: string; loading: boolean; error?: string }>({ key: '', loading: false })
  const [processLookup, setProcessLookup] = useState<{ key: string; loading: boolean; error?: string }>({ key: '', loading: false })
  const [compactNavigation, setCompactNavigation] = useState(() => window.matchMedia('(max-width: 960px)').matches)
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [navigationCollapsed, setNavigationCollapsed] = useState(() => {
    try { return window.localStorage.getItem(navigationCollapsedKey) === 'true' } catch { return false }
  })
  const navigationTrigger = useRef<HTMLButtonElement>(null)
  const [newProcessRequest, setNewProcessRequest] = useState<{ id: string; blueprint: Blueprint }>()
  const [mobilePane, setMobilePane] = useState<'map' | 'inspector'>('map')
  const inspectorPaneTrigger = useRef<HTMLButtonElement>(null)
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [domainFilter, setDomainFilter] = useState('all')
  const [bpcAreaFilter, setBpcAreaFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [originFilter, setOriginFilter] = useState('all')
  const [evidence, setEvidence] = useState<BootstrapData['nativeEvidence']>([])
  const [observationId, setObservationId] = useState('')
  const [capabilities, setCapabilities] = useState<BootstrapData['capabilities'] | null>(null)
  const [serverLoaded, setServerLoaded] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [connectionError, setConnectionError] = useState<string | null>(null)
  const [persistence, setPersistence] = useState(() => ({ dirtyIds: new Set<string>(), savedIds: new Set<string>() }))
  const { dirtyIds, savedIds } = persistence
  const [savingId, setSavingId] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reviewTarget, setReviewTarget] = useState<Blueprint | null>(null)
  const [reviewAcknowledged, setReviewAcknowledged] = useState(false)
  const [creditInputsByRevision, setCreditInputsByRevision] = useState<Record<string, CreditSimulationInputs>>({})
  const [docxExportTarget, setDocxExportTarget] = useState<DocxExportTarget | null>(null)
  const [docxIncludeEconomics, setDocxIncludeEconomics] = useState(false)
  const [docxIncludeDraftState, setDocxIncludeDraftState] = useState(false)
  const [docxExporting, setDocxExporting] = useState(false)
  const [kitBuilding, setKitBuilding] = useState(false)
  const [skillBuilding, setSkillBuilding] = useState(false)
  const [sourcesOpen, setSourcesOpen] = useState(false)
  const [sourcesMode, setSourcesMode] = useState<'inspect' | 'stage'>('inspect')
  const [sourceBlueprint, setSourceBlueprint] = useState<Blueprint>()
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [catalog, setCatalog] = useState<CatalogUploadResult | null>(null)
  const [sourceId, setSourceId] = useState<string | undefined>()
  const [generationRequest, setGenerationRequest] = useState<GenerationRequest>({ name: 'New process blueprint', domain: 'Operations', documents: [] })
  const [sourceTextDraft, setSourceTextDraft] = useState<SourceTextDraft>({ title: '', text: '', open: false })
  const [generationReplacement, setGenerationReplacement] = useState<GenerationReplacement | null>(null)
  const [generatedBlueprint, setGeneratedBlueprint] = useState<Blueprint | null>(null)
  const [job, setJob] = useState<GenerationJob | null>(null)
  const [observations, setObservations] = useState<JobObservation[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [monitoring, setMonitoring] = useState(true)
  const [generationError, setGenerationError] = useState<string | null>(null)
  const [studioCreation, storeStudioCreation] = useState<ProcessCatalogCreationState | undefined>(restoreStudioOperation)
  const studioCreationRef = useRef(studioCreation)
  const studioController = useRef<AbortController | null>(null)
  const saveController = useRef<AbortController | null>(null)
  const generationController = useRef<AbortController | null>(null)
  const completedJobs = useRef(new Set<string>())
  const selected = navigation.error ? undefined : resolveRevision(blueprints, context.blueprint) ?? resolveRevision(blueprintRevisions, context.blueprint)
  const selectedProcess = navigation.error ? undefined : resolveRevision(processRevisions, context.process) ?? resolveRevision(processes, context.process)
  const selectedWorkflow = resolveProcessWorkflow(selectedProcess, selected, context.workflow)
  const selectedNode = context.nodeId ? selected?.nodes.find(node => node.id === context.nodeId) : selected?.nodes[0]
  const latestBlueprint = blueprints.find(blueprint => blueprint.id === selectedId)
  const historical = !!selected && !!latestBlueprint && selected.version !== latestBlueprint.version
  const currentBlueprintUnknown = !!selected && !latestBlueprint
  const blueprintReadOnly = historical || currentBlueprintUnknown
  const blueprintKey = context.blueprint ? `${context.blueprint.id}@${context.blueprint.version}` : ''
  const processKey = context.process ? `${context.process.id}@${context.process.version}` : ''
  const contextError = navigation.error
    ?? (!selected && revisionLookup.key === blueprintKey ? revisionLookup.error : undefined)
    ?? (!selectedProcess && processLookup.key === processKey ? processLookup.error : undefined)
    ?? (view === 'blueprint' && selected && context.nodeId && !selectedNode ? 'The requested node is not available in this blueprint revision.' : undefined)
    ?? (selected && selectedProcess && selectedProcess.blueprintId !== selected.id ? 'The requested process is not bound to this blueprint.' : undefined)
    ?? (view === 'workflow' && selected && selectedProcess && !selectedWorkflow ? 'The requested workflow is not registered for this exact process and blueprint revision.' : undefined)
  const contextLoading = !contextError && ((!selected && !!context.blueprint) || (!selectedProcess && !!context.process))
  const validContext = !contextError && !contextLoading
  const blueprintContextView = ['blueprint', 'decision-lab', 'workflows', 'workflow'].includes(view)
  const catalogView = view === 'processes' || view === 'workflows' || view === 'workflow'
  const activeWorkspace = view === 'demo' ? 'demo' : view === 'templates' || (view === 'blueprint' || view === 'decision-lab') && !context.process
    ? 'templates' : view === 'home' || view === 'observations' ? view : 'processes'
  const workflowCount = validContext && selected && selectedProcess
    ? groupProcessWorkflows(selectedProcess, selected).current.length : undefined
  const creationBlueprints = blueprints.filter(blueprint => savedIds.has(blueprint.id) && !dirtyIds.has(blueprint.id))
  const homeBlueprints = blueprints.flatMap(blueprint => {
    if (!savedIds.has(blueprint.id)) return []
    if (!dirtyIds.has(blueprint.id)) return [blueprint]
    const retained = blueprintRevisions.filter(candidate => candidate.id === blueprint.id).sort((left, right) => right.version - left.version)[0]
    return retained ? [retained] : []
  })
  const validation = selected ? validateBlueprintForSave(selected) : null
  const coverage = selected ? evidenceCoverage(selected) : { covered: 0, total: 0 }
  const dirty = !!selected && !blueprintReadOnly && dirtyIds.has(selected.id)
  const saving = savingId === selected?.id
  const running = job?.status === 'queued' || job?.status === 'running'
  const selectedObservation = evidence.find(record => record.id === observationId)
  const observedWorkflowUrl = safeHttpUrl(selectedObservation?.workflowUrl)
  const catalogMetadata = generationRequest.documents.filter(isCatalogMetadata)
  const catalogNeedsDetails = catalogMetadata.length > 0 && !catalogProcessDocuments(generationRequest).length
  const connectionStatus = fromPortfolio ? 'Process workspace' : view === 'demo' ? 'Demo / local only' : connectionError ? 'API unavailable' : loading ? 'Connecting' : capabilities?.generatorReady ? 'Generator configured' : 'Generator not configured'
  const domains = [...new Set(blueprints.map(blueprint => blueprint.domain))]
  const query = deferredSearch.trim().toLowerCase()
  const filtered = blueprints.filter(blueprint => {
    const bpcText = blueprint.bpc ? `${blueprint.bpc.bpcAreaTitle} ${blueprint.bpc.bpcAreaId} ${blueprint.bpc.bpcSequenceId ?? ''}` : ''
    const matchesSearch = `${blueprint.name} ${blueprint.domain} ${bpcText} ${blueprint.summary}`.toLowerCase().includes(query)
    const matchesDomain = domainFilter === 'all' || blueprint.domain === domainFilter
    const matchesBpc = bpcAreaFilter === 'all' || blueprint.bpc?.bpcAreaId === bpcAreaFilter
    const linked = evidenceCoverage(blueprint)
    const matchesStatus = statusFilter === 'all' || blueprint.reviewStatus === statusFilter || (statusFilter === 'source-gaps' && linked.covered < linked.total)
    const matchesOrigin = originFilter === 'all' || (originFilter === 'example' ? blueprint.generator === 'curated' : blueprint.generator !== 'curated')
    return matchesSearch && matchesDomain && matchesBpc && matchesStatus && matchesOrigin
  })

  function saveRecentWork(entries: RecentWork[]) {
    try {
      window.localStorage.setItem(recentWorkKey, serializeRecentWork(entries))
      setRecentWork({ entries })
    } catch { setRecentWork({ entries, error: 'Recent work is available for this session only; browser storage is unavailable.' }) }
  }

  const rememberable = validContext && !independentView(view) && !!(context.process || context.blueprint)
    && (!context.process || processes.some(process => process.id === context.process?.id))
    && (!context.blueprint || savedIds.has(context.blueprint.id) && !dirtyIds.has(context.blueprint.id))
  const rememberWorkspace = useEffectEvent(() => {
    if (!rememberable) return
    let entries: RecentWork[]
    try { entries = recordRecentWork(recentWork.entries, context, new Date().toISOString()) }
    catch { setRecentWork(current => ({ ...current, error: 'This workspace context could not be added to recent work. Existing history is unchanged.' })); return }
    saveRecentWork(entries)
  })
  useEffect(() => { rememberWorkspace() }, [context, rememberable])

  function navigate(next: NavigationContext, replace = false, creatingProcess = false) {
    const search = navigationSearch(next, window.location.search)
    const map = processMapReturn(search)
    // Keep in-memory drafts and recovery controls mounted until resolved.
    if (map && !creatingProcess && !catalogWorkspace.drafts.length && !dirtyIds.size &&
        !outcomeChanges && !studioCreationRef.current?.pending && !running && !submitting) {
      window.location.assign(map)
      return
    }
    if (next.view === 'demo' && contextRef.current.view !== 'demo') demoReturnContext.current = contextRef.current
    if (window.location.search !== search) window.history[replace ? 'replaceState' : 'pushState'](null, '', `${window.location.pathname}${search}`)
    contextRef.current = next
    if (next.process && next.blueprint) processBlueprintSelections.current.set(next.process.id, next.blueprint)
    if (!independentView(next.view)) lastWorkspaceContext.current = next
    setNavigation({ context: next })
    if (navigationOpen) closeNavigation()
  }

  function setView(next: WorkspaceView) {
    const target = next === 'processes' ? { view: next } : contextForView(context, next, lastWorkspaceContext.current)
    navigate(next === 'blueprint' ? buildDesignContext(target, resolveRevision(blueprints, target.blueprint) ?? resolveRevision(blueprintRevisions, target.blueprint)) : target)
  }

  function closeNavigation() {
    setNavigationOpen(false)
    window.requestAnimationFrame(() => navigationTrigger.current?.focus())
  }

  function toggleNavigationCollapsed() {
    const collapsed = !navigationCollapsed
    setNavigationCollapsed(collapsed)
    try { window.localStorage.setItem(navigationCollapsedKey, String(collapsed)) } catch { return }
  }

  function trapNavigationFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (!navigationOpen || event.key !== 'Tab') return
    const dialog = event.currentTarget.querySelector<HTMLDialogElement>('dialog.navigation-drawer[open]')
    if (!dialog || !dialog.contains(event.target as Node)) return
    const controls = [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]')]
    const first = controls[0]
    const last = controls.at(-1)
    if (document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault()
      ;(event.shiftKey ? last : first)?.focus()
    }
  }

  function followNavigation(event: MouseEvent<HTMLAnchorElement>, next: NavigationContext) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (next.view === 'blueprint' && !sameRevision(next.blueprint, contextRef.current.blueprint)) setMobilePane('map')
    navigate(next)
  }

  useEffect(() => {
    const initial = parseNavigation(window.location.search)
    const anchor = initial.context.view === 'workflows' && initial.context.process && window.location.hash === '#generation-history' ? '#generation-history' : ''
    if (!initial.error) window.history.replaceState(null, '', `${window.location.pathname}${navigationSearch(initial.context, window.location.search)}${anchor}`)
    const restore = () => {
      const next = parseNavigation(window.location.search)
      contextRef.current = next.context
      if (!next.error && !independentView(next.context.view)) lastWorkspaceContext.current = next.context
      setNavigation(next)
      setSourcesOpen(false)
      setCatalogOpen(false)
      setReviewTarget(null)
      setDocxExportTarget(null)
      setOutcomeTarget(null)
      setNavigationOpen(false)
    }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])

  const blueprintSelected = !!selected
  useEffect(() => {
    const reference = context.blueprint
    if (!reference || navigation.error || selected || (!serverLoaded && loading)) return
    const controller = new AbortController()
    setRevisionLookup({ key: blueprintKey, loading: true })
    void requestJson<{ id: string; version: number; snapshot: Blueprint }>(`/api/blueprints/${encodeURIComponent(reference.id)}/revisions/${reference.version}`, { signal: controller.signal }).then(revision => {
      assertBlueprint(revision.snapshot)
      if (!sameRevision(revision, reference) || !sameRevision(revision.snapshot, reference)) throw new Error('The server returned a different blueprint revision.')
      if (!controller.signal.aborted) { setBlueprintRevisions(current => retainRevisions(current, [revision.snapshot])); setRevisionLookup({ key: blueprintKey, loading: false }) }
    }).catch(error => {
      if (!controller.signal.aborted) setRevisionLookup({ key: blueprintKey, loading: false, error: `Blueprint ${reference.id} v${reference.version} is unavailable. ${errorMessage(error)}` })
    })
    return () => controller.abort()
    // oxlint-disable-next-line react/exhaustive-deps -- the lookup follows one blueprint revision key, not the identity of the objects it reads
  }, [blueprintKey, serverLoaded, loading, refreshKey, blueprintSelected, navigation.error])

  const processSelected = !!selectedProcess
  useEffect(() => {
    const reference = context.process
    if (!reference || navigation.error || selectedProcess) return
    const controller = new AbortController()
    setProcessLookup({ key: processKey, loading: true })
    void requestJson<{ id: string; version: number; snapshot: unknown }>(`/api/processes/${encodeURIComponent(reference.id)}/revisions/${reference.version}`, { signal: controller.signal }).then(revision => {
      const snapshot = managedProcessSchema.parse(revision.snapshot)
      if (!sameRevision(revision, reference) || !sameRevision(snapshot, reference)) throw new Error('The server returned a different process revision.')
      if (!controller.signal.aborted) { setProcessRevisions(current => retainRevisions(current, [snapshot])); setProcessLookup({ key: processKey, loading: false }) }
    }).catch(error => {
      if (!controller.signal.aborted) setProcessLookup({ key: processKey, loading: false, error: `Process ${reference.id} v${reference.version} is unavailable. ${errorMessage(error)}` })
    })
    return () => controller.abort()
    // oxlint-disable-next-line react/exhaustive-deps -- the lookup follows one process revision key, not the identity of the objects it reads
  }, [processKey, refreshKey, processSelected, navigation.error])

  function receiveCatalog(next: ManagedProcess[]) {
    setProcesses(next)
    setProcessRevisions(current => retainRevisions(current, next))
  }

  const receiveLightweightCatalog = useEffectEvent((next: ManagedProcess[]) => {
    receiveCatalog(next)
    setCatalogWorkspace({ loaded: true, loading: false, error: null, observedAt: new Date().toISOString(), drafts: [] })
  })

  useEffect(() => {
    if (catalogView && !catalogMounted) setCatalogMounted(true)
  }, [catalogView, catalogMounted])

  useEffect(() => {
    if (catalogMounted || catalogView) return
    const controller = new AbortController()
    let active = true
    setCatalogWorkspace(current => ({ ...current, loading: true, error: null }))
    void requestJson<unknown>('/api/process-catalog', { signal: controller.signal, cache: 'no-store' })
      .then(data => {
        if (!active) return
        const parsed = managedProcessSchema.array().safeParse(data)
        if (!parsed.success || new Set(parsed.data.map(process => process.id)).size !== parsed.data.length) {
          throw new Error('The API returned an invalid process catalog.')
        }
        receiveLightweightCatalog(parsed.data)
      })
      .catch(error => {
        if (!active || controller.signal.aborted) return
        setCatalogWorkspace(current => ({ ...current, loading: false, error: errorMessage(error) }))
      })
    return () => { active = false; controller.abort() }
  }, [catalogMounted, catalogView, catalogRefresh])

  function selectProcess(process?: ManagedProcess, presentation?: 'catalog' | 'overview' | 'workflows' | 'workflow') {
    if (process) setProcessRevisions(current => retainRevisions(current, [process]))
    const current = contextRef.current
    if (!['processes', 'workflows', 'workflow'].includes(current.view)) {
      if (process && current.process?.id === process.id && process.version > current.process.version && current.blueprint?.id === process.blueprintId) {
        navigate({ ...current, process: { id: process.id, version: process.version } }, true)
      }
      return
    }
    if (!process) { navigate({ view: 'processes' }); return }
    const sameProcess = current.process?.id === process.id
    const updatedProcess = sameProcess && current.process && process.version > current.process.version
    const requestedBlueprint = !processes.some(saved => saved.id === process.id) && !processRevisions.some(retained => retained.id === process.id)
      && newProcessRequest?.blueprint.id === process.blueprintId ? newProcessRequest.blueprint : undefined
    const rememberedBlueprint = processBlueprintSelections.current.get(process.id)
    const pinnedBlueprint = sameProcess && current.blueprint?.id === process.blueprintId ? current.blueprint
      : requestedBlueprint ? { id: requestedBlueprint.id, version: requestedBlueprint.version }
      : rememberedBlueprint?.id === process.blueprintId ? rememberedBlueprint : undefined
    const blueprint = blueprints.find(candidate => candidate.id === process.blueprintId)
    const nextView = presentation === 'catalog' || presentation === 'overview' ? 'processes' : presentation ?? (updatedProcess ? current.view : 'processes')
    if (requestedBlueprint) setNewProcessRequest(undefined)
    navigate({
      view: nextView,
      process: { id: process.id, version: process.version },
      blueprint: pinnedBlueprint ?? (blueprint ? { id: blueprint.id, version: blueprint.version } : undefined),
      workflow: sameProcess && nextView === 'workflow' ? current.workflow : undefined,
      nodeId: sameRevision(pinnedBlueprint, current.blueprint) ? current.nodeId : undefined,
    })
  }

  const receiveBootstrap = useEffectEvent((data: BootstrapData) => {
    if (!data || !Array.isArray(data.blueprints) || !Array.isArray(data.nativeEvidence) || !data.scenario || typeof data.capabilities?.generatorReady !== 'boolean') throw new Error('The API returned an incomplete bootstrap response.')
    data.blueprints.forEach(assertBlueprint)
    if (data.nativeEvidence.some(record => !record.id || !record.details || !['native-node-test', 'captured-erp', 'synthetic'].includes(record.kind))) throw new Error('The API returned a malformed evidence record.')
    setBlueprints(current => {
      const remoteIds = new Set(data.blueprints.map(blueprint => blueprint.id))
      return [...data.blueprints.map(blueprint => dirtyIds.has(blueprint.id) ? current.find(local => local.id === blueprint.id) ?? blueprint : blueprint), ...current.filter(blueprint => dirtyIds.has(blueprint.id) && !remoteIds.has(blueprint.id))]
    })
    setBlueprintRevisions(current => retainRevisions(current, data.blueprints))
    setPersistence(current => ({ ...current, savedIds: new Set([...current.savedIds, ...data.blueprints.map(blueprint => blueprint.id)]) }))
    setEvidence(data.nativeEvidence)
    setCapabilities(data.capabilities)
    setServerLoaded(true)
    setConnectionError(null)
  })

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    void requestJson<BootstrapData>('/api/bootstrap', { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) receiveBootstrap(data)
    }).catch(error => {
      if (!controller.signal.aborted) setConnectionError(errorMessage(error))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [refreshKey])

  useEffect(() => {
    const media = window.matchMedia('(max-width: 960px)')
    const change = () => { setCompactNavigation(media.matches); setNavigationOpen(false) }
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])

  useEffect(() => {
    if (!dirtyIds.size && !outcomeChanges) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', beforeUnload)
    return () => window.removeEventListener('beforeunload', beforeUnload)
  }, [dirtyIds.size, outcomeChanges])

  useEffect(() => () => { saveController.current?.abort(); generationController.current?.abort(); studioController.current?.abort() }, [])

  function retainBlueprint(blueprint: Blueprint, status: 'saved' | 'dirty') {
    assertBlueprint(blueprint)
    setBlueprints(current => current.some(item => item.id === blueprint.id) ? current.map(item => item.id === blueprint.id ? blueprint : item) : [...current, blueprint])
    setPersistence(current => updateBlueprintPersistence(current, blueprint.id, status))
    if (status === 'saved') setBlueprintRevisions(current => retainRevisions(current, [blueprint]))
  }

  function adoptBlueprint(blueprint: Blueprint, status: 'saved' | 'dirty') {
    retainBlueprint(blueprint, status)
    navigate({ view: 'blueprint', blueprint: { id: blueprint.id, version: blueprint.version }, nodeId: blueprint.nodes[0]?.id })
    setMobilePane('map')
    setSearch('')
    setDomainFilter('all')
    setStatusFilter('all')
    setOriginFilter('all')
    setSourcesOpen(false)
  }

  function observeJob(next: GenerationJob) {
    if (!next.id || !['queued', 'running', 'succeeded', 'failed'].includes(next.status) || typeof next.stage !== 'string') throw new Error('The API returned an invalid generation job.')
    setJob(next)
    setObservations(current => {
      const last = current.at(-1)
      return last?.stage === next.stage && last.status === next.status ? current : [...current, { status: next.status, stage: next.stage, updatedAt: next.updatedAt }].slice(-24)
    })
    if (next.status === 'succeeded') {
      if (!next.blueprint) throw new Error('The server marked the job succeeded but returned no blueprint.')
      if (!completedJobs.current.has(next.id)) {
        retainBlueprint(next.blueprint, 'saved')
        completedJobs.current.add(next.id)
        setGeneratedBlueprint(next.blueprint)
      }
      setMonitoring(false)
    } else if (next.status === 'failed') setMonitoring(false)
  }

  const receiveJob = useEffectEvent(observeJob)
  useEffect(() => {
    if (!job || !monitoring || !['queued', 'running'].includes(job.status)) return
    const controller = new AbortController()
    const jobId = job.id
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const next = await requestJson<GenerationJob>(`/api/jobs/${encodeURIComponent(jobId)}`, { signal: controller.signal })
        if (controller.signal.aborted) return
        if (next.id !== jobId) throw new Error('The returned job ID does not match the monitored job.')
        receiveJob(next)
        if (next.status === 'queued' || next.status === 'running') timer = setTimeout(() => void poll(), 1600)
      } catch (error) {
        if (!controller.signal.aborted) { setGenerationError(`Monitoring interrupted: ${errorMessage(error)}`); setMonitoring(false) }
      }
    }
    timer = setTimeout(() => void poll(), 1000)
    return () => { clearTimeout(timer); controller.abort() }
    // oxlint-disable-next-line react/exhaustive-deps -- polling restarts when the job or its status changes, not each time the job is observed again
  }, [job?.id, job?.status, monitoring])

  function selectBlueprint(blueprint: Blueprint, process?: ManagedProcess) {
    if (process) setProcessRevisions(current => retainRevisions(current, [process]))
    const current = contextRef.current
    const nodeId = sameRevision(current.blueprint, blueprint) && sameRevision(current.process, process) ? current.nodeId ?? blueprint.nodes[0]?.id : blueprint.nodes[0]?.id
    navigate(buildDesignContext({ view: 'blueprint', blueprint: { id: blueprint.id, version: blueprint.version }, process: process ? { id: process.id, version: process.version } : undefined, nodeId }, blueprint))
    setMobilePane('map')
  }

  function startProcessFromTemplate(blueprint: Blueprint) {
    if (!savedIds.has(blueprint.id) || dirtyIds.has(blueprint.id)) {
      setSaveError('Save this blueprint before using it for a process. No process was created.')
      return
    }
    setNewProcessRequest({ id: crypto.randomUUID(), blueprint })
    navigate({ view: 'processes' }, false, true)
  }

  function openWorkflows(blueprint: Blueprint, process: ManagedProcess) {
    if (process.blueprintId !== blueprint.id) { setSaveError('Workflows were not opened: this process is not associated with the requested blueprint.'); return }
    setProcessRevisions(current => retainRevisions(current, [process]))
    const current = contextRef.current
    navigate({ view: 'workflows', blueprint: { id: blueprint.id, version: blueprint.version }, process: { id: process.id, version: process.version },
      nodeId: sameRevision(current.blueprint, blueprint) && sameRevision(current.process, process) ? current.nodeId : undefined })
  }

  function openWorkflow(blueprint: Blueprint, process: ManagedProcess, workflow: WorkflowLink) {
    const identity = studioWorkflowIdentity(workflow.url)
    const registered = identity && process.workflows.some(candidate => {
      const candidateIdentity = studioWorkflowIdentity(candidate.url)
      return candidateIdentity?.environmentId === identity.environmentId && candidateIdentity.workflowId === identity.workflowId
        && candidate.blueprintVersion === blueprint.version
    })
    if (process.blueprintId !== blueprint.id || workflow.blueprintVersion !== blueprint.version || !identity || !registered) {
      setSaveError('Workflow was not opened: its identity and source revision must match this exact process and blueprint context.')
      return
    }
    setProcessRevisions(current => retainRevisions(current, [process]))
    const current = contextRef.current
    navigate({ view: 'workflow', blueprint: { id: blueprint.id, version: blueprint.version }, process: { id: process.id, version: process.version }, workflow: identity,
      nodeId: sameRevision(current.blueprint, blueprint) && sameRevision(current.process, process) ? current.nodeId : undefined })
  }

  function selectBlueprintRevision(version: number, workflows = false) {
    const current = contextRef.current
    if (!current.blueprint || !Number.isSafeInteger(version) || version < 1 || workflows && !current.process) return
    navigate({ ...current, view: workflows || current.view === 'workflow' ? 'workflows' : current.view,
      blueprint: { id: current.blueprint.id, version }, workflow: undefined, nodeId: undefined })
  }

  async function createStudioDraft(process: ManagedProcess, retainedJobId?: string, preflight?: GenerationPreflight) {
    const blueprint = preflight ? resolveRevision(blueprints, { id: preflight.blueprintId, version: preflight.blueprintVersion }) : undefined
    if (!retainedJobId && (!blueprint || dirtyIds.has(blueprint.id))) throw new Error('Save the current process blueprint before creating its Copilot Studio draft.')
    if (!retainedJobId && (!preflight || !preflightAllowsCreation(preflight) || preflight.processId !== process.id || preflight.processVersion !== process.version || preflight.blueprintId !== process.blueprintId)) throw new Error('A confirmed preflight for the exact process and blueprint revision is required.')
    if (running || submitting || studioCreationRef.current?.pending) throw new Error('Wait for the active native operation to finish or recheck its status.')
    const controller = new AbortController()
    studioController.current = controller
    let operation: ProcessCatalogCreationState = {
      processId: process.id, pending: true, monitoring: true, startedAt: preflight?.checkedAt ?? new Date().toISOString(), jobId: retainedJobId,
      ...(!retainedJobId ? { processVersion: process.version, blueprintId: blueprint!.id, blueprintVersion: blueprint!.version } : {}),
      message: retainedJobId ? 'Verifying the exact retained Copilot Studio draft.' : `Checking target access before creating ${preflight!.includedRoles.length} tool-free review role(s). ${preflight!.omittedControls.length} business-control steps are omitted.`,
    }
    setStudioCreation(operation)
    let responseReceived = false
    let terminal = false
    try {
      const response = await requestJson<unknown>(retainedJobId ? `/api/studio-drafts/${encodeURIComponent(retainedJobId)}/verify` : '/api/studio-drafts', {
        method: 'POST', body: JSON.stringify(retainedJobId ? {} : { processId: process.id, processVersion: process.version, blueprintVersion: blueprint!.version, ...(preflight?.preflightToken ? { preflightToken: preflight.preflightToken } : {}) }), signal: controller.signal,
      })
      responseReceived = true
      let nativeJob = studioDraftJobSchema.parse(response)
      const id = nativeJob.id
      for (let observation = 0; observation < 600; observation += 1) {
        controller.signal.throwIfAborted()
        operation = studioOperationFromJob(operation, nativeJob)
        terminal = nativeJob.status === 'failed' || nativeJob.status === 'succeeded'
        setStudioCreation(operation)
        if (nativeJob.status === 'failed') throw new Error(nativeJob.error ?? 'Native authoring did not complete. Inspect any retained draft before retrying.')
        if (nativeJob.status === 'succeeded') {
          setStudioCreation({ ...operation, message: `Copilot Studio review draft verified for blueprint v${nativeJob.blueprintVersion}. ${nativeJob.unconfiguredNodeIds.length} business-control steps remain unconfigured; nothing ran or published.` })
          return
        }
        await new Promise(resolve => setTimeout(resolve, 1200))
        controller.signal.throwIfAborted()
        nativeJob = studioDraftJobSchema.parse(await requestJson<unknown>(`/api/studio-drafts/${encodeURIComponent(id)}`, { signal: controller.signal }))
      }
      throw new Error('Monitoring paused. The server may still be authoring; inspect retained history before another creation.')
    } catch (error) {
      if (controller.signal.aborted) return
      const rejected = !responseReceived && error instanceof ApiResponseError && !!error.code && (error.status >= 400 && error.status < 500 || error.status === 503)
      setStudioCreation({ ...operation, pending: rejected ? false : terminal ? operation.pending : true, monitoring: false,
        message: rejected ? 'The API rejected this request before enqueue. A new attempt requires fresh preflight and confirmation.' : 'The operation needs reconciliation before another creation.',
        error: rejected || terminal ? errorMessage(error) : 'The request outcome is unknown. The server may still be authoring. Recheck operation status; do not submit a new creation.',
      })
      throw error
    } finally {
      if (studioController.current === controller) studioController.current = null
    }
  }

  function setStudioCreation(next: ProcessCatalogCreationState | undefined) {
    studioCreationRef.current = next
    try {
      if (next?.pending) window.sessionStorage.setItem(pendingStudioKey, JSON.stringify(next))
      else window.sessionStorage.removeItem(pendingStudioKey)
    } catch {
      setNotice('Operation status could not be retained across reloads. Keep this workspace open until reconciliation completes.')
    }
    storeStudioCreation(next)
  }

  function stopStudioMonitoring(processId: string) {
    const current = studioCreationRef.current
    if (!current?.pending || current.processId !== processId) return
    studioController.current?.abort()
    setStudioCreation({ ...current, monitoring: false, rechecking: false, message: 'Monitoring stopped. The server job may still be running; it was not cancelled.' })
  }

  async function recheckStudioStatus() {
    const current = studioCreationRef.current
    if (!current?.pending || current.rechecking) return
    studioController.current?.abort()
    const controller = new AbortController()
    studioController.current = controller
    setStudioCreation({ ...current, monitoring: false, rechecking: true, error: undefined, message: 'Checking persisted history and worker availability. No creation will be submitted.' })
    try {
      const reconciled = await recheckStudioOperation({ ...current, monitoring: false }, controller.signal)
      if (!controller.signal.aborted) setStudioCreation(reconciled)
    } catch (error) {
      if (!controller.signal.aborted) setStudioCreation({ ...current, pending: true, monitoring: false, rechecking: false, error: `Operation status remains unknown. ${errorMessage(error)}`, message: 'No new creation is allowed until the operation can be reconciled.' })
    } finally {
      if (studioController.current === controller) studioController.current = null
    }
  }

  function reconcileStudioHistory(history: ProcessHistory) {
    const current = studioCreationRef.current
    if (!current?.pending || !current.jobId || current.monitoring || current.rechecking) return
    const retained = history.jobs.find(job => job.id === current.jobId && job.processId === current.processId)
    if (!retained) return
    try { setStudioCreation(studioOperationFromJob(current, retained)) }
    catch (error) { setStudioCreation({ ...current, pending: true, error: errorMessage(error) }) }
  }

  function openSources(id?: string) {
    setSourceBlueprint(selected)
    setSourcesMode('inspect')
    setSourceId(id)
    setSourcesOpen(true)
  }

  function stageSources() {
    if (!sourceBlueprint || running || submitting) return
    requestGenerationReplacement({ request: { name: sourceBlueprint.name, domain: sourceBlueprint.domain, documents: structuredClone(sourceBlueprint.sources) } })
  }

  function openGenerationInputs() {
    setSourcesMode('stage')
    setSourceId(undefined)
    setSourcesOpen(true)
  }

  function newBlueprint() {
    if (running || submitting) { openGenerationInputs(); return }
    requestGenerationReplacement({ request: { name: '', domain: 'Operations', documents: [] } })
  }

  function selectCatalogEntry(request: GenerationRequest) {
    requestGenerationReplacement({ request, sourceId: request.documents[0]?.id, fromCatalog: true })
  }

  function requestGenerationReplacement(next: GenerationReplacement) {
    if (running || submitting) return
    if (generationReplacementNeeded(generationRequest, sourceTextDraft, next.request)) { setGenerationReplacement(structuredClone(next)); return }
    replaceGenerationInputs(next)
  }

  function replaceGenerationInputs(next: GenerationReplacement) {
    if (running || submitting) return
    setGenerationRequest(next.request)
    setSourceTextDraft({ title: '', text: '', open: false })
    setSourcesMode('stage')
    setSourceId(next.sourceId)
    setJob(null)
    setObservations([])
    setGenerationError(null)
    setGenerationReplacement(null)
    if (next.fromCatalog) setCatalogOpen(false)
    setSourcesOpen(true)
  }

  function changeSourceRequest(request: GenerationRequest) {
    const documents = catalogNeedsDetails ? [...generationRequest.documents, ...request.documents] : request.documents
    const error = generationDocumentsError(documents)
    if (catalogNeedsDetails) {
      setGenerationRequest({ ...request, documents })
    } else setGenerationRequest(request)
    setGenerationError(error ?? null)
  }

  function applyNodeEdit(changes: ProcessNodeEdits) {
    if (!selected || !selectedNode || saving || blueprintReadOnly || contextError) return false
    const updated = updateProcessNode(selected, selectedNode.id, changes)
    if (updated === selected) return false
    setBlueprints(current => current.map(blueprint => blueprint.id === updated.id ? updated : blueprint))
    setPersistence(current => updateBlueprintPersistence(current, updated.id, 'dirty'))
    setNotice('This draft has unsaved edits. Previous blueprint review no longer applies.')
    setSaveError(null)
    return true
  }

  function addReviewAgentAfter(afterNodeId: string, purpose: AdvisoryPurpose) {
    if (!selected || saving || blueprintReadOnly || contextError) return false
    try {
      const { blueprint: updated, agentId } = addReviewAgent(selected, { afterNodeId, purpose })
      // The blueprint that is kept has to be one that can be saved, so a limit that only saving enforces is met here and changes nothing:
      // the persisted schema, and the size of the one request that saves it, in the form that a review would send.
      assertBlueprint(updated)
      if (!copyWithinJsonBudget({ ...updated, reviewStatus: 'reviewed' as const }, MAX_JSON_BYTES)) {
        throw new Error(`The blueprint would be larger than the ${MAX_JSON_BYTES / 1024} KiB that can be saved in one request.`)
      }
      setBlueprints(current => current.map(blueprint => blueprint.id === updated.id ? updated : blueprint))
      setPersistence(current => updateBlueprintPersistence(current, updated.id, 'dirty'))
      setNotice('A review agent was added after that step and is selected. This draft has unsaved edits. Previous blueprint review no longer applies.')
      setSaveError(null)
      navigate({ ...context, nodeId: agentId })
      return true
    } catch (error) {
      setSaveError(`No review agent was added. ${errorMessage(error)}`)
      return false
    }
  }

  async function saveBlueprint(blueprint: Blueprint, reviewed = false) {
    if (savingId || blueprintReadOnly || contextError) return
    setSaveError(null)
    const payload = { ...blueprint, reviewStatus: reviewed ? 'reviewed' as const : blueprint.reviewStatus }
    const controller = new AbortController()
    try {
      assertBlueprint(payload)
      if (reviewed && (blueprints.find(item => item.id === blueprint.id)?.version !== blueprint.version || dirtyIds.has(blueprint.id))) throw new Error('The blueprint changed. Save and review the latest version before confirming review.')
      saveController.current = controller
      setSavingId(blueprint.id)
      const saved = await requestJson<Blueprint>('/api/blueprints', { method: 'POST', body: JSON.stringify(payload), signal: controller.signal })
      if (controller.signal.aborted) return
      assertBlueprint(saved)
      if (saved.id !== blueprint.id) throw new Error('The server returned a different blueprint ID; local changes have been retained.')
      setBlueprints(current => current.map(item => item.id === saved.id ? saved : item))
      setBlueprintRevisions(current => retainRevisions(current, [saved]))
      setPersistence(current => updateBlueprintPersistence(current, saved.id, 'saved'))
      if (sameRevision(contextRef.current.blueprint, blueprint)) navigate({ ...contextRef.current, blueprint: { id: saved.id, version: saved.version } })
      setNotice(reviewed && saved.reviewStatus === 'reviewed' ? `Your blueprint review was saved for version ${saved.version}. No business action was approved.` : `Version ${saved.version} saved to the server.`)
      setReviewTarget(null)
    } catch (error) {
      if (!controller.signal.aborted) setSaveError(`Could not save ${blueprint.name}: ${errorMessage(error)}`)
    } finally {
      if (!controller.signal.aborted) setSavingId(null)
    }
  }

  async function generate(request = generationRequest) {
    if (!capabilities?.generatorReady || connectionError || submitting || running) return
    if (studioCreationRef.current?.pending) { setGenerationError('Reconcile the active Copilot Studio operation before starting another native operation.'); return }
    const inputError = generationDocumentsError(request.documents)
    if (inputError) { setGenerationError(inputError); return }
    if (request.documents.some(isCatalogMetadata) && !catalogProcessDocuments(request).length) { setGenerationError('Process details required.'); return }
    const controller = new AbortController()
    generationController.current = controller
    setSubmitting(true)
    setGenerationError(null)
    setJob(null)
    setObservations([])
    try {
      const queued = await requestJson<GenerationJob>('/api/jobs', { method: 'POST', body: JSON.stringify({ ...request, name: request.name.trim(), domain: request.domain.trim() }), signal: controller.signal })
      if (!controller.signal.aborted) { setMonitoring(true); observeJob(queued) }
    } catch (error) {
      if (!controller.signal.aborted) setGenerationError(errorMessage(error))
    } finally {
      if (!controller.signal.aborted) setSubmitting(false)
    }
  }

  function extractSteps() {
    try {
      if (catalogNeedsDetails) throw new Error('Process details required.')
      const extracted = extractLocalBlueprint(catalogMetadata.length ? { ...generationRequest, documents: catalogProcessDocuments(generationRequest) } : generationRequest)
      adoptBlueprint(catalogMetadata.length ? { ...extracted, sources: [...extracted.sources, ...catalogMetadata] } : extracted, 'dirty')
      setNotice(extracted.summary.endsWith(commentNotice) ? commentNotice : 'Steps extracted using the deterministic local-parser. No AI was called. This draft has not been saved.')
      setGenerationError(null)
    } catch (error) { setGenerationError(errorMessage(error)) }
  }

  function exportBlueprint(format: 'mermaid' | 'json' | 'report') {
    if (!selected) return
    try {
      const name = `${filenameStem(selected.name)}-v${selected.version}`
      if (format === 'mermaid') downloadText(`${name}.mmd`, toMermaid(selected), 'text/plain')
      else if (format === 'report') downloadText(`${name}-report.html`, buildBlueprintReport(selected, { generatedAt: new Date().toISOString() }), 'text/html')
      else downloadText(`${name}-authoring-pack.json`, JSON.stringify(buildAuthoringPack(selected), null, 2))
      setNotice({
        mermaid: 'Mermaid source downloaded.',
        report: 'HTML report downloaded. Open it in a browser and print it to PDF to share it. It describes this blueprint and is not an approval.',
        json: 'JSON authoring pack downloaded. This is an authoring reference, not a native import ZIP or deployed workflow.',
      }[format])
    } catch (error) { setSaveError(errorMessage(error)) }
  }

  async function exportBlueprintDocx() {
    if (!docxExportTarget || docxExporting) return
    if (docxIncludeEconomics && docxExportTarget.creditErrors.length > 0) return
    const target = docxExportTarget
    setDocxExporting(true)
    try {
      const { buildBlueprintDocxReport } = await import('./domain/report-docx')
      const bytes = await buildBlueprintDocxReport(target.blueprint, {
        generatedAt: new Date().toISOString(),
        includeEconomics: docxIncludeEconomics && target.creditErrors.length === 0,
        includeDraftState: docxIncludeDraftState,
        process: target.process,
        creditAssumptions: target.creditAssumptions,
      })
      downloadBytes(
        `${filenameStem(target.blueprint.name)}-v${target.blueprint.version}-report.docx`,
        bytes,
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      )
      setDocxExportTarget(null)
      setNotice('Word report (.docx) downloaded. It describes this blueprint and is not an approval or record of execution.')
    } catch (error) {
      setSaveError(errorMessage(error))
    } finally {
      setDocxExporting(false)
    }
  }

  async function exportProcessKit() {
    if (!selected || kitBuilding) return
    const revisionInputs = creditInputsByRevision[`${selected.id}@${selected.version}`]
    const parsed = revisionInputs ? parseCreditSimulationInputs(revisionInputs) : undefined
    const creditErrors = parsed ? Object.values(parsed.errors).filter((value): value is string => !!value) : []
    if (creditErrors.length > 0) {
      setSaveError(`Decision Lab credit simulation inputs for this blueprint revision have validation errors (${creditErrors.join(' ')}). Fix them in Decision Lab before building a process kit. Invalid inputs are not replaced with defaults.`)
      return
    }
    setKitBuilding(true)
    try {
      const [{ buildProcessKit }, { zipProcessKit }] = await Promise.all([import('./domain/process-kit'), import('./domain/process-kit-zip')])
      const kit = await buildProcessKit(selected, { process: selectedProcess, creditAssumptions: parsed?.assumptions, builtAt: new Date().toISOString() })
      downloadBytes(`${filenameStem(selected.name)}-v${selected.version}-process-kit.zip`, await zipProcessKit(kit), 'application/zip')
      setNotice('Process kit (.zip) downloaded. It was built in your browser from this version and nothing was sent anywhere. The prompts and the skill are drafts that nobody has reviewed, and the cost and the value are modeled.')
    } catch (error) {
      setSaveError(errorMessage(error))
    } finally {
      setKitBuilding(false)
    }
  }

  async function exportBusinessSkill() {
    if (!selected || skillBuilding) return
    setSkillBuilding(true)
    try {
      const { packageAgentSkill } = await import('./domain/business-skill-package')
      const skill = await packageAgentSkill(selected)
      downloadBytes(skill.fileName, skill.bytes, 'application/zip')
      setNotice(`Business skill (.skill) downloaded. It was built in your browser from this version and nothing was sent anywhere. ${skill.leftOut.join(' ')}`)
    } catch (error) {
      setSaveError(errorMessage(error))
    } finally {
      setSkillBuilding(false)
    }
  }

  function openOutcomeScorecard(blueprint: Blueprint, process: ManagedProcess) {
    if (!savedIds.has(blueprint.id) || dirtyIds.has(blueprint.id) || catalogWorkspace.drafts.some(draft => draft.process.id === process.id)) {
      setNotice('Save or discard the process and blueprint edits before opening their measurement context.')
      return
    }
    setOutcomeTarget({ blueprint, process })
  }

  const designContext = buildDesignContext(context, selected)
  const homeSessionTasks: HomeSessionTask[] = [
    ...catalogWorkspace.drafts.map(draft => ({
      id: `process-${draft.process.id}`, title: draft.process.name || 'Untitled process', detail: draft.isNew ? 'New process / unsaved session draft' : `Process v${draft.process.version} / unsaved changes`,
      open: () => {
        setProcessRevisions(current => retainRevisions(current, [draft.process]))
        navigate({ view: 'processes', process: { id: draft.process.id, version: draft.process.version }, blueprint: draft.blueprint })
      },
    })),
    ...blueprints.filter(blueprint => dirtyIds.has(blueprint.id)).map(blueprint => ({
      id: `blueprint-${blueprint.id}`, title: blueprint.name, detail: `Blueprint v${blueprint.version} / unsaved changes`,
      open: () => selectBlueprint(blueprint),
    })),
  ]
  if (generationRequest.documents.length || sourceTextDraft.title || sourceTextDraft.text || running || submitting || generationError || job?.status === 'failed') {
    homeSessionTasks.push({ id: 'generation-inputs', title: `Generation inputs: ${generationRequest.name}`, detail: generationError ?? (job?.status === 'failed' ? 'Recorded generation failed' : running || submitting ? 'Generation in progress' : `${generationRequest.documents.length} staged documents / current session`), open: openGenerationInputs })
  }
  if (studioCreation?.pending || studioCreation?.error) {
    homeSessionTasks.push({ id: 'native-operation', title: 'Copilot Studio operation', detail: studioCreation.error ?? 'Operation outcome requires reconciliation', open: () => navigate({ view: 'processes' }) })
  }
  for (const [key, session] of Object.entries(outcomeSessions)) {
    if (!session.changed) continue
    const process = resolveRevision(processRevisions, { id: session.plan.context.processId, version: session.plan.context.processRevision.version })
    const blueprint = resolveRevision(blueprintRevisions, { id: session.plan.context.blueprintRevision.blueprintId, version: session.plan.context.blueprintRevision.version })
    if (process && blueprint) homeSessionTasks.push({ id: `outcome-${key}`, title: `Measurement plan: ${process.name}`, detail: 'Session draft / baseline review required', open: () => openOutcomeScorecard(blueprint, process) })
  }
  const breadcrumbs: { label: string; target?: NavigationContext }[] = []
  if (independentView(view)) {
    breadcrumbs.push({ label: view === 'home' ? 'Home' : view === 'demo' ? 'Guided demo' : view === 'observations' ? 'Workspace observations' : 'Templates' })
  } else {
    breadcrumbs.push({ label: context.process || catalogView ? 'Processes' : 'Templates', target: { view: context.process || catalogView ? 'processes' : 'templates' } })
    if (context.process) breadcrumbs.push({ label: `${selectedProcess?.name || context.process.id} (v${context.process.version})`, target: { ...context, view: 'processes', workflow: undefined, nodeId: undefined } })
    if (blueprintContextView) {
      breadcrumbs.push({ label: context.blueprint ? `Blueprint v${context.blueprint.version}` : 'Blueprint', target: designContext })
      if (view === 'decision-lab') breadcrumbs.push({ label: 'Decision Lab' })
      if (view === 'workflows' || view === 'workflow') breadcrumbs.push({ label: 'Workflows', target: context.process && context.blueprint ? { ...context, view: 'workflows', workflow: undefined } : undefined })
      if (view === 'workflow') breadcrumbs.push({ label: selectedWorkflow?.name ?? 'Workflow unavailable' })
    }
  }

  const workspaceNavigation = <nav id="workspace-navigation" className="workspace-navigation" aria-label="Workspace navigation">
    {fromPortfolio ? <div className="navigation-primary">{portfolioMenu.filter(item => item.group !== 'utilities').map(({page, icon:Icon, group}) => <a key={page} data-group={group} aria-label={menuLabel(page)} title={menuLabel(page)} href={'?view=portfolio&section=' + encodeURIComponent(page)}><Icon size={18}/><span>{menuLabel(page)}</span></a>)}</div> : <>
    <div className="navigation-primary">{views.map(item => <a key={item.id} href={navigationSearch({ view: item.id }, window.location.search)} aria-label={item.label} title={navigationCollapsed && !compactNavigation ? item.label : undefined} aria-current={activeWorkspace === item.id ? 'page' : undefined} onClick={event => followNavigation(event, { view: item.id })}><item.icon size={19} aria-hidden="true" /><span>{item.label}</span></a>)}</div>
    <div className="navigation-secondary"><p>Workspace</p><a href={navigationSearch({ view: 'observations' }, window.location.search)} aria-label="Observations" title={navigationCollapsed && !compactNavigation ? 'Observations' : undefined} aria-current={view === 'observations' ? 'page' : undefined} onClick={event => followNavigation(event, { view: 'observations' })}><FileCheck2 size={18} aria-hidden="true" /><span>Observations</span></a></div></>}
  </nav>

  return (
    <div className={`app-layout${navigationCollapsed && !compactNavigation ? ' navigation-collapsed' : ''}`} onKeyDown={trapNavigationFocus}>
      <a href="#workbench" className="skip-link">Skip to workbench</a>
      {!compactNavigation && <aside className="app-sidebar"><div className="navigation-header"><div className="navigation-brand"><Workflow size={22} aria-hidden="true" /><span>Process workspace</span></div><IconButton label={navigationCollapsed ? 'Expand navigation' : 'Collapse navigation'} aria-expanded={!navigationCollapsed} aria-controls="workspace-navigation" onClick={toggleNavigationCollapsed}>{navigationCollapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}</IconButton></div>{workspaceNavigation}<div className="navigation-footer"><span className="status-dot" aria-hidden="true" /><span>{serverLoaded ? connectionError ? 'Last server snapshot' : 'Server workspace' : loading ? 'Loading workspace' : 'Workspace unavailable'}</span></div></aside>}
      <div className="app-frame">
        <header className="app-header">{compactNavigation && <button ref={navigationTrigger} type="button" className="icon-button mobile-menu-toggle" aria-label="Open navigation" title="Open navigation" aria-haspopup="dialog" aria-expanded={navigationOpen} aria-controls={navigationOpen ? 'workspace-navigation' : undefined} onClick={() => setNavigationOpen(true)}><Menu size={21} /></button>}<div className="product-title"><h1>Company <span>Composer</span></h1><p>Operations workspace</p><span className="mobile-configuration-status" role="status"><span className="status-dot" aria-hidden="true" />{connectionStatus}</span></div><div className="app-header-actions"><Badge dot>{connectionStatus}</Badge>{(view === 'templates' || view === 'blueprint' && !context.process) && <button className="button button-primary" aria-label="New blueprint" title="New blueprint" onClick={newBlueprint}><Plus size={17} /><span>New blueprint</span></button>}</div></header>
        <div className="workbench-layout">
          <main id="workbench" className="workbench" tabIndex={-1}>
            <nav className="app-breadcrumb" aria-label="Breadcrumb"><ol>{breadcrumbs.map((breadcrumb, index) => <li key={`${index}-${breadcrumb.label}`}>{index > 0 && <ChevronRight size={14} aria-hidden="true" />}{index < breadcrumbs.length - 1 && breadcrumb.target ? <a href={navigationSearch(breadcrumb.target, window.location.search)} onClick={event => followNavigation(event, breadcrumb.target!)}>{breadcrumb.label}</a> : <span aria-current={index === breadcrumbs.length - 1 ? 'page' : undefined}>{breadcrumb.label}</span>}</li>)}</ol></nav>
            {connectionError && view !== 'demo' && <div className="connection-banner" role="alert"><CircleAlert size={16} /><span><strong>{serverLoaded ? 'API connection lost.' : 'Workspace unavailable.'}</strong> {connectionError} {serverLoaded ? 'Unsaved edits are retained; displayed records may be stale.' : 'No server records have been loaded.'}</span><button className="text-button" onClick={() => setRefreshKey(key => key + 1)} disabled={loading}><RefreshCw size={14} />Retry</button></div>}
            {contextError && <div className="inline-alert app-alert" role="alert"><CircleAlert size={16} /><span><strong>Requested context unavailable.</strong> {contextError} No other revision was substituted.</span><button className="text-button" onClick={() => { setRevisionLookup({ key: '', loading: false }); setProcessLookup({ key: '', loading: false }); setRefreshKey(key => key + 1) }}>Retry</button><button className="text-button" onClick={() => navigate({ view: 'processes' })}>Processes</button></div>}
            {contextLoading && <div className="context-loading" role="status"><LoaderCircle size={16} className="spin" />Loading exact requested revisions</div>}
            {notice && <div className="notice" role="status"><Check size={16} /><span>{notice}</span><IconButton label="Dismiss notice" onClick={() => setNotice(null)}><X size={14} /></IconButton></div>}
            {generatedBlueprint && <div className="notice generation-complete-notice" role="status"><Check size={16} /><span>{generatedBlueprint.name} is saved in Templates. No blueprint review has been recorded.</span><button className="text-button" onClick={() => { selectBlueprint(generatedBlueprint); setGeneratedBlueprint(null) }}><ArrowRight size={15} />Open blueprint</button><IconButton label="Dismiss generation completion" onClick={() => setGeneratedBlueprint(null)}><X size={14} /></IconButton></div>}
            {saveError && <div className="inline-alert app-alert" role="alert"><CircleAlert size={16} /><span>{saveError}</span><IconButton label="Dismiss workspace error" onClick={() => setSaveError(null)}><X size={14} /></IconButton></div>}
            {(running || submitting || generationError) && !sourcesOpen && <button className="job-banner" onClick={openGenerationInputs}>{running && monitoring || submitting ? <LoaderCircle size={15} className="spin" /> : <CircleAlert size={15} />}<span>{submitting ? 'Submitting generation request' : generationError ?? job?.stage}{running && !monitoring ? ' / monitoring paused' : ''}</span><ArrowRight size={15} /></button>}
            {view === 'home' && validContext && <HomeView processes={processes} blueprints={homeBlueprints} processRevisions={processRevisions} blueprintRevisions={blueprintRevisions} catalog={catalogWorkspace} blueprintLoaded={serverLoaded} blueprintLoading={loading} blueprintError={connectionError} recent={recentWork.entries} recentError={recentWork.error} sessionTasks={homeSessionTasks} outcomes={outcomeSessions} onOpenOutcomeScorecard={openOutcomeScorecard} onOpenSampleScorecard={() => setSampleScorecardOpen(true)} onOpenDemo={() => navigate({ view: 'demo' })} onNavigate={next => { setMobilePane('map'); navigate(next) }} onPin={key => saveRecentWork(toggleWorkPin(recentWork.entries, key))} onClearRecent={() => saveRecentWork(recentWork.entries.filter(entry => entry.pinned))} onRefresh={() => { setRefreshKey(current => current + 1); setCatalogRefresh(current => current + 1) }} />}
            {view === 'demo' && validContext && <LazyBoundary label="guided demo"><GuidedDemo onExit={() => navigate(demoReturnContext.current)} /></LazyBoundary>}
            {view === 'templates' && <section className="templates-view scroll-view" aria-labelledby="templates-title">
              <header className="templates-heading"><div><h2 id="templates-title">Templates <span className="count">{blueprints.length}</span></h2><p>Reusable blueprint records aligned to all {BPC_END_TO_END_AREAS.length} {BPC_RELEASE_LABEL} Dynamics 365 Business Process Catalog areas. No exclusive process ownership.</p></div><div className="tool-group template-tools">{lastWorkspaceContext.current.blueprint && <button className="text-button" onClick={() => setView('blueprint')}><ArrowRight size={14} />Return to blueprint</button>}<button className="button button-secondary" onClick={() => setCatalogOpen(true)} disabled={running || submitting}><FileSpreadsheet size={16} />Import catalog</button></div></header>
              <aside className="sister-tool-banner" aria-label="Cowork Cookbook companion catalog">
                <div>
                  <strong>Companion tool: Cowork Cookbook</strong>
                  <p>Use <a href={COWORK_COOKBOOK_URL} target="_blank" rel="noopener noreferrer">Cowork Cookbook</a> for interactive Copilot Cowork prompts and skills aligned to the same Dynamics 365 Business Process Catalog; use Company Composer when a process needs governed, repeatable Copilot Studio workflows. Independent community projects, not affiliated with or endorsed by Microsoft.</p>
                </div>
                <a className="button button-secondary" href={COWORK_COOKBOOK_URL} target="_blank" rel="noopener noreferrer">Open Cowork Cookbook<ArrowUpRight size={14} /></a>
              </aside>
              <div className="template-filters"><label className="search-field"><Search size={16} /><input type="search" aria-label="Search templates" placeholder="Search templates or BPC area" value={search} onChange={event => setSearch(event.target.value)} />{search && <IconButton label="Clear template search" onClick={() => setSearch('')}><X size={14} /></IconButton>}</label><label className="filter-select"><SlidersHorizontal size={14} /><select aria-label="Filter templates by BPC process area" value={bpcAreaFilter} onChange={event => setBpcAreaFilter(event.target.value)}><option value="all">All BPC areas ({BPC_END_TO_END_AREAS.length})</option>{BPC_END_TO_END_AREAS.map(area => <option key={area.bpcAreaId} value={area.bpcAreaId}>{area.bpcSequenceId ? `${area.bpcSequenceId.slice(0, 2)} · ` : 'New · '}{area.bpcAreaTitle}</option>)}</select></label><label className="filter-select"><SlidersHorizontal size={14} /><select aria-label="Filter templates by domain" value={domainFilter} onChange={event => setDomainFilter(event.target.value)}><option value="all">All domains</option>{domains.map(domain => <option key={domain} value={domain}>{domain}</option>)}</select></label><select className="status-filter" aria-label="Filter templates by review status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All review states</option><option value="draft">Draft templates</option><option value="reviewed">Reviewed templates</option><option value="source-gaps">Source reference gaps</option></select><select className="status-filter" aria-label="Filter templates by origin" value={originFilter} onChange={event => setOriginFilter(event.target.value)}><option value="all">All origins</option><option value="example">Example-based blueprints</option><option value="created">Created blueprints</option></select></div>
              <div className="template-results" role="status">{filtered.length} {query || domainFilter !== 'all' || bpcAreaFilter !== 'all' || statusFilter !== 'all' || originFilter !== 'all' ? 'matching' : 'available'} templates</div>
              <div className="template-list">{filtered.map(blueprint => <article className="template-card" key={blueprint.id} aria-label={blueprint.name}>
                <div className="template-card-heading"><GitBranch size={19} aria-hidden="true" /><span>{blueprint.bpc ? blueprint.bpc.bpcAreaTitle : blueprint.domain}</span>{blueprint.bpc && <Badge tone="neutral">{blueprint.bpc.bpcSequenceId ?? BPC_RELEASE_LABEL}</Badge>}<Badge tone={blueprint.reviewStatus === 'reviewed' ? 'success' : 'neutral'}>{blueprint.reviewStatus}</Badge></div>
                <h3><a href={navigationSearch({ view: 'blueprint', blueprint: { id: blueprint.id, version: blueprint.version }, nodeId: blueprint.nodes[0]?.id }, window.location.search)} onClick={event => followNavigation(event, { view: 'blueprint', blueprint: { id: blueprint.id, version: blueprint.version }, nodeId: blueprint.nodes[0]?.id })}>{blueprint.name}</a></h3><p>{blueprint.summary}</p>
                <div className="template-metadata"><span className="mono">v{blueprint.version}</span><span>{blueprint.nodes.length} steps</span><span>{blueprint.sources.length} sources</span>{blueprint.generator === 'curated' && <span>Example-based</span>}{dirtyIds.has(blueprint.id) && <span className="accent-text">Unsaved edits</span>}</div>
                <footer><span>{!savedIds.has(blueprint.id) || dirtyIds.has(blueprint.id) ? 'Save blueprint changes before use' : `Source blueprint v${blueprint.version}`}</span><button type="button" className="button button-secondary" disabled={!savedIds.has(blueprint.id) || dirtyIds.has(blueprint.id)} onClick={() => startProcessFromTemplate(blueprint)}><Plus size={15} />Use template</button></footer>
              </article>)}</div>
              {!filtered.length && <EmptyState icon={Search} title={loading && !blueprints.length ? 'Loading templates' : 'No matching templates'} action={<button className="text-button" onClick={() => { setSearch(''); setDomainFilter('all'); setBpcAreaFilter('all'); setStatusFilter('all'); setOriginFilter('all') }}>Clear filters<ArrowRight size={14} /></button>}>No template has been selected.</EmptyState>}
              <footer className="template-review-summary"><ShieldCheck size={16} /><span>{blueprints.filter(blueprint => blueprint.reviewStatus === 'reviewed').length} of {blueprints.length} templates reviewed. Review is not business approval.</span></footer>
            </section>}
            {(view === 'blueprint' || view === 'decision-lab') && selected && validContext && <header className="model-heading"><div className="model-heading-copy"><div className="eyebrow"><span>{selected.domain}</span><ChevronRight size={12} /><span>{selectedProcess ? 'Process blueprint' : 'Reusable template'}</span></div><h2 id="blueprint-title">{selected.name}</h2><p>{selected.summary}</p><div className="model-metadata"><Badge tone={selected.reviewStatus === 'reviewed' ? 'success' : 'accent'}>{selected.reviewStatus === 'reviewed' ? <CheckCheck size={12} /> : <GitBranch size={12} />}{selected.reviewStatus === 'reviewed' ? 'Blueprint reviewed' : 'Draft'}</Badge><span className="mono">v{selected.version}</span><span>{generatorLabels[selected.generator]}</span><span className="coverage"><Link2 size={13} />{coverage.covered}/{coverage.total} source-linked</span>{blueprintReadOnly && <Badge tone="warning">{currentBlueprintUnknown ? 'Current blueprint status unknown / read only' : 'Retained revision / read only'}</Badge>}</div></div></header>}
            {blueprintContextView && context.blueprint && <div className="blueprint-context-bar"><nav className="context-view-controls" aria-label="Blueprint views"><a href={navigationSearch(designContext, window.location.search)} aria-current={view === 'blueprint' ? 'page' : undefined} onClick={event => followNavigation(event, designContext)}><GitBranch size={16} />Design</a>{renderDecisionLab ? <a href={navigationSearch({ ...context, view: 'decision-lab', workflow: undefined }, window.location.search)} aria-current={view === 'decision-lab' ? 'page' : undefined} onClick={event => followNavigation(event, { ...context, view: 'decision-lab', workflow: undefined })}><FlaskConical size={16} />Decision Lab</a> : <button type="button" disabled title="Decision Lab is not connected. No scenario configured."><FlaskConical size={16} />Decision Lab</button>}{context.process && validContext ? <a href={navigationSearch({ ...context, view: 'workflows', workflow: undefined }, window.location.search)} aria-current={view === 'workflows' || view === 'workflow' ? 'page' : undefined} onClick={event => followNavigation(event, { ...context, view: 'workflows', workflow: undefined })}><Workflow size={16} />Workflows<span className="count">{workflowCount}</span></a> : <button type="button" disabled aria-describedby="template-association-note"><Workflow size={16} />Workflows</button>}</nav>{dirtyIds.has(context.blueprint.id) && !savedIds.has(context.blueprint.id) ? <span className="mono">New draft</span> : <BlueprintRevisionPicker key={context.blueprint.id} reference={context.blueprint} currentVersion={latestBlueprint?.version} retained={blueprintRevisions} disabled={!!savingId} onSelect={version => selectBlueprintRevision(version)} />}</div>}
            {blueprintContextView && (!context.process || !validContext) && <div className="template-association"><p id="template-association-note">{selected && validContext ? `Unbound template. Source blueprint v${selected.version}; a process association is required for workflows.` : contextLoading ? 'Workflows unavailable while the requested context is loading.' : 'Workflows unavailable for the requested context.'}{selected && !context.process && (!savedIds.has(selected.id) || dirtyIds.has(selected.id)) ? ' Save blueprint changes before use.' : ''}</p>{selected && validContext && !context.process && <button type="button" className="button button-secondary" disabled={!savedIds.has(selected.id) || dirtyIds.has(selected.id)} onClick={() => startProcessFromTemplate(selected)}><Plus size={15} />Use template</button>}</div>}
            {(view === 'blueprint' || view === 'decision-lab') && <section id="view-panel-blueprint" aria-label={view === 'blueprint' ? 'Blueprint design' : 'Decision Lab workspace'} className="blueprint-view">
              {selected && validContext ? <>
                {view === 'blueprint' ? <>
                <div className="model-command-bar"><div className="tool-group"><button className="button button-secondary" onClick={() => openSources()}><FileStack size={15} />Sources<span className="count">{selected.sources.length}</span></button><span className="toolbar-divider" /><IconButton label="Download Mermaid source (.mmd)" disabled={!validation?.valid} onClick={() => exportBlueprint('mermaid')}><FileCode2 size={17} /></IconButton><IconButton label="Download JSON authoring pack (not a native import ZIP)" disabled={!validation?.valid} onClick={() => exportBlueprint('json')}><FileJson size={17} /></IconButton><IconButton label="Download HTML report (print to PDF)" disabled={!validation?.valid} onClick={() => exportBlueprint('report')}><FileText size={17} /></IconButton><IconButton label="Export Word report (.docx)" disabled={!validation?.valid} onClick={() => {
                  const revisionKey = `${selected.id}@${selected.version}`
                  const revisionInputs = creditInputsByRevision[revisionKey]
                  const parsed = revisionInputs ? parseCreditSimulationInputs(revisionInputs) : undefined
                  const creditErrors = parsed ? Object.values(parsed.errors).filter((value): value is string => !!value) : []
                  setDocxIncludeEconomics(false)
                  setDocxIncludeDraftState(false)
                  setDocxExportTarget({
                    blueprint: selected,
                    process: selectedProcess,
                    creditAssumptions: parsed?.assumptions,
                    creditErrors,
                  })
                }}><FileCheck2 size={17} /></IconButton><IconButton label="Download process kit (.zip)" title={dirty || !savedIds.has(selected.id) ? 'Save this version before building a process kit' : 'Download process kit (.zip)'} disabled={!validation?.valid || kitBuilding || dirty || !savedIds.has(selected.id)} onClick={() => void exportProcessKit()}>{kitBuilding ? <LoaderCircle size={17} className="spin" /> : <Package size={17} />}</IconButton><IconButton label="Download business skill (.skill)" title={dirty || !savedIds.has(selected.id) ? 'Save this version before building a business skill' : 'Download business skill (.skill)'} disabled={!validation?.valid || skillBuilding || dirty || !savedIds.has(selected.id)} onClick={() => void exportBusinessSkill()}>{skillBuilding ? <LoaderCircle size={17} className="spin" /> : <BookOpenText size={17} />}</IconButton></div><div className="tool-group save-tools"><span className={`save-state ${dirty ? 'has-changes' : ''}`}>{dirty ? 'Unsaved edits' : currentBlueprintUnknown ? 'Current blueprint status unknown' : historical ? 'Retained revision' : savedIds.has(selected.id) ? 'Saved' : 'Unsaved draft'}</span><button className="button button-secondary" disabled={blueprintReadOnly || !!savingId || !validation?.valid || (!dirty && savedIds.has(selected.id))} onClick={() => void saveBlueprint(selected)}>{saving ? <LoaderCircle size={15} className="spin" /> : <Save size={15} />}<span>{saving ? 'Saving' : 'Save'}</span></button><button className="button button-primary review-button" disabled={blueprintReadOnly || dirty || !!savingId || !savedIds.has(selected.id) || !validation?.valid || selected.reviewStatus === 'reviewed'} title={dirty || !savedIds.has(selected.id) ? 'Save this version before blueprint review' : 'Record your explicit blueprint review, not business approval'} onClick={() => { setReviewAcknowledged(false); setReviewTarget(selected) }}><ShieldCheck size={15} /><span>{selected.reviewStatus === 'reviewed' ? 'Reviewed' : 'Mark reviewed'}</span></button></div></div>
                {validation && !validation.valid && <details className="validation-errors" open><summary><CircleAlert size={14} />{validation.errors.length} blueprint validation issues</summary><ul>{validation.errors.map((error, index) => <li key={index}>{error}</li>)}</ul></details>}
                <div className="mobile-pane-tabs" aria-label="Blueprint panel"><button aria-pressed={mobilePane === 'map'} onClick={() => setMobilePane('map')}><GitBranch size={15} />Process map</button><button ref={inspectorPaneTrigger} aria-pressed={mobilePane === 'inspector'} onClick={() => setMobilePane('inspector')}><SlidersHorizontal size={15} />Step inspector</button></div>
                <div className={`blueprint-content mobile-${mobilePane}`}><LazyBoundary label="process map"><BlueprintCanvas blueprint={selected} selectedId={selectedNode?.id ?? ''} onSelect={id => { navigate({ ...context, nodeId: id }); if (window.matchMedia('(max-width: 960px)').matches) { setMobilePane('inspector'); window.requestAnimationFrame(() => inspectorPaneTrigger.current?.focus()) } }} /></LazyBoundary>{selectedNode && <NodeInspector key={`${selected.id}-${selected.version}`} blueprint={selected} node={selectedNode} onApply={applyNodeEdit} onAddReviewAgent={addReviewAgentAfter} onSource={openSources} disabled={saving || blueprintReadOnly} />}</div>
                <footer className="model-bottom-bar"><span><ShieldCheck size={13} />{validation?.valid ? 'Structure validated' : 'Validation needs attention'}</span><span>Authoring reference <span aria-hidden="true">/</span> No execution implied</span><details className="model-assumptions"><summary>Assumptions <span className="count">{selected.assumptions.length}</span></summary><ul>{selected.assumptions.map((assumption, index) => <li key={index}>{assumption}</li>)}</ul></details></footer>
                </> : renderDecisionLab ? renderDecisionLab({
                  blueprint: selected,
                  process: selectedProcess,
                  creditInputs: creditInputsByRevision[`${selected.id}@${selected.version}`] ?? DEFAULT_CREDIT_SIMULATION_INPUTS,
                  onCreditInputsChange: next => {
                    const revisionKey = `${selected.id}@${selected.version}`
                    setCreditInputsByRevision(current => ({ ...current, [revisionKey]: next }))
                  },
                }) : <EmptyState icon={FlaskConical} title="Decision Lab is not connected">No scenario configured for this exact blueprint revision. Synthetic examples are separate from process outcomes.</EmptyState>}
              </> : <EmptyState icon={FolderOpen} title={contextError ? 'Requested revision unavailable' : contextLoading ? 'Loading requested context' : 'Choose a blueprint template'} action={!contextLoading && <a className="button button-secondary" href={navigationSearch({ view: 'templates' }, window.location.search)} onClick={event => followNavigation(event, { view: 'templates' })}><Library size={16} />Templates</a>}>{contextError ? 'The requested ID, revision, or node could not be restored. No sample or current revision has replaced it.' : contextLoading ? 'Only the exact requested revision will be shown.' : 'No blueprint is selected.'}</EmptyState>}
            </section>}
            {view === 'observations' && <section aria-labelledby="workspace-observations-title" className="scroll-view workspace-observations"><header className="workspace-observations-heading"><h2 id="workspace-observations-title">Workspace observations</h2><p>This native collection belongs to the workspace. It is not evidence for a selected process, blueprint revision, or case.</p><div className="tool-group"><Badge>{connectionError ? 'Configuration unknown' : capabilities?.generatorReady ? 'Generator configured' : 'Generator not configured'}</Badge><button className="button button-secondary" disabled={loading} onClick={() => setRefreshKey(key => key + 1)}><RefreshCw size={15} className={loading ? 'spin' : ''} />Refresh observations</button></div></header>
              {lastWorkspaceContext.current.blueprint && <button className="text-button" onClick={() => setView('blueprint')}><ArrowRight size={14} />Return to blueprint</button>}
              <LazyBoundary label="setup check"><SetupCheckPanel refreshToken={refreshKey} /></LazyBoundary>
              {capabilities?.mode === 'native-mcp' && <div className="evidence-view"><LazyBoundary label="Copilot Studio MCP panel"><StudioMcpPanel mode={capabilities.mode} /></LazyBoundary></div>}
              <div className="evidence-view"><div className="evidence-totals"><span><strong>{evidence.length}</strong> workspace records</span><span><strong>{evidence.filter(record => record.kind !== 'synthetic').length}</strong> non-synthetic observations</span></div>
                {connectionError && evidence.length > 0 && <div className="inline-alert" role="alert">Last successful response only. Current observation status is unknown.</div>}
                <div className="evidence-register"><nav className="evidence-record-list" aria-label="Workspace observation records">{evidence.map(record => <button key={record.id} className={`evidence-record ${record.id === observationId ? 'is-selected' : ''}`} aria-pressed={record.id === observationId} onClick={() => setObservationId(record.id)}><FileCheck2 size={20} /><span><Badge tone={record.kind === 'synthetic' ? 'warning' : 'neutral'}>{record.kind === 'native-node-test' ? 'Native node test' : record.kind === 'captured-erp' ? 'Captured ERP observation' : 'Synthetic record'}</Badge><strong>{record.title}</strong><time dateTime={record.observedAt}>{dateTime(record.observedAt)}</time></span></button>)}</nav>
                  {selectedObservation ? <section className="evidence-record-detail" aria-labelledby="workspace-record-title"><Badge>Workspace observation / not process-correlated</Badge><h3 id="workspace-record-title">{selectedObservation.title}</h3><div className="record-provenance"><span className="mono">{selectedObservation.id}</span><time dateTime={selectedObservation.observedAt}>{dateTime(selectedObservation.observedAt)}</time></div><dl className="evidence-details">{Object.entries(selectedObservation.details).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>)}</dl>{observedWorkflowUrl && <a className="text-button" href={observedWorkflowUrl} target="_blank" rel="noopener noreferrer">Open observed Copilot Studio workflow<ArrowRight size={14} /></a>}<div className="boundary-note">This record supports only the stated observation. It is not proof of end-to-end process execution, business approval, or a realized outcome.</div></section> : <EmptyState icon={FileCheck2} title={connectionError && !evidence.length ? 'Workspace observations unavailable' : evidence.length ? 'Select a workspace observation' : 'No workspace observations'}>{observationId ? 'The requested observation is no longer available. No other record was substituted.' : 'No process-correlated execution evidence is implied.'}</EmptyState>}
                </div>
              </div>
            </section>}
            {(catalogMounted || catalogView) && <div id="view-panel-processes" className="scroll-view process-catalog-panel" hidden={!catalogView || !validContext}><LazyBoundary label="process catalog"><ProcessCatalogView blueprints={blueprints} creationBlueprints={creationBlueprints} studioMode={capabilities?.mode} presentation={view === 'processes' ? context.process ? 'overview' : 'catalog' : view === 'workflows' || view === 'workflow' ? view : 'catalog'} workflow={validContext ? context.workflow : undefined} newProcessRequest={view === 'processes' && validContext ? newProcessRequest : undefined} selection={validContext ? context.process ?? null : null} contextProcess={validContext ? selectedProcess : undefined} contextBlueprint={validContext ? selected : undefined} onSelectProcess={selectProcess} onCatalogChange={receiveCatalog} onWorkspaceChange={setCatalogWorkspace} refreshRequest={catalogRefresh} onOpenBlueprint={selectBlueprint} onOpenOutcomeScorecard={openOutcomeScorecard} onBackToCatalog={() => navigate({ view: 'processes' })} onOpenWorkflows={openWorkflows} onOpenWorkflow={openWorkflow} onOpenWorkflowRevision={version => selectBlueprintRevision(version, true)} onCreateStudioDraft={(process, preflight) => createStudioDraft(process, undefined, preflight)} onVerifyStudioDraft={createStudioDraft} onStopMonitoring={stopStudioMonitoring} onRecheckOperation={() => void recheckStudioStatus()} onHistoryChange={reconcileStudioHistory} creationState={studioCreation} /></LazyBoundary></div>}
          </main>
        </div>
      </div>
      {compactNavigation && navigationOpen && <Modal title="Navigation" titleId="workspace-navigation-title" className="navigation-drawer" onClose={closeNavigation}>{workspaceNavigation}</Modal>}
      {catalogOpen && <LazyBoundary label="catalog importer" modalTitle="Import catalog" onClose={() => setCatalogOpen(false)}><CatalogPanel catalog={catalog} onCatalogChange={setCatalog} onSelect={selectCatalogEntry} onClose={() => setCatalogOpen(false)} /></LazyBoundary>}
      {outcomeTarget && <LazyBoundary label="outcome scorecard" modalTitle="Outcome scorecard" modalClassName="outcome-scorecard" onClose={() => setOutcomeTarget(null)}><OutcomeScorecard key={outcomeTargetKey} process={outcomeTarget.process} blueprint={outcomeTarget.blueprint} session={outcomeSessions[outcomeTargetKey]} onChange={session => setOutcomeSessions(current => ({ ...current, [outcomeTargetKey]: session }))} onClose={() => setOutcomeTarget(null)} /></LazyBoundary>}
      {sampleScorecardOpen && <LazyBoundary label="sample charts" modalTitle="Sample outcome scorecard" modalClassName="outcome-scorecard" onClose={() => setSampleScorecardOpen(false)}><SampleOutcomeScorecard onClose={() => setSampleScorecardOpen(false)} /></LazyBoundary>}
      {sourcesOpen && <div className={`catalog-source-context ${sourcesMode === 'stage' && catalogNeedsDetails ? 'catalog-metadata-only' : ''}`}><LazyBoundary label="sources drawer" modalTitle="Sources" modalClassName="source-drawer" onClose={() => setSourcesOpen(false)}><SourcesDrawer mode={sourcesMode} blueprint={sourceBlueprint} onStage={stageSources} request={catalogDrawerRequest(generationRequest)} reservedDocuments={catalogNeedsDetails ? catalogMetadata : undefined} textDraft={sourceTextDraft} onTextDraftChange={setSourceTextDraft} onRequestChange={changeSourceRequest} initialSourceId={sourcesMode === 'stage' && catalogNeedsDetails ? catalogMetadata[0].id : sourceId} referenceSource={sourcesMode === 'stage' && catalogNeedsDetails ? { ...catalogMetadata[0], title: 'Metadata only / Process details required' } : sourceBlueprint?.sources.find(source => source.id === sourceId)} capabilities={capabilities} connectionError={connectionError} job={job} observations={observations} requestError={generationError} submitting={submitting} monitoring={monitoring} onGenerate={() => void generate()} onExtract={extractSteps} onHostBlueprintGenerated={(draft,corrected) => { adoptBlueprint(draft, 'saved'); setSourcesOpen(false); setNotice((corrected?'A second answer passed validation in the same session. ':'')+'Verified draft blueprint generated by Copilot host helper agent and saved as v1. Review it before use.') }} onRetry={() => void generate(job?.request ?? generationRequest)} onMonitor={value => { setMonitoring(value); if (value) setGenerationError(null) }} onReconnect={() => setRefreshKey(key => key + 1)} onClose={() => setSourcesOpen(false)} /></LazyBoundary></div>}
      {generationReplacement && <Modal title="Replace generation inputs?" titleId="generation-replacement-title" onClose={() => setGenerationReplacement(null)}><div className="modal-body"><p>The current generation draft contains {generationRequest.documents.length} document(s){sourceTextDraft.title || sourceTextDraft.text ? ' and unfinished requirement text' : ''}. Replacing it removes these staged inputs, not retained blueprint sources.</p><p>{generationReplacement.request.documents.length ? `Replacement: ${generationReplacement.request.name}, ${generationReplacement.request.documents.length} document(s).` : 'Replacement: a new, empty generation draft.'}</p></div><footer className="modal-footer"><button className="button button-secondary" onClick={() => { setGenerationReplacement(null); openGenerationInputs() }}>Keep inputs</button><button className="button button-primary" disabled={running || submitting} onClick={() => replaceGenerationInputs(generationReplacement)}><RefreshCw size={15} />Replace inputs</button></footer></Modal>}
      {docxExportTarget && <Modal title="Export Word report (.docx)" titleId="docx-export-title" onClose={() => { if (!docxExporting) setDocxExportTarget(null) }}><div className="modal-body"><Badge tone="accent">Version {docxExportTarget.blueprint.version}</Badge><h3>{docxExportTarget.blueprint.name}</h3><p>Generates an accessible Word document locally in your browser with real headings, table header rows, source citations, and boundary notices. Nothing is sent to a remote service.</p><label className="review-acknowledgement"><input type="checkbox" checked={docxIncludeEconomics} onChange={event => setDocxIncludeEconomics(event.target.checked)} disabled={docxExporting || docxExportTarget.creditErrors.length > 0} /><span>Include Decision Lab Copilot Credit &amp; ROI projection (with stated assumptions)</span></label>{docxExportTarget.creditErrors.length > 0 && <div className="inline-alert" role="alert">Decision Lab credit simulation inputs for this blueprint revision have validation errors ({docxExportTarget.creditErrors.join(' ')}). Fix them in Decision Lab before including economics in the Word report; defaults will not be substituted.</div>}<label className="review-acknowledgement"><input type="checkbox" checked={docxIncludeDraftState} onChange={event => setDocxIncludeDraftState(event.target.checked)} disabled={docxExporting} /><span>Include Copilot Studio draft state and verified service revision</span></label></div><footer className="modal-footer"><button type="button" className="button button-secondary" onClick={() => setDocxExportTarget(null)} disabled={docxExporting}>Cancel</button><button type="button" className="button button-primary" onClick={() => void exportBlueprintDocx()} disabled={docxExporting || (docxIncludeEconomics && docxExportTarget.creditErrors.length > 0)}>{docxExporting ? <LoaderCircle size={15} className="spin" /> : <FileCheck2 size={15} />}<span>{docxExporting ? 'Exporting' : 'Download .docx'}</span></button></footer></Modal>}
      {reviewTarget && <Modal title="Record your blueprint review" titleId="review-title" onClose={() => { if (!savingId) setReviewTarget(null) }}><div className="modal-body"><Badge tone="accent">Version {reviewTarget.version}</Badge><h3>{reviewTarget.name}</h3><p>This records your review of this blueprint version. Any subsequent blueprint edit invalidates the review.</p><label className="review-acknowledgement"><input type="checkbox" checked={reviewAcknowledged} onChange={event => setReviewAcknowledged(event.target.checked)} disabled={!!savingId} /><span>I have reviewed the process steps, source references, roles, and assumptions for this version.</span></label><div className="boundary-note">Blueprint review is not business approval, authorization to write to ERP, or proof of execution.</div>{saveError && <div className="inline-alert" role="alert">{saveError}</div>}</div><footer className="modal-footer"><button className="button button-secondary" onClick={() => setReviewTarget(null)} disabled={!!savingId}>Cancel</button><button className="button button-primary" onClick={() => void saveBlueprint(reviewTarget, true)} disabled={!reviewAcknowledged || !!savingId}>{savingId ? <LoaderCircle size={16} className="spin" /> : <ShieldCheck size={16} />}Confirm blueprint review</button></footer></Modal>}
    </div>
  )
}

export default App
