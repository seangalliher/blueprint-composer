import { it, expect } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { parseDocumentSet, passageContext, replaySet } from '../src/domain/document-set.js'
const input = [
  {
    id: 'first',
    title: 'Code\n1. Invented',
    text: '1. Open case\n~~~js\n1. Not a task\n~~~ note\n2. Not a task either',
    kind: 'requirement' as const,
    provenance: 'user' as const,
  },
  {
    id: 'second',
    title: 'Evidence',
    text: '1. Review details\r\n2. Close case',
    kind: 'requirement' as const,
    provenance: 'user' as const,
  },
  {
    id: 'third',
    title: 'Terms',
    text: 'Narrative only.',
    kind: 'requirement' as const,
    provenance: 'user' as const,
  },
]
it('shows only exact, indexed source context with readable Word positions', () => {
  const text = '[Table 2 offset 0] [Paragraphs 1-3]\r\n# | Action | Role\r\n\r\n[Table 2 offset 0 cells 0s] [Paragraphs 4-6]\r\n1 | Verify receipt | Clerk'
  const { sources } = parseDocumentSet('Test', [input[1], { ...input[2], text }])
  const excerpt = sources.find(s => s.id === 'doc-2-line-5')!
  expect(passageContext(sources, excerpt)).toEqual({
    title: input[2].title, start: 5, end: 5, location: 'Table 2 · Paragraphs 4-6',
    before: [{ line: 2, text: '# | Action | Role' }], after: [],
  })
  expect(passageContext(sources, { ...excerpt, text: '1 | Verify receipt' })).toBeUndefined()
  expect(passageContext(sources, { ...excerpt, id: 'doc-1-line-5' })).toBeUndefined()
  expect(passageContext(sources.filter(s => s.id !== 'local-document-index'), excerpt)).toBeUndefined()
})

it('limits an unfinished literal example to one document on save and replay', () => {
  const text = '1. Open case\n<pre>\n\n2. Example only\n</style>\n- Still an example'
  const draft = parseDocumentSet('Review', [{ ...input[0], text }, input[1]])
  const dir = mkdtempSync(join(tmpdir(), 'pbc-literal-'))
  const db = new BlueprintStore(dir, [])
  try {
    db.saveEditedBlueprint(draft)
    const saved = db.getBlueprint(draft.id)!
    const replay = replaySet('Review', saved.sources)
    expect(replay.sources).toEqual(saved.sources)
    expect(replay.sources.find(s => s.id === 'doc-2-line-1')?.text).toBe('1. Review details')
    expect(replay.nodes.filter(n => n.id.startsWith('step-')).map(n => n.label)).toEqual([
      'Open case', 'Review details', 'Close case',
    ])
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('restarts document parsing and line numbers without mixing source evidence', () => {
  const b = parseDocumentSet('Review', input)
  expect(b.nodes.filter((n) => n.id.startsWith('step-')).map((n) => n.label)).toEqual([
    'Open case',
    'Review details',
    'Close case',
  ])
  expect(b.nodes.some((n) => n.id === 'review-source-3')).toBe(true)
  expect(b.sources.find((s) => s.id === 'doc-2-line-1')?.text).toBe('1. Review details')
  expect(replaySet('Review', b.sources).sources).toEqual(b.sources)
  expect(() => parseDocumentSet('Review', [input[0], input[0]])).toThrow()
  expect(() =>
    parseDocumentSet('Review', [
      { ...input[1], text: '1. Test\n'.repeat(150) },
      { ...input[0], text: '1. More\n'.repeat(51) },
    ]),
  ).toThrow()
})
it('rechecks extracted evidence when saving a new document set', () => {
  const dir = mkdtempSync(join(tmpdir(), 'document-test-'))
  const store = new BlueprintStore(dir, [])
  try {
    const b = parseDocumentSet('Review', input)
    const forged = structuredClone(b)
    forged.sources.find((s) => s.id === 'doc-2-line-1')!.text = 'Fabricated'
    expect(() => store.saveEditedBlueprint(forged)).toThrow()
    expect(store.saveEditedBlueprint(b).sources).toEqual(b.sources)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('retains exact record lists from different documents on the human review step and rejects altered evidence', () => {
  const records = '## Records\r\n\r\n- The signed order\r\n- A receipt'
  const other = 'Records to retain\n- the approval log\n- the final invoice'
  const b = parseDocumentSet('Review', [
    { ...input[0], text: '1. Collect receipts\r\n' + records + '\r\n\r\n## Procedure\r\n2. Close case' },
    { ...input[1], text: '1. Reconcile\n' + other },
  ])
  const review = b.nodes.find(n => n.id === 'document-approval')!
  expect(review.evidenceIds).toEqual(['local-parser-policy', 'doc-1-line-2', 'doc-2-line-2'])
  expect(review.evidenceIds.slice(1).map(id => b.sources.find(s => s.id === id)?.text)).toEqual([records, other])
  expect(b.nodes.filter(n => n.id.startsWith('step-')).map(n => n.label)).toEqual(['Collect receipts', 'Close case', 'Reconcile'])
  const dir = mkdtempSync(join(tmpdir(), 'pbc-records-'))
  const db = new BlueprintStore(dir, [])
  try {
    const forged = structuredClone(b)
    forged.sources.find(s => s.id === 'doc-2-line-2')!.text = 'Different invoice'
    expect(() => db.saveEditedBlueprint(forged)).toThrow()
    db.saveEditedBlueprint(b)
  } finally { db.close() }
  const reopened = new BlueprintStore(dir, [])
  try {
    expect(reopened.getBlueprint(b.id)?.sources).toEqual(b.sources)
    expect(reopened.getBlueprint(b.id)?.nodes).toContainEqual(review)
  } finally {
    reopened.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it.each([
  'Records\n- the receipt\n- Verify the journal',
  'Records\n- the receipt\n- the clerk must verify the invoice',
  'Records\n- [ ] the receipt\n- [ ] the invoice',
  'Records\n1. the receipt\n2. the invoice',
  'Records\n- the receipt\n- the invoice\n  before approval',
  'Records\n- the receipt\n- the invoice\n- Check shipping',
  'Records\n- the receipt\n- the invoice\nRequires authorization',
  'Records\n- the receipt\n- the team must log',
  'Records\n- the receipt\n- the staff file reports',
  'Steps\n- the receipt\n- the invoice',
  '~~~\nRecords\n~~~\n- the receipt\n- the invoice',
])('keeps mixed or uncertain lists as reviewable steps for %s', text => {
  const draft = parseDocumentSet('Review', [{ ...input[0], text }])
  expect(draft.nodes.filter(n => n.id.startsWith('step-')).length).toBeGreaterThanOrEqual(2)
  expect(draft.nodes.find(n => n.id === 'document-approval')?.evidenceIds).toEqual(['local-parser-policy'])
})

it('keeps retired steps and unmatched code markers inside comments out of the draft', () => {
  const b = parseDocumentSet('Example', [
    { ...input[0], text: '<!-- Retired\n1. Former step\n~~~\n-->\n1. Active step' },
  ])
  expect(b.nodes.filter((n) => n.id.startsWith('step-')).map((n) => n.label)).toEqual(['Active step'])
})
