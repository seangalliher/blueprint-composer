import { knownRevision } from './studio-evidence.js'
import { companyStart } from './workflow-start.js'
import { invoicePolicy, tolerancePoints } from './invoice-price.js'
import { assignmentReview } from './number-sequences.js'
import { scopedObservation, coreFoundation, compareSetup, validId, setup } from './core-foundation.js'
import { identityGaps } from './entity-intent.js'
import { requirementSource } from './requirement-template.js'
import { targetRequirement, ancestry, exclusions, parentPolicy, profile, missingSetup, revisionToken } from './finance-contract.js'
import { z } from 'zod'
import type { Directory } from './companies'
import { studioWorkflowIdentity, type ManagedProcess } from './process-catalog'
import type { Origin } from './lineage'
import { assetLinks } from './object-tree.js'
import { validateCollection, type Collection } from './collections.js'
import { roles } from './invoice-redesign'
import type { Blueprint } from './contracts'

export const financePaths = ['Record to report','Source to pay','Order to cash'] as const

export const packs = {
  'Core Finance': {
    capability: 'Set up Dynamics 365 Finance',
    policy: 'Separate invoice entry, approval and payment duties.',
    foundation: 'Confirm the chart of accounts, fiscal calendar and accounting currency.',
    application: 'Use Dynamics 365 Finance as the financial system of record.',
    technology: 'Check company access and validate posting rules in a sandbox.',
    dependencies: financePaths,
    rollback: 'Capture the previous configuration. Reconcile posted transactions before changing ledger settings.',
  },
  Acquisition: {
    capability: 'Integrate a purchased business',
    policy:
      'Confirm the cutover date and separate invoice entry from approval.',
    foundation:
      'Map supplier IDs, open invoices and opening balances before cutover.',
    application:
      'Retain legacy inquiry access while moving payables into the target system.',
    technology:
      'Test identity mapping and duplicate controls on a copy of the data.',
    dependencies: ['Source to pay', 'Record to report'],
    rollback:
      'Reconcile the final legacy export before switching. New postings require reconciliation and compensating entries.',
  },
  'Joint venture': {
    capability: 'Operate a company with two partners',
    policy:
      'Agree partner review limits and a process for resolving deadlocks.',
    foundation:
      'Agree ownership percentages, dimensions and intercompany accounts.',
    application:
      'Isolate partner ledgers and route joint commitments for independent review.',
    technology:
      'Test partner isolation and restrict cross-company data access.',
    dependencies: ['Record to report', 'Source to pay'],
    rollback:
      'Removing a connection does not reverse a partner commitment. Obtain both partners’ agreement on the unwind plan.',
  },
  'Professional services': {
    capability: 'Deliver and bill client work',
    policy:
      'Require independent acceptance of time, rates and reimbursable expenses.',
    foundation:
      'Agree client contracts, rate cards, project categories and tax groups.',
    application: 'Connect project accounting to invoicing and receivables.',
    technology: 'Test project security and prevent duplicate time imports.',
    dependencies: ['Project to profit', 'Order to cash'],
    rollback:
      'Keep signed time and billing records. Corrections to posted invoices require the agreed credit procedure.',
  },
} as const
const text = z.string().trim().min(1).max(600)
const requirement = z.strictObject({
  source: requirementSource.optional(),
  process: text,
  blueprint: text,
  revision: z.int().positive(),
  step: text,
  label: z.string().min(1).max(1000),
  setting: z.enum(setup.map(([key]) => key)),
  reason: text,
})
export type Requirement = z.infer<typeof requirement>
export function currentStep(
  processes: { id: string; blueprint: string; revision: number; steps: { id: string; label: string }[] }[],
  link: Requirement,
) {
  return processes.some(p => p.id === link.process && p.blueprint === link.blueprint &&
    p.revision === link.revision && p.steps.some(s => s.id === link.step && s.label === link.label))
}
const financeKeys = z.array(z.enum(['country','currency','calendar','ledger']))
  .max(4).refine(keys => new Set(keys).size === keys.length)
export const variantSource = z.strictObject({
  requiredTarget: targetRequirement.optional(),
  profile: profile.optional(),
  kind: z.enum(['Private variant','Portable rules']),
  token: revisionToken,
  reuse: z.strictObject({
    lineage: ancestry,
    parent: parentPolicy.optional(),
    matched: financeKeys,
    shared: z.array(z.enum(['calendar','ledger'])).max(2).refine(keys => new Set(keys).size === keys.length),
    exclusions,
  }).optional(),
  generation: z.int().min(1).max(64),
  fields: financeKeys.refine(keys => keys.length > 0),
  edited: financeKeys,
}).refine(note => {
  if (!note.edited.every(key => note.fields.includes(key))) return false
  const plan = note.reuse
  if (!plan) return true
  if (plan.parent?.profile === 'Invoice review' && note.profile !== 'Invoice review') return false
  return !!note.profile && plan.lineage.length === note.generation && plan.lineage.at(-1) === note.token &&
    [...plan.matched,...plan.shared].every(key => note.fields.includes(key)) &&
    (['country','currency','calendar','ledger'] as const).every(key => note.fields.includes(key) !== !!plan.exclusions[key])
})

export const design = z.strictObject({
  variantSource: variantSource.optional(),
  requirements: z.array(requirement).max(200).refine(rows =>
    new Set(rows.map(r => JSON.stringify([r.process, r.step, r.setting]))).size === rows.length,
  ).optional(),
  core: coreFoundation.optional(),
  financeAreas: z.array(z.enum(financePaths)).min(1).max(3).refine(a => new Set(a).size === a.length).optional(),
  pack: z.enum(['Core Finance', 'Acquisition', 'Joint venture', 'Professional services']),
  owner: text,
  policy: text,
  foundation: text,
  application: text,
  technology: text,
  environment: z.enum(['Independent', 'Dynamics 365']),
  currency: z.string().regex(/^[A-Z]{3}$/),
  country: z.string().regex(/^[A-Z]{2}$/),
  calendar: text,
  ledger: text,
}).refine(d => d.pack === 'Core Finance' ? d.environment === 'Dynamics 365' && !!d.financeAreas : !d.financeAreas)
export type Design = z.infer<typeof design>

export function updateDesign(draft: Design, change: Partial<Design>): Design {
  const next = { ...draft, ...change }
  const note = draft.variantSource
  if (next.environment === 'Independent') delete next.variantSource
  else if (note && !Object.hasOwn(change,'variantSource')) {
    const edited = note.fields.filter(key => note.edited.includes(key) || next[key] !== draft[key])
    next.variantSource = { ...note, edited }
  }
  return next
}
function collectionPlan(blueprint:Blueprint, collection?:Collection) {
  if (!collection) return {}
  try {
    validateCollection(collection,blueprint)
    return {plan:{
      name:collection.name,revision:collection.revision,
      assets:assetLinks(collection).map(({type,asset,step})=>({
        type,name:asset.name,step,requires:asset.requires.map(key=>collection.assets[key].name),
      })),
    }}
  } catch {
    return {invalidPlan:true}
  }
}

export function foundationFor(blueprint:Blueprint, collection?:Collection) {
  const invoice = roles(blueprint,collection)
  return invoice ? [
    { stepId: invoice.read.id, step: invoice.read.label, requires: ['organization', 'procurement'], purpose: 'Collect purchase order and receipt evidence' },
    { stepId: invoice.check.id, step: invoice.check.label, requires: ['matching', 'tolerance'], purpose: 'Check the variance against policy' },
    { stepId: invoice.agent.id, step: invoice.agent.label, requires: ['matching'], purpose: 'Explain the discrepancy without changing the invoice' },
    { stepId: invoice.approval.id, step: invoice.approval.label, requires: ['payables'], purpose: 'Keep approval independent from preparation' },
  ] : []
}

export function assess(
  companyId: string,
  d: Pick<Design, 'pack' | 'environment'> & Partial<Design>,
  directory: Directory,
  records: ManagedProcess[],
  blueprints: Blueprint[],
  origins: Record<string, Origin> = {},
) {
  const company = directory.companies.find((c) => c.id === companyId)
  if (!company) throw Error('Unknown company')
  const pack = packs[d.pack]
  const gaps: string[] = []
  const processes = directory.adoptions
    .filter((a) => a.companyId === companyId)
    .map((a) => {
      const p = records.find((x) => x.id === a.processId)
      const b = blueprints.find((x) => x.id === p?.blueprintId)
      if (!p || !b || a.blueprintId !== b.id) throw Error('Process or blueprint unavailable')
      const source = records.find((x) => x.id === a.sourceId)
      const base = blueprints.find((x) => x.id === source?.blueprintId)
      const drift =
        source?.version !== a.sourceVersion ||
        base?.id !== a.baseId ||
        base?.version !== a.baseVersion
      if (drift)
        gaps.push(p.name + ' · Compare with the updated shared design.')
      if (
        !a.reviewer.trim() ||
        a.reviewer.trim().toLowerCase() === p.ownerRole.trim().toLowerCase()
      )
        gaps.push(p.name + ' · Confirm an independent reviewer.')
      const origin = origins[b.id]
      const strict = invoicePolicy(a.sourceId)
      const start = companyStart(b.nodes.find(n=>n.kind==='trigger')?.startPlan,company.entity)
      return {
        id: p.id,
        steps: b.nodes.map(({ id, label, kind }) => ({ id, label, kind })),
        ...collectionPlan(b,origin?.collection),
        ...(start ? {start} : {}),
        foundation: foundationFor(b,origin?.collection),
        ...(strict===undefined ? {} : {priceRule:strict ? 1 : 2}),
        sourceVersion: a.sourceVersion,
        baseVersion: a.baseVersion,
        changes: a.changes,
        credits: origin?.credits.map(({ title, author, version }) => ({ title, author, version })) ?? [],
        name: p.name,
        area: p.businessArea,
        version: p.version,
        blueprint: b.id,
        revision: b.version,
        owner: p.ownerRole,
        reviewer: a.reviewer,
        goal: p.outcome.description,
        metric: p.outcome.metric,
        drift,
        workflows: p.workflows.map((w) => ({
          name: w.name,
          stage: w.lifecycle,
          ...(w.context ? {tasks:{step:w.context.stepId,trigger:w.context.trigger,cowork:w.context.cowork,agent:w.context.agent,skill:w.context.skill,caller:w.context.caller,app:w.context.app}} : {}),
          linkedAt: w.linkedAt,
          environment: studioWorkflowIdentity(w.url)?.environmentId,
          workflowId: studioWorkflowIdentity(w.url)?.workflowId,
          serviceRevision: w.serviceRevision,
          verification: w.verification,
          version: w.blueprintVersion,
          current: w.blueprintVersion === b.version,
        })),
      }
    })
  const current = { company, processes, issues: gaps }
  const duplicate = directory.companies.some(
    (c) =>
      c.id !== companyId &&
      c.entity.toLowerCase() === company.entity.toLowerCase(),
  )
  return { ...current, gaps: issues(current, d, duplicate), pack }
}
export type PeerTarget = { name: string; environmentId: string }
export function targetRelation(d: Partial<Design>, peer: PeerTarget) {
  const id = d.core?.environmentId
  if (!id || !validId(id) || !validId(peer.environmentId)) return 'environment unknown'
  return id.toLowerCase() === peer.environmentId.toLowerCase()
    ? 'same environment'
    : 'different environment'
}
export function entityConflicts(d: Partial<Design>, peers: PeerTarget[] = []) {
  const gaps: string[] = []
  const relations = peers.map(peer => targetRelation(d, peer))
  if (relations.includes('same environment'))
    gaps.push('Another company uses this legal entity in the same environment. Check Core setup.')
  if (!relations.length || relations.includes('environment unknown'))
    gaps.push('This legal entity code is shared. Specify the environment for each company in Core setup.')
  return gaps
}
type PolicyProcess = { id:string; blueprint:string; revision:number; steps:{id:string;label:string;kind?:string}[]; priceRule?:number }

export function checkPriceRule(process:PolicyProcess, draft:Partial<Design>) {
  if (!process.priceRule || draft.environment!=='Dynamics 365') return
  const links = draft.requirements?.filter(link=>link.process===process.id && link.setting==='tolerance') ?? []
  const linked = links.length>0
  const outdated = links.some(link=>!currentStep([process],link))
  const currentInvoiceStep=!outdated && links.length===1 && links[0].step==='step-4' &&
    process.steps.some(step=>step.id==='step-4' && step.kind==='decision')
  const ambiguous=linked && !currentInvoiceStep
  const points = tolerancePoints(draft.core?.tolerance ?? '')
  const mismatch = points!==process.priceRule*100
  const message = outdated ? 'Refresh the invoice tolerance link to the current blueprint step.'
    : ambiguous ? 'Link the invoice tolerance once to the price decision in this workflow.'
    : points===undefined ? 'The company percentage is missing or needs manual interpretation.'
    : mismatch ? 'Company design '+points/100+'% and adopted workflow '+process.priceRule+'% differ.'
    : 'The company and workflow percentages match at '+process.priceRule+'%.'
  return {linked,blocked:linked && (ambiguous || mismatch),message,points,currentInvoiceStep}
}

export function issues(
  {
    company,
    processes,
    issues: base,
  }: {
    company: Directory['companies'][number]
    processes: ({ area: string } & (PolicyProcess | {priceRule?:undefined}))[]
    issues: string[]
  },
  d: Pick<Design, 'pack' | 'environment'> & Partial<Design>,
  duplicate: boolean,
  peers: PeerTarget[] = [],
): string[] {
  const gaps = [...base],
    pack = packs[d.pack]
  for (const p of processes) {
    if (!p.priceRule) continue
    const rule = checkPriceRule(p,d)
    if(rule?.blocked) gaps.push('Invoice tolerance · '+rule.message)
  }
  if (d.variantSource?.requiredTarget && d.country !== d.variantSource.requiredTarget.country)
    gaps.push('Finance rules require country ' + d.variantSource.requiredTarget.country + '. Recheck the local design.')
  if (d.variantSource?.profile) {
    const missing = missingSetup(d.variantSource.profile, d, company.entity)
    if (missing.length) gaps.push(d.variantSource.profile + ' needs target setup · ' + missing.join(', '))
  }
  if (d.environment === 'Dynamics 365' && !company.entity)
    gaps.push('Add the intended legal entity code before ERP setup.')
  if (d.environment === 'Dynamics 365' && company.entity && duplicate)
    gaps.push(...entityConflicts(d, peers))
  if (d.environment === 'Dynamics 365' && d.core) {
    if (d.core.profile) gaps.push(...identityGaps(company.entity, d.core.profile))
    if (d.core.entity !== company.entity)
      gaps.push('Recheck the legal entity in Core setup.')
    if (!d.core.environmentId)
      gaps.push('Choose the intended Dynamics environment in Core setup.')
    const sequences = assignmentReview(d.core.sequences, scopedObservation(company.entity,d.core)?.sequences)
    if (sequences.some(item => item.status === 'Different' || item.status === 'Review spelling'))
      gaps.push('Review conflicting number sequence assignments in Core setup.')
    const rows = compareSetup(
      company.entity,
      {
        country: d.country ?? '',
        calendar: d.calendar ?? '',
        currency: d.currency ?? '',
        ledger: d.ledger ?? '',
      },
      d.core,
    )
    for (const row of rows) {
      if (row.status === 'Conflicting sources')
        gaps.push(row.label + ' has conflicting sources. Check the ledger and manual entry.')
      if (row.status === 'Reported absent')
        gaps.push(row.label + ' was reported absent. Review Core setup.')
      if (row.status === 'Different')
        gaps.push(
          row.label + ' differs from the recorded value. Review Core setup.',
        )
    }
  }
  for (const area of d.financeAreas ?? pack.dependencies)
    if (!processes.some((p) => p.area.toLowerCase() === area.toLowerCase()))
      gaps.push('Adopt a process in ' + area + '.')
  return gaps
}
export const proposal = z.strictObject({
  company: z.uuid(),
  previous: z.int().nonnegative(),
  fingerprint: z.string().length(64),
  draft: design,
  reviewed: z.boolean(),
})
export type Proposal = z.infer<typeof proposal> & {
  origin?: { id:'core-finance'; version:1 }
  version: number
  date: string
}
export type InvoiceIsolation = {
  process:string
  cases:number
  changed:number
  peers:{label:string;version?:number;percent?:number;route?:string}[]
}

export type StudioComparison = {
  process: string
  environment: string
  workflow: string
  checkedAt: string
  status: 'aligned' | 'drifted' | 'missing'
  lifecycle: 'draft' | 'published' | 'unknown'
  revision: 'same' | 'changed' | 'unknown'
}

export type StudioObservation = Pick<StudioComparison,'checkedAt'|'status'|'lifecycle'|'revision'> & {
  sequence:number
  recorded:string|null
  bindingCurrent:boolean
  processVersion:number|null
  blueprintVersion:number|null
  serviceVersion:string|null
}

export function studioComparison(process:string, saved:string|undefined, result:{
  environmentId:string; workflowId:string; checkedAt:string; revision?:string
  status:StudioComparison['status']; lifecycle?:StudioComparison['lifecycle']
}):StudioComparison {
  const unknown = !knownRevision(saved) || !knownRevision(result.revision)
  return {process,environment:result.environmentId,workflow:result.workflowId,
    checkedAt:result.checkedAt,status:result.status,lifecycle:result.lifecycle ?? 'unknown',
    revision:unknown ? 'unknown' : result.revision===saved ? 'same' : 'changed'}
}

export type CompanyView = {
  coverReports?:import('./approval-cover.js').CoverReport[]
  ownerFlags?:import('./clash-follow-up.js').OwnerFlag[]
  invoiceChecks?:(import('./invoice-check-receipt').CheckReceipt & {attempt?:import('./invoice-check-receipt').InvoiceAttempt})[]
  buildProgress?:import('./build-progress.js').BuildProgress
  linkedRequirements?: { process:string; template:string; file:import('./requirement-template').RequirementFile }[]
  linkedFinance?: { id:string; name:string; finance:import('./core-foundation').FinanceTemplate; processes:string[] }[]
  studioChecks?:StudioComparison[]
  // One save response only. Never evidence of a deployed workflow.
  isolation?:InvoiceIsolation
  current: ReturnType<typeof assess>
  duplicate: boolean
  peers?: PeerTarget[]
  sharedFinance?: { name: string; revision: number; labels: string[] }[]
  fingerprint: string
  history: Proposal[]
  observations: Record<string, number>
  rehearsals?: {
    unavailable?:number[]
    packs:Pick<import('./company-examples').SampleReceipt,'config'|'process'|'revision'|'time'>[]
    trials:import('./invoice-trial').TrialSummary[]
  }
  priceSwitchBlocks?: Record<string,string>
}
