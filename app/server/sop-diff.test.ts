import { expect, it } from 'vitest'
import { parseRequirementDocument } from '../src/domain/blueprint.js'
import { compareProcedure } from '../src/domain/sop-diff.js'

const sop = (...lines: string[]) =>
  parseRequirementDocument('Procedure', lines.map((s, i) => i + 1 + '. ' + s).join('\n'))
it('keeps edited design and original evidence apart from incoming rules', () => {
  const local = sop('Check invoice', 'Require approval')
  local.nodes[1].label = 'Check receipt'
  local.nodes[1].lane = 'Buyer'
  const before = structuredClone(local)
  const result = compareProcedure(local, sop('Send payment', 'Check invoice'))
  expect(result.rows[0]).toMatchObject({
    old: { action: 'Check invoice' },
    design: { action: 'Check receipt', role: 'Buyer' },
    match: { id: 'step-2' },
    localChange: true,
    moved: true,
  })
  expect(result.rows[1].match).toBeUndefined()
  expect(result.unlinked.map((x) => x.action)).toEqual(['Send payment'])
  expect(local).toEqual(before)
})
it('never picks one of two identical instructions on either side', () => {
  const two = sop('Record', 'Record')
  const one = sop('Record')
  for (const { rows } of [compareProcedure(one, two), compareProcedure(two, one)])
    expect(rows.every((r) => !r.match)).toBe(true)
})
it('keeps pointer-only content out of automatic pairing', () => {
  expect(compareProcedure(sop('a'.repeat(270)), sop('b'.repeat(270))).rows[0].match).toBeUndefined()
})
it('refuses an unverifiable baseline or an empty step set', () => {
  const local = sop('Verify')
  expect(() => compareProcedure(local, parseRequirementDocument('Updated', 'Only prose.'))).toThrow(
    /numbered/,
  )
  expect(() => compareProcedure({ ...local, sources: [] }, local)).toThrow(/No saved/)
  local.nodes[1].evidenceIds = []
  expect(compareProcedure(local, local).rows[0].design).toBeUndefined()
})

it('uses the saved row identities when reviewing practice without an incoming file', () => {
  const result = compareProcedure(sop('Verify', 'Verify'))
  expect(result.rows.map((r) => r.match?.id)).toEqual(['step-1', 'step-2'])
  expect(result.unlinked).toEqual([])
})

it('uses unique wording for tentative company matches without copying the parent evidence', () => {
  const local = sop('Check', 'Repeat', 'Repeat')
  local.sources = []
  local.nodes.forEach((n) => {
    n.evidenceIds = ['review']
  })
  const result = compareProcedure(local, undefined, sop('Repeat', 'Check', 'New'))
  expect(result.rows.map((r) => r.design?.id)).toEqual([undefined, 'step-1', undefined])
  expect(result.rows[1].design?.quote).toBeUndefined()
  expect(local.sources).toEqual([])
})
