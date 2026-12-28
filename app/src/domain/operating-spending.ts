import {z} from 'zod'
import {cashRecord,compareCash} from './invoice-cash.js'
import {impactResult,type SavedImpact} from './operating-impact.js'

const text=z.string().trim().min(1).max(160)
const cost=cashRecord.extend({
  source:text,allocation:text,basis:text,currency:z.string().regex(/^[A-Z]{3}$/),reviewed:z.literal(true),
})
export const spendingScope=z.strictObject({
  process:z.string().min(1).max(1500),review:z.int().nonnegative(),recorded:z.iso.datetime(),cutoff:z.iso.date(),
})
export const spendingInput=spendingScope.extend({
  previous:z.int().nonnegative(),reason:text,before:cost,after:cost,
})
export type SpendingInput=z.infer<typeof spendingInput>
export type Statement=SpendingInput & {saved:string}
export function spendingComparison(row:SavedImpact,statement:SpendingInput){
  const {result}=impactResult(row)
  const {before,after}=statement
  const cash=compareCash([{before,after,volumeChanged:result?result.before.cases!==result.after.cases:null}],!!result)
  if(row.performancePlan && row.performancePlan.currency!==before.currency)
    return {result:null,gaps:[...cash.gaps,'Use the currency fixed in the performance plan.']}
  return cash
}
