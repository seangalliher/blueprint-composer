import type { Blueprint, NodeKind } from './contracts'
import type { CompanyExample } from './company-example'
import type { Stage } from './summit-scenario'

type Step=[string,NodeKind,string,string]
function companion(id:string,name:string,domain:string,lane:string,summary:string,
  steps:Step[],edges:[string,string,string?][]):Blueprint{
  return {id,name,domain,summary,version:1,reviewStatus:'draft',generator:'curated',
    createdAt:'2026-12-31T00:00:00.000Z',assumptions:['Illustrative walkthrough only. No system actions.'],
    sources:[{id:'case',title:name,text:summary,kind:'requirement',provenance:'synthetic'}],
    nodes:steps.map(([id,kind,label,description])=>({id,kind,label,description,lane,evidenceIds:['case']})),
    edges:edges.map(([from,to,label])=>({id:from+'-'+to,from,to,...(label?{label}:{})}))}
}

const receiving=companion('verify-split','Verify split delivery','Operations','Dock supervisor',
  'Check the physical delivery against each slip before reporting a count to Finance.',[
    ['request','trigger','Receive a count request','Finance asks about the gap between the invoice and receipt.'],
    ['slips','read','Check the delivery slips','Match each slip to the purchase order and check for duplicates.'],
    ['count','decision','Can Receiving verify the goods?','Compare the physical count with the slips. A slip alone cannot confirm delivery.'],
    ['confirmed','end','Return the verified count','Send the combined count for a fresh invoice match.'],
    ['investigate','end','Flag missing evidence','Keep the discrepancy open for investigation.'],
  ],[['request','slips'],['slips','count'],['count','confirmed','Yes'],['count','investigate','No']])

const leadership=companion('review-effort','Review exception performance','Leadership','Finance leader',
  'Compare review effort before and after changing the receiving procedure.',[
    ['period','trigger','Choose comparable periods','Use comparable case types, volume and staffing.'],
    ['time','read','Measure minutes per review','Collect actual review time and completed case counts for each period.'],
    ['quality','decision','Is the evidence sufficient?','Check that faster reviews did not increase errors or bypass human review.'],
    ['proposal','end','Propose a process change','Return the evidence and a proposed revision to the process owner.'],
    ['unknown','end','Collect more evidence','This example has no observed review times. The impact is unknown.'],
  ],[['period','time'],['time','quality'],['quality','proposal','Yes'],['quality','unknown','No']])

const reference='sha256:f78bf1bc9c17787d215162d881a134c7e85e7eda0ee98c89d5598dd0023fd7a9'
export function summitTour(example:CompanyExample){
  const {source,data,firstArea}=example
  if(source.digest!==reference || data.modelDigest!==reference)return
  const {objects,collections,relations}=source.model
  const pin=collections.find(c=>c.slots.process==='resolve')
  const invoice=source.sources.find(s=>s.hash===pin?.digest)?.pack.blueprints[0]
  if(!pin || !invoice || !relations.some(r=>r.from==='effort' && r.type==='measures' && r.to==='resolve'))return
  const areas=objects.filter(o=>o.kind==='area').sort((a,b)=>Number(b.id===firstArea)-Number(a.id===firstArea))
  const designs=[
    {id:receiving.id,area:'operations',anchor:'dock-supervisor',design:receiving},
    {id:pin.slots.process,area:'finance',anchor:pin.slots.process,design:invoice},
    {id:leadership.id,area:'leadership',anchor:'effort',design:leadership},
  ]
  if(!designs.every(d=>areas.some(a=>a.id===d.area) && objects.some(o=>o.id===d.anchor)))return
  const rooms=designs.map(({id,area,anchor,design})=>({
    id,area,anchor,design,businessArea:areas.find(o=>o.id===area)!.name,blueprintId:design.id,
    name:objects.find(o=>o.id===id)?.name??design.name,workflows:[],
  }))
  const [dock,finance,leaders]=rooms
  const node=(id:string)=>pin.steps.find(s=>s.object===id)?.node
  const stops:Record<Stage,[typeof dock,string|undefined]>={
    hold:[finance,node('invoice-check')],slip:[dock,'count'],recorded:[finance,node('invoice-evidence')],
    proposed:[finance,node('invoice-explain')],decision:[finance,node('invoice-approval')],
    retained:[finance,node('invoice-draft')],declined:[finance,node('invoice-stop')],
    unresolved:[dock,'investigate'],reversed:[finance,node('invoice-stop')],
  }
  if(Object.values(stops).some(([room,id])=>!room.design.nodes.some(n=>n.id===id)))return
  function at(stage:Stage){
    const [room,step]=stops[stage]
    const route=stage==='hold'?{from:finance.id,to:dock.id,label:'Finance requests a count from Receiving.'}:
      stage==='slip'?{from:dock.id,to:finance.id,label:'Receiving must verify the count before reporting it to Finance.'}:
      stage==='recorded'?{from:dock.id,to:finance.id,label:'Receiving returns the confirmed count to Finance.'}:
      stage==='unresolved'?{from:dock.id,to:finance.id,label:'Receiving reports an unresolved discrepancy.'}:
      ['retained','declined'].includes(stage)?{from:finance.id,to:leaders.id,label:'Leadership can review effort once measured results are available.'}:undefined
    return {room,step,route}
  }
  return {rooms,areas:areas.map(o=>o.name),at,finance,leaders,dock}
}
