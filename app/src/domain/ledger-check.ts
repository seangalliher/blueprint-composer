import { z } from 'zod'
import { discoveryFile } from './entity-intent.js'
import { financeTarget } from './finance-discovery.js'
import { studioWorkflowIdentity } from './process-catalog.js'
import { entityConflicts, type CompanyView } from './company-design.js'

export const ledgerScope = z.strictObject({
  preflight: z.literal(true).optional(),
  afterSetup: z.literal(true).optional(),
  id: z.uuid(), version: z.int().positive(), fingerprint: z.string().length(64),
  environment: z.guid(), entity: z.string().regex(/^[A-Z0-9]{1,4}$/),
  country: z.string().regex(/^[A-Z]{2}$/), currency: z.string().regex(/^[A-Z]{3}$/),
  calendar: z.string().regex(/^[a-zA-Z0-9 _.-]{1,60}$/), ledger: z.string().regex(/^[a-zA-Z0-9 _.-]{1,60}$/),
}).refine(scope => !scope.preflight || !scope.afterSetup)
export type LedgerScope = z.infer<typeof ledgerScope>
export function ledgerSelection(view: CompanyView, afterSetup = false) {
  const rev = view.history[0]
  const company = view.current.company
  if (!rev || rev.company !== company.id || rev.fingerprint !== view.fingerprint ||
      (view.duplicate && entityConflicts(rev.draft,view.peers).length)) return
  const { core, environment, country, currency, calendar, ledger } = rev.draft
  if (environment !== 'Dynamics 365' || !core ||
      core.entity !== company.entity || !/^[a-zA-Z0-9]{1,4}$/.test(core.entity)) return
  if (afterSetup && !discoveryFile(rev.draft,company.entity,rev.version)) return
  return ledgerScope.safeParse({ ...(afterSetup ? {afterSetup:true} : core.mode === 'New company' ? {preflight:true} : {}), id: company.id, version: rev.version, fingerprint: view.fingerprint,
    environment: core.environmentId, entity: core.entity.toUpperCase(), country, currency, calendar, ledger }).data
}

export const comparisons = [
  ['Country', 'country', 'Country', 'Company', 'AddressCountryRegionISOCode'],
  ['Currency', 'currency', 'Accounting currency', 'Ledger', 'AccountingCurrency'],
  ['Calendar', 'calendar', 'Fiscal calendar', 'Ledger', 'FiscalCalendar'],
  ['Chart', 'ledger', 'Chart of accounts', 'Ledger', 'ChartOfAccounts'],
] as const

export const prerequisites = [
  ['Entity', 'companyVisible', 'Legal entity', 'LegalEntities', 'LegalEntityId', 'entity'],
  ['Books', 'ledgerVisible', 'Company ledger', 'Ledgers', 'LegalEntityId', 'entity'],
  ['Currency', 'currency', 'Currency', 'Currencies', 'CurrencyCode', 'currency'],
  ['Calendar', 'calendar', 'Fiscal calendar', 'FiscalCalendarsEntity', 'CalendarId', 'calendar'],
  ['Chart', 'ledger', 'Chart of accounts', 'ChartOfAccounts', 'ChartOfAccounts', 'ledger'],
] as const

const reference = z.string().min(1).max(512)
export const financeReceipt = z.strictObject({
  selection: ledgerScope, host: financeTarget.shape.host,
  workflow: z.string().max(1024), revision: reference, runId: reference,
  checkedAt: z.iso.datetime(), disabled: z.literal(true),
  comparison: z.record(z.string(), z.boolean()),
}).refine(r => {
  const link = studioWorkflowIdentity(r.workflow)
  const checks = r.selection.preflight ? prerequisites : comparisons
  return link?.environmentId === r.selection.environment.toLowerCase() &&
    Object.keys(r.comparison).length === checks.length &&
    checks.every(([,key]) => typeof r.comparison[key] === 'boolean')
})
export type FinanceReceipt = z.infer<typeof financeReceipt>

// A historical result belongs to one saved design and check type. Comparing
// just the company and environment would also accept a different revision.
export function checkedReceipt(scope:LedgerScope, value:unknown, now=Date.now()) {
  if (value===null) return undefined
  const receipt=financeReceipt.parse(value)
  if (Date.parse(receipt.checkedAt)>now ||
      receipt.selection.preflight!==scope.preflight || receipt.selection.afterSetup!==scope.afterSetup ||
      Object.entries(scope).some(([key,v])=>receipt.selection[key as keyof LedgerScope]!==v))
    throw Error('Saved Finance result does not match this selection')
  return receipt
}

export function sameFinanceTarget(a:LedgerScope,b:LedgerScope) {
  return a.id===b.id && a.environment.toLowerCase()===b.environment.toLowerCase() && a.entity===b.entity
}

export function financeChanges(check:FinanceReceipt,prior?:FinanceReceipt) {
  const scope=check.selection
  const boundary=!prior ? 'First saved check for this target' :
    !sameFinanceTarget(scope,prior.selection) ? 'Different company or environment' :
    prior.host!==check.host ? 'Finance host changed' :
    prior.selection.preflight!==scope.preflight || prior.selection.afterSetup!==scope.afterSetup ? 'Check type changed' : undefined
  const fields=scope.preflight
    ? prerequisites.map(([,key,label,,,setting])=>({key,label,setting}))
    : comparisons.map(([,key,label])=>({key,label,setting:key}))
  const rows=fields.map(({key,label,setting})=>{
    const planned=scope[setting]
    function describe(value:boolean) {
      if(!scope.preflight) return value?'Matches':'Differs'
      if(setting==='entity') return value?'Visible · stop':'No record visible'
      return value?'Found':'Not confirmed'
    }
    const result=describe(check.comparison[key])
    const previous=!boundary && prior ? prior.selection[setting] : undefined
    const oldResult=!boundary && prior ? describe(prior.comparison[key]) : undefined
    const change=previous===undefined ? undefined :
      previous!==planned ? 'Design changed' : result!==oldResult ? 'Result changed' : undefined
    return {label,planned,result,previous,oldResult,change}
  })
  return {boundary,rows,changes:rows.filter(r=>r.change).length}
}

export function companyNextStep(flags:Record<string,boolean>, hasProfile:boolean) {
  if (flags.companyVisible === true || flags.ledgerVisible === true) {
    return flags.companyVisible && flags.ledgerVisible
      ? 'Stop. Review this code as an existing company before planning any changes.'
      : 'Stop. Only one record is visible. Check permissions and reconcile the legal entity and ledger before retrying any setup.'
  }
  if (prerequisites.some(([,key])=>typeof flags[key] !== 'boolean'))
    return 'The check is incomplete. Verify access and inspect the workflow history.'
  const missing = prerequisites.filter(([,key,,,,source])=>source!=='entity' && !flags[key])
  if (missing.length) return 'Check shared settings with the finance owner before proceeding. Not confirmed · ' +
    missing.map(([, , label])=>label).join(', ')
  return hasProfile
    ? 'Confirm access, then check similar legal names and business addresses in Finance. Review localization and the shared settings with the owner.'
    : 'Open Core setup and choose Prepare legal entity. Confirm the legal name, registered address and localization with the owner.'
}
