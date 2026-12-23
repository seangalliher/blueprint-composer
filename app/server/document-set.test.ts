import { it, expect } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { parseDocumentSet, replaySet } from '../src/domain/document-set.js'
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

it('keeps retired steps and unmatched code markers inside comments out of the draft', () => {
  const b = parseDocumentSet('Example', [
    { ...input[0], text: '<!-- Retired\n1. Former step\n~~~\n-->\n1. Active step' },
  ])
  expect(b.nodes.filter((n) => n.id.startsWith('step-')).map((n) => n.label)).toEqual(['Active step'])
})
