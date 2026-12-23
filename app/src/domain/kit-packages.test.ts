import { expect, it } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { initialProcessCatalog } from './process-catalog'
import { buildProcessKit } from './process-kit'
import { proposeSkill, type SkillRecord } from './skill-record'
import { pluginManifest, recipeFiles } from './kit-packages'
const b = getSeedBlueprints()[1]
const [p] = initialProcessCatalog([b])
const record: SkillRecord = {
  process: p.id,
  processVersion: p.version,
  blueprint: b.id,
  blueprintVersion: b.version,
  version: '1.0.2',
  revision: 3,
  hash: 'local',
  tested: true,
  reviewer: 'internal reviewer',
  exports: [],
  form: {
    ...proposeSkill(b, 'private owner'),
    objects: 'Invoice',
    instructions: 'Check receipt.',
    example: 'Flag missing goods.',
  },
}
const opts = { process: p, builtAt: '2026-12-01T00:00:00Z', reviewed: record }
const accent = '#' + '123456'
const pub = {
  name: 'Sample',
  title: 'AP check',
  id: '4d3028eb-af74-456e-908e-bcf1e45e9263',
  websiteUrl: 'https://example.org',
  privacyUrl: 'https://example.org/privacy',
  termsOfUseUrl: 'https://example.org/terms',
}
const author = {
  github: 'sample',
  license: 'MIT',
  tag: 'source-to-pay',
  generated: 'human',
  mutates: 'no',
  rights: true,
}
it('requires a current local review and protects both skill files', async () => {
  const kit = await buildProcessKit(b, opts)
  expect(kit.files.filter((f) => f.path.endsWith('SKILL.md'))).toHaveLength(2)
  for (const change of [
    { tested: false },
    { reviewer: null },
    { processVersion: p.version + 1 },
    { blueprintVersion: b.version + 1 },
    { form: { ...record.form, name: kit.skillName } },
  ])
    await expect(buildProcessKit(b, { ...opts, reviewed: { ...record, ...change } })).rejects.toThrow()
})
it('requires real publisher inputs and excludes local records', () => {
  const recipe = recipeFiles(record, author, '2026-12-01')
  const manifest = pluginManifest(record, pub, accent)
  expect(manifest.agentSkills[0].folder).toBe('./skills/' + record.form.name)
  expect(JSON.stringify([recipe, manifest])).not.toMatch(/private owner|internal reviewer/)
  for (const url of ['http://example.org', 'https://user:pass@example.org', 'https://example.org?token=foo'])
    expect(() => pluginManifest(record, { ...pub, websiteUrl: url }, accent)).toThrow()
  for (const change of [{ rights: false }, { license: '' }, { github: '' }])
    expect(() => recipeFiles(record, { ...author, ...change }, '2026-12-01')).toThrow()
  expect(() => pluginManifest({ ...record, reviewer: null }, pub, accent)).toThrow()
})
