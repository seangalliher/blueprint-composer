export type WorkspaceView = 'home' | 'processes' | 'templates' | 'blueprint' | 'decision-lab' | 'workflows' | 'workflow' | 'observations' | 'demo'
export type RevisionReference = { id: string; version: number }
export type WorkflowReference = { environmentId: string; workflowId: string }
export type NavigationContext = {
  view: WorkspaceView
  process?: RevisionReference
  blueprint?: RevisionReference
  workflow?: WorkflowReference
  nodeId?: string
}
export type NavigationResult = { context: NavigationContext; error?: string }

const views = new Set<WorkspaceView>(['home', 'processes', 'templates', 'blueprint', 'decision-lab', 'workflows', 'workflow', 'observations', 'demo'])
const identifier = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,199}$/
const guid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const contextKeys = ['view', 'processId', 'processVersion', 'blueprintId', 'blueprintVersion', 'nodeId', 'environmentId', 'workflowId']

export function independentView(view: WorkspaceView): boolean {
  return view === 'home' || view === 'templates' || view === 'observations' || view === 'demo'
}

export function contextForView(current: NavigationContext, view: WorkspaceView, lastWorkspace: NavigationContext): NavigationContext {
  const next = independentView(view) ? { view } : { ...(independentView(current.view) ? lastWorkspace : current), view }
  return view === 'workflow' ? next : { ...next, workflow: undefined }
}

export function parseNavigation(search: string): NavigationResult {
  const params = new URLSearchParams(search)
  const view = params.get('view') ?? (params.has('processId') || params.has('blueprintId') ? 'processes' : 'home')
  const context: NavigationContext = { view: views.has(view as WorkspaceView) ? view as WorkspaceView : 'home' }
  try {
    if (!views.has(view as WorkspaceView)) throw new Error('This workspace view is unavailable.')
    if (contextKeys.some(key => params.getAll(key).length > 1)) throw new Error('The URL contains conflicting context values.')
    for (const kind of ['process', 'blueprint'] as const) {
      const id = params.get(`${kind}Id`)
      const value = params.get(`${kind}Version`)
      if (id === null && value === null) continue
      if (!id || !identifier.test(id) || !value || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
        throw new Error(`A valid ${kind} ID and exact positive revision are required.`)
      }
      context[kind] = { id, version: Number(value) }
    }
    const nodeId = params.get('nodeId')
    if (nodeId !== null) {
      if (!context.blueprint || !identifier.test(nodeId)) throw new Error('A node requires an exact blueprint revision and a valid node ID.')
      context.nodeId = nodeId
    }
    const environmentId = params.get('environmentId')
    const workflowId = params.get('workflowId')
    if (environmentId !== null || workflowId !== null) {
      if (context.view !== 'workflow' || !environmentId || !workflowId || !guid.test(environmentId) || !guid.test(workflowId)) {
        throw new Error('A workflow requires its exact environment and workflow identity.')
      }
      context.workflow = { environmentId: environmentId.toLowerCase(), workflowId: workflowId.toLowerCase() }
    }
    if ((context.view === 'workflows' || context.view === 'workflow') && (!context.process || !context.blueprint)) {
      throw new Error('Workflows require an exact process and blueprint revision.')
    }
    if (context.view === 'workflow' && !context.workflow) throw new Error('Choose an exact workflow identity.')
    return { context: independentView(context.view) ? { view: context.view } : context }
  } catch (error) {
    return { context: { view: context.view }, error: error instanceof Error ? error.message : 'The requested context is invalid.' }
  }
}

export function navigationSearch(context: NavigationContext, currentSearch = ''): string {
  const params = new URLSearchParams()
  const theme = new URLSearchParams(currentSearch).get('theme')
  if (theme === 'light' || theme === 'dark') params.set('theme', theme)
  if (new URLSearchParams(currentSearch).get('from') === 'portfolio') params.set('from', 'portfolio')
  params.set('view', context.view)
  for (const kind of ['process', 'blueprint'] as const) {
    const reference = independentView(context.view) ? undefined : context[kind]
    if (reference) {
      params.set(`${kind}Id`, reference.id)
      params.set(`${kind}Version`, String(reference.version))
    }
  }
  if (!independentView(context.view) && context.nodeId) params.set('nodeId', context.nodeId)
  if (context.view === 'workflow' && context.workflow) {
    params.set('environmentId', context.workflow.environmentId)
    params.set('workflowId', context.workflow.workflowId)
  }
  const search = `?${params.toString()}`
  const parsed = parseNavigation(search)
  if (parsed.error) throw new Error(parsed.error)
  return search
}

export function resolveRevision<Revision extends RevisionReference>(revisions: Revision[], reference?: RevisionReference): Revision | undefined {
  return reference ? revisions.find(revision => revision.id === reference.id && revision.version === reference.version) : undefined
}

export function sameRevision(left?: RevisionReference, right?: RevisionReference): boolean {
  return left?.id === right?.id && left?.version === right?.version
}
// Older portfolio editors linked back to a second workspace catalog. Preserve
// pinned records, malformed-link diagnostics and the standalone editor.
export function processMapReturn(search: string) {
  const query = new URLSearchParams(search)
  if (query.get('from') !== 'portfolio' || query.get('view') !== 'processes' ||
    query.getAll('from').length !== 1 || [...query.keys()].some(k=>!['from','view','theme'].includes(k)) ||
    parseNavigation(search).error) return undefined
  const target = new URLSearchParams({ view:'portfolio', section:'Portfolio' })
  const theme = query.get('theme')
  if (theme === 'light' || theme === 'dark') target.set('theme', theme)
  return '?'+target.toString()
}
