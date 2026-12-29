import { compareLinks, maxLinks, type DimensionLink, type Snapshot } from '../domain/company-snapshot'

export type LinkReport = { day: string; pairs: DimensionLink[] }

export function RecordLinks({ value, update }: { value: LinkReport; update: (next: LinkReport) => void }) {
  const { pairs, day } = value
  return <details>
    <summary>Record financial dimension references (optional) · {pairs.length}</summary>
    <p>Use links you checked for this company and chart. Enter names only. Leave out account numbers,
      transaction data and dimension values. Replacing either export clears these links.</p>
    {pairs.length > 0 && <label>References checked (UTC)
      <input type="date" value={day} onChange={e => update({ pairs, day: e.target.value })}/>
    </label>}
    {pairs.map((link, index) => <div key={index}>
      {(['structure','dimension'] as const).map(key => <label key={key}>
        {key === 'structure' ? 'Account structure' : 'Financial dimension'} {index + 1}
        <input value={link[key]} autoComplete="off" spellCheck={false} maxLength={80}
          onChange={e => update({ day, pairs: pairs.map((row,i) =>
            i === index ? { ...row, [key]: e.target.value } : row) })}/>
      </label>)}
      <button type="button" onClick={() => update(pairs.length === 1 ? { day: '', pairs: [] } :
        { day, pairs: pairs.filter((_,i) => i !== index) })}>Remove reference {index + 1}</button>
    </div>)}
    <button type="button" disabled={pairs.length >= maxLinks}
      onClick={() => update({ day, pairs: [...pairs, { structure: '', dimension: '' }] })}>
      Add dimension reference
    </button>
  </details>
}

function Links({ label, pairs }: { label: string; pairs: DimensionLink[] }) {
  return <div>
    <strong>{label} · {pairs.length}</strong>
    {!!pairs.length && <ul>{pairs.map(({ structure, dimension }, i) =>
      <li key={i}><bdi>{structure}</bdi> → <bdi>{dimension}</bdi></li>)}</ul>}
  </div>
}

export function ReviewLinks({ file, other }: { file: Snapshot; other?: Snapshot }) {
  if (file.schema !== 'composer.private.finance.v3' && other?.schema !== 'composer.private.finance.v3') return null
  const result = other && compareLinks(file, other)
  return <details>
    <summary>Reported dimension references</summary>
    <p>Account structure → financial dimension. A shared name cannot verify definitions or posting rules.
      An unlisted link may still exist.</p>
    {file.schema === 'composer.private.finance.v3' && <p>First file · Checked {file.links.day} UTC</p>}
    {other?.schema === 'composer.private.finance.v3' && <p>Other file · Checked {other.links.day} UTC</p>}
    {result?.warning && <p>{result.warning}</p>}
    {result?.both ? <>
      <Links label="Listed in both files" pairs={result.both}/>
      <Links label="Listed only in the first file" pairs={result.first}/>
      <Links label="Listed only in the other file" pairs={result.second}/>
    </> : file.schema === 'composer.private.finance.v3' &&
      <Links label="First file" pairs={file.links.pairs}/>}
  </details>
}
