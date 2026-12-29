import { companyCodes, workflowStart, type WorkflowStart } from './workflow-start'

type Finance = Extract<WorkflowStart, {kind:'finance'}>
type Delivery = {
  instance: string
  category: string
  event: string
  schema: string
  entity: string
  key: string
  version: number
  current: number
  allowed: boolean | null
  eligible: boolean | null
  origin: 'external' | 'self' | 'unknown'
}
export const outcomes = ['Completion confirmed','Still running','Result unknown'] as const
type Outcome = typeof outcomes[number]
type Sample = { label:string; delivery:Delivery; result?:{start:number; outcome:Outcome} }
type Verdict = 'Start' | 'Ignore' | 'Review' | 'Wait' | 'Complete'

export function rehearsalScope(plan: Finance) {
  if (!workflowStart.safeParse(plan).success || !plan.instance || !plan.payloadVersion || !plan.scope || !plan.filter)
    return { error:'Complete the event, case key, instance, company scope, payload version and eligibility filter first.' }
  const entities = companyCodes(plan.company,plan.scope)
  if (!entities)
    return { error:plan.scope === 'One legal entity' ? 'Enter one company code for this example.' :
      'Enter distinct company codes separated by commas for this example.' }
  return { entities, instance:plan.instance, schema:plan.payloadVersion, category:plan.category, event:plan.event }
}

type Scope = Extract<ReturnType<typeof rehearsalScope>, {entities:string[]}>

export function sampleDeliveries(scope: Scope, outcome:Outcome=outcomes[0]): Sample[] {
  const initial: Delivery = {
    instance:scope.instance, category:scope.category, event:scope.event, schema:scope.schema,
    entity:scope.entities[0], key:'INV-42', version:2, current:2, allowed:true, eligible:true, origin:'external',
  }
  const sample = (label:string, patch:Partial<Delivery> = {}) =>
    ({label, delivery:{...initial,...patch}})
  return [
    sample('An invoice qualifies'),
    sample('A second copy arrives while work is active'),
    {...sample('Check the original run'),result:{start:0,outcome}},
    sample('The same change arrives again'),
    sample('An older change arrives late', {version:1}),
    sample('The workflow updates its own record', {version:3,current:3,origin:'self'}),
    sample('Another company sends the same invoice number', {entity:scope.entities[1] ?? 'OUT OF SCOPE'}),
    sample('The invoice key is missing', {key:''}),
    sample('The caller lacks access', {allowed:false}),
    sample('The payload format changes', {schema:scope.schema+'-changed'}),
    sample('The record no longer qualifies', {version:4,current:4,eligible:false}),
    sample('An old copy claims revision 3 still qualifies', {version:3,current:3}),
    sample('A new qualifying revision arrives', {version:5,current:5}),
  ]
}

export function replayDeliveries(scope: Scope, samples: Sample[]) {
  const active = new Map<string, {start:number; version:number; uncertain:boolean}>()
  const completed = new Map<string, number>()
  // A trusted read can advance the case even if it never starts a run.
  const observed = new Map<string, Pick<Delivery,'version'|'eligible'|'origin'>>()
  function decide(d: Delivery, key:string, start:number): [Verdict,string] {
    if (!scope.entities.includes(d.entity)) return ['Ignore','Outside the selected companies.']
    if (d.allowed !== true) return ['Review','Confirm the caller has access to this company.']
    if (d.instance !== scope.instance || d.category !== scope.category || d.event !== scope.event || d.schema !== scope.schema)
      return ['Review','Verify the source event and payload version.']
    if (!d.key.trim() || !Number.isSafeInteger(d.version) || !Number.isSafeInteger(d.current) || d.version < 1 || d.current < 1)
      return ['Review','Require a case key and reliable revision evidence.']
    if (d.origin === 'unknown' || d.eligible === null) return ['Review','Confirm the source and eligibility.']
    if (d.version !== d.current) return ['Review','Reconcile with the current Finance record before continuing.']
    const latest = observed.get(key)
    if (latest && latest.version > d.version)
      return ['Review','Already saw revision '+latest.version+'. Check the current Finance record before reopening this invoice.']
    if (latest?.version === d.version && (latest.eligible !== d.eligible || latest.origin !== d.origin))
      return ['Review','Conflicting evidence for the same revision. Confirm who made the change and whether it qualifies.']
    observed.set(key,{version:d.version,eligible:d.eligible,origin:d.origin})
    if (d.origin === 'self') return ['Ignore','Prevent the workflow from starting itself.']
    if (!d.eligible) return ['Ignore','The record fails the eligibility check.']
    if (active.get(key)?.uncertain) return ['Review','Reconcile the original run before retrying this invoice.']
    if (active.has(key)) return ['Wait','One run owns this case. Recheck after it finishes.']
    const previous = completed.get(key)
    if (previous === d.version) return ['Ignore','This revision has already been handled.']
    active.set(key,{start,version:d.version,uncertain:false})
    return ['Start','Reserve this company, invoice and revision for one run.']
  }
  function checkRun(key:string, delivery:Delivery, result:NonNullable<Sample['result']>): [Verdict,string] {
    const run = active.get(key)
    if (!run || run.start!==result.start || run.version!==delivery.version ||
        delivery.instance!==scope.instance || delivery.category!==scope.category ||
        delivery.event!==scope.event || delivery.schema!==scope.schema || delivery.allowed!==true)
      return ['Review','The result does not match an accessible run for this invoice revision.']
    if (result.outcome==='Still running') return ['Wait','The original run still owns the invoice.']
    if (result.outcome!=='Completion confirmed') {
      run.uncertain=true
      return ['Review','No confirmed result. Keep this case on hold until reconciled.']
    }
    completed.set(key,run.version)
    active.delete(key)
    return ['Complete','The original run finished. Remember this revision before accepting more work.']
  }
  return samples.map(({label,delivery,result},index) => {
    const key = JSON.stringify([delivery.entity,delivery.key.trim()])
    const [verdict,reason] = result ? checkRun(key,delivery,result) : decide(delivery,key,index)
    return {label,delivery,verdict,reason}
  })
}
