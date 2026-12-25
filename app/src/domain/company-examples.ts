import type { Examples, Settings } from './invoice-examples'

export type SampleReceipt = {
  company:string
  companyVersion:number
  process:string
  processVersion:number
  blueprint:string
  revision:number
  format:string
  config:Settings
  time:string
}
export type SampleReview = {
  label:string
  companyVersion:number
  saved:SampleReceipt[]
  added:number
  unchanged:number
  conflicts:string[]
  existing?:SampleReceipt
}

function records(pack:Examples) {
  const result=new Map<string,string>()
  result.set(pack.vendor.id,JSON.stringify(pack.vendor))
  for(const row of pack.rows) {
    for(const record of [row.order,row.invoice,row.receipt,row.existingNote]){
      if(record) result.set(record.id,JSON.stringify({...record,currency:pack.currency}))
    }
  }
  return result
}

// Both packs have already been regenerated in canonical field order.
export function compareSamples(pack:Examples,previous?:Examples) {
  const prior=previous && records(previous)
  let added=0, unchanged=0
  const conflicts:string[]=[]
  for(const [key,value] of records(pack)){
    if(!prior?.has(key)) added++
    else if(prior.get(key)===value) unchanged++
    else conflicts.push(key)
  }
  return {added,unchanged,conflicts}
}
