import { route, type Example } from './invoice-examples'

export type Production='Manufacturing'|'Process manufacturing'
export function productionRehearsal(row:Example,industry:Production,decided:boolean) {
  const {order,receipt,invoice}=row
  if (!receipt || route(row)!=='Matched' || order.id!==receipt.order || order.id!==invoice.order ||
      receipt.quantity!==order.quantity || invoice.quantity!==order.quantity ||
      !Number.isSafeInteger(order.quantity) || order.quantity<=0 || order.quantity%10!==0)
    throw Error('Expected a complete sample receipt')
  const lot=order.quantity/10
  const batch=industry==='Process manufacturing'
  const used=batch?0:4*lot
  const reserved=batch?0:2*lot
  const blocked=batch && !decided ? 2*lot:0
  const required=batch?9*lot:5*lot
  const onHand=receipt.quantity-used
  const available=onHand-blocked-reserved
  const shortage=Math.max(0,required-available)
  const requested=!batch && decided ? shortage:0
  return {onHand,used,reserved,blocked,required,available,shortage,requested}
}
