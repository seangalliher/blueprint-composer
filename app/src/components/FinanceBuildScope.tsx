import type { Design } from '../domain/company-design'

type Ledger = Pick<Design,'currency'|'calendar'|'ledger'>

export function FinanceBuildScope({paths,values}:{paths:readonly string[];values:Ledger}) {
  const currency=values.currency.trim().toUpperCase()
  return <details className="finance-build-scope">
    <summary>What can Composer set up?</summary>
    <p><strong>New company and initial ledger.</strong> Complete the profile and address in Core setup, then review and approve each sandbox change.</p>
    <p>Use existing Finance references. Accounting and reporting share one currency.</p>
    <dl>
      <div><dt>Currency</dt><dd>{currency || 'To define'}</dd></div>
      <div><dt>Fiscal calendar</dt><dd>{values.calendar.trim() || 'To define'}</dd></div>
      <div><dt>Chart of accounts</dt><dd>{values.ledger.trim() || 'To define'}</dd></div>
    </dl>
    {!paths.length ? <p role="status">Select at least one area to save the model.</p> :
      !paths.includes('Record to report') && <p>The initial ledger is still required without the Record to report area.</p>}
    <strong>Separate setup</strong>
    <ul>
      <li>Account structures, financial dimensions and number sequences.</li>
      {paths.includes('Source to pay') && <li>Source to pay · Purchasing rules, invoice matching and tolerances. Add the invoice workflow separately.</li>}
      {paths.includes('Order to cash') && <li>Order to cash · Customer posting profiles.</li>}
    </ul>
  </details>
}
