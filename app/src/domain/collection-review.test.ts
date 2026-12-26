import { expect,it } from 'vitest'
import { invoiceCollection } from './collections'
import { initialProcessCatalog } from './process-catalog'
import { getSeedBlueprints } from './seeds'
import { collectionReview,inspectReview } from './collection-review'

function setup(){
  const b=getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!
  const p=initialProcessCatalog([b])[0]
  const c=invoiceCollection()
  return {b,p,c}
}
it('uses the manual plan and copies only fixed synthetic context and quantities',()=>{
  const {b,p,c}=setup()
  c.cases[0].name='Private supplier'
  p.ownerRole='Internal reviewer'
  const plan=collectionReview(p,b,c)!
  expect(plan.reviewer).toBe(c.assets.workflow.reviewer)
  expect(plan.inputName).toBe('Case details')
  expect(plan.examples[0].input).toBe('Synthetic invoice, one line in units. Ordered 10, received 8, invoiced 10. No price or prior posting evidence supplied.')
  expect(plan.examples[0].expected).toContain('2 units more')
  expect(plan.examples[1].expected).toContain('Quantities agree')
  expect(plan.examples[2].input).toContain('invoiced 12')
  c.cases[0].expected='match'
  expect(collectionReview(p,b,c)?.examples[0].input).toBeUndefined()
})
it('withholds handoff for incompatible or nonmanual drafts',()=>{
  const {b,p,c}=setup()
  expect(collectionReview({...p,blueprintId:'another'},b,c)).toBeUndefined()
  const broken=structuredClone(c)
  broken.assets.workflow.reviewStep='removed'
  expect(collectionReview(p,b,broken)).toBeUndefined()
  b.nodes.find(n=>n.kind==='trigger')!.startPlan={kind:'agent',caller:'Buyer',inputs:'Line',response:'Brief',caseKey:'Case'}
  expect(collectionReview(p,b,c)).toBeUndefined()
})
it('checks only the advisory response shape and rejects claims of execution',()=>{
  const answer={reviewBrief:'Check receipt.',missingFacts:['Price'],requiresHumanReview:true,executionState:'not-executed'}
  expect(inspectReview(JSON.stringify(answer))).toEqual(answer)
  for (const patch of [{requiresHumanReview:false},{executionState:'posted'},{reviewBrief:' '},{missingFacts:[1]},
    {reviewBrief:'x'.repeat(16000)},{extra:true}]) expect(inspectReview(JSON.stringify({...answer,...patch}))).toBeUndefined()
  expect(inspectReview('{')).toBeUndefined()
})
