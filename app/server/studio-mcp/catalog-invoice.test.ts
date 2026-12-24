import { expect, it } from 'vitest'
import { approvalOutcome } from './approval-run.js'
import { invoiceChecks, invoiceRehearsal } from './catalog-invoice.js'

it('keeps the reviewed invoice bounded to supplied synthetic evidence', () => {
  const example = JSON.parse(invoiceRehearsal)
  expect(example.invoicedUnitCents - example.orderedUnitCents).toBe(150)
  expect((example.invoicedUnitCents - example.orderedUnitCents) * 100).toBeGreaterThan(
    example.tolerancePercent * example.orderedUnitCents,
  )
  const checks = invoiceChecks('Review')
  expect(checks.Check_supplied_records.runAfter).toEqual({ Review: ['Succeeded'] })
  expect(checks.Check_supplied_records.else.actions.Unsupported_case.inputs.runStatus).toBe('Cancelled')
  expect(JSON.stringify(checks.Check_supplied_records.expression)).toContain('regionalReference')
  expect(checks.Compare_invoice_price.runAfter).toEqual({ Check_supplied_records: ['Succeeded'] })
  expect(checks.Compare_invoice_price.expression.equals[0]).toContain('tolerancePercent')
})

it('requires an exclusive price exception and the exact human decision in Studio history', () => {
  const actions = [
    'Review',
    'Check_supplied_records',
    'Evidence_checked',
    'Compare_invoice_price',
    'Price_exception',
    'Within_tolerance',
    'Manager_review',
    'Approval_result',
    'Brief_reviewed',
    'Revision_required',
    'Unsupported_case',
  ].map((actionName) => ({
    actionName,
    status: ['Within_tolerance', 'Brief_reviewed', 'Unsupported_case'].includes(actionName)
      ? 'Skipped'
      : 'Succeeded',
  }))
  expect(approvalOutcome(actions, 'Review', true)).toBe('revision')
  for (const row of actions) {
    expect(
      approvalOutcome(
        actions.filter((a) => a !== row),
        'Review',
        true,
      ),
    ).toBe('inconclusive')
    expect(approvalOutcome([...actions, row], 'Review', true)).toBe('inconclusive')
  }
  actions[8].status = 'Succeeded'
  expect(approvalOutcome(actions, 'Review', true)).toBe('inconclusive')
  actions[9].status = 'Skipped'
  expect(approvalOutcome(actions, 'Review', true)).toBe('brief')
})
