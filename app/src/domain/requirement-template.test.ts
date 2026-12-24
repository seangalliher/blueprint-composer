import { expect, it } from 'vitest'
import { packs, type Design } from './company-design'
import { fitsProposal, requirementFile, reviewTemplate, templateFor } from './requirement-template'

const process = {
  id: 'local', blueprint: 'design', revision: 4,
  steps: [
    { id: '1', label: 'Review order', kind: 'approval' as const },
    { id: '2', label: 'Review order', kind: 'read' as const },
    { id: '3', label: 'Get receipts', kind: 'read' as const },
  ],
}
const file = requirementFile.parse({
  schema: 'composer.requirements.v1', name: 'Buying', version: 2,
  rows: [{ label: 'Review order', kind: 'read', setting: 'ledger', reason: 'Map accounts' }],
})
it('exports a strict allowlist, resolves by name and kind and rebinds to local identifiers', () => {
  const result = reviewTemplate(process, file, [], [])
  expect(result.ready).toBe(true)
  expect(result.additions[0]).toMatchObject({
    process: 'local', step: '2', revision: 4, blueprint: 'design',
    source: { name: 'Buying', version: 2, label: 'Review order' },
  })
  expect(templateFor(process, result.additions, 'Buying', 2).data).toEqual(file)
  expect(templateFor({ ...process, revision: 5 }, result.additions, 'Buying', 2).success).toBe(false)
  expect(requirementFile.safeParse({ ...file, company: 'x' }).success).toBe(false)
  expect(requirementFile.safeParse({ ...file, rows: [{ ...file.rows[0], step: 'x' }] }).success).toBe(false)
})
it('checks the wire size including multibyte step labels and attribution', () => {
  const snapshot = { company: 'a', version: 1, fingerprint: 'f'.repeat(64) }
  const draft: Design = {
    ...packs.Acquisition, pack: 'Acquisition', environment: 'Independent', owner: 'Ops',
    country: 'US', currency: 'USD', ledger: 'Standard', calendar: 'FY',
  }
  const link = reviewTemplate(process, file, [], []).additions[0]
  const fill = (char: string) => Array.from({ length: 200 }, (_, i) => ({
    ...link, step: String(i), label: char.repeat(1000), reason: char.repeat(600),
  }))
  expect(fitsProposal({ ...draft, requirements: fill('a') }, snapshot)).toBe(true)
  expect(fitsProposal({ ...draft, requirements: fill('界') }, snapshot)).toBe(false)
})

it('requires explicit decisions on ambiguous, missing and occupied steps', () => {
  const ambiguous = { ...process, steps: [...process.steps, { ...process.steps[1], id: '4' }] }
  expect(reviewTemplate(ambiguous, file, [], []).ready).toBe(false)
  expect(reviewTemplate({ ...process, steps: [] }, file, [], []).ready).toBe(false)
  expect(reviewTemplate(process, file, [], ['1']).ready).toBe(false)
  const manual = reviewTemplate(ambiguous, file, [], ['3'])
  expect(manual.ready).toBe(true)
  expect(manual.additions[0].label).toBe('Get receipts')
  expect(reviewTemplate(process, file, manual.additions, ['3']).ready).toBe(false)
  const repeated = { ...file, rows: [...file.rows, ...file.rows] }
  expect(reviewTemplate(process, repeated, [], []).ready).toBe(false)
  expect(reviewTemplate(process, repeated, [], ['2', null]).ready).toBe(true)
  expect(reviewTemplate(process, repeated, [], [null, null]).ready).toBe(false)
  expect(reviewTemplate(process, file, Array(200).fill(manual.additions[0]), []).ready).toBe(false)
})
