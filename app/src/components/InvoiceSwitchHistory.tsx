import { useState } from 'react'
import type { SwitchFailure, SwitchReport } from '../domain/invoice-simulation'
import { requestJson } from '../ui/workbench'

function SavedComparison({report}:{report:SwitchReport}) {
  const {before,after,rows}=report
  return <details>
    <summary>Blueprint v{before.revision} → v{after.revision} · {before.percent}% → {after.percent}% · {report.changed} routes changed</summary>
    <p>{new Date(report.time).toLocaleString()} · Process owner role {report.owner}<br/>
      Company design v{before.design} → v{after.design} · Process v{before.process} → v{after.process}</p>
    <p>{rows.length} synthetic lines · {report.suite} · $100 line limit.
      Other company copies checked for changes · {report.peers}. Rules unverified · {report.unverified}.</p>
    <p>{report.compiled==='invoice-branches/1'
      ? 'Generated workflow checks · '+rows.length+' cases matched both revisions locally. Branches only. No agent or Studio run.'
      : 'No generated workflow checks recorded for this switch.'}</p>
    {rows.map(({title,line,previous,next,changed,expectedBefore,expected})=>
      <details key={title}>
        <summary>{title} · {changed?'Changed':'Same route'} · {next.route}</summary>
        <p>Unit prices · Order ${line.order} / invoice ${line.invoice}<br/>
          Units · Ordered {line.ordered}, received {line.received}, billed {line.billed}, previously posted {line.posted}</p>
        <p><strong>Before · {before.percent}%</strong><br/>Expected {expectedBefore}<br/>Observed {previous.route}<br/>{previous.reason}</p>
        <p><strong>After · {after.percent}%</strong><br/>Expected {expected}<br/>Observed {next.route}<br/>{next.reason}</p>
      </details>)}
  </details>
}

export function InvoiceSwitchHistory({company,process}:{company:string,process:string}) {
  const [history,set]=useState<SwitchReport[]>()
  const [failures,keep]=useState<SwitchFailure[]>([])
  const [busy,wait]=useState(false)
  const [error,warn]=useState(false)
  async function read(){
    wait(true)
    warn(false)
    try {
      const path=encodeURIComponent(company)+'/'+encodeURIComponent(process)
      const [results,stopped]=await Promise.all([
        requestJson<SwitchReport[]>('/api/invoice-switch-reports/'+path),
        requestJson<SwitchFailure[]>('/api/invoice-switch-failures/'+path),
      ])
      keep(stopped)
      set(results)
    } catch { warn(true) }
    finally { wait(false) }
  }
  return <div>
    <button type="button" disabled={busy} onClick={()=>history?set(undefined):void read()}>
      {history?'Hide saved rule checks':'Show saved rule checks'}
    </button>
    {error && <p role="alert">Could not load the checks. Try again.</p>}
    {history && <section aria-label="Saved rule checks">
      {failures.length>0 && <details>
        <summary>Stopped switches · {failures.length}</summary>
        <p>No revision was created by these attempts. Check the indicated rule before switching. An incomplete check has no route verdict.</p>
        {failures.map((failure,index)=><details key={index}>
          <summary>{failure.before}% → {failure.proposed}% · {failure.side} rule · {failure.result}</summary>
          <p>{new Date(failure.time).toLocaleString()} · {failure.suite}</p>
          <p>Starting design v{failure.design} · Process v{failure.process} · Blueprint v{failure.revision}</p>
          {failure.example && <p>{failure.example} · Expected {failure.expected}</p>}
        </details>)}
      </details>}
      <p>{history.length?'Local results at the time of each switch. They do not verify a live workflow.':'No successful switches recorded. Earlier versions of Composer did not save these checks.'}</p>
      {history.map(report=><SavedComparison key={report.after.revision} report={report}/>)}
    </section>}
  </div>
}
