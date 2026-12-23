/* oxlint-disable react/only-export-components -- this module also exports helpers that tests and sibling views use, so Fast Refresh reloads it instead of hot-updating */
import { useEffect, useState } from 'react'
import { LoaderCircle, RefreshCw } from 'lucide-react'
import { z } from 'zod'
import type { RevisionReference } from '../ui/navigation'
import { errorMessage, requestJson } from '../ui/workbench'
import { IconButton } from '../ui/Controls'

const versionSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const historySchema = z.strictObject({
  id: z.string(),
  currentVersion: versionSchema,
  firstAvailableVersion: versionSchema,
  earlierHistory: z.enum(['unknown', 'none']),
  revisions: z.array(z.object({ id: z.string(), version: versionSchema })).max(100),
  page: z.strictObject({
    limit: z.number().int().min(1).max(100),
    offset: z.number().int().min(0).max(100_000),
    total: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    hasMore: z.boolean(),
  }),
})

export function parseBlueprintRevisionPage(value: unknown, id: string, offset: number) {
  const history = historySchema.parse(value)
  const end = offset + history.revisions.length
  if (history.id !== id || history.page.offset !== offset || history.page.limit !== 100
    || history.firstAvailableVersion > history.currentVersion || end > history.page.total
    || history.page.hasMore !== (end < history.page.total) || history.page.hasMore && !history.revisions.length
    || new Set(history.revisions.map(revision => revision.version)).size !== history.revisions.length
    || history.revisions.some(revision => revision.id !== id || revision.version < history.firstAvailableVersion || revision.version > history.currentVersion)) {
    throw new Error('Revision history did not match the requested blueprint and page.')
  }
  return history
}

type RevisionHistoryState = {
  id: string
  versions: number[]
  loading: boolean
  currentVersion?: number
  firstAvailableVersion?: number
  earlierHistory?: 'unknown' | 'none'
  truncated?: boolean
  error?: string
}

export function blueprintRevisionChoices(reference: RevisionReference, retained: RevisionReference[], currentVersion?: number, history?: RevisionHistoryState) {
  const observed = history?.id === reference.id ? history : undefined
  const head = observed?.currentVersion ?? currentVersion
  const versions = [...new Set([
    ...retained.filter(revision => revision.id === reference.id).map(revision => revision.version),
    ...(head ? [head] : []), ...(observed?.versions ?? []),
  ])].filter(version => Number.isSafeInteger(version) && version > 0).sort((left, right) => right - left)
  const uncertain = !observed || !!observed.error || !!observed.truncated
    || observed.earlierHistory === 'unknown' && reference.version < (observed.firstAvailableVersion ?? Number.MAX_SAFE_INTEGER)
  const requested = versions.includes(reference.version) ? 'available' : observed?.loading ? 'loading' : uncertain ? 'unverified' : 'unavailable'
  return { versions, currentVersion: head, requested }
}

export function BlueprintRevisionPicker({ reference, currentVersion, retained, disabled = false, onSelect }: {
  reference: RevisionReference
  currentVersion?: number
  retained: RevisionReference[]
  disabled?: boolean
  onSelect: (version: number) => void
}) {
  const [history, setHistory] = useState<RevisionHistoryState>({ id: reference.id, versions: [], loading: true })
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const id = reference.id
    // oxlint-disable-next-line react/set-state-in-effect -- marks this history as loading before its abortable requests start
    setHistory({ id, versions: [], loading: true })
    void (async () => {
      const versions = new Set<number>()
      let offset = 0
      let baseline: ReturnType<typeof parseBlueprintRevisionPage> | undefined
      for (let pageNumber = 0; pageNumber < 50; pageNumber += 1) {
        const value = await requestJson<unknown>(`/api/blueprints/${encodeURIComponent(id)}/revisions?limit=100&offset=${offset}`, { signal: controller.signal })
        const next = parseBlueprintRevisionPage(value, id, offset)
        controller.signal.throwIfAborted()
        if (baseline && (next.currentVersion !== baseline.currentVersion || next.firstAvailableVersion !== baseline.firstAvailableVersion
          || next.earlierHistory !== baseline.earlierHistory || next.page.total !== baseline.page.total)) {
          throw new Error('Revision history changed while loading. Retry to refresh the retained choices.')
        }
        if (next.revisions.some(revision => versions.has(revision.version))) throw new Error('Revision history repeated a page. Only validated choices are retained.')
        baseline = next
        next.revisions.forEach(revision => versions.add(revision.version))
        const truncated = pageNumber === 49 && next.page.hasMore
        setHistory({ id, versions: [...versions], loading: next.page.hasMore && !truncated, currentVersion: next.currentVersion,
          firstAvailableVersion: next.firstAvailableVersion, earlierHistory: next.earlierHistory, truncated })
        if (!next.page.hasMore || truncated) return
        offset += next.revisions.length
      }
    })().catch(error => {
      if (!controller.signal.aborted) setHistory(current => ({ ...current, loading: false, error: `Revision history unavailable. ${errorMessage(error)}` }))
    })
    return () => controller.abort()
  }, [reference.id, currentVersion, retry])

  const currentHistory = history.id === reference.id ? history : undefined
  const { versions, currentVersion: observedCurrentVersion, requested } = blueprintRevisionChoices(reference, retained, currentVersion, currentHistory)

  return <div className="blueprint-revision-picker">
    <div className="revision-picker-control">
      <label htmlFor="blueprint-revision">Blueprint revision</label>
      <select id="blueprint-revision" value={reference.version} disabled={disabled || !versions.length} onChange={event => {
        const version = Number(event.target.value)
        if (versions.includes(version) && version !== reference.version) onSelect(version)
      }}>
        {requested !== 'available' && <option value={reference.version} disabled>v{reference.version} (requested; {requested})</option>}
        {versions.map(version => <option key={version} value={version}>v{version}{version === observedCurrentVersion ? ' (current)' : observedCurrentVersion === undefined ? ' (saved; current status unknown)' : ' (retained)'}</option>)}
      </select>
      {currentHistory?.loading && <span role="status" aria-label="Loading blueprint revisions"><LoaderCircle size={15} className="spin" /></span>}
      {currentHistory?.error && <IconButton label="Retry blueprint revision history" onClick={() => setRetry(current => current + 1)}><RefreshCw size={15} /></IconButton>}
    </div>
    {currentHistory?.error && <p role="status">{currentHistory.error}</p>}
    {requested === 'unavailable' && <p role="status">The requested revision is not in the available history. No revision was substituted.</p>}
    {requested === 'unverified' && <p role="status">Available history cannot confirm this requested revision. No revision was substituted.</p>}
    {currentHistory?.earlierHistory === 'unknown' && <p>History before v{currentHistory.firstAvailableVersion} is unknown.</p>}
    {currentHistory?.truncated && <p>Revision history is partial: the 50-page limit was reached.</p>}
  </div>
}