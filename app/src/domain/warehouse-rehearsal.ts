import { route, type Example } from './invoice-examples'

export const receivingStages=['At the dock','In inspection','Released'] as const
export type ReceivingStage=typeof receivingStages[number]

// A single warehouse with no starting balance or other demand. All purchased
// units are committed. Inspection limits supply without changing the receipt.
export function warehouseRehearsal(row:Example,stage:ReceivingStage) {
  const {receipt,order,invoice}=row
  if (!receipt || route(row)!=='Short receipt' || order.quantity!==invoice.quantity ||
      receipt.order!==order.id || invoice.order!==order.id || receipt.quantity<0 ||
      !Number.isSafeInteger(receipt.quantity) || !Number.isSafeInteger(order.quantity) ||
      !receivingStages.includes(stage)) throw Error('Expected a verified short receipt')
  const remaining=order.quantity-receipt.quantity
  const received=stage==='At the dock'?receipt.quantity:order.quantity
  const held=stage==='In inspection'?remaining:0
  const available=received-held
  const outstanding=order.quantity-received
  return {
    committed:order.quantity, received, held, available, outstanding,
    short:order.quantity-available,
    varianceMinor:(invoice.quantity-received)*order.unitMinor,
    quantityMatch:received===invoice.quantity,
  }
}
