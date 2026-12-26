import { z } from 'zod'
import { collectionSchema, matchInvoice, validateCollection, type Collection } from './collections'
import type { Blueprint } from './contracts'
import type { ManagedProcess } from './process-catalog'
import { buildStudioDraftPlan, studioReviewOutputSchema } from './studio-draft'

export function collectionReview(process:ManagedProcess, blueprint:Blueprint, collection:Collection) {
  try {
    const c=collectionSchema.parse(collection)
    validateCollection(c,blueprint)
    const plan=buildStudioDraftPlan(process,blueprint,{pinModels:false})
    const agent=plan.agents.find(a=>a.sourceNodeId===c.assets.agent.agentStep)
    const reviewer=blueprint.nodes.find(n=>n.id===c.assets.workflow.reviewStep)
    if (!agent || !reviewer) return
    const examples=c.cases.map(row=>{
      const {ordered,received,invoiced}=row
      const result=matchInvoice(row)
      const difference=invoiced-received
      const expected=result==='match' ? 'Quantities agree. Price and duplicate checks are still open.'
        : difference===0 ? 'The receipt and invoice agree but differ from the order. Investigate the difference.'
        : 'The invoice shows '+Math.abs(difference)+(Math.abs(difference)===1?' unit ':' units ')+
          (difference>0?'more':'fewer')+' than the receipt. Investigate the difference.'
      return {name:row.name,expected,input:result===row.expected ?
        'Synthetic invoice, one line in units. Ordered '+ordered+', received '+received+', invoiced '+invoiced+'. No price or prior posting evidence supplied.'
        : undefined}
    })
    return {examples,agent:agent.name,reviewer:c.assets.workflow.reviewer,inputName:plan.inputName}
  } catch {
    return
  }
}

const flags=studioReviewOutputSchema.properties
const output=z.strictObject({
  reviewBrief:z.string().trim().min(1),
  missingFacts:z.array(z.string().trim().min(1)),
  requiresHumanReview:z.literal(flags.requiresHumanReview.const),
  executionState:z.literal(flags.executionState.const),
})
export function inspectReview(text:string) {
  if (text.length>16000) return
  try {
    const parsed=output.safeParse(JSON.parse(text))
    if (parsed.success) return parsed.data
  } catch {
    return
  }
}
