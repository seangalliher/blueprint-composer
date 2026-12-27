import { z } from 'zod'
import { addMoney, money, subtractMoney, MONEY_SCALE } from './economics.js'

const amount=z.string().regex(/^(0|[1-9]\d{0,9})(\.\d{1,6})?$/).nullish()
const label=z.string().trim().min(1).max(160)
export const cashRecord=z.strictObject({
  currency:z.string().regex(/^[A-Z]{3}$/).nullish(),
  source:label.nullish(),allocation:label.nullish(),basis:label.nullish(),reviewed:z.boolean().optional(),
  labor:amount,credits:amount,licenses:amount,operations:amount,implementation:amount,
})
type Cash=z.infer<typeof cashRecord>
type Pair={before?:Cash|null;after?:Cash|null;volumeChanged:boolean|null}
const categories=['labor','credits','licenses','operations'] as const

export function compareCash(pairs:Pair[],complete:boolean) {
  const gaps=new Set<string>()
  if(!complete || !pairs.length)gaps.add('Complete the operating comparison first.')
  const currency=pairs[0]?.before?.currency
  const allocations=new Set<string>()
  for(const {before,after,volumeChanged} of pairs){
    if(volumeChanged!==false)gaps.add('Site volumes must match across periods.')
    for(const c of [before,after]){
      if(!c){gaps.add('Supply both cash records for every site.');continue}
      if(!currency || c.currency!==currency)gaps.add('Use one reporting currency throughout.')
      if(!c.reviewed || !c.basis || !c.source || !c.allocation)gaps.add('Check sources and review each allocation.')
      if(c.allocation){
        const key=c.allocation.normalize('NFKC').toLowerCase()
        if(allocations.has(key))gaps.add('Use unique allocations to avoid counting costs twice.')
        allocations.add(key)
      }
      if(categories.some(k=>c[k]==null) || c.implementation==null)gaps.add('Supply every cost or confirm zero.')
    }
    if(before?.implementation && Number(before.implementation)!==0)
      gaps.add('Record only incremental implementation spending in the later period.')
  }
  if(gaps.size || !currency)return {gaps:[...gaps],result:null}
  try{
    const sum=(side:'before'|'after',k:typeof categories[number]|'implementation')=>
      addMoney(pairs.map(p=>money(p[side]![k]!,currency)),currency)
    const costs=categories.map(category=>{
      const before=sum('before',category),after=sum('after',category)
      return {category,before:before.micros/MONEY_SCALE,after:after.micros/MONEY_SCALE,
        delta:subtractMoney(after,before).micros/MONEY_SCALE}
    })
    const operating=subtractMoney(addMoney(categories.map(k=>sum('before',k)),currency),
      addMoney(categories.map(k=>sum('after',k)),currency))
    const investment=sum('after','implementation')
    const net=subtractMoney(operating,investment)
    return {gaps:[],result:{currency,costs,operatingReduction:operating.micros/MONEY_SCALE,
      investment:investment.micros/MONEY_SCALE,net:net.micros/MONEY_SCALE,
      roiPercent:investment.micros>0 ? 100*net.micros/investment.micros : null}}
  }catch{
    return {gaps:['Spending exceeds the supported amount.'],result:null}
  }
}
