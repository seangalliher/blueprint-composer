import type { Attempt, LedgerInspection } from './finance-creation.js'
import type { DirectReceipt } from './erp-mcp.js'

export type BuildStep = {
  state:Attempt['state']
  started:string
  reconciledAt?:string
  version:number
  current:boolean
}
export type BuildProgress = {
  status:'incomplete'|'mapping'|'unavailable'|'ready'
  company?:BuildStep
  ledger?:BuildStep
  inspection?:LedgerInspection
  check?:Pick<DirectReceipt,'comparison'|'checkedAt'>
}

export function ledgerFinding({finding}:LedgerInspection){
  return {
    blank:'All four ledger settings were empty',
    different:'Ledger settings differed from the design',
    same:'Ledger settings matched without a confirmed submission',
    unseen:'No ledger was visible to the reviewer',
  }[finding]
}

export function buildMessage(progress:BuildProgress){
  if(progress.status==='incomplete')return 'Complete the company code, target environment and registration details in Core setup.'
  if(progress.status==='mapping')return 'Check the local Finance sandbox registration and environment mapping.'
  if(progress.status==='unavailable')return 'The local build history could not be checked. Review the target before continuing.'
  const {company,ledger,check}=progress
  if(company?.current && company.state==='acknowledged')
    return 'Finance acknowledged the company. Choose Inspect company to verify it without resubmitting.'
  if(ledger?.current && ledger.state==='acknowledged')
    return 'Finance acknowledged the ledger. Choose Inspect initial ledger to verify it without resubmitting.'
  if([company,ledger].some(step=>step && step.state!=='confirmed'))
    return 'Reconcile the previous submission in Finance. Another submission is blocked.'
  if(progress.inspection)return ledgerFinding(progress.inspection)+(progress.inspection.finding==='blank'
    ? '. Inspect the initial ledger again to review the proposed settings before configuring it.'
    : '. Review the initial ledger with your Finance owner.')
  if(check && Object.values(check.comparison).includes(false))
    return 'The last comparison found differences. Review the affected settings before continuing.'
  if([company,ledger].some(step=>step && !step.current))
    return check ? 'Four Finance settings matched this revision at the last check. Setup receipts belong to an earlier design. Other settings remain unverified.'
      : 'This history belongs to an earlier design or dependency set. Recheck the current model.'
  if(!company)return 'Inspect the legal entity before creating it.'
  if(!ledger)return 'The next step is to inspect the initial ledger.'
  return 'Review account structures and number sequences before testing transactions.'
}

export function stepStatus(step?:BuildStep){
  if(!step)return 'No submission recorded'
  if(step.state==='pending')return 'Submission unresolved'
  if(step.state==='uncertain')return 'Outcome unknown'
  if(step.state==='acknowledged')return 'Acknowledged · verify result'
  if(step.current && step.reconciledAt)return 'Confirmed on reinspection'
  return step.current?'Confirmed at setup':'Confirmed on earlier design'
}
