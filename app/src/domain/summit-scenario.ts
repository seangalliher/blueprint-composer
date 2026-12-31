import {z} from 'zod'
import type {OpenModel} from './company-manifest.js'
import {parseBoundedJson} from './process-packs.js'

const count=z.int().positive().max(100000)
const receipt=z.strictObject({id:z.string().regex(/^R[0-9]+$/),quantity:count})
const schema=z.strictObject({
  format:z.literal('composer.summit-scenario/v1'),source:z.literal('summit-pumps'),
  revision:z.literal(1),modelDigest:z.string(),asOf:z.iso.date(),kind:z.literal('illustrative'),
  author:z.literal('Sean Galliher'),license:z.literal('CC-BY-4.0'),
  order:z.literal('PO-S01'),invoice:z.literal('INV-S01'),ordered:count,billed:count,
  receipts:z.tuple([receipt,receipt]),
  monthly:z.strictObject({current:count,earlierCheck:count,assisted:count,manual:count,manualMinutes:count}),
})
export type Example=z.infer<typeof schema>

export function readScenario(source:OpenModel,text:string){
  const data=schema.parse(parseBoundedJson(text))
  const [first,second]=data.receipts
  if(data.source!==source.model.source||source.digest!==data.modelDigest||
    source.model.revision!==data.revision||source.model.evidence.asOf!==data.asOf||
    first.id===second.id||first.quantity+second.quantity!==data.ordered||data.billed!==data.ordered){
    throw Error('The receipt example does not match this company revision.')
  }
  return data
}

// A deterministic rehearsal. Only a verified receipt contributes to the match.
export const stages={
  hold:{id:'invoice-check',actions:{find:'Look for the second slip'}},
  slip:{id:'dock-supervisor',actions:{confirm:'Confirm both pumps arrived',missing:'Cannot verify delivery'}},
  recorded:{id:'invoice-evidence',actions:{check:'Run the agent recheck',reverse:'Reverse second receipt'}},
  proposed:{id:'discrepancy-analyst',actions:{review:'Open AP review',reverse:'Reverse second receipt'}},
  decision:{id:'invoice-approval',actions:{accept:'Keep draft note',reject:'Request investigation',reverse:'Reverse second receipt'}},
  retained:{id:'invoice-draft',actions:{reverse:'Reverse second receipt'}},
  declined:{id:'invoice-stop',actions:{}},
  unresolved:{id:'invoice-stop',actions:{}},
  reversed:{id:'invoice-stop',actions:{}},
} as const
export type Stage=keyof typeof stages
const transitions:Record<string,Stage>={
  find:'slip',confirm:'recorded',missing:'unresolved',check:'proposed',review:'decision',
  accept:'retained',reject:'declined',reverse:'reversed',
}
export function advance(stage:Stage,action:string):Stage{
  if(!Object.hasOwn(stages[stage].actions,action))throw Error('Unavailable rehearsal action')
  return transitions[action]
}

export function guidedInvoice(){
  const path:Stage[]=['hold']
  for(const action of ['find','confirm','check','review'])path.push(advance(path[path.length-1],action))
  return path
}

export function snapshot(data:Example,stage:Stage){
  const [first,second]=data.receipts
  const verified=['recorded','proposed','decision','retained','declined'].includes(stage)
  const received=first.quantity+(verified?second.quantity:0)
  const gap=data.billed-received
  const explanation={
    hold:'Finance puts the invoice on hold. Receiving checks for a split delivery.',
    slip:'Receiving finds slip '+second.id+' for '+second.quantity+' more pumps. A slip alone cannot confirm delivery.',
    recorded:'Receiving confirmed the count. The earlier mismatch still needs a fresh check.',
    proposed:'The analyst compares the order, invoice and both receipts. Quantities match. The agent suggests documenting the split delivery.',
    decision:'As AP owner, decide whether to retain the proposed explanation or investigate further.',
    retained:'The AP owner kept the draft explanation. Payment remains on hold.',
    declined:'The AP owner returned the case for investigation despite a quantity match.',
    unresolved:'Delivery remains unverified. Escalate to Receiving and keep the invoice on hold.',
    reversed:'The second receipt was reversed. Any earlier recommendation or retained note is stale. Reopen the discrepancy.',
  }[stage]
  return {received,gap,explanation,step:stages[stage].id}
}

// Display only information available at this moment of the fictional case.
export function caseEvidence(data:Example,stage:Stage){
  const {received,gap}=snapshot(data,stage)
  const [first,second]=data.receipts
  const documents=[
    {id:'procedure',name:'Receiving SOP',title:'Check a split delivery',lines:[
      'Sample procedure for this example',
      'Match each slip to '+data.order+'. Check the physical count before recording a receipt.',
      'If a delivery cannot be verified, ask Receiving to investigate. Leave the invoice on hold.',
      'After a count changes, repeat the match. The analyst may suggest a note. Only the AP owner can retain it.',
    ]},
    {id:'order',name:'Purchase order',title:data.order,lines:[
      data.ordered+' pumps ordered',received+' recorded against this order.',
      'The order states what the buyer requested. Delivery requires separate evidence.',
    ]},
    {id:'invoice',name:'Invoice',title:data.invoice,lines:[
      data.billed+' pumps billed against '+data.order,
      gap?gap+' pumps still unmatched.':'Quantities match. The payment hold remains.',
      'An explanation by an agent or a retained draft cannot release payment.',
    ]},
    {id:'first',name:'Slip '+first.id,title:'First delivery',lines:[
      first.quantity+' pumps · '+data.order,'Receiving confirmed the count. Included in the recorded total.',
    ]},
  ]
  if(stage!=='hold')documents.push({id:'second',name:'Slip '+second.id,title:'Second delivery',lines:[
    second.quantity+' pumps · '+data.order,
    stage==='reversed'?'Receipt reversed. Excluded from the total. Review any earlier advice again.':
    received===first.quantity?'Delivery unverified. The slip alone does not change the count.':
    'Receiving confirmed the count. Included in the recorded total.',
  ]})
  return documents
}

const captions:Record<Stage,string>={
  hold:'Invoice held',slip:'Slip found',recorded:'Delivery confirmed',proposed:'Agent recommendation',
  decision:'AP review',retained:'Draft retained',declined:'Investigation requested',
  unresolved:'Delivery unverified',reversed:'Receipt reversed',
}

// Only compare two moments on the same ordered rehearsal path.
export function compareMoments(data:Example,path:readonly Stage[],from:number){
  if(path[0]!=='hold'||!Number.isInteger(from)||from<0||from>=path.length-1)
    throw Error('Choose an earlier snapshot')
  for(let i=1;i<path.length;i++){
    const prior=path[i-1]
    if(!Object.keys(stages[prior].actions).some(action=>advance(prior,action)===path[i]))
      throw Error('Snapshots belong to different paths')
  }
  const describe=(stage:Stage)=>({...snapshot(data,stage),label:captions[stage]})
  const before=describe(path[from]),after=describe(path[path.length-1])
  const delta=after.gap-before.gap
  const impact=delta===0?'Same gap':delta>0?'Gap increased by '+delta:'Gap decreased by '+(-delta)
  const reason=path[path.length-1]==='reversed'
    ? path.includes('retained')?'The retained draft relied on a reversed receipt. Reopen the discrepancy.'
      :path.includes('proposed')?'The recommendation relied on a reversed receipt. Recheck the evidence.'
      :'The second receipt no longer counts. Recheck the delivery.'
    :after.explanation
  return {before,after,impact,reason}
}

export function capacity(data:Example,demand:number,outage:boolean){
  if(!Number.isInteger(demand)||demand<50||demand>200)throw Error('Invalid demand')
  const m=data.monthly
  const limit=outage?m.manual:m.assisted
  function project(monthly:number){
    const cases=Math.round(monthly*demand/100)
    const handled=Math.min(cases,limit)
    return {cases,handled,queued:cases-handled,minutes:outage?handled*m.manualMinutes:null}
  }
  return {limit,current:project(m.current),earlier:project(m.earlierCheck)}
}
