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

export function simulateTolerance(source:string, draft:string) {
  const before = tolerancePoints(source)
  const after = tolerancePoints(draft)
  if (before===undefined || after===undefined) return
  const baseline = simulatedPricePolicy(before)
  const proposed = simulatedPricePolicy(after)
  // With a $100 order, a cent is one basis point. Use the same cases on both sides.
  const samples:Sample[] = [
    {title:'$101.50 invoice', fields:{}},
    {title:'Lower invoice price',fields:{invoice:'98.50'}},
    {title:'No difference',fields:{invoice:'100.00'},expected:review},
    {title:'Prior posting',fields:{posted:'1',received:'0'},expected:'AP - check prior posting'},
    {title:'No receipt',fields:{received:'0'},expected:'Receiving - reconcile quantities'},
    {title:'At $100 on the line',fields:{invoice:'101.00',ordered:'100',received:'100',billed:'100'}},
    {title:'Over $100 on the line',fields:{ordered:'100',received:'100',billed:'100'},expected:buyer},
  ]
  const boundaries = new Set([before,after].flatMap(value=>[value-1,value,value+1]))
  for (const cents of [...boundaries].sort((a,b)=>a-b)) {
    if(cents<=0 || cents===150) continue
    const invoice = (100+cents/100).toFixed(2)
    samples.push({title:'$'+invoice+' invoice',fields:{invoice}})
  }
  const rows = samples.map(({title,fields,expected})=>{
    const line = {...exampleLine,...fields}
    const test = rehearseInvoice(line)
    if(!test.input) throw Error('Invalid invoice fixture')
    const previous = test.outcome(baseline)
    const next = test.outcome(proposed)
    const difference = Math.abs(test.input.invoiceCents-10000)
    const expectedAt = (limit:number)=>expected ?? (difference>limit ? buyer : review)
    return {title,line,previous,next,expectedBefore:expectedAt(before),expected:expectedAt(after),changed:previous.route!==next.route,
      broken:previous.route!==expectedAt(before) || next.route!==expectedAt(after)}
  })
  rows.sort((a,b)=>Number(b.broken)-Number(a.broken) || Number(b.changed)-Number(a.changed))
  return {rows,changed:rows.filter(r=>r.changed).length,broken:rows.filter(r=>r.broken).length,
    source:baseline.percent, draft:proposed.percent}
}
