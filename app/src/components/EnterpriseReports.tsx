import { useEffect, useState } from 'react'
import { ArrowRight, ChevronDown } from 'lucide-react'
import type { enterpriseReports } from '../domain/enterprise-reports'
import { companyLabel, type Directory } from '../domain/companies'
import type { ManagedProcess } from '../domain/process-catalog'
import { requestJson } from '../ui/workbench'
import './EnterpriseReports.css'

type Summary = ReturnType<typeof enterpriseReports>
type Report = Omit<Summary,'themes'> & {
  hasHistory:boolean
  since:number
  now:number
  themes: Omit<Summary['themes'][number],'matches'>[]
}
const date = (ms:number) => new Date(ms).toISOString().slice(0,10)

export function EnterpriseReports({directory, records, navigate,scope,count}:{
  scope:string
  count:number
  directory:Directory
  records:ManagedProcess[]
  navigate:(company:string, library:boolean, process:string)=>void
}) {
  const [days, period] = useState('30')
  const [attempt, refresh] = useState(0)
  const [result, set] = useState<{directory:Directory;days:string;attempt:number;data:Report|null}>()
  const report = result?.directory===directory && result.days===days && result.attempt===attempt ? result.data : undefined
  const [filter, choose] = useState('')
  useEffect(()=>{
    const controller = new AbortController()
    requestJson<Report>('/api/enterprise-invoice-reports?days='+days+'&scope='+encodeURIComponent(scope),{signal:controller.signal})
      .then(data=>{if (!controller.signal.aborted) set({directory,days,attempt,data})})
      .catch(()=>{if (!controller.signal.aborted) set({directory,days,attempt,data:null})})
    return ()=>controller.abort()
  },[days,attempt,directory,scope])
  if (report && !report.hasHistory) return null
  const visible = report?.reports.filter(r=>filter==='All samples' ||
    (filter==='Needs review' ? r.themes.length : r.themes.some(t=>t===filter)))
  const toggle = (topic:string)=>choose(filter===topic?'':topic)
  return <section className="enterprise-reports" aria-label="Invoice performance">
    <div className="report-line">
      <strong>Invoice reviews</strong>
      <select aria-label="Reporting period" value={days} onChange={e=>{choose('');period(e.target.value)}}>
        {['30','90','365'].map(d=><option key={d} value={d}>Last {d} days</option>)}
      </select>
      {report===undefined ? <span role="status">Checking local reports…</span> :
        report===null ? <><span role="status">Reports unavailable</span><button onClick={()=>refresh(n=>n+1)}>Retry</button></> :
        !report.reports.length ? <span role="status">No operator reports in this period.</span> :
        <>
          <button aria-expanded={filter==='All samples'} onClick={()=>toggle('All samples')}>
            {report.reportingCompanies} of {count} {count===1?'company':'companies'} with readings <ChevronDown/>
          </button>
          {report.attentionCompanies>0 && <button aria-expanded={filter==='Needs review'} onClick={()=>toggle('Needs review')}>
            Needs review · {report.attentionCompanies} <ChevronDown/>
          </button>}
        </>}
    </div>
    {!!report?.themes.length && <div className="report-line">
      <span>Themes by company</span>
      {report.themes.map(t=><button key={t.topic} aria-expanded={filter===t.topic}
        onClick={()=>toggle(t.topic)}>{t.topic} · {t.companies}</button>)}
    </div>}
    {filter && report && <div className="report-items">
      <strong>{filter} · {date(report.since)} to {date(report.now)} UTC</strong>
      <p>Operator reports may overlap. Counts describe each sample separately.</p>
      {visible?.map(row=>{
        const c = directory.companies.find(x=>x.id===row.company)
        const p = records.find(x=>x.id===row.process)
        const linked = directory.adoptions.some(a=>a.companyId===row.company && a.processId===row.process && a.blueprintId===p?.blueprintId)
        const s = row.sample
        return <article key={JSON.stringify([row.company,row.process,row.reference,row.stage])}>
          <strong>{c && companyLabel(c)} · {p?.name}</strong>
          <span>{row.stage==='baseline'?'Baseline':'Follow-up'} · {date(row.first)} to {date(row.last)} UTC</span>
          {s ? <span>{s.count} of {s.population} cases sampled · {s.correct===null?s.unknown+' missing verdicts':s.correct+' correct'} · {s.deviations} route differences</span>
            : row.historical ? <span>Earlier design · Excluded from current results</span> : <span>Readings withheld. Check the deployment revision and reporting dates.</span>}
          {!!row.themes.length && <span>{row.themes.join(' · ')}</span>}
          <details><summary>Evidence source</summary>
            <p>Journal entry {row.reference}</p>
            <p>Environment {row.environment ?? 'unknown'} · Workflow {row.workflow ?? 'unknown'}</p>
          </details>
          {linked && c && p && <button aria-label={['Open process',companyLabel(c),p.name,row.stage,date(row.last)].join(' · ')} onClick={()=>navigate(c.id,false,p.id)}>Open process <ArrowRight/></button>}
        </article>
      })}
    </div>}
  </section>
}
