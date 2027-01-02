import { useEffect, useState } from 'react'
import type { Journal } from '../domain/improvements'
import { requestJson } from '../ui/workbench'

export function useReports(process: string | undefined) {
  const [journal, set] = useState<Journal | null>()
  useEffect(() => {
    if (!process) return
    const controller = new AbortController()
    const {signal} = controller
    requestJson<Journal>('/api/invoice-journal/' + encodeURIComponent(process), {signal})
      .then(j => { if (!signal.aborted) set(j) })
      .catch(() => { if (!signal.aborted) set(null) })
    return () => controller.abort()
  }, [process])
  return journal
}
