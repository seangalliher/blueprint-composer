import { procedureCategory } from './procedure-category.js'
import { z } from 'zod'
import type { Blueprint } from './contracts'
import { buildStudioDraftPlan, studioReviewOutputSchema, type StudioDraftPlan } from './studio-draft'
import type { ManagedProcess } from './process-catalog'
import type { StudioMcpValidation } from '../ui/studio-mcp-client'
import { invoicePricePolicy } from './invoice-price.js'

export const coverageSchema = z.array(
  z.object({
    id: z.string(),
    status: z.enum([
      'Manual start',
      'Agent review',
      'Price rule',
      'Review check',
      'Missing',
      'Goal',
    ]),
    behavior: z.string(),
  }),
)

type Rows = z.infer<typeof coverageSchema>

// Retained plans can predate the current compiler. Check their own rows
// against the saved diagram without substituting a new plan.
export function matchesCoverage(blueprint:Blueprint,rows:Rows|undefined):rows is Rows {
  if(!rows || !rows.length || rows.length!==blueprint.nodes.length ||
    new Set(rows.map(row=>row.id)).size!==rows.length) return false
  return rows.every(({id,status,behavior},i)=>{
    const node=blueprint.nodes[i]
    if(node.id!==id || !behavior.trim()) return false
    switch(node.kind){
      case 'trigger': return !node.startPlan && status==='Manual start'
      case 'end': return status==='Goal'
      case 'agent': return status==='Agent review'
      case 'decision': return status==='Missing' || status==='Review check' || (status==='Price rule' && id==='step-4')
      default: return status==='Missing'
    }
  })
}

// Check the shape of a new review independently of the environment's
// model choices. The server still verifies the compiled definition on write.
export function matchesValidationPlan(process:ManagedProcess,blueprint:Blueprint,plan:StudioMcpValidation['plan']) {
  const {coverage,omittedControls,includedDecisions,handoffs}=plan
  if(!matchesCoverage(blueprint,coverage) || !omittedControls || !includedDecisions || !handoffs) return false
  let expected:StudioDraftPlan
  try { expected=buildStudioDraftPlan(process,blueprint,{includeDecisions:true,pinModels:false}) }
  catch { return false }
  const decisions=expected.decisions ?? []
  const nodes=new Map(blueprint.nodes.map(node=>[node.id,node]))
  const rows=new Map(coverage.map(row=>[row.id,row]))
  return plan.processId===expected.processId && plan.processVersion===expected.processVersion &&
    plan.blueprintId===expected.blueprintId && plan.blueprintVersion===expected.blueprintVersion &&
    plan.agentCount===expected.agents.length && handoffs.length===plan.agentCount &&
    handoffs.every((item,i)=>item.step===expected.agents[i].sourceNodeId &&
      item.previous===(expected.agents[i-1]?.sourceNodeId ?? null) &&
      JSON.stringify(item.fields)===JSON.stringify(studioReviewOutputSchema.required)) &&
    plan.decisionCount===decisions.length && includedDecisions.length===decisions.length &&
    decisions.every((decision,i)=>{
      const item=includedDecisions[i]
      const row=rows.get(item.sourceNodeId)
      const covered=item.rule
        ? decisions.length===1 && row?.status==='Price rule' && row.behavior===priceBehavior(item.rule)
        : row?.status==='Review check'
      return covered && item.sourceNodeId===decision.sourceNodeId && item.label===decision.label &&
        item.trueBranchLabel===decision.trueBranchLabel && item.falseBranchLabel===decision.falseBranchLabel
    }) &&
    plan.unconfiguredNodeCount===expected.unconfiguredNodeIds.length &&
    omittedControls.length===plan.unconfiguredNodeCount &&
    expected.unconfiguredNodeIds.every((id,i)=>{
      const item=omittedControls[i]
      const node=nodes.get(id)
      return item.nodeId===id && item.kind===node?.kind && item.label===node.label && rows.get(id)?.status==='Missing'
    })
}

function priceBehavior(rule:'invoice-line-strict-v1'|'invoice-line-v1') {
  const {percent,lineCents}=invoicePricePolicy(rule==='invoice-line-strict-v1')
  return 'Checks supplied USD line data, prior posting and quantity. Flags price differences above ' +
    percent + '% or $' + (lineCents / 100).toFixed(2) + ' per line. No Finance lookup.'
}

/** Describe the validated MCP review plan. A diagram label is never evidence of execution. */
export function studioCoverage(
  blueprint: Blueprint,
  plan: StudioDraftPlan,
): z.infer<typeof coverageSchema> {
  if (
    plan.blueprintId !== blueprint.id ||
    plan.blueprintVersion !== blueprint.version
  )
    throw new Error('The workflow plan belongs to another blueprint revision.')
  const sources = new Map(blueprint.sources.map((s) => [s.id, s]))
  const decisions = new Map(plan.decisions?.map((d) => [d.sourceNodeId, d]))
  const agents = new Map(plan.agents.map((a, i) => [a.sourceNodeId, i + 1]))
  return blueprint.nodes.map((n) => {
    const id = n.id
    const agent = agents.get(id)
    if (n.kind === 'trigger')
      return {
        id,
        status: 'Manual start',
        behavior: 'A person supplies Case details. No automatic trigger.',
      }
    if (n.kind === 'end')
      return {
        id,
        status: 'Goal',
        behavior: 'The draft does not verify this business outcome.',
      }
    if (n.kind === 'agent' && agent)
      return {
        id,
        status: 'Agent review',
        behavior:
          'Review ' +
          agent +
          ' uses supplied information. No tools or authority to act.',
      }
    const d = decisions.get(id)
    if (n.kind === 'decision' && d) {
      if (d.rule) {
        return {id,status:'Price rule',behavior:priceBehavior(d.rule)}
      }
      const check = d.afterAgentSourceNodeId
        ? 'Checks whether review ' +
          agents.get(d.afterAgentSourceNodeId) +
          ' listed zero missing facts.'
        : 'Checks whether Case details contains any text.'
      return {
        id,
        status: 'Review check',
        behavior:
          check +
          ' Records a branch note only. The stated business rule is not enforced.',
      }
    }

    if (procedureCategory(n, sources) === 'Approval')
      return {
        id,
        status: 'Missing',
        behavior:
          'The SOP assigns approval to ' +
          n.lane +
          '. Studio does not request or wait for this approval.',
      }
    const gaps = {
      approval: 'No approval is requested. No one is required to respond.',
      read: 'No data is retrieved. Supply the evidence manually.',
      rule: 'No automated step runs. No data is retrieved or changed.',
      action: 'No business action runs or record changes.',
      decision: 'No branch runs for this decision.',
      agent: 'This agent is missing from the plan.',
    }
    return { id, status: 'Missing', behavior: gaps[n.kind] }
  })
}
