import { agentReferenceKey, type AgentInventoryView, type AgentVersionPin } from './agent-inventory'
import { canonicalJson } from './process-packs'

export type StudioComponent={
  tenant:string
  environment:string
  id:string
  revision:string
  name:string
  identity:string
  observedAt:string
  validUntil:string
}
type Bridge={
  component:Pick<StudioComponent,'tenant'|'environment'|'id'|'revision'>
  registry:AgentVersionPin
  evidenceId:string
  verifiedAt:string
  validUntil:string
}

function key(c:Bridge['component']) {
  return JSON.stringify([c.tenant,c.environment,c.id,c.revision])
}

// Only pass records visible to this user. The link is evidence supplied
// by the adapter, never inferred from a label, capability or package name.
export function reconcileComponents(scope:{tenant:string;environment:string;workspace:string},studio:StudioComponent[],
  view:AgentInventoryView,links:Bridge[],at:string) {
  const now=Date.parse(at)
  const current=(from:string,until:string)=>Date.parse(from)<=now && now<Date.parse(until)
  const records=studio.filter(s=>s.tenant===scope.tenant && s.environment===scope.environment)
  const registry=view.workspaceId===scope.workspace ? view.agents.filter(a=>a.pin.reference.tenantId===scope.tenant) : []
  const matched=new Set<string>()
  const components=records.map(component=>{
    const candidates=links.filter(l=>key(l.component)===key(component) && l.evidenceId.trim() && current(l.verifiedAt,l.validUntil))
    if(candidates.length!==1 || !component.identity || !current(component.observedAt,component.validUntil) ||
      records.filter(c=>c.id===component.id || c.identity===component.identity).length!==1)return {component}
    const proof=candidates[0]
    const identity=component.identity
    const matches=registry.filter(a=>a.pin.agentIdentity?.id===identity)
    if(matches.length!==1)return {component}
    const agent=matches[0]
    const ref=agentReferenceKey(agent.pin.reference)
    if(agent.inventoryState!=='complete' || !current(agent.observedAt,agent.validUntil) ||
      Date.parse(agent.pin.agentIdentity!.verifiedAt)>now || agent.pin.reference.entityKind==='inlineWorkflowNode' ||
      agent.pin.reference.entityKind==='unknown' || canonicalJson(proof.registry)!==canonicalJson(agent.pin) ||
      registry.filter(a=>agentReferenceKey(a.pin.reference)===ref).length!==1 ||
      links.some(l=>l!==proof && current(l.verifiedAt,l.validUntil) && agentReferenceKey(l.registry.reference)===ref))
      return {component}
    matched.add(ref)
    return {component,agent,evidence:proof.evidenceId}
  })
  return {components,unmatched:registry.filter(a=>!matched.has(agentReferenceKey(a.pin.reference)))}
}
