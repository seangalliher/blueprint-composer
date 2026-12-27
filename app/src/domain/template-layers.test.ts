import { expect, it } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { invoiceCollection, rebaseCollection } from './collections'
import { templateLayers, dependentLayers, compareDefinitions } from './template-layers'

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
  expect(compareDefinitions(east.collection,west.collection)?.identical).toBe(true)
  expect(result.designs[0].agents.length).toBeGreaterThan(0)
  expect(result.designs[0].reviews.length).toBeGreaterThan(0)
  expect(result.designs[2].linked).toBe(false)
})

it('uses dependency identity, independent of the order in a requires list',()=>{
  const other=invoiceCollection()
  other.assets.workflow.requires.reverse()
  const result=templateLayers([east,{...east,name:'West',collection:other}])
  expect(result.problems).toEqual([])
  expect(result.groups).toHaveLength(1)
  expect(result.groups[0].processes).toEqual(['East','West'])
  expect(other.assets.workflow.requires).toEqual(['agent','app'])
  expect(east.collection.assets.workflow.requires).toEqual(['app','agent'])
})

it('shows downstream dependencies once and preserves the separate app and agent paths',()=>{
  expect(dependentLayers(east.collection,'company')).toEqual(['app','businessSkill','skill','agent','workflow','process'])
  expect(dependentLayers(east.collection,'businessSkill')).toEqual(['skill','agent','workflow','process'])
  expect(dependentLayers(east.collection,'app')).toEqual(['workflow','process'])
  expect(dependentLayers(east.collection,'process')).toEqual([])
  const other=invoiceCollection()
  other.assets.app.requires.push('agent')
  expect(dependentLayers(other,'agent')).toEqual(['app','workflow','process'])
  expect(dependentLayers(east.collection,'agent')).toEqual(['workflow','process'])
})

it('compares definitions by identity, catches same-version differences and traces consumers',()=>{
  const local=invoiceCollection()
  const incoming=invoiceCollection()
  incoming.assets.skill.prompt+=' Follow the new rule.'
  expect(compareDefinitions(incoming,local)).toMatchObject({
    differences:[{layer:'skill',field:'prompt',local:local.assets.skill.prompt,incoming:incoming.assets.skill.prompt}],
    identical:false,changed:['skill'],review:['agent','workflow','process'],
    same:['company','app','businessSkill'],examplesChanged:false,titleChanged:false,
  })
  incoming.id='unrelated'
  expect(compareDefinitions(incoming,local)).toBeUndefined()
  const next=invoiceCollection()
  next.revision++
  next.assets.workflow.requires.reverse()
  expect(compareDefinitions(next,local)).toMatchObject({identical:false,changed:[],review:[]})
  next.cases[0].name='Another case'
  expect(compareDefinitions(next,local)?.examplesChanged).toBe(true)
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
