import { useEffect, useState } from 'react'
import type { CompanyView } from '../domain/company-design'
import { decisionState, type FollowUp, type SetupFinding } from '../domain/setup-follow-up'
import { requestJson } from '../ui/workbench'

function day() {
  return new Date().toISOString().slice(0, 10)
}

export function useSetupJournal(company: string, baseline?: number, approval?:number) {
  const [records, load] = useState<FollowUp[]>()
  const [error, fail] = useState(false)
  const [today, tick] = useState(day)
  const [pending, lock] = useState(false)
  useEffect(() => {
    if (!baseline) return
    const timer = setInterval(() => tick(day()), 30000)
    const abort = new AbortController()
    requestJson<FollowUp[]>('/api/setup-follow-ups/' + company + '/' + baseline, { signal: abort.signal })
      .then((rows) => {
        if (!abort.signal.aborted) load(rows)
      })
      .catch(() => {
        if (!abort.signal.aborted) fail(true)
      })
    return () => {
      abort.abort()
      clearInterval(timer)
    }
  }, [company, baseline])
  async function record(input: unknown) {
    lock(true)
    try {
      const entry = await requestJson<FollowUp>('/api/setup-follow-ups', {
        method: 'POST',
        body: JSON.stringify(input),
      })
      load((rows) => [entry, ...(rows ?? [])])
      return true
    } catch {
      fail(true)
      return false
    } finally {
      lock(false)
    }
  }
  function clear() {
    load(undefined)
    fail(false)
    tick(day())
  }
  return { records, error, pending, today, record, clear, approval }
}

export type Journal = ReturnType<typeof useSetupJournal>
export function followUpLabel(journal: Journal, row: SetupFinding, view: CompanyView, dirty: boolean) {
  const entry = journal.records?.find((r) => r.setting === row.key)
  if (!entry || journal.error) return ''
  return (
    ' · ' +
    (dirty
      ? 'Saved review only'
      : decisionState(entry, view.history[0].version, view.fingerprint, row.finding, journal.today, journal.approval))
  )
}
