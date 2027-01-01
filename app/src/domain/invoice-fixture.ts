import { generateExamples, route, standard } from './invoice-examples.js'

// Only one reviewed synthetic case. Never derive record keys from a customer name.
export function invoiceFixture(){
  const pack=generateExamples(standard)
  const row=pack.rows.find(r=>route(r)==='Missing evidence')
  if(!row || row.receipt || row.existingNote || pack.currency!=='USD' ||
    row.order.vendor!==pack.vendor.id || row.invoice.vendor!==pack.vendor.id ||
    row.invoice.order!==row.order.id || row.order.totalMinor!==row.invoice.totalMinor)throw Error('Unexpected invoice fixture')
  return {
    version:1,source:pack.format,seed:pack.config.seed,
    vendor:pack.vendor.id,order:row.order.id,invoice:row.invoice.id,
    item:row.order.item,quantity:row.order.quantity,unitMinor:row.order.unitMinor,totalMinor:row.invoice.totalMinor,
    currency:pack.currency,marker:'PBC TEST '+row.invoice.id,expected:'absent' as const,
  }
}
