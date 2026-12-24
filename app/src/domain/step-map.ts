import { z } from 'zod'
import type { Blueprint } from './contracts.js'

const id = z.string().min(1).max(500)
const version = z.int().positive()
export const stepMapInput = z
  .strictObject({
    processVersion: version,
    blueprint: id,
    company: z.string().max(500),
    from: version,
    to: version,
    previous: z.int().nonnegative(),
    links: z.array(z.strictObject({ from: id, to: id })).max(4096),
    reason: z.string().trim().min(1).max(600),
  })
  .refine((v) => v.from < v.to)
export type Mapping = z.infer<typeof stepMapInput>
export type Links = Mapping['links']
export type MapView = {
  processVersion: number
  company: string
  versions: number[]
  before: Blueprint
  after: Blueprint
  history: (Mapping & { recorded: string })[]
}

export function initialLinks(before: Blueprint, after: Blueprint): Links {
  const retained = new Set(after.nodes.map((n) => n.id))
  return before.nodes.filter((n) => retained.has(n.id)).map((n) => ({ from: n.id, to: n.id }))
}

export function validLinks(before: Blueprint, after: Blueprint, links: Links) {
  const source = new Set(before.nodes.map((n) => n.id))
  const target = new Set(after.nodes.map((n) => n.id))
  return (
    before.id === after.id &&
    before.version < after.version &&
    links.every((l) => source.has(l.from) && target.has(l.to)) &&
    new Set(links.map((l) => JSON.stringify([l.from, l.to]))).size === links.length
  )
}

export function inspectLinks(before: Blueprint, after: Blueprint, links: Links) {
  const forward = before.nodes.map((step) => {
    const ids = new Set(links.filter((l) => l.from === step.id).map((l) => l.to))
    const targets = after.nodes.filter((n) => ids.has(n.id))
    const concerns: string[] = []
    const control = ['approval', 'decision', 'rule', 'action'].includes(step.kind)
    if (!targets.length) concerns.push(control ? 'Unmapped control' : 'No successor')
    if (targets.some((n) => !n.lane.trim() || /^(unassigned|unknown|tbd)$/i.test(n.lane.trim())))
      concerns.push('Missing owner')
    if (control) {
      if (targets.length > 1 || targets.some((n) => links.filter((l) => l.to === n.id).length > 1))
        concerns.push('Split or combined control')
      const checks = targets.filter((n) => n.kind === step.kind)
      if (!checks.length) concerns.push('Control type missing')
      else {
        if (checks.some((n) => n.lane !== step.lane)) concerns.push('Control owner changed')
        if (checks.some((n) => n.label !== step.label || n.description !== step.description))
          concerns.push('Control wording changed')
        const routes = before.edges.filter((e) => e.from === step.id)
        const preserved = checks.every((n) => {
          const paths = after.edges.filter((e) => e.from === n.id)
          return (
            paths.length === routes.length &&
            routes.every((e) => {
              const destinations = links.filter((l) => l.from === e.to)
              if (destinations.length !== 1) return false
              const id = destinations[0].to
              return (
                links.filter((l) => l.to === id).length === 1 &&
                paths.filter((p) => p.label === e.label && p.to === id).length === 1
              )
            })
          )
        })
        if (!preserved) concerns.push('Decision routes changed')
      }
    }
    if (
      step.evidenceIds.some((id) => {
        const original = before.sources.find((s) => s.id === id),
          next = after.sources.find((s) => s.id === id)
        return (
          !original ||
          !next ||
          original.text !== next.text ||
          original.title !== next.title ||
          original.provenance !== next.provenance ||
          original.kind !== next.kind ||
          original.url !== next.url ||
          !targets.some((n) => (!control || n.kind === step.kind) && n.evidenceIds.includes(id))
        )
      })
    )
      concerns.push('Evidence missing or changed')
    return { step, targets, concerns }
  })
  const added = after.nodes.filter((n) => !links.some((l) => l.to === n.id))
  return { forward, added }
}
