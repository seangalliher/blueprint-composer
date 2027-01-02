import { z } from 'zod'
import { entityProfile } from './entity-intent.js'
import { ledgerScope } from './ledger-check.js'

export const creationScope=ledgerScope.safeExtend({afterSetup:z.literal(true)})
export type CreationScope=z.infer<typeof creationScope>
export const recordFields=[
  ['Name','legalName','Legal name'],['LanguageId','language','Language'],
  ['AddressStreet','street','Street'],['AddressCity','city','City'],
  ['AddressState','region','State or province'],['AddressZipCode','postalCode','Postal code'],
  ['AddressCountryRegionId','addressCountry','Country or region ID'],
] as const
export function companyRecord(scope:CreationScope,profile:unknown){
  const values=entityProfile.parse(profile)
  const fields:Record<string,string>={LegalEntityId:scope.entity}
  for(const [key,field] of recordFields){
    if(!values[field])throw Error()
    fields[key]=values[field]
  }
  return fields
}
// Local diagnostics only. Never persist service text, field names or error details.
const creationFailure=z.enum(['timeout','transport','protocol','tool','response','success','count','errors','citations','session','metadata','scope','receipt',
  'ledgerOpen','ledgerCheck','ledgerLookup','ledgerSelect','ledgerSave'])
export type CreationFailure=z.infer<typeof creationFailure>
export const attempt=z.strictObject({
  selection:creationScope,host:z.string().min(1),tenant:z.guid(),started:z.iso.datetime(),
  state:z.enum(['pending','acknowledged','confirmed','uncertain']),
  failure:creationFailure.optional(),
  reconciledAt:z.iso.datetime().optional(),
}).refine(a=>!a.failure || a.state==='uncertain').refine(a=>!a.reconciledAt || (a.state==='confirmed' && Date.parse(a.reconciledAt)>=Date.parse(a.started)))
export type Attempt=z.infer<typeof attempt>
// A read made during setup never counts as a submission or a deployment comparison.
export const ledgerInspection=z.strictObject({
  finding:z.enum(['blank','different','same','unseen']),checkedAt:z.iso.datetime(),
})
export type LedgerInspection=z.infer<typeof ledgerInspection>
export function ledgerRecord(scope:Pick<CreationScope,'ledger'|'calendar'|'currency'>){
  return {ChartOfAccounts:scope.ledger,FiscalCalendar:scope.calendar,
    AccountingCurrency:scope.currency,ReportingCurrency:scope.currency}
}

export type EntityPreview={
  ledger?:boolean
  blankLedger?:boolean
  record:Record<string,string>
  blockers:string[]
  matches:boolean
  attempt?:Attempt
}
