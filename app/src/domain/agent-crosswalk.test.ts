import { expect,it } from 'vitest'
import { reconcileComponents } from './agent-crosswalk'
import { supplierCoverage,supplierSample } from './sample-suppliers'

it('groups two components and retains an unrelated same-name partner record',()=>{
  const {components,unmatched}=supplierCoverage(false)
  expect(components).toHaveLength(2)
  expect(components.every(x=>x.evidence && x.agent?.callability==='unverified')).toBe(true)
  expect(unmatched).toHaveLength(1)
  expect(unmatched[0].name).toBe(components[0].component.name)
  expect(unmatched[0].publisher).toBe('Northwind partner')
  const partial=supplierCoverage(true)
  expect(partial.components).toHaveLength(1)
  expect(partial.unmatched).toHaveLength(2)
})
it('requires a current registry observation even if an old agent row is still available',()=>{
  const {scope,studio,view,links,at}=supplierSample()
  for(const observations of [[],[...view.observations,...view.observations],
    view.observations.map(o=>({...o,sequence:o.sequence+1})),
    view.observations.map(o=>({...o,state:'denied' as const})),
    view.observations.map(o=>({...o,validUntil:at}))]) {
    const snapshot=reconcileComponents(scope,studio,{...view,observations},links,at)
    expect(snapshot.components.some(x=>x.agent)).toBe(false)
    expect(snapshot.unmatched).toHaveLength(0)
  }
})
it('rejects wrong scope, expired, conflicting, changed, partial and inline evidence',()=>{
  const {scope,studio,view,links,at}=supplierSample()
  expect(reconcileComponents({...scope,tenant:'other'},studio,view,links,at)).toEqual({components:[],unmatched:[]})
  const snapshots=[reconcileComponents({...scope,environment:'other'},studio,view,links,at),
    reconcileComponents({...scope,workspace:'other'},studio,view,links,at),
    reconcileComponents(scope,studio,view,[],at),
    reconcileComponents(scope,studio,view,[...links,...links],at),
    reconcileComponents(scope,studio,view,links,studio[0].validUntil),
    reconcileComponents(scope,studio.map(s=>({...s,revision:'2'})),view,links,at),
    reconcileComponents(scope,studio,{...view,agents:view.agents.map(a=>({...a,inventoryState:'partial'}))},links,at)]
  for(const snapshot of snapshots)expect(snapshot.components.some(x=>x.agent)).toBe(false)
  const next=structuredClone(view)
  next.agents[0].pin.sourceVersion='2'
  expect(reconcileComponents(scope,studio,next,links,at).components[0].agent).toBeUndefined()
  links[0].registry.reference.entityKind='inlineWorkflowNode'
  expect(reconcileComponents(scope,studio,view,links,at).components[0].agent).toBeUndefined()
})
