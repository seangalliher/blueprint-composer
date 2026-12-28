import { expect, it } from 'vitest'
import { reviewHistory } from './library-history'

const from = '2'.repeat(40)
const to = '4'.repeat(40)
const old = 'a'.repeat(64)
const current = 'b'.repeat(64)
const history = '# Blueprint library history\n\n## invoice\n\nInitial invoice review.\n'
const base = { history, downloads: new Map([
  ['invoice/blueprint.json', old], ['invoice/agent/SKILL.md', old], ['invoice/cowork.md', old],
]) }
const downloads = new Map([
  ['invoice/blueprint.json', old], ['invoice/agent/SKILL.md', current], ['invoice/listing.json', current],
])
const after = history + '\n## invoice\n\nUpdated skill and listing. Retired the prompt.\n'

it('identifies exactly which downloads to recover without copying contributor prose', () => {
  const report = reviewHistory(base, { history:after, downloads }, from, to)
  for (const text of [from, to, old, current, 'Changed · `invoice/agent/SKILL.md`',
    'Added · `invoice/listing.json`', 'Removed · `invoice/cowork.md`']) expect(report).toContain(text)
  expect(report).not.toMatch(/blueprint.json|Updated skill|Retired the prompt/)
  expect(reviewHistory(base, base, from, from)).toContain('No changes')
})

it('requires fresh entries for companion edits, license changes and each affected folder', () => {
  for (const note of [history, after.replace('## invoice\n\nUpdated','## other\n\nUpdated'),
    history+'## invoice\n\nBrief.\n', history+'Changed.\n'])
    expect(() => reviewHistory(base,{ history:note, downloads }, from, to)).toThrow(/entry|changelog|folder/)
  const more = new Map(downloads).set('LICENSE-CODE', current).set('another/blueprint.json',current)
  expect(() => reviewHistory(base,{ history:after, downloads:more }, from, to)).toThrow(/licenses/)
  const complete = after+'## licenses\n\nExplain the licensing change.\n## another\n\nIntroduce the second example.\n'
  expect(reviewHistory(base,{ history:complete, downloads:more }, from, to)).toContain('LICENSE-CODE')
})

it('allows historical checkouts and rejects truncation, deletion or edits to published notes', () => {
  const legacy = { downloads:base.downloads }
  expect(reviewHistory(legacy, legacy, from, to)).toContain('No changes')
  expect(reviewHistory(legacy, base, from, to)).toContain('No changes')
  expect(() => reviewHistory(base,legacy,from,to)).toThrow(/intact/)
  expect(() => reviewHistory(base,{...base,history:after.replace('Initial','Different')},from,to)).toThrow(/intact/)
  expect(() => reviewHistory(base,base,'HEAD',to)).toThrow(/commit/)
})
