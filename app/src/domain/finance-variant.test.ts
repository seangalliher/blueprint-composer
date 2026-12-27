import { expect, it } from 'vitest'
import { forkVariant, readVariant, variantPatch, initialRules, type Rules } from './finance-variant'
const source = { country: 'US', currency: 'USD', ledger: 'Private ledger', calendar: 'Private calendar' }
const rules: Rules = { country: 'keep', currency: 'parameter', calendar: 'shared', ledger: 'exclude' }
it('keeps only deliberate local values and forks with anonymous ancestry', () => {
  const first = forkVariant(undefined, rules, source, false)!
  expect(first).toMatchObject({ kept: { country: 'US' }, rules })
  const local = readVariant(JSON.stringify(first))!
  const portable = forkVariant(local, { ...rules, ledger: 'keep' }, source, true)!
  expect(portable.lineage.slice(0, -1)).toEqual(local.lineage)
  expect(portable.rules).toEqual({ ...rules, country: 'parameter', ledger: 'shared' })
  expect(readVariant(JSON.stringify(portable))).toEqual(portable)
  for (const value of Object.values(source)) expect(JSON.stringify(portable)).not.toContain(value)
  const fork = forkVariant(portable, portable.rules, {}, false)!
  expect(fork.lineage.slice(0, -1)).toEqual(portable.lineage)
  expect(fork).toMatchObject({ kept: {} })
})
it('requires fresh answers and blocks partial changes', () => {
  expect(variantPatch(initialRules, source, source).patch).toBeUndefined()
  expect(variantPatch(rules, source, { currency: 'CAD' }).missing).toEqual(['Fiscal calendar'])
  expect(variantPatch(rules, source, { currency: 'CAD', calendar: 'North' }).patch).toEqual({
    country: 'US',
    currency: 'CAD',
    calendar: 'North',
  })
  expect(variantPatch(rules, source, { currency: 'EUR', calendar: 'South' }).patch).toEqual({
    country: 'US',
    currency: 'EUR',
    calendar: 'South',
  })
  expect(variantPatch(rules, source, { currency: 'EUR', calendar: 'x\u202Ey' }).patch).toBeUndefined()
  expect(variantPatch(rules, source, { currency: '9', calendar: 'South' }).patch).toBeUndefined()
  expect(variantPatch({ ...rules, country: 'shared' }, source, source).patch).toBeUndefined()
  expect(forkVariant(undefined, rules, {}, false)).toBeUndefined()
})
it('refuses hidden values, identifiers, invalid rules, approvals and forged history shapes', () => {
  const first = forkVariant(undefined, rules, source, false)!
  const portable = forkVariant(first, rules, source, true)!
  for (const extra of [
    { kept: source },
    { host: 'hidden' },
    { entity: 'ABC' },
    { approve: true },
    { deploy: true },
    { name: 'text' },
    { lineage: [] },
    { lineage: [crypto.randomUUID()] },
    {
      lineage: Array(65)
        .fill(0)
        .map(() => crypto.randomUUID().replaceAll('-', '').slice(0, 24)),
    },
    { lineage: [...portable.lineage, portable.lineage[0]] },
    { rules },
    { rules: { ...rules, country: 'shared' } },
  ]) {
    expect(readVariant(JSON.stringify({ ...portable, ...extra }))).toBeUndefined()
  }
  expect(readVariant(JSON.stringify({ ...first, kept: source }))).toBeUndefined()
  expect(readVariant(JSON.stringify(portable).replace('"rules":', '"rules":{},"rules":'))).toBeUndefined()
  expect(readVariant(' '.repeat(16385))).toBeUndefined()
})
