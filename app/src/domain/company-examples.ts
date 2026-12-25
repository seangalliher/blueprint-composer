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

// Insertion order is also the rehearsal order. The missing receipt is intentional.
export function sampleRecords(pack:Examples) {
  const rows = [{id:pack.vendor.id, value:JSON.stringify(pack.vendor), requires:[] as string[]}]
  for (const {order, receipt, invoice, existingNote} of pack.rows) {
    function add(record: {id:string}, requires:string[]) {
      rows.push({id:record.id, value:JSON.stringify({...record,currency:pack.currency}), requires})
    }
    add(order,[order.vendor])
    if (receipt) add(receipt,[receipt.order])
    add(invoice,[invoice.vendor,invoice.order,...(receipt ? [receipt.id] : [])])
    if (existingNote) add(existingNote,[existingNote.invoice])
  }
  return rows
}

function records(pack:Examples) {
  return new Map(sampleRecords(pack).map(r=>[r.id,r.value]))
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
