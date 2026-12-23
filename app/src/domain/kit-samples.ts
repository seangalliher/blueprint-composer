import example0 from '../../../samples/process-documents/acquire-to-dispose/fixed-asset-acquisition-approval.case.json'
import example1 from '../../../samples/process-documents/administer-to-operate/erp-security-role-access-review.case.json'
import example2 from '../../../samples/process-documents/case-to-resolution/customer-return-dispute-triage.case.json'
import example3 from '../../../samples/process-documents/concept-to-market/product-launch-readiness-gate.case.json'
import example4 from '../../../samples/process-documents/design-to-retire/engineering-change-order-review.case.json'
import example5 from '../../../samples/process-documents/forecast-to-plan/demand-forecast-variance-review.case.json'
import example6 from '../../../samples/process-documents/hire-to-retire/employee-equipment-request.case.json'
import example7 from '../../../samples/process-documents/inventory-to-deliver/cycle-count-variance-reconciliation.case.json'
import example8 from '../../../samples/process-documents/order-to-cash/credit-hold-release-review.case.json'
import example9 from '../../../samples/process-documents/plan-to-produce/quality-hold-recovery.case.json'
import example10 from '../../../samples/process-documents/project-to-profit/project-budget-overrun-review.case.json'
import example11 from '../../../samples/process-documents/prospect-to-quote/nonstandard-quote-margin-approval.case.json'
import example12 from '../../../samples/process-documents/record-to-report/period-close-journal-variance-review.case.json'
import example13 from '../../../samples/process-documents/rent-to-return/equipment-rental-return-inspection.case.json'
import example14 from '../../../samples/process-documents/service-to-deliver/field-service-parts-dispatch-review.case.json'
import example15 from '../../../samples/process-documents/source-to-pay/invoice-exception-triage.case.json'

export const samples = new Map([
  ['fixed-asset-acquisition-approval', example0.caseDetails],
  ['erp-security-role-access-review', example1.caseDetails],
  ['customer-return-dispute-triage', example2.caseDetails],
  ['product-launch-readiness-gate', example3.caseDetails],
  ['engineering-change-order-review', example4.caseDetails],
  ['demand-forecast-variance-review', example5.caseDetails],
  ['employee-equipment-request', example6.caseDetails],
  ['cycle-count-variance-reconciliation', example7.caseDetails],
  ['credit-hold-release-review', example8.caseDetails],
  ['quality-hold-recovery', example9.caseDetails],
  ['project-budget-overrun-review', example10.caseDetails],
  ['nonstandard-quote-margin-approval', example11.caseDetails],
  ['period-close-journal-variance-review', example12.caseDetails],
  ['equipment-rental-return-inspection', example13.caseDetails],
  ['field-service-parts-dispatch-review', example14.caseDetails],
  ['invoice-exception-triage', example15.caseDetails],
])
