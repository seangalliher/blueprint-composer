import { PeriodSignals } from './PeriodSignals'
import { SiteMix } from './SiteMix'
import { useRef, useState } from 'react'
import { invoiceImpact } from '../domain/invoice-impact'
import example from '../../../samples/invoice-trend.json'

type Series = ReturnType<typeof invoiceImpact>
type Report = Series['followUps'][number]
type Site = Report['sites'][number]
type Change = NonNullable<Report['pooled']>
const numbers = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 })
function amount(value: number) {
  return value !== 0 && Math.abs(value) < 0.001
    ? value < 0
      ? 'above −0.001 and below 0'
      : '<0.001'
    : numbers.format(value)
}
const template = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(example, null, 2))

function Measures({ result: r, basis }: { result: Change; basis: Report['basis'] }) {
  return (
    <div className="impact-measures">
      <div>
        <strong>Handling time</strong>
        <b>
          {amount(r.from)} → {amount(r.to)} min
        </b>
        <span>
          {amount(r.delta)} min per case ·{' '}
          {r.relativePercent === null
            ? 'No relative change available at zero baseline'
            : amount(r.relativePercent) + '%'}
        </span>
        <span>
          Target {amount(basis.targetMinutes)} min ·{' '}
          {r.minutesAboveTarget === 0
            ? 'On target'
            : amount(Math.abs(r.minutesAboveTarget)) +
              (r.minutesAboveTarget > 0 ? ' min above' : ' min below')}
        </span>
      </div>
      <div className={r.breach ? 'ceiling-breach' : undefined}>
        <strong>Cases reopened</strong>
        <b>
          {amount(r.prior)}% → {amount(r.rate)}%
        </b>
        <span>{amount(r.percentagePoints)} percentage points</span>
        <strong>
          {r.breach ? 'Above' : 'Within'} the {amount(basis.ceilingPercent)}% ceiling
        </strong>
      </div>
      <div>
        <strong>Gross capacity</strong>
        <b>
          {r.grossCapacityHours === 0
            ? 'No change'
            : amount(Math.abs(r.grossCapacityHours)) +
              (r.grossCapacityHours < 0 ? ' extra hours needed' : ' hours freed')}
        </b>
        <span>At the later volume of {amount(r.after.cases)} cases</span>
        <span>Before {amount(r.before.cases)} cases</span>
      </div>
    </div>
  )
}

function Evidence({ site, basis }: { site: Site; basis: Report['basis'] }) {
  const { row, result, gaps } = site
  return (
    <details>
      <summary>
        {row.company} · {row.site} · {gaps.length ? 'Check evidence' : result?.status}
      </summary>
      <p>
        {row.environment} · {row.adopted ? 'Adopted ' + row.adopted : 'No adoption date'}
      </p>
      {gaps.length > 0 ? (
        <p>{[...new Set(gaps)].join(' · ')}</p>
      ) : (
        result && <Measures result={result} basis={basis} />
      )}
      <PeriodSignals before={{...row.before,eligible:row.before.versions.at(-1)?.eligible ?? null}}
        after={{...row.after,eligible:row.after.versions.at(-1)?.eligible ?? null}}/>
      {[row.before, row.after].map((p, i) => (
        <div key={i}>
          <strong>
            {i ? 'After' : 'Before'} · {p.start} – {p.end} · {p.revision}
          </strong>
          <p>{p.source}</p>
          {p.versions.map((v, j) => (
            <p key={j}>
              {j === p.versions.length - 1 ? 'Latest' : 'Previous'} v{v.version} · {v.recorded} · {v.reason}
              <br />
              {v.cases ?? 'Unknown'} of {v.eligible ?? 'unknown'} cases · {v.reopened ?? 'Unknown'} reopened ·{' '}
              {v.minutes ?? 'Unknown'} total minutes
              {v.cash && <><br/>Cash source · {v.cash.source ?? 'Unknown'} · {v.cash.allocation ?? 'Unknown allocation'} · {v.cash.reviewed?'Marked reviewed':'Review needed'}<br/>
                {v.cash.basis ?? 'Basis unknown'}<br/>
                {v.cash.currency ?? 'Currency unknown'} · Labor {v.cash.labor ?? '?'} · Credit charges {v.cash.credits ?? '?'} · Licensing {v.cash.licenses ?? '?'} · Operations {v.cash.operations ?? '?'} · Implementation {v.cash.implementation ?? '?'}
              </>}
            </p>
          ))}
        </div>
      ))}
    </details>
  )
}

const costNames={labor:'Labor paid',credits:'Credit charges',licenses:'Licensing',operations:'Other operations'}
const amounts=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:6})
function CashReview({cash:{result:r,gaps}}:{cash:Report['cash']}) {
  return <details>
    <summary>Compare cash spending</summary>
    <p>Hours freed describe capacity. This calculation uses only supplied spending for the two periods. It excludes the reference site.</p>
    {r ? <>
      <strong>{r.currency} · Before → After</strong>
      {r.costs.map(c=><p key={c.category}>{costNames[c.category]} · {amounts.format(c.before)} → {amounts.format(c.after)} · Change {amounts.format(c.delta)}</p>)}
      <p>Operating cost reduction · {amounts.format(r.operatingReduction)}</p>
      <p>Implementation investment · {amounts.format(r.investment)}</p>
      <strong>Net change after investment · {amounts.format(r.net)}</strong>
      <p>{r.roiPercent===null?'ROI unavailable at zero investment.':'Single-period ROI · '+amount(r.roiPercent)+'%'}</p>
      <p>Earlier operating costs minus later costs and implementation, divided by the implementation investment. A negative result means additional spending. Check rework and other changes before attributing a benefit.</p>
    </> : <>
      <strong>ROI unavailable</strong>
      <ul>{gaps.map(g=><li key={g}>{g}</li>)}</ul>
    </>}
    <small>Supplied figures only. No verified savings or annual projection.</small>
  </details>
}

function Comparison({ report: r }: { report: Report }) {
  const { basis, reference, additionalMinutesReduced: extra } = r
  return (
    <>
      <strong>{basis.process}</strong>
      <p>{basis.population}</p>
      {r.pooled ? <Measures result={r.pooled} basis={basis} /> : <p>{[...new Set(r.gaps)].join(' · ')}</p>}
      <SiteMix mix={r.mix} />
      <CashReview cash={r.cash} />
      {r.regressions.length > 0 && (
        <p>Review these sites · {r.regressions.map((s) => s.company + ' / ' + s.site).join(', ')}</p>
      )}
      {r.companyRegressions.length > 0 && (
        <p>Review company totals · {r.companyRegressions.map(c => c.company).join(', ')}</p>
      )}
      {r.companies.some(c => c.siteCount > 1) && (
        <details>
          <summary>Compare company totals</summary>
          <p>Each case has equal weight. A shift in volume between sites can change the company result.</p>
          {r.companies.map(c => (
            <div key={c.company}>
              <strong>{c.company} · {c.siteCount} {c.siteCount === 1 ? 'site' : 'sites'} · {c.result.status}</strong>
              <Measures result={c.result} basis={basis} />
              {r.companies.length > 1 && <SiteMix mix={c.mix} />}
            </div>
          ))}
        </details>
      )}
      {r.sites.some((s) => s.volumeChanged) && (
        <p>Volumes changed. Check whether the mix of sites or cases shifted.</p>
      )}
      {reference && (
        <>
          {extra === null ? (
            <p>Reference comparison unavailable. Check the reference evidence.</p>
          ) : (
            <p>
              Reference site · {reference.row.company} went from {amount(reference.result!.from)} to{' '}
              {amount(reference.result!.to)} minutes.{' '}
              {extra === 0
                ? 'Both changed by the same amount.'
                : 'Difference in trends · ' +
                  amount(Math.abs(extra)) +
                  ' minutes ' +
                  (extra > 0 ? 'better' : 'worse') +
                  ' per case than the reference.'}
            </p>
          )}
          <Evidence site={reference} basis={basis} />
        </>
      )}
      <p>{r.caution}</p>
      <details>
        <summary>Measurement rules and site records ({r.sites.length})</summary>
        <p>
          {basis.definition} · At least {basis.minimumCases} cases per period · Meaningful time change{' '}
          {amount(basis.minimumMinutes)} min
        </p>
        {r.sites.map((site, i) => (
          <Evidence key={i} site={site} basis={basis} />
        ))}
      </details>
    </>
  )
}

function Periods({series,label}:{series:Series;label:string}) {
  const [index,select]=useState(0)
  const periods=[series,...series.followUps]
  const report=periods[index]
  const before=series.sites[0].row.before
  const aligned=series.sites.every(({row})=>row.before.start===before.start && row.before.end===before.end)
  return <>
    {periods.length>1 && <section aria-label="Performance over time">
      <strong>Did the improvement last?</strong>
      <p>{aligned?'Baseline · '+before.start+' – '+before.end:'Baseline dates differ by site.'} Each period compares with the original baseline. Select a period to inspect its evidence.</p>
      <div className="impact-periods">
        {periods.map((item,i)=>{
          const {after}=item.sites[0].row
          const same=item.sites.every(({row})=>row.after.start===after.start && row.after.end===after.end)
          const breach=item.sites.some(s=>s.result?.breach)
          return <button type="button" key={i} aria-pressed={i===index} onClick={()=>select(i)}>
            <strong>{same?after.start+' – '+after.end:'Different site dates'}</strong>
            <span>{item.status}</span>
            {item.pooled && <span>{amount(item.pooled.to)} min per case · {amount(item.pooled.rate)}% reopened</span>}
            {breach && <strong>Reopening ceiling exceeded</strong>}
          </button>
        })}
      </div>
    </section>}
    <div role="status">{label} · {report.status}{periods.length>1 && ' · Period '+(index+1)+' of '+periods.length}</div>
    <Comparison key={index} report={report} />
  </>
}

function Preview() {
  const [data, set] = useState<{ id:number; label: string; report: Series }>()
  const [error, warn] = useState('')
  const serial = useRef(0)
  function clear() {
    serial.current++
    set(undefined)
    warn('')
  }
  async function read(file: File) {
    clear()
    const id = serial.current
    if (file.size > 1024 * 1024) {
      warn('Choose a JSON file up to 1 MB.')
      return
    }
    try {
      const raw = await file.text()
      if (id === serial.current)
        set({ id, label: 'Local file · Unverified', report: invoiceImpact(JSON.parse(raw)) })
    } catch {
      if (id === serial.current)
        warn('Could not read these totals. Check the dates, counts and fields against the example JSON. Follow-ups need the same sites and revisions in later, non-overlapping periods.')
    }
  }
  return (
    <div className="invoice-impact">
      <p>
        Did faster reviews lead to more rework? Try the example or open de-identified totals. Closing this
        preview clears the figures. Your company records stay unchanged.
      </p>
      <button
        className="button button-secondary"
        type="button"
        onClick={() => {
          clear()
          set({ id:serial.current, label: 'Synthetic example', report: invoiceImpact(example) })
        }}
      >
        Try example
      </button>
      <a href={template} download="invoice-impact.json">
        Download example JSON
      </a>
      <label>
        Compare local totals (JSON, up to 1 MB)
        <input
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void read(file)
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {!data && <div role="status" />}
      {data && (
        <>
          <Periods key={data.id} series={data.report} label={data.label} />
          <button type="button" className="button button-secondary" onClick={clear}>
            Clear comparison
          </button>
        </>
      )}
    </div>
  )
}

export function InvoiceImpact() {
  const [open, toggle] = useState(false)
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Compare handling time and rework</summary>
      {open && <Preview />}
    </details>
  )
}
