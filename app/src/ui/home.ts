import { z } from 'zod'
import type { Blueprint } from '../domain/contracts'
import { studioWorkflowIdentity, type ManagedProcess } from '../domain/process-catalog'
import { independentView, navigationSearch, parseNavigation, type NavigationContext } from './navigation'

export const recentWorkKey = 'pbc.recent-work.v1'
export const recentWorkLimit = 12
export const homeRecentWorkLimit = 5
export const pinnedWorkLimit = 8

export type RecentWork = { context: NavigationContext; visitedAt: string; pinned: boolean }
export type HomeAttention = { id: string; title: string; detail: string; context: NavigationContext; action: string }

const revision = z.strictObject({ id: z.string().min(1).max(200), version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) })
const storedContext = z.strictObject({
  view: z.enum(['processes', 'blueprint', 'decision-lab', 'workflows', 'workflow']),
  process: revision.optional(), blueprint: revision.optional(), nodeId: z.string().min(1).max(200).optional(),
  workflow: z.strictObject({ environmentId: z.string().max(36), workflowId: z.string().max(36) }).optional(),
}).refine(context => {
  try { return !!(context.process || context.blueprint) && (!context.workflow || context.view === 'workflow') && !parseNavigation(navigationSearch(context)).error } catch { return false }
}, 'Recent work requires an exact workspace context.')
const storedHistory = z.strictObject({
  version: z.literal(1),
  entries: z.array(z.strictObject({ context: storedContext, visitedAt: z.iso.datetime(), pinned: z.boolean() })).max(recentWorkLimit + pinnedWorkLimit),
})

export function workKey(context: NavigationContext): string {
  return navigationSearch({ ...context, nodeId: undefined })
}

export function recentWorkForHome(entries: RecentWork[]): RecentWork[] {
  const latest = new Map<string, RecentWork>()
  for (const entry of [...entries].sort((left, right) => Date.parse(right.visitedAt) - Date.parse(left.visitedAt))) {
    const key = entry.context.process ? `process:${entry.context.process.id}` : `blueprint:${entry.context.blueprint!.id}`
    if (!latest.has(key)) latest.set(key, entry)
    if (latest.size === homeRecentWorkLimit) break
  }
  return [...latest.values()]
}

function limitWork(entries: RecentWork[]): RecentWork[] {
  const sorted = [...entries].sort((left, right) => Date.parse(right.visitedAt) - Date.parse(left.visitedAt))
  return [...sorted.filter(entry => entry.pinned).slice(0, pinnedWorkLimit), ...sorted.filter(entry => !entry.pinned).slice(0, recentWorkLimit)]
}

export function parseRecentWork(serialized: string | null): RecentWork[] {
  if (serialized === null) return []
  if (serialized.length > 30000) throw new Error('Recent work exceeds the local history limit.')
  const result = storedHistory.safeParse(JSON.parse(serialized))
  if (!result.success) throw new Error('Recent work could not be restored from this browser.')
  const entries = result.data.entries
  if (new Set(entries.map(entry => workKey(entry.context))).size !== entries.length) throw new Error('Recent work contains duplicate contexts.')
  return limitWork(entries)
}

export function recordRecentWork(entries: RecentWork[], context: NavigationContext, visitedAt: string): RecentWork[] {
  if (independentView(context.view) || !context.process && !context.blueprint) return entries
  const clean = storedContext.parse(context)
  const key = workKey(clean)
  const previous = entries.find(entry => workKey(entry.context) === key)
  return limitWork([{ context: clean, visitedAt: z.iso.datetime().parse(visitedAt), pinned: previous?.pinned ?? false }, ...entries.filter(entry => workKey(entry.context) !== key)])
}

export function toggleWorkPin(entries: RecentWork[], key: string): RecentWork[] {
  const target = entries.find(entry => workKey(entry.context) === key)
  if (!target || !target.pinned && entries.filter(entry => entry.pinned).length >= pinnedWorkLimit) return entries
  return limitWork(entries.map(entry => entry === target ? { ...entry, pinned: !entry.pinned } : entry))
}

export function serializeRecentWork(entries: RecentWork[]): string {
  return JSON.stringify(storedHistory.parse({ version: 1, entries: limitWork(entries) }))
}

export function processHomeContext(process: ManagedProcess, blueprint?: Blueprint, view: 'processes' | 'blueprint' | 'decision-lab' | 'workflows' = 'processes'): NavigationContext {
  const source = blueprint?.id === process.blueprintId ? { id: blueprint.id, version: blueprint.version } : undefined
  return { view: source ? view : 'processes', process: { id: process.id, version: process.version }, blueprint: source }
}

export function buildHomeSummary(processes: ManagedProcess[], blueprints: Blueprint[]) {
  const attention: HomeAttention[] = []
  const workflowIdentities = new Set<string>()
  for (const process of processes) {
    const blueprint = blueprints.find(candidate => candidate.id === process.blueprintId)
    for (const workflow of process.workflows) {
      const identity = studioWorkflowIdentity(workflow.url)
      if (identity) workflowIdentities.add(`${identity.environmentId}/${identity.workflowId}`)
    }
    if (!blueprint) {
      attention.push({ id: `${process.id}-source`, title: 'Blueprint unavailable', detail: process.name, context: processHomeContext(process), action: 'Open process' })
      continue
    }
    const otherVersions = process.workflows.filter(workflow => workflow.blueprintVersion !== blueprint.version)
    if (otherVersions.length) attention.push({
      id: `${process.id}-versions`, title: 'Workflow source differs', detail: `${process.name}: ${otherVersions.length} link(s) use another blueprint revision.`,
      context: processHomeContext(process, blueprint, 'workflows'), action: 'Review links',
    })
    if (blueprint.reviewStatus !== 'reviewed') attention.push({
      id: `${process.id}-review`, title: 'Blueprint review outstanding', detail: `${process.name} / blueprint v${blueprint.version}`,
      context: processHomeContext(process, blueprint, 'blueprint'), action: 'Review blueprint',
    })
  }
  return { processCount: processes.length, workflowCount: workflowIdentities.size, reviewedBlueprintCount: blueprints.filter(blueprint => blueprint.reviewStatus === 'reviewed').length, attention }
}