import { z } from 'zod'
import { setup, validId, type Setting } from './core-foundation.js'
import type { Design } from './company-design.js'

const checklist: { key: Setting; requires: Setting[]; shared?: boolean }[] = [
  { key: 'entity', requires: [] },
  { key: 'country', requires: [] },
  { key: 'organization', requires: ['entity', 'country'] },
  { key: 'currency', requires: ['country'] },
  { key: 'calendar', requires: [], shared: true },
  { key: 'ledger', requires: [], shared: true },
  { key: 'dimensions', requires: ['ledger'], shared: true },
  { key: 'structures', requires: ['dimensions', 'ledger'], shared: true },
  { key: 'companyLedger', requires: ['entity', 'currency', 'calendar', 'ledger', 'structures'] },
  { key: 'procurement', requires: ['organization', 'structures'] },
  { key: 'payables', requires: ['companyLedger'] },
  { key: 'matching', requires: ['payables', 'procurement'] },
  { key: 'tolerance', requires: ['matching'] },
]
type Check = (typeof checklist)[number]

// The setup checklist is maintained in code. Reject omissions, duplicate edges,
// cycles and out-of-order dependencies before constructing a partial plan.
export function validateChecklist(rows: readonly Check[]) {
  const remaining = new Set<Setting>(setup.map(([key]) => key))
  const ready = new Set<Setting>()
  for (const { key, requires } of rows) {
    if (!remaining.delete(key) || new Set(requires).size !== requires.length ||
        requires.some(parent => !ready.has(parent))) return false
    ready.add(key)
  }
  return !remaining.size
}

export function settingGraph() {
  if (!validateChecklist(checklist)) throw Error('Check the Finance setup dependencies.')
  const byKey=new Map(setup.map(([key,label])=>[key,{label}]))
  // The checklist is in prerequisite order. Keep one shortest explanation
  // per ancestor, including shared dependencies reached down two branches.
  const paths = new Map<Setting, Map<Setting, string[]>>()
  return checklist.map(({ key, requires, shared }) => {
    const row = byKey.get(key)!
    const ancestors = new Map<Setting, string[]>()
    for (const parent of requires) {
      ancestors.set(parent, [byKey.get(parent)!.label, row.label])
      for (const [ancestor, chain] of paths.get(parent)!) {
        if ((ancestors.get(ancestor)?.length ?? Infinity) > chain.length + 1)
          ancestors.set(ancestor, [...chain, row.label])
      }
    }
    paths.set(key, ancestors)
    return {key,requires,shared,ancestors,label:row.label}
  })
}

export const targetRequirement = z.strictObject({
  country:z.string().regex(/^[A-Z]{2}$/),
  release:z.string().regex(/^(?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})$/),
})
export type TargetRequirement = z.infer<typeof targetRequirement>

export function matchesTarget(required:TargetRequirement|undefined,country:string|undefined,
  observed:Partial<TargetRequirement>) {
  return !required || (required.country===country && required.country===observed.country &&
    required.release===observed.release && targetRequirement.safeParse(observed).success)
}

export function targetCheck(required:TargetRequirement|undefined, country:string|undefined,
  observed:Partial<TargetRequirement>) {
  if (!required) return 'Unknown · This file declares no target country or Finance release.'
  if (country && country !== required.country) return 'Outside scope · Proposed country differs from the required country.'
  if (observed.country && observed.country !== required.country) return 'Outside scope · Target country differs.'
  if (observed.release && observed.release !== required.release) return 'Outside scope · Target Finance release differs.'
  if (!country || !targetRequirement.safeParse(observed).success) return 'Unknown · Check the proposed country and both target values.'
  return 'Manual match · Country and release agree. Localization features still need review.'
}

export const revisionToken = z.string().regex(/^[a-f0-9]{24}$/)
export const ancestry = z.array(revisionToken).min(1).max(64)
  .refine(xs => new Set(xs).size === xs.length)
export const reasons = ['Managed locally', 'Different local policy', 'Set up separately'] as const
export const exclusions = z.strictObject({
  country: z.enum(reasons).optional(), currency: z.enum(reasons).optional(),
  calendar: z.enum(reasons).optional(), ledger: z.enum(reasons).optional(),
})

export const profile = z.enum(['Company ledger', 'Invoice review'])
const inputDecision = z.enum(['Local question', 'Owner decision', ...reasons])
const referenceDecision = z.enum([...inputDecision.options, 'Shared reference'])
export const parentPolicy = z.strictObject({
  profile,
  country: inputDecision,
  currency: inputDecision,
  calendar: referenceDecision,
  ledger: referenceDecision,
})
export type ParentPolicy = z.infer<typeof parentPolicy>
export type Profile = z.infer<typeof profile>

export function dependencies(scope: Profile) {
  const graph = settingGraph()
  const root = graph.find(row => row.key === (scope === 'Company ledger' ? 'companyLedger' : 'tolerance'))!
  return graph.filter(row => row === root || root.ancestors.has(row.key))
}

export function contractFor(scope: Profile) {
  return { profile: scope, steps: dependencies(scope).map(({key, requires}) => ({key, requires: [...requires]})) }
}

export const contract = z.strictObject({
  profile,
  steps: z.array(z.strictObject({key:z.string(), requires:z.array(z.string())})).max(setup.length),
}).refine(row => JSON.stringify(row.steps) === JSON.stringify(contractFor(row.profile).steps))

export function missingSetup(scope: Profile, draft: Partial<Design>, entity?: string) {
  const core = draft.core
  const gaps: string[] = []
  if (draft.environment !== 'Dynamics 365' || !validId(core?.environmentId ?? '')) gaps.push('Dynamics environment')
  const values = {...draft, ...core}
  for (const row of dependencies(scope)) {
    if (!values[row.key]?.trim() || (row.key === 'entity' && core?.entity !== entity)) gaps.push(row.label)
  }
  return gaps
}
