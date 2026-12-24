// Fixed teaching cases. There is no connector, credential, permission grant or executable payload.
const base = {
  company: 'Example Supply', environment: 'Training', invoice: 'INV-24', invoiceVersion: 3,
  operation: 'Internal note v1', workflow: 'Review v2', policy: 'AP-07 v3',
  requester: 'AP clerk', delegate: 'Notes only', model: 'Investigator v1',
  note: 'Confirm the missing receipt for two units.',
}
type Scope = typeof base
type Comparison = { [K in keyof Scope]: string }
const fields: Comparison = {
  company:'Company', environment:'Environment', invoice:'Invoice', invoiceVersion:'Record revision',
  operation:'Operation', workflow:'Workflow', policy:'Policy', requester:'Requester',
  delegate:'Delegated role', model:'Agent model', note:'Note',
}

export const examples = {
  held:'Receipt missing',
  denied:'Reviewer is the requester',
  rejected:'Owner rejects the note',
  changed:'Note edited after approval',
  duplicate:'Same note already exists',
  uncertain:'Connector timed out',
  unavailable:'ERP control unavailable',
  revoked:'Access suspended',
  recorded:'Matching receipt returned',
}
export type Example = keyof typeof examples
export const changes = {
  none: 'Keep the reviewed context',
  requester: 'Change the requester',
  delegate: 'Change the delegated role',
  company: 'Switch company',
  environment: 'Switch environment',
  policy: 'Revise the policy',
  model: 'Replace the model',
  workflow: 'Edit the workflow',
  invoiceVersion: 'Change the invoice',
  operation: 'Revise the operation',
}
export type Change = keyof typeof changes
const alternatives: Scope = {
  ...base, company:'Example Retail', requester:'Regional clerk', delegate:'Inquiry only',
  policy:'AP-07 v4', model:'Investigator v2', workflow:'Review v3', environment:'Training B',
  invoiceVersion:4, operation:'Internal note v2',
}

export function differences(a:Scope,b:Scope) {
  return (Object.keys(fields) as (keyof Scope)[]).filter(k=>a[k]!==b[k])
    .map(k=>({field:fields[k],before:a[k],after:b[k]}))
}

type Facts = {
  received: number
  reviewer: string
  decision: 'Pending' | 'Rejected' | 'Approved'
  access: 'Unavailable' | 'Suspended' | 'Verified in example'
  history: 'Unknown' | 'Recorded' | 'Duplicate' | 'None'
}

function evaluate(facts: Facts, drift: ReturnType<typeof differences>) {
  const { history, access, received, reviewer, decision } = facts
  // A later scope change cannot resolve an earlier ambiguous dispatch.
  if (history==='Unknown') return ['Unknown result','No receipt came back. Check the original invoice and request history with the owner before considering any retry.']
  if (drift.length) return ['Stale evidence','The reviewed request differs from this one. Recheck access, the invoice and the exact note with the owner.']
  if (history==='Duplicate') return ['Duplicate','A matching note already exists. Keep its reference and skip creation.']
  if (history==='Recorded') return ['Note confirmed in example','The note matches the reviewed request. The invoice still needs resolution.']
  if (access==='Unavailable') return ['Control unavailable','The ERP could not verify note access. Contact the access administrator.']
  if (access==='Suspended') return ['Denied','The delegated role was suspended. Approval cannot restore access.']
  if (reviewer===base.requester) return ['Denied','The requester cannot review their own note. Assign an independent AP owner.']
  if (decision==='Rejected') return ['Rejected','Return the note to the clerk. The owner declined this wording.']
  if (received<10 && decision==='Pending') return ['Held','Ask Receiving to confirm the two missing units. The owner must review the proposed note.']
  return ['Held','There is no confirmed outcome. This example cannot authorize a write.']
}

export function controlExample(example:Example,change:Change) {
  const current = {...base, ...(change==='none'?{}:{[change]:alternatives[change]})}
  if (example==='changed') current.note='Confirm all ten units were received.'
  const facts: Facts = {
    received: 8,
    reviewer: example==='denied' ? base.requester : 'AP owner',
    decision: example==='held' ? 'Pending' : example==='rejected' ? 'Rejected' : 'Approved',
    access: example==='unavailable' ? 'Unavailable' : example==='revoked' ? 'Suspended' : 'Verified in example',
    history: example==='uncertain' ? 'Unknown' : example==='recorded' ? 'Recorded' : example==='duplicate' ? 'Duplicate' : 'None',
  }
  const receipt = facts.history==='Duplicate' || facts.history==='Recorded' ? {
    ref:'NOTE-18', scope:base, source:facts.history==='Duplicate'?'Prior record':'Read back after request',
  } : undefined
  const drift = differences(base,current)
  const [result,reason] = evaluate(facts,drift)
  return {reviewed:base,current,...facts,drift,result,reason,receipt,
    run:'DEMO-'+example.toUpperCase(), dispatch:facts.history==='Unknown' || facts.history==='Recorded',
    receiptMatches:!!receipt && differences(receipt.scope,current).length===0}
}
