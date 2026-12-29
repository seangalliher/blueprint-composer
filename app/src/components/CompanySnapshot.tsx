import './CompanySnapshot.css'
import type { CompanyView, Design } from '../domain/company-design'
import { readVariant, type Variant } from '../domain/finance-variant'
import { financeImpact } from '../domain/setup-plan'
import { FinanceImpact } from './FinanceImpact'
import { FinanceUpdate } from './FinanceUpdate'
import { FinanceVariant } from './FinanceVariant'
import { useEffect, useRef, useState } from 'react'
import { packageLimit } from '../domain/finance-archive'
import { reviewPackage } from '../domain/finance-package'
import { proposalQueries } from '../domain/proposal-comparison'
import { financeCoverage, importWarning, reviewPair, sourceWarning, type Readings, type SourceReading } from '../domain/finance-coverage'
import { RecordLinks, ReviewLinks, type LinkReport } from './DimensionLinks'
import { compareFiles, reopen, withLinks, settings, type SettingKey, type Snapshot } from '../domain/company-snapshot'
import { downloadText } from '../ui/workbench'

const unknown: SourceReading = { day: '', scope: 'unknown' }
const emptyLinks: LinkReport = { day: '', pairs: [] }
const initial: Readings = { company: unknown, ledger: unknown }

function ReadDates({ file }: { file: Snapshot }) {
  if (file.schema === 'composer.private.finance.v1') return <p>Source dates and filters unknown.</p>
  if (file.schema === 'composer.private.finance.package.v1')
    return <p>Data management package · Reported export {file.exportDay} UTC · Host supplied by the reviewer.</p>
  const note = (part: SourceReading) =>
    (part.day || 'Date unknown') + (part.scope === 'displayed' ? ' · Displayed query' : ' · Filters unknown')
  return <p>Reported Finance reads (UTC) · Legal entity · {note(file.coverage.company)}
    <br/>Ledger · {note(file.coverage.ledger)}</p>
}

async function read(file: File | undefined, signal: AbortSignal) {
  return new TextDecoder('utf-8', { fatal: true }).decode(await readBytes(file, signal, 16384))
}

async function readBytes(file: File | undefined, signal: AbortSignal, limit: number) {
  if (!file?.size || file.size > limit) throw Error()
  signal.throwIfAborted()
  const reader = new FileReader()
  const cancel = () => reader.abort()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const data = await new Promise<ArrayBuffer>((resolve, reject) => {
      reader.onabort = reader.onerror = () => reject(Error())
      reader.onload = () => reader.result instanceof ArrayBuffer ? resolve(reader.result) : reject(Error())
      reader.readAsArrayBuffer(file)
    })
    signal.throwIfAborted()
    return data
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export function CompanySnapshot({ draft, apply, view }: {
  view: CompanyView
  draft: Design
  apply: (values: Partial<Record<SettingKey, string>> & Pick<Design, 'variantSource'>) => void
}) {
  const [open, expand] = useState(false)
  return <details className="finance-snapshot" onToggle={event => expand(event.currentTarget.open)}>
    <summary>Start from an existing Dynamics 365 company</summary>
    {open && <Review draft={draft} apply={apply} view={view} />}
  </details>
}

function Review({ draft, apply, view }: Parameters<typeof CompanySnapshot>[0]) {
  const [source, setSource] = useState('')
  const [entity, setEntity] = useState('')
  const [mode, setMode] = useState('exports')
  const saved = mode === 'snapshot'
  const packaged = mode === 'package'
  const archive = useRef<HTMLInputElement>(null)
  const [day, setDay] = useState('')
  const [confirmed, confirm] = useState(false)
  const [variant, preview] = useState<Variant>()
  const [minimum, setMinimum] = useState('')
  const [earliest, setEarliest] = useState('')
  const [readings, record] = useState(initial)
  const [links, setLinks] = useState(emptyLinks)
  function resetSource() {
    clear()
    setLinks(emptyLinks)
    setDay('')
    confirm(false)
    record(initial)
  }
  const [snapshot, show] = useState<Snapshot>()
  const [other, compare] = useState<Snapshot>()
  const [message, say] = useState('')
  const [selected, select] = useState<SettingKey[]>([])
  const [busy, lock] = useState(false)
  const company = useRef<HTMLInputElement>(null)
  const ledger = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  function begin() {
    active.current?.abort()
    active.current = new AbortController()
    return active.current.signal
  }
  const query = proposalQueries(source, entity)
  function clear() {
    active.current?.abort()
    preview(undefined)
    show(undefined)
    compare(undefined)
    say('')
    select([])
    lock(false)
  }
  async function inspect(file?: File) {
    clear()
    const signal = begin()
    lock(true)
    try {
      if (packaged) {
        if (!confirmed || !day) return say('Check the package source and date first.')
        const data = await readBytes(archive.current?.files?.[0], signal, packageLimit)
        const result = await reviewPackage(data, source, entity, day, signal)
        if (signal.aborted) return
        if (!result.snapshot) return say(result.message)
        const warning = sourceWarning(result.snapshot, earliest)
        if (warning) return say(warning)
        return show(result.snapshot)
      }
      if (mode === 'variant' || mode === 'update') {
        const raw = await read(file, signal)
        if (signal.aborted) return
        const value = readVariant(raw)
        if (!value) return say('Choose a private Finance variant or portable rules file. No fields changed.')
        return preview(value)
      }
      if (saved) {
        const raw = await read(file, signal)
        if (signal.aborted) return
        const value = reopen(raw)
        if (!value) return say('Choose a private Finance snapshot from Composer.')
        const warning = importWarning(value, minimum) ?? sourceWarning(value, earliest)
        if (warning) return say(warning)
        return show(value)
      }
      const files = [company.current?.files?.[0], ledger.current?.files?.[0]]
      const [first, second] = await Promise.all(files.map(f => f ? read(f, signal) : ''))
      if (signal.aborted) return
      const review = reviewPair(source, entity, first, second, readings, earliest)
      if (!review.snapshot) return say('Expected one legal entity and one ledger. ' + review.message)
      if (!links.pairs.length) return show(review.snapshot)
      const value = withLinks(review.snapshot, links)
      if (!value) return say('Use a valid check date through today and unique structure and dimension names. Keep the private file under 16 KiB.')
      const warning = sourceWarning(value, earliest)
      if (warning) return say(warning)
      show(value)
    } catch {
      if (!signal.aborted) {
        active.current?.abort()
        say(packaged ? 'Unsupported Finance package. Check the CSV profile, field mappings and ZIP size.' :
          'Choose a valid UTF-8 JSON file for each input, up to 16 KiB each.')
      }
    } finally {
      if (active.current?.signal === signal) lock(false)
    }
  }
  async function check(file?: File) {
    const signal = begin()
    compare(undefined)
    say('')
    if (!file || !snapshot) return
    const raw = await read(file, signal).catch(() => undefined)
    if (signal.aborted) return
    const value = raw && reopen(raw)
    if (!value || !compareFiles(snapshot, value)) return say('Select a snapshot from the same host and company.')
    const warning = importWarning(value, saved ? minimum : '') ?? sourceWarning(value, earliest)
    if (warning) return say(warning)
    compare(value)
  }
  const changes = snapshot && other && compareFiles(snapshot, other)
  const keys = selected.filter(key => snapshot && snapshot.values[key] !== draft[key])
  const patch = snapshot && Object.fromEntries(keys.map(key => [key, snapshot.values[key]]))
  const impact = keys.length && patch
    ? financeImpact(keys, view.current.company.entity, {...draft, ...patch}, view.current.processes, view)
    : undefined
  return <>
    <p>Review four Finance settings locally. Your target company and its connection stay separate.</p>
    <label>Source
      <select value={mode} onChange={e => { resetSource(); setMode(e.target.value) }}>
        <option value="exports">Finance exports</option>
        <option value="package">Data management package · CSV preview</option>
        <option value="snapshot">Private snapshot</option>
        <option value="variant">Finance variant or portable rules</option>
        {draft.variantSource?.reuse && <option value="update">Review a parent update</option>}
      </select>
    </label>
    {(saved || packaged || mode === 'exports') && <details>
      <summary>Require recent Finance reads</summary>
      <label>Earliest source date (UTC, optional)<input type="date" value={earliest}
        onChange={e => { clear(); setEarliest(e.target.value) }} /></label>
      <small>Require a reported export date or confirmed query reads on or after this date for both snapshots. Import time does not count.</small>
    </details>}
    {earliest && (saved || packaged || mode === 'exports') && <p>Required source date · {earliest} or later (UTC)</p>}
    {mode === 'update' ? <>
      <label>Newer portable rules<input key="update" type="file" accept=".json" onChange={e => void inspect(e.target.files?.[0])} /></label>
      {variant && <FinanceUpdate key={JSON.stringify([draft,variant])} draft={draft} view={view} file={variant}
        apply={change => {
          apply(change)
          clear()
          setMode('variant')
          say('Reviewed rules linked to the draft. Save the company design to keep them.')
        }} />}
    </> : mode === 'variant' ? <>
      {draft.variantSource?.reuse && <p>Applying another file replaces the current link. Choose Review a parent update to compare changes first.</p>}
      <label>Open Finance variant<input type="file" accept=".json" onChange={e => void inspect(e.target.files?.[0])} /></label>
      {variant && <FinanceVariant key={JSON.stringify([view.current.company.id,draft.core?.environmentId,draft.core?.entity,draft.country,variant])} view={view} draft={draft} apply={apply} parent={variant}
        retained={'kept' in variant ? variant.kept : {}} />}
    </> : saved ? <>
      <label>Earliest import date (UTC, optional)<input type="date" value={minimum}
        onChange={e => { clear(); setMinimum(e.target.value) }} /></label>
      <small>Applies to both files. Import dates cannot establish when Finance was read.</small>
      <label>Open private snapshot<input key={minimum + ':' + earliest} type="file" accept=".json"
        onChange={e => void inspect(e.target.files?.[0])} /></label>
    </> : <>
      <label>Source Finance address<input value={source} placeholder="example.operations.dynamics.com"
        onChange={e => { resetSource(); setSource(e.target.value) }} /></label>
      <label>Source legal entity<input value={entity} maxLength={4} placeholder="USMF"
        onChange={e => { resetSource(); setEntity(e.target.value) }} /></label>
      {source && entity && !query && <p>Enter a Finance host without a path and a company code of up to four letters or digits.</p>}
      {query && packaged && <div key={'zip:' + source + ':' + entity}>
        <p>Local preview tested with synthetic packages. Use a dedicated two-entity ZIP up to 512 KiB.
          The package cannot establish its source environment.</p>
        <details>
          <summary>Supported CSV profile</summary>
          <p>PackageHeader.xml and Manifest.xml with identity mappings, plus two comma-separated files.
            Use one row per file, no other fields or files, no filters or transforms.</p>
          {financeCoverage.projections.map(item => <p key={item.set}>{item.name} · {item.fields.split(',').join(', ')}</p>)}
        </details>
        <label>Finance package ZIP<input type="file" ref={archive} accept=".zip" onChange={resetSource}/></label>
        <label>Package export date (UTC)<input type="date" value={day}
          onChange={e => { clear(); confirm(false); setDay(e.target.value) }}/></label>
        <label><input type="checkbox" checked={confirmed} onChange={e => { clear(); confirm(e.target.checked) }}/>
          I checked the export date, source host and company for this package.</label>
        <button type="button" disabled={busy || !day || !confirmed} onClick={() => void inspect()}>Review Finance package</button>
        <button type="button" onClick={() => {
          resetSource()
          if (archive.current) archive.current.value = ''
        }}>Clear Finance package</button>
      </div>}
      {query && !packaged && <div key={source + ':' + entity}>
        <p>Open each query in your authorized browser. Save both responses as JSON, up to 16 KiB each.</p>
        {([['Legal entity', query.company, company, 'company'], ['Ledger', query.ledger, ledger, 'ledger']] as const).map(([name,url,ref,key]) =>
          <div key={name}>
            <label>{name} export query<textarea rows={2} readOnly value={url} onFocus={e => e.target.select()} /></label>
            <label>{name} export<input type="file" accept=".json" ref={ref} onChange={() => { clear(); setLinks(emptyLinks); record({ ...readings, [key]: unknown }) }} /></label>
            <details>
              <summary>Record {name.toLowerCase()} source details</summary>
              <label>{name} read date (UTC)<input type="date" value={readings[key].day}
                onChange={e => { clear(); record({ ...readings, [key]: { ...readings[key], day: e.target.value } }) }} /></label>
              <label>{name} query scope<select value={readings[key].scope}
                onChange={e => { clear(); record({ ...readings, [key]: { ...readings[key], scope: e.target.value } }) }}>
                <option value="unknown">Unknown</option>
                <option value="displayed">I used the displayed query unchanged</option>
                <option value="filtered">Additional filters applied</option>
              </select></label>
            </details>
          </div>)}
        <RecordLinks value={links} update={next => { clear(); setLinks(next) }}/>
        <button type="button" disabled={busy} onClick={() => void inspect()}>Review Finance settings</button>
        <button type="button" onClick={() => {
          resetSource()
          if (company.current) company.current.value = ''
          if (ledger.current) ledger.current.value = ''
        }}>Clear Finance exports</button>
      </div>}
    </>}
    {snapshot && <>
      <ReadDates file={snapshot} />
      <h3>{snapshot.entity} · <bdi>{snapshot.host}</bdi></h3>
      <p>Imported {snapshot.importedAt}. File origin and export time are unverified. Dimensions, structures and the definitions behind these names still need review.</p>
      <details>
        <summary>Where the four settings come from</summary>
        {financeCoverage.projections.map(item => <p key={item.set}>
          {item.name} · {item.covers.join(', ')}
        </p>)}
        <small>Coverage profile · {snapshot.schema === 'composer.private.finance.package.v1' ? snapshot.profile : financeCoverage.version}. File contents are unverified.</small>
      </details>
      <button type="button" onClick={() => downloadText('private-finance-snapshot.json', JSON.stringify(snapshot, null, 2))}>
        Download private snapshot
      </button>
      <small>Contains the Finance host, company code, four settings and any reported source details or dimension references. Keep it private.</small>
      <label>Compare another snapshot<input type="file" accept=".json"
        onChange={e => void check(e.target.files?.[0])} /></label>
      {other && changes && <p role="status">{changes.length} of 4 values differ from the file imported {other.importedAt}. This compares observations only.</p>}
      {other && <div>Other snapshot<ReadDates file={other} /></div>}
      <ReviewLinks file={snapshot} other={other}/>
      <p>Choose settings to copy into your unsaved design.</p>
      {settings.map(([key,label]) => <label key={key}>
        <input type="checkbox" checked={selected.includes(key)} disabled={snapshot.values[key] === draft[key]}
          onChange={e => select(e.target.checked ? [...selected, key] : selected.filter(k => k !== key))} />
        {label} · <bdi>{snapshot.values[key]}</bdi>
        <small>Draft · <bdi>{draft[key] || 'Empty'}</bdi>
          {other && <> · Other file · <bdi>{other.values[key]}</bdi>{changes?.includes(label) && ' · Differs'}</>}
        </small>
      </label>)}
      {impact && <FinanceImpact report={impact} />}
      <button type="button" disabled={!impact || !!impact.stale.length} onClick={() => {
        if (!patch || !impact || impact.stale.length) return
        apply(patch)
        select([])
        say('Review the draft fields below before saving.')
      }}>Copy selected settings to draft</button>
      <details>
        <summary>Create a reusable Finance variant</summary>
        <FinanceVariant view={view} draft={draft} apply={apply} retained={snapshot.values} />
      </details>
    </>}
    <p role="status">{busy ? 'Reading files…' : message}</p>
  </>
}
