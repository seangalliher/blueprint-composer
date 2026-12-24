import { z } from 'zod'

const text = z.string().trim().min(1).max(500)
const identifier = z.uuid()
const unique = (values: string[]) => new Set(values).size === values.length
const version = z.number().int().positive()
const link = z.strictObject({
  processId: text,
  processVersion: version,
  blueprintId: text,
  blueprintVersion: version,
})
const capability = z.strictObject({
  id: identifier,
  name: text,
  processes: z
    .array(link)
    .max(500)
    .refine((items) => unique(items.map((item) => item.processId))),
})
const result = z.strictObject({
  id: identifier,
  metric: text,
  baseline: z.number().finite(),
  target: z.number().finite(),
  period: text,
  capabilities: z.array(identifier).max(500).refine(unique),
})
const objective = z.strictObject({
  id: identifier,
  name: text,
  owner: text,
  results: z.array(result).min(1).max(100),
})
export const businessModel = z
  .strictObject({
    companyId: identifier,
    companyVersion: version,
    version: z.number().int().nonnegative(),
    strategy: text,
    objectives: z.array(objective).min(1).max(100),
    capabilities: z.array(capability).max(500),
  })
  .refine((model) => {
    const results = model.objectives.flatMap((o) => o.results)
    const ids = model.capabilities.map((c) => c.id)
    return (
      unique([
        ...ids,
        ...model.objectives.map((o) => o.id),
        ...results.map((r) => r.id),
      ]) && results.every((r) => r.capabilities.every((id) => ids.includes(id)))
    )
  })
export type BusinessModel = z.infer<typeof businessModel>
export type ProcessLink = z.infer<typeof link>
export function sameRevision(a: ProcessLink, b: ProcessLink) {
  return (
    a.processId === b.processId &&
    a.processVersion === b.processVersion &&
    a.blueprintId === b.blueprintId &&
    a.blueprintVersion === b.blueprintVersion
  )
}
