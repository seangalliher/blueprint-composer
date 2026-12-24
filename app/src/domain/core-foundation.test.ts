import { describe, expect, it } from 'vitest'
import {
  compareSetup,
  coreFoundation,
  emptyFoundation,
} from './core-foundation'
import { issues, type Design } from './company-design'

const company = { id: 'local', name: 'Parent', entity: 'A', version: 1 }
const environmentId = '12345678-1234-4123-8123-123456789abc'
const core = coreFoundation.parse({
  ...emptyFoundation(company.entity),
  environmentId,
  mode: 'Existing company',
  observation: {
    environmentId,
    entity: 'A',
    source: 'Manual check',
    date: '2025-01-02',
    values: { currency: 'CAD', country: 'US' },
  },
})
const target = {
  country: 'US',
  currency: 'USD',
  ledger: 'Shared',
  calendar: 'FY',
}
const current = {
  company,
  issues: [],
  processes: [{ area: 'Source to pay' }, { area: 'Record to report' }],
}
const proposal = {
  pack: 'Acquisition',
  environment: 'Dynamics 365',
  ...target,
  core,
} as const

describe('Dynamics company foundation', () => {
  it('keeps absent, different and manually matching values separate', () => {
    const rows = compareSetup('A', target, core)
    expect(rows.map((r) => r.status)).toEqual([
      'Matches entry',
      'Different',
      'Unknown',
      'Unknown',
      'No target',
      'No target',
      'No target',
      'No target',
    ])
    expect(issues(current, proposal, false)).toEqual([
      'Accounting currency differs from the recorded value. Review Core setup.',
    ])
    expect(issues(current, { ...proposal, currency: 'CAD' }, false)).toEqual([])
  })
  it('refuses to replay evidence in a different environment or company', () => {
    for (const changes of [
      { mode: 'New company' },
      { entity: 'B' },
      { environmentId: crypto.randomUUID() },
    ]) {
      expect(coreFoundation.safeParse({ ...core, ...changes }).success).toBe(
        false,
      )
    }
    expect(compareSetup('B', target, core).every((r) => !r.actual)).toBe(true)
    expect(
      issues(
        { ...current, company: { ...company, entity: 'B' } },
        proposal,
        false,
      ),
    ).toContain('Recheck the legal entity in Core setup.')
  })
  it('rejects incomplete, future and unknown evidence fields', () => {
    for (const patch of [
      { source: ' ' },
      { date: '2999-01-01' },
      { values: { unknown: 'x' } },
    ]) {
      expect(
        coreFoundation.safeParse({
          ...core,
          observation: { ...core.observation, ...patch },
        }).success,
      ).toBe(false)
    }
  })
  it('keeps standalone and legacy plans readable without adding target bindings', () => {
    for (const environment of [
      'Dynamics 365',
      'Independent',
    ] as Design['environment'][]) {
      expect(
        issues(current, { pack: 'Acquisition', environment }, false),
      ).toEqual([])
    }
  })
})
