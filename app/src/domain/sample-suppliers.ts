import { createSampleAgentInventoryFixture, projectAgentInventory, sampleAgentInventorySourceIds } from './agent-inventory'
import { reconcileComponents } from './agent-crosswalk'

export function supplierSample() {
  const fixture=createSampleAgentInventoryFixture()
  const {tenantId:tenant,workspaceId:workspace,observedAt,validUntil}=fixture
  const scope={tenant,environment:'fixture:northwind',workspace}
  const pkg=fixture.packages[0]
  pkg.publisher='Microsoft (sample)'
  const names=['Incoming supplier replies','Outgoing supplier requests']
  const studio=pkg.elements.map((record,i)=>{
    record.displayName=names[i]
    return {tenant,environment:scope.environment,id:'studio-'+i,revision:'1',name:names[i],
      identity:record.agentIdentity!.id,observedAt,validUntil}
  })
  const partner=structuredClone(pkg)
  partner.id='fixture:partner-package'
  partner.publisher='Northwind partner'
  partner.applicationId='fixture:partner-app'
  partner.manifestId='fixture:partner-manifest'
  partner.elements=partner.elements.slice(0,1)
  const unrelated=partner.elements[0]
  unrelated.id='fixture:partner-agent'
  unrelated.agentIdentity={id:'fixture:partner',evidenceId:'fixture:partner-proof',verifiedAt:observedAt}
  unrelated.runtimeIdentity=null
  unrelated.capabilities=[]
  fixture.packages.push(partner)
  const view=projectAgentInventory([fixture],{workspaceId:workspace,processId:'supplier-review',
    principal:{id:'human',kind:'human',authentication:'isolated-local'},sourceIds:sampleAgentInventorySourceIds()},observedAt)
  const links=studio.map(component=>({component,registry:view.agents.find(a=>a.pin.agentIdentity?.id===component.identity)!.pin,
    verifiedAt:observedAt,validUntil,evidenceId:'fixture:crosswalk-'+component.id}))
  return {scope,studio,view,links,at:observedAt}
}

export type SupplierRefresh='current'|'changed'|'denied'
export function supplierCoverage(limited:boolean,refresh:SupplierRefresh='current') {
  const {scope,studio,view,links,at}=supplierSample()
  if(refresh==='denied'){
    view.state='denied'
    view.observations[0].state='denied'
  }
  if(refresh==='changed')studio[0]={...studio[0],revision:'2'}
  return reconcileComponents(scope,limited?studio.slice(0,1):studio,view,links,at)
}
