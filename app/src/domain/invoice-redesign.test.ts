import { it, expect } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { invoiceCollection } from './collections'
import { controlLoss, delta, fork, modes } from './invoice-redesign'
import { cases, defaults, replay } from './invoice-replay'
const b = getSeedBlueprints().find((x) => x.id === 'invoice-exception-triage')!
it('refuses to simulate or promote a routing change the invoice model cannot represent', () => {
  for (const patch of ['approval', 'evidence', 'additional path', 'skipped check']) {
    const edited = structuredClone(b)
    if (patch === 'approval') {
      for (const edge of edited.edges.filter(e => e.from === 'invoice-approval'))
        edge.label = edge.label === 'Approved' ? 'Rejected or timed out' : 'Approved'
    } else if (patch === 'evidence') {
      edited.edges.find(e => e.label === 'Otherwise')!.label = 'Evidence verified'
    } else if (patch === 'additional path') {
      edited.edges.push({id:'extra', from:'invoice-explain', to:'invoice-stop'})
    } else {
      edited.edges.find(e => e.from === 'invoice-evidence')!.to = 'invoice-ready'
    }
    for (const mode of modes) {
      expect(() => replay(edited, mode, 'Matched')).toThrow(/invoice/i)
      expect(() => fork(edited, mode)).toThrow(/invoice/i)
    }
  }
})

it('follows the approval and hold routes independently of node order and reviewer names', () => {
  const edited = structuredClone(b)
  edited.edges.reverse()
  edited.nodes.reverse()
  edited.nodes.find(n => n.kind === 'approval')!.lane = 'Regional controller'
  for (const mode of modes) {
    expect(replay(edited, mode, 'Matched').at(-1)?.id).toBe('invoice-draft')
    expect(replay(edited, mode, 'Rejected').at(-1)?.id).toBe('invoice-stop')
  }
})

it('preserves the pinned invoice and rejects missing controls or broken collection references', () => {
  const before = structuredClone(b)
  const manual = fork(b, 'Manual'),
    prevent = fork(b, 'Prevention')
  expect(b).toEqual(before)
  expect(controlLoss(b, prevent, invoiceCollection())).toEqual([])
  expect(controlLoss(b, manual, invoiceCollection())).toContain(
    'Required collection bindings would be broken',
  )
  expect(
    controlLoss(b, { ...prevent, nodes: prevent.nodes.filter((n) => n.kind !== 'approval') }).join(),
  ).toContain('Missing control')
  expect(delta(manual, prevent).map((x) => x.change)).toEqual(
    expect.arrayContaining([
      'Removed · combined with investigation',
      'Changed',
      'Parallel read',
      'Moved upstream',
    ]),
  )
})
it('replays all modes and cases with stable timing and keeps stopped cases out of execution', () => {
  for (const mode of modes)
    for (const scenario of cases) {
      const run = replay(b, mode, scenario)
      expect(run).toEqual(replay(b, mode, scenario))
      expect(run.at(-1)?.id).toBe(scenario === 'Matched' ? 'invoice-draft' : 'invoice-stop')
      if (scenario === 'Duplicate' || scenario === 'Missing evidence')
        expect(run.some((f) => f.id === 'invoice-explain')).toBe(false)
    }
  const price = (minutes: number) =>
    replay(b, 'Prevention', 'Short receipt', { ...defaults, preventMinutes: minutes }).at(-1)!.cost
  const assisted = replay(b, 'Assisted', 'Short receipt').at(-1)!
  expect(price(1)).toBeLessThan(assisted.cost)
  expect(price(20)).toBeGreaterThan(assisted.cost)
  expect(replay(b, 'Assisted', 'Short receipt', { ...defaults, staff: 1 }).at(-1)!.queue).toBeGreaterThan(
    assisted.queue,
  )
})
