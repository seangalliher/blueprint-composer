import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { WorkflowResponsibilities } from '../components/WorkflowResponsibilities'
import { parseRequirementDocument } from '../domain/blueprint'
import { approvalRoutes, modelApprovals } from '../domain/procedure-approvals'
import { reconcileProcedure, type Passage } from '../domain/procedure-review'

it('keeps conditional approval wording visible as a limitation when a short action omits the threshold', () => {
  const source = 'The clerk checks the invoice. The controller approves payments above $2,500.'
  const rows: Passage[] = [
    { quote:'The clerk checks the invoice.', action:'Check invoice', role:'Clerk', kind:'Task' },
    { quote:'The controller approves payments above $2,500.', action:'Approve payment', role:'Controller', kind:'Approval' },
  ]
  const parsed = parseRequirementDocument('Payment', reconcileProcedure('Payment', source, rows))
  const blueprint = modelApprovals(parsed, approvalRoutes(rows))!
  const html = renderToStaticMarkup(createElement(WorkflowResponsibilities, { blueprint }))
  expect(html).toContain('Approve payment · Check condition')
  expect(html).toContain('does not evaluate this approval condition')
  expect(html).toContain('Source excerpt · The controller approves payments above $2,500.')
  expect(html.match(/Check condition/g)).toHaveLength(1)
})
