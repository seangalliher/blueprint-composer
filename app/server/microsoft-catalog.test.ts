import { expect, it } from 'vitest'
import { defaultScenario, recommend, type CatalogItem } from '../src/domain/catalog-design.js'
import { buildStudioDraftPlan } from '../src/domain/studio-draft.js'
import { designProcess } from './microsoft-catalog.js'

const invoice: CatalogItem = {
  id:'75.50.020.000', area:'Source to pay', name:'Process supplier invoices', group:'Manage accounts payable',
  products:'Finance; Business Central', scenarios:['Record invoices in Dynamics 365 Business Central','Record supplier invoices in Dynamics 365 Finance'],
  activities:[['Inspect purchase journal'],['Confirm product receipt']],
}
it('scopes evidence and recipe matches to the chosen application', () => {
  expect(defaultScenario(invoice)).toBe(1)
  expect(recommend(invoice,0).recipes).toEqual([])
  const plan = recommend(invoice,1)
  expect(plan.recipes.map(r=>r.slug)).toContain('vendor-invoice-three-way-match-status')
  expect(plan.steps.join(' ')).toContain('Confirm product receipt')
  expect(plan.steps.join(' ')).not.toContain('Inspect purchase journal')
  expect(plan.connectors).toEqual(['Fin & Ops Apps (Dynamics 365)'])
})
it('generates an ordered advisory draft and retains an unbound human approval with a rejection path', () => {
  const { process, blueprint } = designProcess(invoice,{ owner:'AP manager',scenario:1,steps:'Read receipts\nCheck price differences' })
  const plan = buildStudioDraftPlan(process,blueprint,{pinModels:false})
  expect(plan.agents).toHaveLength(1)
  expect(plan.agents[0].instructions).toContain('duplicate invoices')
  expect(plan.agents[0].instructions).toContain('Check price differences')
  expect(plan.unconfiguredNodeIds).toContain('document-approval')
  expect(plan.publish || plan.execute).toBe(false)
  expect(blueprint.nodes.find(n=>n.kind==='approval')?.lane).toBe('AP manager')
  expect(blueprint.edges.find(e=>e.from===plan.agents[0].sourceNodeId)?.to).toBe('document-approval')
  expect(blueprint.edges.find(e=>e.id==='review-rejected')?.to).toBe('document-revise')
})
it('keeps freight invoices distinct from AP and does not suggest recipes from unrelated rows', () => {
  const plan = recommend({...invoice,id:'60.00.000.000',name:'Process freight invoices', area:'Inventory to deliver'})
  expect(plan.agent).toBe('Freight audit')
  expect(plan.steps.join(' ')).toContain('carrier charge lines')
  expect(plan.recipes).toEqual([])
})
it('rejects an oversized draft before saving anything', () => {
  expect(()=>designProcess(invoice,{ owner:'AP',scenario:0,steps:'abc\n'.repeat(21) })).toThrow()
})
it('can separate intake and analysis without creating any system permissions', () => {
  const { process, blueprint } = designProcess(invoice,{ owner:'AP',scenario:1,steps:'Identify case\nCompare receipts',separateEvidence:true })
  const draft = buildStudioDraftPlan(process,blueprint,{pinModels:false})
  expect(draft.agents.map(a=>a.name)).toEqual(['1. Evidence intake · Process supplier invoices','2. Invoice matching · Process supplier invoices'])
  expect(draft.kind).toBe('tool-free-review-draft')
})
