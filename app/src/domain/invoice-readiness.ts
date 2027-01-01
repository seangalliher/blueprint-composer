import type { BuildProgress } from './build-progress.js'
import { comparisons } from './ledger-check.js'

type Evidence = {
  company?: Pick<NonNullable<BuildProgress['company']>,'started'|'state'|'reconciledAt'>
  ledger?: Pick<NonNullable<BuildProgress['ledger']>,'started'|'state'|'reconciledAt'>
  check?: BuildProgress['check']
}
export const comparisonWindow = 15 * 60 * 1000

// The service also checks the account, receipt identities, revisions and blueprint.
export function invoiceFinanceGap({company,ledger,check}:Evidence, now:number) {
  if (!company || !ledger) return 'Confirm both the legal entity and the initial ledger in Finance setup.'
  if (company.state!=='confirmed' || ledger.state!=='confirmed')
    return 'A setup submission is unconfirmed. Reconcile it in Finance before continuing.'
  if (!check) return 'Compare all four Finance settings on this company revision.'
  const time=Date.parse(check.checkedAt)
  const after=Math.max(Date.parse(company.reconciledAt??company.started),Date.parse(ledger.reconciledAt??ledger.started))
  if (!Number.isFinite(time) || !Number.isFinite(after) || time<=after || time>now)
    return 'Check the clock and compare Finance again after company and ledger setup.'
  if (now-time>comparisonWindow)
    return 'The 15-minute Finance comparison expired. Compare Finance again before continuing.'
  const gaps=comparisons.filter(([,key])=>check.comparison[key]!==true)
  if (gaps.length) return 'Review these Finance settings and compare again. '+gaps.map(([,,label])=>label).join(', ')+'.'
  return ''
}
