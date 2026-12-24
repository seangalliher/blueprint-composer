import { it, expect } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { fork, controlLoss } from './invoice-redesign'
import { redesignTrace, priceReview } from './redesign-trace'

const b = getSeedBlueprints().find((x) => x.id === 'invoice-exception-triage')!
it('traces split evidence gathering and combined investigation in both directions', () => {
  const manual = fork(b, 'Manual'),
    target = fork(b, 'Prevention')
  const trace = redesignTrace(b, manual, target, 'Prevention')
  expect(trace.forward.find((r) => r.step.id === 'invoice-evidence')?.linked).toHaveLength(3)
  expect(
    trace.reverse.find((r) => r.step.id === 'invoice-explain')?.linked.map((n) => n.id),
  ).toEqual(['invoice-explain', 'manual-copy'])
  for (const row of trace.forward) {
    expect(row.linked.length).toBeGreaterThan(0)
    for (const child of row.linked)
      expect(trace.reverse.find((r) => r.step === child)?.linked).toContain(row.step)
  }
  expect(() => redesignTrace(b, manual, { ...target, version: 2 }, 'Prevention')).toThrow()
  expect(() => redesignTrace(b, manual, { ...target, id: 'other' }, 'Prevention')).toThrow()
})
it('detects control loss despite preserved node IDs', () => {
  const target = fork(b, 'Prevention')
  const approval = target.nodes.find((n) => n.kind === 'approval')!
  approval.lane = 'Unassigned'
  approval.description = 'No review'
  approval.evidenceIds = []
  target.edges.find((e) => e.from === approval.id)!.label = 'Other'
  expect(controlLoss(b, target)).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/Control purpose changed/),
      expect.stringMatching(/Missing control owner/),
      expect.stringMatching(/Required evidence removed/),
      expect.stringMatching(/Control routing changed/),
    ]),
  )
})
it('never treats a price match as authority to override a hold', () => {
  expect(priceReview(1, 'Matched')).toContain('Escalate')
  expect(priceReview(2, 'Matched')).toContain('Within')
  for (const rate of [1, 2] as const) {
    expect(priceReview(rate, 'Missing evidence')).toBe('Hold for Receiving')
    expect(priceReview(rate, 'Short receipt')).toBe('Hold for Receiving')
    expect(priceReview(rate, 'Duplicate')).toBe('Stop duplicate')
  }
})
