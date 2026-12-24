import { useEffect, useState } from 'react'
import type { BusinessModel } from '../domain/business-model'
import { requestJson } from '../ui/workbench'

type RecordState = { id: string; model?: BusinessModel | null; failed?: boolean }

export function useCompanyGoals(id: string | undefined) {
  const [record, setRecord] = useState<RecordState>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!id) return
    let live = true
    requestJson<BusinessModel | null>('/api/company-model/' + id)
      .then(model => {
        if (model && model.companyId !== id) throw Error('Company mismatch')
        if (live) setRecord({ id, model })
      })
      .catch(() => {
        if (live) setRecord({ id, failed: true })
      })
    return () => { live = false }
  }, [id, attempt])
  const current = record?.id === id ? record : undefined
  return {
    model: current?.model,
    failed: current?.failed,
    retry: () => { setRecord(undefined); retry(n => n + 1) },
    saved: (model: BusinessModel) => {
      if (model.companyId !== id) throw Error('Company mismatch')
      setRecord(old => old?.id === id ? { id, model } : old)
    },
  }
}
