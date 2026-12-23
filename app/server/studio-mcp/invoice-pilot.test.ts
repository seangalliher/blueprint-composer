import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { REPO_ROOT } from '../paths.js'
import { buildMappedStudioPlan, invoicePilot } from './invoice-pilot.js'
import { compileStudioWorkflowDefinition, EMBEDDED_AGENT_NODE_BINDING, verifyWorkflowDefinitionReadback } from './workflow-compiler.js'

const sop = readFileSync(join(REPO_ROOT, 'samples/process-documents/source-to-pay/invoice-exception-triage.md'), 'utf8')
describe('AP-SOP-014', () => {
  it('retains evidence, human review and the mapped decision after reopening', () => {
    const { process, blueprint, plan } = invoicePilot(sop)
    expect(blueprint.nodes.filter(n => n.id.startsWith('step-'))).toHaveLength(8)
    expect(blueprint.nodes.find(n => n.id === 'step-4')?.evidenceIds).toContain('requirement-line-27')
    expect(plan.agents[0]?.instructions).toContain('Start with the computed route verbatim')
    expect(plan.unconfiguredNodeIds).toContain('document-approval')
    expect(buildMappedStudioPlan(process, blueprint, { includeDecisions: true })).toEqual(plan)
    const payload = compileStudioWorkflowDefinition(plan, EMBEDDED_AGENT_NODE_BINDING)
    const condition = payload.definition.actions.cond_1_step_4
    if (condition?.type !== 'If') throw new Error('Missing line check')
    const rule = JSON.stringify(condition.expression)
    for (const field of ['ordered', 'received', 'billed', 'posted', 'invoiceCents', 'poCents', 'currency']) expect(rule).toContain(field)
    expect(rule).toContain('10000')
    expect(JSON.stringify(condition.else)).toContain('routine review')
    expect(Object.keys(payload.definition.actions)).toHaveLength(2)
    expect(verifyWorkflowDefinitionReadback(plan, EMBEDDED_AGENT_NODE_BINDING, payload).matches).toBe(true)
    const altered = JSON.parse(JSON.stringify(payload).replaceAll('10000)', '50000)'))
    expect(verifyWorkflowDefinitionReadback(plan, EMBEDDED_AGENT_NODE_BINDING, altered).matches).toBe(false)
  })
  it('refuses changed documents, changed nodes and transports without decisions', () => {
    expect(() => invoicePilot(sop + '9. Send payment')).toThrow('changed')
    const { process, blueprint } = invoicePilot(sop)
    expect(() => buildMappedStudioPlan(process, blueprint)).toThrow('MCP')
    blueprint.nodes[1]!.label = 'Changed'
    expect(() => buildMappedStudioPlan(process, blueprint, { includeDecisions: true })).toThrow('changed')
  })
})
