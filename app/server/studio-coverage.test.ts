import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { WorkflowCoverage } from '../src/components/WorkflowCoverage'
import { studioCoverage } from '../src/domain/studio-coverage'
import { manualDesign } from './microsoft-catalog'
import { addReviewAgent } from '../src/domain/review-agents'

import { buildStudioDraftPlan } from '../src/domain/studio-draft'
import { designProcess } from './microsoft-catalog'
import { invoicePilot } from './studio-mcp/invoice-pilot'
import {
  compileStudioWorkflowDefinition,
  EMBEDDED_AGENT_NODE_BINDING,
} from './studio-mcp/workflow-compiler'
import { REPO_ROOT } from './paths'

const text = readFileSync(
  join(
    REPO_ROOT,
    'samples/process-documents/source-to-pay/invoice-exception-triage.md',
  ),
  'utf8',
)
it('describes an imported procedure without inheriting the special invoice mapping', () => {
  const { blueprint: source, process } = manualDesign({
    name: 'Supplier review',
    area: 'Source to pay',
    owner: 'AP reviewer',
    mode: 'procedure',
    text,
  })
  const { blueprint } = addReviewAgent(source, {
    afterNodeId: 'step-4',
    purpose: 'explain-exceptions',
  })
  expect(blueprint.id).toBe(process.blueprintId)
  const plan = buildStudioDraftPlan(process, blueprint, {
    includeDecisions: true,
  })
  const rows = studioCoverage(blueprint, plan)
  expect(rows.map((r) => r.id)).toEqual(blueprint.nodes.map((n) => n.id))
  expect(rows.some((r) => r.status === 'Price rule')).toBe(false)
  expect(rows.find((r) => r.id === 'document-approval')?.status).toBe('Missing')
  expect(() =>
    studioCoverage({ ...blueprint, version: blueprint.version + 1 }, plan),
  ).toThrow('revision')
})
it('reflects the generated catalog plan in the Studio review without claiming a bound approval', () => {
  const { blueprint, process } = designProcess(
    {
      id: '75.50.020.000',
      area: 'Source to pay',
      group: 'Manage accounts payable',
      name: 'Process supplier invoices',
      products: 'Finance',
      scenarios: ['Record supplier invoices in Dynamics 365 Finance'],
      activities: [['Confirm product receipt']],
    },
    {
      owner: 'AP manager',
      scenario: 0,
      steps: 'Read receipts\nCheck price differences',
    },
  )
  const plan = buildStudioDraftPlan(process, blueprint, {
    includeDecisions: true,
  })
  const coverage = studioCoverage(blueprint, plan)
  const payload = compileStudioWorkflowDefinition(
    plan,
    EMBEDDED_AGENT_NODE_BINDING,
  )
  expect(
    coverage.filter((r) => r.status === 'Agent review').map((r) => r.id),
  ).toEqual(
    Object.values(payload.definition.actions)
      .filter((a) => a.type === 'OpenApiConnection')
      .map((a) => a.metadata.pbcSourceNodeId),
  )
  const html = renderToStaticMarkup(
    createElement(WorkflowCoverage, {
      blueprint,
      plan: {
        ...plan,
        coverage,
        agentCount: plan.agents.length,
        unconfiguredNodeCount: plan.unconfiguredNodeIds.length,
      },
    }),
  )
  expect(html).toContain('Approvals outside this draft')
  expect(html).toContain('No approval is requested')
  expect(html).toContain('No data is retrieved')
  expect(html).toContain('Manual start')
})
it('separates generic branch notes from the reviewed deterministic price rule', () => {
  const { process, blueprint, plan } = invoicePilot(
    text,
    undefined,
    undefined,
    true,
  )
  const generic = buildStudioDraftPlan(process, blueprint, {
    includeDecisions: true,
  })
  expect(
    studioCoverage(blueprint, generic).find((r) => r.id === 'step-4')?.behavior,
  ).toContain('any text')
  expect(
    studioCoverage(blueprint, plan).find((r) => r.id === 'step-4')?.behavior,
  ).toContain('1% or $100.00')
})

it('names the SOP approval owner separately from the generated review gate', () => {
  const text =
    '| Step | Classification | Action | Role | Source excerpt |\n|---|---|---|---|---|\n| 1 | Task | Inspect | Clerk | Check the item |\n| 2 | Approval | Accept return | Manager | Approval required |'
  const { blueprint: source, process } = manualDesign({
    name: 'Returns',
    area: 'Retail',
    owner: 'Clerk',
    mode: 'procedure',
    text,
  })
  const { blueprint } = addReviewAgent(source, {
    afterNodeId: 'step-1',
    purpose: 'summarize-evidence',
  })
  const plan = buildStudioDraftPlan(process, blueprint, {
    includeDecisions: true,
  })
  const coverage = studioCoverage(blueprint, plan)
  expect(coverage.find((r) => r.id === 'step-2')).toMatchObject({
    status: 'Missing',
    behavior: expect.stringContaining('approval to Manager'),
  })
  expect(
    coverage.find((r) => r.id === 'document-approval')?.behavior,
  ).toContain('No approval is requested')
})
