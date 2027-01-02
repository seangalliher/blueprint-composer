import { describe, expect, it } from 'vitest'
import { design } from './company-design'
import type { Setting } from './core-foundation'
import { dependencies, settingGraph, validateChecklist } from './finance-contract'
import { setupPlan } from './setup-plan'

// #122 design exercise only. Neither a manual observation nor a test flag can authorize a write.
const graph = settingGraph()
const moduleSettings = new Set<Setting>(['procurement', 'payables', 'matching', 'tolerance'])
const policy = graph.map(({ key, requires }) => ({
  key,
  requires: key === 'procurement' ? [...new Set<Setting>([...requires, 'companyLedger'])] : [...requires],
}))

// Synthetic evidence belongs to one target and revision. Invalidate descendants
// even if an old downstream result is still present after a prerequisite changes.
function review(evidence: ReadonlySet<Setting>) {
  const complete = new Set<Setting>()
  const next = new Set<Setting>()
  for (const { key, requires } of policy) {
    if (!requires.every(parent => complete.has(parent))) continue
    if (evidence.has(key)) complete.add(key)
    else next.add(key)
  }
  return { complete, next }
}

describe('Core Finance implementation order proposal (#122)', () => {
  it('distinguishes checking saved settings from permission to implement a module', () => {
    const environmentId = '12345678-1234-4123-8123-123456789abc'
    const fields = { country: 'US', calendar: 'Fiscal', ledger: 'Shared', currency: 'USD' }
    const controls = {
      entity: 'A', organization: 'HQ', dimensions: 'Department', structures: 'Main',
      procurement: 'Purchasing', payables: 'AP', matching: 'Three way', tolerance: '2%',
    }
    const draft = design.parse({
      ...fields, pack: 'Core Finance', environment: 'Dynamics 365', financeAreas: ['Source to pay'],
      application: 'Finance', foundation: 'ERP', technology: 'ERP', owner: 'Controller', policy: 'AP',
      core: {
        ...controls, mode: 'Existing company', environmentId, companyLedger: 'A ledger',
        observation: { environmentId, entity: 'A', date: '2025-01-02', source: 'Manual review',
          values: { ...fields, ...controls } },
      },
    })
    const current = setupPlan('A', draft)!
    expect(current.blocked).toBe(false)
    expect(current.canDeploy).toBe(false)
    expect(current.steps.find(s => s.key === 'companyLedger')?.status).toBe('Unknown')
    expect(current.steps.find(s => s.key === 'payables')?.waiting).toContain('Company ledger')
    expect(current.steps.find(s => s.key === 'matching')?.reusable).toBe(false)
    const procurement = current.steps.find(s => s.key === 'procurement')!
    expect(procurement.status).toBe('Matches entry')
    console.info('Manual procurement review with no ledger observation:', procurement.action)
    const newCompany = design.parse({ ...draft, core: { ...draft.core, mode: 'New company', observation: undefined } })
    const fresh = setupPlan('A', newCompany)!
    expect(fresh.canDeploy).toBe(false)
    expect(fresh.steps.some(step => step.reusable)).toBe(false)
    expect(setupPlan('B', draft)?.blocked).toBe(true)
  })

  it('identifies independent checks, the ledger gate and the invoice join from the existing graph', () => {
    expect(validateChecklist(policy)).toBe(true)
    const ready = new Set<Setting>()
    const groups: Setting[][] = []
    while (ready.size < policy.length) {
      const { next } = review(ready)
      expect(next.size).toBeGreaterThan(0)
      groups.push([...next])
      for (const key of next) ready.add(key)
    }
    expect(groups).toEqual([
      ['entity', 'country', 'calendar', 'ledger'],
      ['organization', 'currency', 'dimensions'],
      ['structures'],
      ['companyLedger'],
      ['procurement', 'payables'],
      ['matching'],
      ['tolerance'],
    ])
    // No global barrier between levels. An unfinished operating unit blocks
    // procurement, but cannot hold up independent payables work after GL.
    const evidence = new Set(dependencies('Company ledger').map(row => row.key))
    expect(review(evidence).next).toEqual(new Set(['organization', 'payables']))
    evidence.add('organization')
    expect(review(evidence).next).toEqual(new Set(['procurement', 'payables']))
    evidence.add('payables')
    expect(review(evidence).next).toEqual(new Set(['procurement']))
    evidence.add('procurement')
    expect(review(evidence).next).toEqual(new Set(['matching']))
    console.info('Proposed check order, with independent checks grouped:', groups)
  })

  it('keeps the invoice path blocked for any missing prerequisite, including stale successors', () => {
    const keys = graph.map(row => row.key)
    expect(keys).toHaveLength(13)
    const foundation = dependencies('Company ledger').map(row => row.key)
    const invalid: number[] = []
    for (let mask = 0; mask < 2 ** keys.length; mask++) {
      const present = new Set(keys.filter((_, bit) => mask & (1 << bit)))
      const { complete, next } = review(present)
      const ledgerVerified = foundation.every(key => present.has(key))
      const canReview = (key: Setting) => next.has(key) || complete.has(key)
      if ((!ledgerVerified && [...moduleSettings].some(canReview)) ||
          canReview('payables') !== ledgerVerified ||
          canReview('procurement') !== (ledgerVerified && present.has('organization')) ||
          canReview('matching') !== (complete.has('procurement') && complete.has('payables')) ||
          canReview('tolerance') !== complete.has('matching') ||
          complete.has('tolerance') !== (present.size === keys.length)) invalid.push(mask)
    }
    expect(invalid).toEqual([])
  })
})
