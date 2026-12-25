import { expect, it } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { invoiceCollection, rebaseCollection } from './collections'
import { templateLayers } from './template-layers'

const blueprint = getSeedBlueprints().find(b => b.id === 'invoice-exception-triage')!
const east = { name: 'East', blueprint, collection: invoiceCollection() }

it('shows one shared definition while retaining both process links and manual designs', () => {
  const ids = new Map(blueprint.nodes.map(n => [n.id, 'west-' + n.id]))
  const west = { name: 'West', blueprint: { ...blueprint, nodes: blueprint.nodes.map(n => ({ ...n, id: ids.get(n.id)! })) },
    collection: rebaseCollection(east.collection, ids) }
  const result = templateLayers([east, west, { name: 'Manual', blueprint }])
  expect(result.problems).toEqual([])
  expect(result.groups).toHaveLength(1)
  expect(result.groups[0].processes).toEqual(['East', 'West'])
  expect(result.designs[0].agents.length).toBeGreaterThan(0)
  expect(result.designs[0].reviews.length).toBeGreaterThan(0)
  expect(result.designs[2].linked).toBe(false)
})

it('refuses conflicting versions, content, missing links, and circular dependencies', () => {
  for (const change of [
    (c: typeof east.collection) => { c.revision++ },
    (c: typeof east.collection) => { c.assets.skill.prompt += ' Another rule.' },
    (c: typeof east.collection) => { c.assets.agent.agentStep = 'absent' },
    (c: typeof east.collection) => { c.assets.company.requires.push('process') },
    (c: typeof east.collection) => { c.assets.workflow.requires = [] },
  ]) {
    const collection = invoiceCollection()
    change(collection)
    expect(templateLayers([east, { ...east, name: 'West', collection }]).problems).toHaveLength(1)
  }
})
