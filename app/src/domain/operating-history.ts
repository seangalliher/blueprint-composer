import { z } from 'zod'
import type { Baseline, CompanyChange } from './company-change.js'

const text = z.string().trim().min(1).max(160)
export const operatingInput = z
  .strictObject({
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    previous: z.int().nonnegative(),
    process: z.string().min(1).max(1500),
    target: text,
    start: z.iso.date(),
    end: z.iso.date(),
    owner: text,
    control: z.string().trim().min(1).max(600),
    reference: text,
    confirmed: z.literal(true),
  })
  .refine((x) => x.start <= x.end)
export type Report = z.infer<typeof operatingInput> & {
  company: string
  recorded: string
  name: string
  version: number
  blueprint: string
  revision: number
  reviewer: string
}
type Process = Baseline['processes'][number]
export function fieldValue(p: Process, id: string, plan?: CompanyChange) {
  const key = JSON.stringify([p.source, p.blueprint, id])
  return (
    plan?.edits.find((e) => e.key === key)?.value ?? p.fields.find((f) => f.key === key)?.value ?? ''
  )
}
export function reportKey(r: Report) {
  return JSON.stringify([r.company, r.process, r.target.normalize('NFKC').toLowerCase()])
}
export function activeReports(reports: Report[], date: string) {
  const active = new Map<string, Report>()
  for (const r of reports) {
    if (date < r.start || date > r.end) continue
    active.set(reportKey(r), r)
  }
  return [...active.values()]
}
export function asOf(source: Baseline, plans: CompanyChange[], reports: Report[], date: string) {
  const ids = new Set(source.processes.map((p) => p.source))
  const active = activeReports(reports.filter(r => r.company === source.source),date)
  for (const r of active) ids.add(r.process)
  const operating = new Set(Array.from(active.values(), (r) => r.process))
  const proposed = new Set(
    plans
      .filter((p) => p.baseline.source === source.source)
      .flatMap((p) => p.baseline.processes.map((p) => p.source)),
  )
  for (const id of proposed) ids.add(id)
  return {
    active: [...active.values()],
    total: ids.size,
    operating: operating.size,
    proposed: proposed.size,
    unknown: ids.size - operating.size,
  }
}
