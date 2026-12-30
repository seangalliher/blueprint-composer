import { z } from 'zod'
import type { Company } from './companies'

const edge = z.strictObject({
  owner: z.uuid(),
  child: z.uuid(),
  basisPoints: z.number().int().min(1).max(10000),
})
const responsibility = z.strictObject({
  id: z.uuid(),
  company: z.uuid(),
  responsible: z.uuid(),
  kind: z.enum(['service', 'decision']),
  activity: z.string().trim().min(1).max(160),
})
export type Responsibility = z.infer<typeof responsibility>

export const structure = z.strictObject({
  version: z.number().int().nonnegative(),
  effective: z.iso.date(),
  derivedFrom: z.number().int().positive().optional(),
  edges: z.array(edge).max(4000),
  responsibilities: z.array(responsibility).max(4000).optional(),
})
export type Structure = z.infer<typeof structure>
export type Holding = z.infer<typeof edge>

export function responsibilityProblem(companies: Company[], records: Responsibility[]) {
  const ids = new Set(companies.map(c => c.id))
  const seen = new Set<string>()
  const links = new Set<string>()
  if (records.length > 4000) return 'The directory supports up to 4,000 responsibilities.'
  for (const r of records) {
    if (!ids.has(r.company) || !ids.has(r.responsible)) return 'Refresh the company list before editing responsibilities.'
    if (seen.has(r.id)) return 'Duplicate responsibility identifier.'
    seen.add(r.id)
    if (!r.activity.trim()) return 'Describe the activity before saving.'
    const key = JSON.stringify([r.company, r.kind, r.responsible, r.activity.trim().toLowerCase()])
    if (links.has(key)) return 'This responsibility is already recorded.'
    links.add(key)
  }
  return ''
}

export function visibleResponsibilities(allowed: Company[], records: Responsibility[]) {
  const ids = new Set(allowed.map(c => c.id))
  return records.filter(r => ids.has(r.company) && ids.has(r.responsible))
}

export function ownershipProblem(companies: Company[], edges: Holding[]) {
  const children = new Map(companies.map((c) => [c.id, new Set<string>()]))
  const totals = new Map<string, number>()
  const degree = new Map(companies.map((c) => [c.id, 0]))
  for (const { owner, child, basisPoints } of edges) {
    const list = children.get(owner)
    if (!list || !degree.has(child))
      return 'Refresh the company list before editing.'
    if (owner === child) return 'A company cannot own itself.'
    if (list.has(child)) return 'Each owner can appear only once per company.'
    if (!Number.isInteger(basisPoints) || basisPoints < 1)
      return 'Enter an ownership percentage above zero with up to two decimal places.'
    list.add(child)
    const total = (totals.get(child) ?? 0) + basisPoints
    if (total > 10000) return 'Combined ownership cannot exceed 100%.'
    totals.set(child, total)
    degree.set(child, (degree.get(child) ?? 0) + 1)
  }
  const queue = companies.filter((c) => !degree.get(c.id)).map((c) => c.id)
  for (const id of queue) {
    for (const child of children.get(id) ?? []) {
      const remaining = (degree.get(child) ?? 0) - 1
      degree.set(child, remaining)
      if (!remaining) queue.push(child)
    }
  }
  return queue.length === companies.length
    ? ''
    : 'This would create a circular ownership chain.'
}

export function ownershipRows(allowed: Company[], edges: Holding[]) {
  const companies = new Map(allowed.map((c) => [c.id, c]))
  const parents = new Map<string, Holding[]>()
  const children = new Map<string, Holding[]>()
  for (const e of edges) {
    if (!companies.has(e.owner) || !companies.has(e.child)) continue
    if (!parents.has(e.child)) parents.set(e.child, [])
    if (!children.has(e.owner)) children.set(e.owner, [])
    parents.get(e.child)?.push(e)
    children.get(e.owner)?.push(e)
  }
  const roots = allowed.filter((c) => !parents.has(c.id))
  type Row = {
    company: Company
    depth: number
    parents: Holding[]
    via?: Holding
    reference: boolean
  }
  const stack: Row[] = roots
    .reverse()
    .map((company) => ({ company, depth: 0, parents: [], reference: false }))
  const rows: Row[] = []
  while (stack.length) {
    const row = stack.pop()!
    rows.push(row)
    if (row.reference) continue
    for (const via of [...(children.get(row.company.id) ?? [])].reverse()) {
      const links = parents.get(via.child)!
      stack.push({
        company: companies.get(via.child)!,
        depth: row.depth + 1,
        parents: links,
        via,
        reference: links[0] !== via,
      })
    }
  }
  return rows
}
