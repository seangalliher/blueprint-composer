import { simulatedPricePolicy, tolerancePoints } from './invoice-price'
import { exampleLine, rehearseInvoice } from './invoice-rehearsal'

const review = 'AP - routine review'
const buyer = 'Buyer - verify price'
export type SwitchFailure = {
  time:string
  suite:'invoice-branches/1'
  design:number
  process:number
  revision:number
  before:number
  proposed:number
  side:'Current'|'Proposed'
  result:'Route mismatch'|'Check incomplete'
  example?:string
  expected?:string
}
export type SwitchReport = {
  suite:'invoice-tolerance/1'
  compiled?:'invoice-branches/1'
  time:string
  owner:string
  blueprint:string
  before:{design:number,process:number,revision:number,percent:number}
  after:{design:number,process:number,revision:number,percent:number}
  peers:number
  unverified:number
  rows:NonNullable<ReturnType<typeof simulateTolerance>>['rows']
  changed:number
}

type Sample = {
  title:string
  fields:Partial<typeof exampleLine>
  expected?:string
}

// With a $100 order, a cent is one basis point. Include every policy boundary
// before comparing routes so each version sees the exact same invoices.
export function invoiceCases(limits:number[]) {
  const samples:Sample[] = [
    {title:'$101.50 invoice', fields:{}},
    {title:'Lower invoice price',fields:{invoice:'98.50'}},
    {title:'No difference',fields:{invoice:'100.00'},expected:review},
    {title:'Prior posting',fields:{posted:'1',received:'0'},expected:'AP - check prior posting'},
    {title:'No receipt',fields:{received:'0'},expected:'Receiving - reconcile quantities'},
    {title:'At $100 on the line',fields:{invoice:'101.00',ordered:'100',received:'100',billed:'100'}},
    {title:'Over $100 on the line',fields:{ordered:'100',received:'100',billed:'100'},expected:buyer},
  ]
  const boundaries = new Set(limits.flatMap(value=>[value-1,value,value+1]))
  for (const cents of [...boundaries].sort((a,b)=>a-b)) {
    if(cents<=0 || cents===150) continue
    const invoice = (100+cents/100).toFixed(2)
    samples.push({title:'$'+invoice+' invoice',fields:{invoice}})
  }
  return samples.map(({title,fields,expected})=>{
    const line = {...exampleLine,...fields}
    const test = rehearseInvoice(line)
    if(!test.input) throw Error('Invalid invoice fixture')
    const difference = Math.abs(test.input.invoiceCents-10000)
    const expectedAt = (limit:number)=>expected ?? (difference>limit ? buyer : review)
    return {title,line,check(limit:number) {
      const actual=test.outcome(simulatedPricePolicy(limit))
      const expectedRoute=expectedAt(limit)
      return {actual,expected:expectedRoute,broken:actual.route!==expectedRoute}
    }}
  })
}

export function compareInvoiceImport(source:string, draft:string, imported:string) {
  const baseline=tolerancePoints(source)
  const local=tolerancePoints(draft)
  const incoming=tolerancePoints(imported)
  if(baseline===undefined || local===undefined || incoming===undefined)return
  const rows=invoiceCases([baseline,local,incoming]).map(({title,check})=>{
    const a=check(baseline), b=check(local), c=check(incoming)
    return {title,source:a.actual.route,local:b.actual.route,incoming:c.actual.route,
      changed:b.actual.route!==c.actual.route,sourceChanged:a.actual.route!==c.actual.route,
      broken:a.broken || b.broken || c.broken}
  })
  rows.sort((a,b)=>Number(b.changed)-Number(a.changed) || Number(b.sourceChanged)-Number(a.sourceChanged))
  return {rows,broken:rows.some(r=>r.broken),same:local===incoming,override:local!==baseline,
    changed:rows.filter(r=>r.changed).length,sourceChanged:rows.filter(r=>r.sourceChanged).length}
}

export function simulateTolerance(source:string, draft:string) {
  const before = tolerancePoints(source)
  const after = tolerancePoints(draft)
  if (before===undefined || after===undefined) return
  const rows = invoiceCases([before,after]).map(({title,line,check})=>{
    const a=check(before), b=check(after)
    return {title,line,previous:a.actual,next:b.actual,expectedBefore:a.expected,expected:b.expected,
      changed:a.actual.route!==b.actual.route,broken:a.broken || b.broken}
  })
  rows.sort((a,b)=>Number(b.broken)-Number(a.broken) || Number(b.changed)-Number(a.changed))
  return {rows,changed:rows.filter(r=>r.changed).length,broken:rows.filter(r=>r.broken).length,
    source:before/100, draft:after/100}
}
