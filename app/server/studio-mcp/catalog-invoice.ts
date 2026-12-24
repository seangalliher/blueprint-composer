// Closed synthetic fixture. No connector parameter is taken from a blueprint or an agent response.
export const invoiceRehearsal = JSON.stringify({
  company: 'DEMO',
  currency: 'USD',
  regionalReference: 'WEST-125',
  invoice: 'INV-125',
  order: 'PO-125',
  receipt: 'RC-125',
  invoiceReceipt: 'RC-125',
  ordered: 1,
  received: 1,
  invoiced: 1,
  duplicate: false,
  orderedUnitCents: 10000,
  invoicedUnitCents: 10150,
  tolerancePercent: 1,
  policy: 'Review a price difference above tolerance. No posting, refund or payment.',
})

const caseText = "triggerBody()?['caseDetails']"
const field = (key: string) => 'json(' + caseText + ")?['" + key + "']"
const difference = 'sub(' + field('invoicedUnitCents') + ',' + field('orderedUnitCents') + ')'
const magnitude = 'if(less(' + difference + ',0),sub(0,' + difference + '),' + difference + ')'
const priceFlag =
  'greater(mul(' +
  magnitude +
  ',100),mul(' +
  field('orderedUnitCents') +
  ',' +
  field('tolerancePercent') +
  '))'

export function invoiceChecks(agentKey: string) {
  const checks = [
    'equals(' + caseText + ",'" + invoiceRehearsal + "')",
    'equals(' + field('ordered') + ',' + field('received') + ')',
    'equals(' + field('received') + ',' + field('invoiced') + ')',
    'equals(' + field('invoiceReceipt') + ',' + field('receipt') + ')',
    'equals(' + field('duplicate') + ',false)',
    'equals(' + field('regionalReference') + ",'WEST-125')",
  ]
  function marker(key: string) {
    return { [key]: { type: 'Compose', metadata: { nodeId: key }, inputs: key, runAfter: {} } }
  }
  return {
    Check_supplied_records: {
      type: 'If',
      metadata: { nodeId: 'Check_supplied_records' },
      runAfter: { [agentKey]: ['Succeeded'] },
      expression: { and: checks.map((expression) => ({ equals: ['@' + expression, true] })) },
      actions: marker('Evidence_checked'),
      else: {
        actions: {
          Unsupported_case: {
            type: 'Terminate',
            metadata: { nodeId: 'Unsupported_case' },
            inputs: { runStatus: 'Cancelled' },
            runAfter: {},
          },
        },
      },
    },
    Compare_invoice_price: {
      type: 'If',
      metadata: { nodeId: 'Compare_invoice_price' },
      runAfter: { Check_supplied_records: ['Succeeded'] },
      expression: { equals: ['@' + priceFlag, true] },
      actions: marker('Price_exception'),
      else: { actions: marker('Within_tolerance') },
    },
  }
}

export const invoiceCard = [
  'Composer sandbox • Supplier invoice review',
  'DEMO · INV-125 · WEST-125. One unit received on RC-125. PO-125 is USD 100.00 and the invoice is USD 101.50.',
  '@{if(' +
    priceFlag +
    ",'Price difference exceeds the 1% test tolerance.','Price is within the test tolerance.')}",
  'Approve the discrepancy brief or return it for revision. No posting or payment.',
]
