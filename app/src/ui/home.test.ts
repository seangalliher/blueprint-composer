import { describe, expect, it } from 'vitest'
import { getSeedBlueprints } from '../domain'
import { initialProcessCatalog } from '../domain/process-catalog'
import { buildHomeSummary, homeRecentWorkLimit, parseRecentWork, pinnedWorkLimit, processHomeContext, recentWorkForHome, recentWorkLimit, recordRecentWork, serializeRecentWork, toggleWorkPin, workKey, type RecentWork } from './home'
import { navigationSearch, type NavigationContext } from './navigation'

const when = '2026-09-12T12:00:00.000Z'
const context: NavigationContext = { view: 'blueprint', process: { id: 'equipment', version: 3 }, blueprint: { id: 'request', version: 5 }, nodeId: 'review' }

describe('browser-local recent work', () => {
  it('retains exact contexts and no content, theme or credentials', () => {
    const entries = recordRecentWork([], context, when)
    expect(parseRecentWork(serializeRecentWork(entries))).toEqual(entries)
    expect(JSON.parse(serializeRecentWork(entries))).toEqual({ version: 1, entries: [{ context, visitedAt: when, pinned: false }] })
    expect(parseRecentWork(null)).toEqual([])
    for (const view of ['home', 'templates', 'observations', 'demo'] as const) expect(recordRecentWork(entries, { ...context, view }, when)).toBe(entries)
  })

  it('deduplicates node visits while retaining the exact last node, revision and pin', () => {
    const first = recordRecentWork([], context, when)
    const pinned = toggleWorkPin(first, workKey(context))
    const next = recordRecentWork(pinned, { ...context, nodeId: 'approve' }, '2026-09-12T13:00:00.000Z')
    expect(next).toHaveLength(1)
    expect(next[0]).toMatchObject({ context: { ...context, nodeId: 'approve' }, pinned: true })
    expect(recordRecentWork(next, { ...context, blueprint: { id: 'request', version: 6 } }, when)).toHaveLength(2)
  })

  it('bounds unpinned history without evicting pins and caps pin count', () => {
    let entries: RecentWork[] = []
    for (let index = 0; index < 40; index += 1) {
      const next = { ...context, process: { id: `process-${index}`, version: 1 } }
      entries = recordRecentWork(entries, next, new Date(Date.parse(when) + index * 1000).toISOString())
      if (index < pinnedWorkLimit) entries = toggleWorkPin(entries, workKey(next))
    }
    expect(entries.filter(entry => entry.pinned)).toHaveLength(pinnedWorkLimit)
    expect(entries.filter(entry => !entry.pinned)).toHaveLength(recentWorkLimit)
    expect(toggleWorkPin(entries, workKey(entries.at(-1)!.context))).toBe(entries)
    const unpinned = toggleWorkPin(entries, workKey(entries[0].context))
    expect(unpinned.filter(entry => entry.pinned)).toHaveLength(pinnedWorkLimit - 1)
    expect(parseRecentWork(serializeRecentWork(unpinned))).toEqual(unpinned)
  })

  it('shows only the five most recently visited processes after deduplicating views and revisions', () => {
    const entries: RecentWork[] = Array.from({ length: 7 }, (_, index) => ({
      context: { ...context, process: { id: `process-${index}`, version: 1 } },
      visitedAt: new Date(Date.parse(when) + index * 1000).toISOString(), pinned: false,
    }))
    const latest: RecentWork = {
      context: { ...entries[6].context, view: 'workflows', process: { id: 'process-6', version: 2 }, blueprint: { id: 'request', version: 9 } },
      visitedAt: '2026-09-12T13:00:00.000Z', pinned: false,
    }
    entries.push(latest, { ...latest, context: { ...latest.context, view: 'decision-lab' }, visitedAt: '2026-09-12T12:30:00.000Z' })
    const before = structuredClone(entries)
    const shown = recentWorkForHome(entries)
    expect(homeRecentWorkLimit).toBe(5)
    expect(shown.map(entry => entry.context.process?.id)).toEqual(['process-6', 'process-5', 'process-4', 'process-3', 'process-2'])
    expect(shown[0]).toEqual(latest)
    expect(entries).toEqual(before)
    expect(parseRecentWork(serializeRecentWork(entries))).toHaveLength(entries.length)
  })

  it('preserves pinned revision links even when a newer visit represents that process in Recent', () => {
    const pinned = { context, visitedAt: when, pinned: true }
    const latest = { context: { ...context, view: 'processes' as const, process: { id: context.process!.id, version: 4 } }, visitedAt: '2026-09-12T13:00:00.000Z', pinned: false }
    const entries = [pinned, latest]
    expect(recentWorkForHome(entries)).toEqual([latest])
    expect(parseRecentWork(serializeRecentWork(entries)).filter(entry => entry.pinned)).toEqual([pinned])
    expect(toggleWorkPin(entries, workKey(latest.context)).every(entry => entry.pinned)).toBe(true)
  })

  it('deduplicates standalone blueprint visits without merging distinct processes using the same blueprint', () => {
    const blueprintVisit: RecentWork = { context: { view: 'blueprint', blueprint: context.blueprint }, visitedAt: when, pinned: false }
    const latest = { ...blueprintVisit, context: { ...blueprintVisit.context, blueprint: { id: context.blueprint!.id, version: 6 } }, visitedAt: '2026-09-12T13:00:00.000Z' }
    const processes: RecentWork[] = ['first', 'second'].map(id => ({ context: { ...context, process: { id, version: 1 } }, visitedAt: when, pinned: false }))
    expect(recentWorkForHome([blueprintVisit, ...processes, latest])).toEqual([latest, ...processes])
    expect(recentWorkForHome([])).toEqual([])
  })

  it.each([
    '{', JSON.stringify({ version: 2, entries: [] }),
    JSON.stringify({ version: 1, entries: [{ context: { view: 'home' }, visitedAt: when, pinned: false }] }),
    JSON.stringify({ version: 1, entries: [{ context: { ...context, token: 'not-allowed' }, visitedAt: when, pinned: false }] }),
    JSON.stringify({ version: 1, entries: [{ context: { ...context, blueprint: { id: 'request', version: 0 } }, visitedAt: when, pinned: false }] }),
    JSON.stringify({ version: 1, entries: [{ context: { view: 'workflow', blueprint: context.blueprint }, visitedAt: when, pinned: false }] }),
    JSON.stringify({ version: 1, entries: [{ context: { ...context, workflow: { environmentId: '11111111-1111-4111-8111-111111111111', workflowId: '22222222-2222-4222-8222-222222222222' } }, visitedAt: when, pinned: false }] }),
    JSON.stringify({ version: 1, entries: [{ context, visitedAt: 'yesterday', pinned: false }] }),
    JSON.stringify({ version: 1, entries: [{ context, visitedAt: when, pinned: false }, { context, visitedAt: when, pinned: true }] }),
    ' '.repeat(30001),
  ])('rejects malformed or unsafe stored history', value => {
    expect(() => parseRecentWork(value)).toThrow()
  })
})

describe('Home inventory and attention', () => {
  it('counts registered identities once, never claims active automation or measured ROI', () => {
    const blueprints = getSeedBlueprints()
    const processes = initialProcessCatalog(blueprints)
    const link = { name: 'Recorded draft', url: 'https://copilotstudio.microsoft.com/environments/11111111-1111-4111-8111-111111111111/flows/22222222-2222-4222-8222-222222222222', lifecycle: 'draft' as const, verification: 'browser-verified' as const, linkedAt: when, blueprintVersion: blueprints[0].version }
    processes[0].workflows = [link]
    processes[1].workflows = [{ ...link, blueprintVersion: blueprints[1].version }]
    const summary = buildHomeSummary(processes, blueprints)
    expect(summary.processCount).toBe(3)
    expect(summary.workflowCount).toBe(1)
    expect(summary).not.toHaveProperty('roi')
    expect(summary).not.toHaveProperty('activeAutomations')
    expect(summary).not.toHaveProperty('measuredOutcomes')
  })

  it('routes attention to exact source versions and never substitutes a missing blueprint', () => {
    const blueprint = { ...getSeedBlueprints()[0], version: 4, reviewStatus: 'draft' as const }
    const process = initialProcessCatalog([blueprint])[0]
    process.workflows = [{ name: 'Old source', url: 'https://copilotstudio.microsoft.com/environments/11111111-1111-4111-8111-111111111111/flows/22222222-2222-4222-8222-222222222222', lifecycle: 'draft', verification: 'user-linked', linkedAt: when, blueprintVersion: 3 }]
    const summary = buildHomeSummary([process], [blueprint])
    expect(summary.attention.map(item => item.title)).toEqual(['Workflow source differs', 'Blueprint review outstanding'])
    for (const item of summary.attention) {
      expect(item.context.process).toEqual({ id: process.id, version: process.version })
      expect(item.context.blueprint).toEqual({ id: blueprint.id, version: 4 })
      expect(() => navigationSearch(item.context)).not.toThrow()
    }
    expect(buildHomeSummary([process], []).attention[0].title).toBe('Blueprint unavailable')
    expect(processHomeContext(process, getSeedBlueprints()[1], 'workflows')).toEqual({ view: 'processes', process: { id: process.id, version: process.version }, blueprint: undefined })
  })
})