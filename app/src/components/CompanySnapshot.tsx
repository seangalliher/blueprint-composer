import { useRef, useState } from 'react'
import { proposalQueries } from '../domain/proposal-comparison'
import { capture, compareFiles, reopen, settings, type SettingKey, type Snapshot } from '../domain/company-snapshot'
import { downloadText } from '../ui/workbench'

async function read(file?: File) {
  if (!file?.size || file.size > 16384) throw Error()
  return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
}

export function CompanySnapshot({ draft, apply }: {
  draft: Record<SettingKey, string>
  apply: (values: Partial<Record<SettingKey, string>>) => void
}) {
  const [open, expand] = useState(false)
  return <details onToggle={event => expand(event.currentTarget.open)}>
    <summary>Start from an existing Dynamics 365 company</summary>
    {open && <Review draft={draft} apply={apply} />}
  </details>
}

function Review({ draft, apply }: Parameters<typeof CompanySnapshot>[0]) {
  const [source, setSource] = useState('')
  const [entity, setEntity] = useState('')
  const [saved, setSaved] = useState(false)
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
      const value = saved ? reopen(await read(file)) : capture(source, entity,
        await read(company.current?.files?.[0]), await read(ledger.current?.files?.[0]))
      if (id !== serial.current) return
      if (!value) return say(saved ? 'Choose a private Finance snapshot from Composer.' :
        'Expected one legal entity and one ledger for this company and host. Check both queries and files. Missing data is unknown.')
      show(value)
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
    compare(value)
  }
  const changes = snapshot && other && compareFiles(snapshot, other)
  return <>
    <p>Review four Finance settings locally. Your target company and its connection stay separate.</p>
    <label>Source
      <select value={saved ? 'snapshot' : 'exports'} onChange={e => { clear(); setSaved(e.target.value === 'snapshot') }}>
        <option value="exports">Finance exports</option>
        <option value="snapshot">Private snapshot</option>
      </select>
    </label>
    {saved ? <label>Open private snapshot<input type="file" accept=".json"
      onChange={e => void inspect(e.target.files?.[0])} /></label> : <>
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
      <button type="button" disabled={!selected.length} onClick={() => {
        apply(Object.fromEntries(selected.map(key => [key, snapshot.values[key]])))
        select([])
        say('Review the draft fields below before saving.')
      }}>Copy selected settings to draft</button>
    </>}
    <p role="status">{busy ? 'Reading files…' : message}</p>
  </>
}
