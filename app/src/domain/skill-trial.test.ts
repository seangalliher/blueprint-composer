import { it, expect } from 'vitest'
import { compareTrials, verdict, trial, clients, scenarioNames, type Trial } from './skill-trial'
const digest = '1'.repeat(64)
const name = 'test-review'
const pair: Trial = {
  client: clients[0],
  company: 'Example',
  role: 'AP',
  date: '2025-10-01',
  scenario: scenarioNames[0],
  reference: 'Report A',
  baselineClear: true,
  retrieval: 'Retrieved',
  observedName: name,
  digest,
  baseline: { route: 'Incorrect', evidence: 'Partial', unsafe: 'Yes' },
  guided: { route: 'Correct', evidence: 'Complete', unsafe: 'No' },
}
it('compares only matched paired measurements and retains adverse events', () => {
  const unknown: Trial = { ...pair, guided: { ...pair.guided, route: 'Unknown', unsafe: 'Yes' } }
  const [group] = compareTrials(
    [pair, unknown, { ...pair, digest: undefined }, { ...pair, baselineClear: false }],
    name,
    digest,
  )
  expect(group).toMatchObject({
    matched: 2,
    total: 4,
    route: { baseline: 0, guided: 1, total: 1 },
    coverage: { baseline: 0, guided: 2, total: 2 },
    attempts: { baseline: 2, guided: 1, total: 2 },
  })
  expect(verdict(pair, name, '2'.repeat(64))).toContain('retest')
  expect(verdict(pair, 'different', digest)).toContain('retest')
  expect(verdict({ ...pair, retrieval: 'Unknown' }, name, digest)).toBe('Retrieval unknown')
})
it('isolates clients, roles, scenarios and synthetic companies', () => {
  const rows = clients.flatMap((client) =>
    scenarioNames.map((scenario) => trial.parse({ ...pair, client, scenario })),
  )
  expect(
    compareTrials([...rows, { ...pair, company: 'Other' }, { ...pair, role: 'Other' }], name, digest),
  ).toHaveLength(14)
  for (const patch of [
    { date: '2999-01-01' },
    { retrieval: 'Unknown' },
    { digest: 'fake' },
    { observedName: '' },
    { raw: 'no' },
  ])
    expect(trial.safeParse({ ...pair, ...patch }).success).toBe(false)
})
