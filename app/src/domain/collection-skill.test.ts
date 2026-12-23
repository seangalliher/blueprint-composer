import { expect, it } from 'vitest'
import { collectionCredits, collectionSkill } from './collection-skill'
import { invoiceStarter } from './library-pack'
import { originFor } from './lineage'
import { getSeedBlueprints } from './seeds'
import { proposeSkill, renderSkill, skillForm } from './skill-record'

const b = getSeedBlueprints().find((p) => p.id === 'invoice-exception-triage')!
it('uses the customized matching prompt, preserves evidence and keeps the Finance procedure separate', async () => {
  const origin = originFor(await invoiceStarter(b))
  const c = origin.collection!
  c.assets.skill.prompt = 'Check the ordered units first.'
  const patch = collectionSkill(origin, b)
  expect(patch?.agent).toBe(c.assets.agent.agentStep)
  const base = proposeSkill(b, 'AP lead')
  const form = skillForm.parse({ ...base, ...patch })
  expect(form.quote).toBe(base.quote)
  expect(form.owner).toBe('AP lead')
  const file = renderSkill(form, '1.0.0').markdown
  expect(file).toContain(c.assets.skill.prompt)
  expect(file).toContain('10 ordered, 8 received, 10 invoiced')
  expect(file).not.toContain(c.assets.businessSkill.procedure)
  expect(collectionCredits(origin)).toContain('CC-BY-4.0')
  expect(collectionCredits(origin)).toContain('Sean Galliher')
})
it('refuses stale references, restricted imports, inconsistent examples and unsafe instructions', async () => {
  const origin = originFor(await invoiceStarter(b))
  expect(collectionSkill({ ...origin, restricted: true }, b)).toBeUndefined()
  expect(
    collectionSkill(origin, { ...b, nodes: b.nodes.filter((n) => n.kind !== 'approval') }),
  ).toBeUndefined()
  origin.collection!.cases[0].expected = 'match'
  expect(collectionSkill(origin, b)).toBeUndefined()
  origin.collection!.cases[0].expected = 'investigate'
  origin.collection!.assets.skill.prompt = 'See https://example.org/instructions'
  expect(collectionSkill(origin, b)).toBeUndefined()
})
