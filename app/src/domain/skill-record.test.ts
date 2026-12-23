import { it, expect } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { proposeSkill, checkSource, skillForm, skillAction } from './skill-record'

const b = structuredClone(getSeedBlueprints()[0])
b.sources[0].text = 'Hold for review.\r\nCompare the invoice and receipt.'
const form = {
  ...proposeSkill(b, 'AP lead', b.sources[0]),
  quote: 'review.\nCompare',
  instructions: 'Compare records.',
  objects: 'Invoices',
  example: 'Flag a missing receipt.',
}

it('matches selected text across Windows line endings without loosening the citation', () => {
  expect(skillForm.safeParse(form).success).toBe(true)
  expect(() => checkSource(b, form)).not.toThrow()
  for (const quote of [' ', 'review. Compare', 'Review.\nCompare'])
    expect(() => checkSource(b, { ...form, quote })).toThrow()
  expect(() => checkSource(b, { ...form, agent: 'no-such-agent' })).toThrow()
})
it('rejects malformed names, overlong instructions and incomplete attestations', () => {
  for (const patch of [{ name: '../bad' }, { instructions: 'x'.repeat(15001) }, { owner: ' ' }])
    expect(skillForm.safeParse({ ...form, ...patch }).success).toBe(false)
  const approval = {
    kind: 'approve',
    process: 'ap',
    processVersion: 1,
    blueprint: 'invoice',
    blueprintVersion: 1,
    previous: 1,
    hash: 'digest',
    reviewer: 'AP reviewer',
    tested: true,
  }
  expect(skillAction.safeParse(approval).success).toBe(true)
  expect(skillAction.safeParse({ ...approval, tested: false }).success).toBe(false)
})
