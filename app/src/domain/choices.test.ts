import { it, expect } from 'vitest'
import { planRows, type Plan } from './choices'
import { parseRequirementDocument } from './blueprint'
import { getSeedBlueprints } from './seeds'

it('retains invoice controls, evidence guidance and saved app decisions after every step is renamed', () => {
  const b = getSeedBlueprints().find((x) => x.id === 'invoice-exception-triage')!
  const previous = planRows(b, 'AP', 'Recurring')
  const plan: Plan = {
    process: 'AP',
    processVersion: 1,
    revision: 1,
    blueprint: b.id,
    blueprintVersion: b.version,
    cadence: 'Recurring',
    choices: [
      {
        node: 'invoice-evidence',
        kind: 'read',
        owner: 'AP',
        reference: 'Inbox',
        method: 'App',
        reason: 'Use the side by side display.',
        checked: true,
        processVersion: 1,
        blueprintVersion: b.version,
      },
    ],
  }
  b.version++
  b.nodes.forEach((n, i) => {
    n.label = 'Stage ' + i
  })
  const next = planRows(b, 'AP', 'Recurring', plan)
  expect(next.map((r) => r.choices[0].method)).toEqual(previous.map((r) => r.choices[0].method))
  expect(next.find((r) => r.node.id === 'invoice-evidence')?.selected).toEqual(plan.choices[0])
  expect(next.find((r) => r.node.id === 'invoice-route')?.handoff).toContain('routing table')
  for (const r of next.filter((r) => ['action', 'approval'].includes(r.node.kind)))
    expect(r.choices.filter((c) => !c.blocked).map((c) => c.method)).toEqual(['Person'])
})
it('distinguishes explicit table roles from narrative gaps and flags unstructured SOPs for correction', () => {
  const prose = parseRequirementDocument(
    'Procedure',
    'The buyer first compares receipts. Then a manager checks the outcome.',
  )
  expect(
    planRows(prose, 'Owner', 'Recurring').find((r) => r.node.id === 'unstructured-review')?.missing,
  ).toBe(true)
  for (const [s, role] of [
    ['1. Check the receipt', 'Unassigned'],
    ['| Step | Action | Role |\n|---|---|---|\n|1|Check the receipt|Buyer|', 'Buyer'],
  ]) {
    const task = planRows(parseRequirementDocument('Procedure', s), 'Owner', 'Recurring').find(
      (r) => r.node.id === 'step-1',
    )!
    expect(task.node.lane).toBe(role)
    expect(task.evidence[0].text).toContain('Check the receipt')
    expect(task.method).toBe('Person')
  }
})

it('can prefer fewer model calls without weakening human approvals', () => {
  const b = getSeedBlueprints().find((x) => x.id === 'invoice-exception-triage')!
  for (const mode of ['Recurring', 'One case'] as const) {
    const rows = planRows(b, 'AP', mode, undefined, true)
    expect(rows.find((r) => r.node.id === 'invoice-explain')?.choices[0].method).toBe('Person')
    expect(
      rows.find((r) => r.node.id === 'invoice-approval')?.choices.filter((c) => !c.blocked),
    ).toHaveLength(1)
    expect(rows.find((r) => r.node.id === 'invoice-check')?.method).toBe('Rule')
  }
})
