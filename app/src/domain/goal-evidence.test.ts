import { expect, it } from 'vitest'
import { goalEvidence } from './goal-evidence'
import { measure, type Journal } from './improvements'
import { exampleRates } from './invoice-cost'
import { traceExample } from './invoice-trace'
import { initialProcessCatalog } from './process-catalog'
import { getSeedBlueprints } from './seeds'
import type { TreeEntry } from './object-tree'

const b = getSeedBlueprints().find((b) => b.id === 'invoice-exception-triage')!
const env = crypto.randomUUID()
const url = 'https://copilotstudio.microsoft.com/environments/' + env + '/flows/' + crypto.randomUUID()
const p = initialProcessCatalog([b])[0]
p.workflows = [
  {
    name: 'Review',
    url,
    lifecycle: 'published',
    verification: 'service-verified',
    serviceRevision: 'v5',
    blueprintVersion: b.version,
    linkedAt: '2025-12-01T00:00:00Z',
  },
]
const entry: TreeEntry = { p, b, companyId: 'one', name: 'Company', valid: true, links: [] }
const now = Date.parse('2026-03-01T00:00:00Z')

function fixture(simulation = false) {
  const trace = traceExample('one', p, b)
  if (!simulation) {
    trace.source = 'observed'
    trace.deployment = url
    trace.revision = 'v5'
  }
  const rates = exampleRates()
  trace.records[0].events[0].minutes = null
  const baseline = measure(trace, 'one', p, b, rates)
  const journal: Journal = {
    patterns: [],
    history: [
      {
        company: 'one',
        process: p.id,
        blueprint: b.id,
        id: 'test',
        revision: p.version,
        before: b.version,
        after: b.version + 1,
        owner: 'AP',
        recorded: baseline.recorded,
        action: { kind: 'Optimize', consent: true, share: false, rates, trace },
        baseline,
      },
    ],
  }
  return journal
}
it('requires case evidence even with a published workflow and successful execution', () => {
  const execution = { ...entry, runs: [{ status: 'Succeeded' }] }
  expect(goalEvidence(execution, { patterns: [], history: [] }, now)).toEqual([])
  const journal = fixture()
  const [row] = goalEvidence(execution, journal, now)
  expect(row.identity?.environmentId).toBe(env)
  expect(row.gaps).toEqual(['Partial coverage', 'Missing effort'])
  expect(row.days).toBeGreaterThan(40)
  expect(row.cost).toBeNull()
  expect(row).not.toHaveProperty('savings')
  expect(goalEvidence({ ...entry, companyId: 'two' }, journal, now)).toEqual([])
  expect(goalEvidence({ ...entry, p: { ...p, id: 'copy' } }, journal, now)).toEqual([])
  journal.history[0].baseline!.trace.company = 'two'
  expect(goalEvidence(entry, journal, now)).toEqual([])
})
it('flags changed process, deployment and clock separately from simulated evidence', () => {
  const changed = {
    ...entry,
    p: { ...p, version: p.version + 1, workflows: [{ ...p.workflows[0], serviceRevision: 'v6' }] },
  }
  const [row] = goalEvidence(changed, fixture(), 0)
  expect(row.gaps).toContain('Published workflow link or service revision changed')
  expect(row.gaps).toContain('Process or blueprint changed')
  expect(row.gaps).toContain('Future events')
  const [sim] = goalEvidence(changed, fixture(true), now)
  expect(sim.simulation).toBe(true)
  expect(sim.identity).toBeUndefined()
  expect(sim.suggestion).toContain('Collect actual cases')
})
