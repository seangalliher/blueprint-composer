import { simulateTolerance } from '../domain/invoice-simulation'
import './InvoiceSimulation.css'

export function InvoiceSimulation({source,draft,stale=false}:{
  source?:string; draft?:string; stale?:boolean
}) {
  const run = !stale && simulateTolerance(source ?? '',draft ?? '')
  if (!run) return <p role="status" className="policy-preview">
    {stale ? 'Simulation paused. Review source changes before comparing routes.' :
      !source?.trim() ? 'Save a baseline percentage to compare invoice routes.' :
      'Simulation needs two percentages from 0% to 100% with up to two decimal places. Other policy terms require review.'}
  </p>
  return <div className="policy-preview">
    <div role="status" aria-atomic="true">
      <strong>Local simulation · {run.source}% → {run.draft}%</strong>
      <span>{run.changed} of {run.rows.length} cases change route · {run.broken ? run.broken+' failed checks' : 'Sample routes match expectations'}</span>
    </div>
    <details>
      <summary>Inspect invoice cases</summary>
      <p>Each synthetic order is $100 per unit. The buyer checks differences above the price limit or $100 per line. Prior postings and quantity checks come first. This tests the sample rule only. It does not verify Finance settings, permissions or a deployed workflow.</p>
      {run.rows.map(({title,previous,next,changed,broken,line,expected})=>
        <details key={title} className="policy-case">
          <summary>{title} · {broken?'Check failed':changed?'Route changed':'Unchanged'}</summary>
          <p>Invoice ${line.invoice} per unit · {line.ordered} ordered · {line.billed} billed · {line.received} received · {line.posted} previously posted</p>
          <p>{run.source}% · {previous.route}<br/>{run.draft}% · {next.route}</p>
          <p>{next.reason}</p>
          {broken && <p>Expected proposed route · {expected}</p>}
        </details>)}
    </details>
  </div>
}
