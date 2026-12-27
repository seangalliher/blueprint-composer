import type { CompanyView, Design } from '../domain/company-design'
import { readVariant, type Variant } from '../domain/finance-variant'
import { financeImpact } from '../domain/setup-plan'
import { FinanceImpact } from './FinanceImpact'
import { FinanceUpdate } from './FinanceUpdate'
import { FinanceVariant } from './FinanceVariant'
import { useRef, useState } from 'react'
import { proposalQueries } from '../domain/proposal-comparison'
import { financeCoverage, importWarning, reviewPair } from '../domain/finance-coverage'
import { compareFiles, reopen, settings, type SettingKey, type Snapshot } from '../domain/company-snapshot'
import { downloadText } from '../ui/workbench'

async function read(file?: File) {
  if (!file?.size || file.size > 16384) throw Error()
  return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
}

export function CompanySnapshot({ draft, apply, view }: {
  view: CompanyView
  draft: Design
  apply: (values: Partial<Record<SettingKey, string>> & Pick<Design, 'variantSource'>) => void
}) {
  const [open, expand] = useState(false)
  return <details onToggle={event => expand(event.currentTarget.open)}>
    <summary>Start from an existing Dynamics 365 company</summary>
    {open && <Review draft={draft} apply={apply} view={view} />}
  </details>
}

function Review({ draft, apply, view }: Parameters<typeof CompanySnapshot>[0]) {
  const [source, setSource] = useState('')
  const [entity, setEntity] = useState('')
  const [mode, setMode] = useState('exports')
  const saved = mode === 'snapshot'
  const [variant, preview] = useState<Variant>()
  const [minimum, setMinimum] = useState('')
  const [snapshot, show] = useState<Snapshot>()
  const [other, compare] = useState<Snapshot>()
  const [message, say] = useState('')
  const [selected, select] = useState<SettingKey[]>([])
  const [busy, lock] = useState(false)
  const company = useRef<HTMLInputElement>(null)
  const ledger = useRef<HTMLInputElement>(null)
  const serial = useRef(0)
  const query = proposalQueries(source, entity)
  function clear() {
    serial.current++
    preview(undefined)
    show(undefined)
    compare(undefined)
    say('')
    select([])
    lock(false)
  }
  async function inspect(file?: File) {
    clear()
    const id = serial.current
    lock(true)
    try {
      if (mode === 'variant' || mode === 'update') {
        const value = readVariant(await read(file))
        if (id !== serial.current) return
        if (!value) return say('Choose a private Finance variant or portable rules file. No fields changed.')
        return preview(value)
      }
      if (saved) {
        const value = reopen(await read(file))
        if (id !== serial.current) return
        if (!value) return say('Choose a private Finance snapshot from Composer.')
        const warning = importWarning(value, minimum)
        if (warning) return say(warning)
        return show(value)
      }
      const files = [company.current?.files?.[0], ledger.current?.files?.[0]]
      const [first, second] = await Promise.all(files.map(f => f ? read(f) : ''))
      if (id !== serial.current) return
      const review = reviewPair(source, entity, first, second)
      if (!review.snapshot) return say('Expected one legal entity and one ledger. ' + review.message)
      show(review.snapshot)
    } catch {
      if (id === serial.current) say('Choose a valid UTF-8 JSON file for each input, up to 16 KiB each.')
    } finally {
      if (id === serial.current) lock(false)
    }
  }
  async function check(file?: File) {
    const id = ++serial.current
    compare(undefined)
    say('')
    if (!file || !snapshot) return
    const value = await read(file).then(reopen).catch(() => undefined)
    if (id !== serial.current) return
    if (!value || !compareFiles(snapshot, value)) return say('Select a snapshot from the same host and company.')
    const warning = importWarning(value, saved ? minimum : '')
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
      <select value={mode} onChange={e => { clear(); setMode(e.target.value) }}>
        <option value="exports">Finance exports</option>
        <option value="snapshot">Private snapshot</option>
        <option value="variant">Finance variant or portable rules</option>
        {draft.variantSource?.reuse && <option value="update">Review a parent update</option>}
      </select>
    </label>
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
      {variant && <FinanceVariant view={view} draft={draft} apply={apply} parent={variant}
        retained={'kept' in variant ? variant.kept : {}} />}
    </> : saved ? <>
      <label>Earliest import date (UTC, optional)<input type="date" value={minimum}
        onChange={e => { clear(); setMinimum(e.target.value) }} /></label>
      <small>Applies to both files. Import dates cannot establish when Finance was read.</small>
      <label>Open private snapshot<input key={minimum} type="file" accept=".json"
        onChange={e => void inspect(e.target.files?.[0])} /></label>
    </> : <>
      <label>Source Finance address<input value={source} placeholder="example.operations.dynamics.com"
        onChange={e => { clear(); setSource(e.target.value) }} /></label>
      <label>Source legal entity<input value={entity} maxLength={4} placeholder="USMF"
        onChange={e => { clear(); setEntity(e.target.value) }} /></label>
      {source && entity && !query && <p>Enter a Finance host without a path and a company code of up to four letters or digits.</p>}
      {query && <div key={source + ':' + entity}>
        <p>Open each query in your authorized browser. Save both responses as JSON, up to 16 KiB each.</p>
        {([['Legal entity', query.company, company], ['Ledger', query.ledger, ledger]] as const).map(([name,url,ref]) =>
          <div key={name}>
            <label>{name} export query<textarea rows={2} readOnly value={url} onFocus={e => e.target.select()} /></label>
            <label>{name} export<input type="file" accept=".json" ref={ref} onChange={clear} /></label>
          </div>)}
        <button type="button" disabled={busy} onClick={() => void inspect()}>Review Finance settings</button>
      </div>}
    </>}
    {snapshot && <>
      <h3>{snapshot.entity} · <bdi>{snapshot.host}</bdi></h3>
      <p>Imported {snapshot.importedAt}. File origin and export time are unverified. Dimensions, structures and the definitions behind these names still need review.</p>
      <details>
        <summary>Where the four settings come from</summary>
        {financeCoverage.projections.map(item => <p key={item.set}>
          {item.name} · {item.covers.join(', ')}
        </p>)}
        <small>Coverage profile · {financeCoverage.version}. File contents are unverified.</small>
      </details>
      <button type="button" onClick={() => downloadText('private-finance-snapshot.json', JSON.stringify(snapshot, null, 2))}>
        Download private snapshot
      </button>
      <small>Contains the Finance host, company code and four settings. Keep it private.</small>
      <label>Compare another snapshot<input type="file" accept=".json"
        onChange={e => void check(e.target.files?.[0])} /></label>
      {other && changes && <p role="status">{changes.length} of 4 values differ from the file imported {other.importedAt}. This compares observations only.</p>}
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
