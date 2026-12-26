import { it,expect } from 'vitest'
import { discoveryDraft } from '../src/domain/discovery-draft'
import type { CurrentState } from '../src/domain/current-state'
import { manualDesign } from './microsoft-catalog'
import { validateBlueprint } from '../src/domain/blueprint'

const map:CurrentState={environmentId:crypto.randomUUID(),workflowId:crypto.randomUUID(),
  start:{kind:'event',checkedAt:new Date().toISOString(),agents:0,financeReads:0,erpMcp:0},
  steps:[1,2,3].map(id=>({id,role:'Action',label:'Private title '+id,after:[]}))}
const fields={name:'Invoice research',owner:'Buyer',area:'Source to pay'}
const rows=[{ids:[3,1],action:'Compare receipt quantities',role:'Clerk'},{ids:[2],action:'Resolve variance',role:'Buyer'}]
it('creates an unlinked business draft without copying private Studio names or identifiers',()=>{
  const result=manualDesign(discoveryDraft(map,fields,rows))
  const {blueprint,process}=result
  expect(validateBlueprint(blueprint).valid).toBe(true)
  expect(process.workflows).toEqual([])
  expect(blueprint.reviewStatus).toBe('draft')
  expect(blueprint.nodes.filter(n=>n.id.startsWith('step-')).map(n=>[n.label,n.lane])).toEqual(rows.map(r=>[r.action,r.role]))
  for(const secret of [map.environmentId,map.workflowId,'Private title'])expect(JSON.stringify(result)).not.toContain(secret)
  expect(blueprint.sources[0].text).toContain('#3 (Action), #1 (Action)')
})
it('keeps owner handoffs distinct from Studio evidence in the saved proposal',()=>{
  const handoff={ownerStep:true as const,ids:[],action:'Call supplier',role:'Buyer'}
  const {blueprint}=manualDesign(discoveryDraft(map,fields,[rows[0],handoff,{...handoff,action:'Confirm receipt'},rows[1]]))
  expect(validateBlueprint(blueprint).valid).toBe(true)
  expect(blueprint.sources[0].text).toContain('Owner-reported handoff at step 2 outside Studio. Execution unverified.')
  expect(blueprint.sources[0].text).toContain('Owner-reported handoff at step 3 outside Studio. Execution unverified.')
  expect(blueprint.nodes.filter(n=>n.id.startsWith('step-')).map(n=>n.label)).toEqual([rows[0].action,'Call supplier','Confirm receipt',rows[1].action])
  expect(()=>discoveryDraft(map,fields,[handoff])).toThrow(/Studio operation/)
  expect(()=>discoveryDraft(map,fields,[{...handoff,ids:[1]}])).toThrow(/separate/)
  expect(()=>discoveryDraft(map,fields,[rows[0],{...handoff,action:map.workflowId}])).toThrow()
})
it('rejects missing or repeated steps, private identifiers and invalid wording',()=>{
  for(const patch of [{ids:[]},{ids:[4]},{ids:[2,2]},{role:'unassigned'},{action:map.workflowId},{role:'name@example.org'}])
    expect(()=>discoveryDraft(map,fields,[{...rows[0],...patch}])).toThrow()
  expect(()=>discoveryDraft(map,fields,[...rows,...rows])).toThrow()
})
