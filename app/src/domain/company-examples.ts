import { route, type Examples, type Settings } from './invoice-examples.js'

export function unusedSeed(current:number, saved:number[]) {
  const used=new Set(saved)
  for(let i=1;i<999999 && i<=used.size+1;i++){
    const next=(current+i-1)%999999+1
    if(!used.has(next)) return next
  }
}

function describeChanges(previous:Examples,pack:Examples,conflicts:string[]) {
  const money=(value:number,currency:string)=>currency+' '+(value/100).toFixed(2)
  return pack.rows.flatMap((row,index)=>{
    const before=previous.rows[index]
    const ids=[row.order,row.receipt,row.invoice,row.existingNote]
      .flatMap(record=>record && conflicts.includes(record.id)?[record.id]:[])
    if(!ids.length) return []
    const changes:string[]=[]
    function change(label:string,a:unknown,b:unknown){
      if(a!==b) changes.push(label+' · '+a+' → '+b)
    }
    change('Item',before.order.item,row.order.item)
    change('Ordered and invoiced',before.order.quantity,row.order.quantity)
    change('Received',before.receipt?.quantity,row.receipt?.quantity)
    change('Unit price',money(before.order.unitMinor,previous.currency),money(row.order.unitMinor,pack.currency))
    change('Invoice total',money(before.invoice.totalMinor,previous.currency),money(row.invoice.totalMinor,pack.currency))
    return [{scenario:route(row),ids,changes}]
  })
}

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
  unavailable:number[]
  added:number
  unchanged:number
  conflicts:string[]
  differences:ReturnType<typeof describeChanges>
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
  return {added,unchanged,conflicts,differences:previous?describeChanges(previous,pack,conflicts):[]}
}
