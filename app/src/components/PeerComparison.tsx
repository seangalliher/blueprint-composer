import { useState } from 'react'
import { comparePeers, type peerSetup } from '../domain/peer-setup'

type Item = { label: string; record: NonNullable<ReturnType<typeof peerSetup>> }
export function PeerComparison({ options }: { options: Item[] }) {
  const [a, first] = useState(''),
    [b, second] = useState('')
  const left = options.find((o) => o.record.id === a),
    right = options.find((o) => o.record.id === b)
  function pick(title: string, item: Item | undefined, other: string, select: (id: string) => void) {
    return (
      <label>
        {title}
        <select aria-label={title} value={item?.record.id ?? ''} onChange={(e) => select(e.target.value)}>
          <option value="">Select company</option>
          {options.map(({ label, record }) => (
            <option key={record.id} value={record.id} disabled={record.id === other}>
              {label}
            </option>
          ))}
        </select>
        {item && (
          <small>
            v{item.record.version} · {item.record.reviewed ? 'Owner reviewed' : 'Draft'} ·{' '}
            {item.record.environment}
          </small>
        )}
      </label>
    )
  }
  return (
    <details className="peer-review">
      <summary>Compare recorded setup</summary>
      <p>
        Choose two saved Dynamics 365 designs for existing companies. This uses local records across all
        progress filters. Refresh to load changes.
      </p>
      {options.length < 2 ? (
        <p>Two eligible designs are needed.</p>
      ) : (
        <div className="rollout-controls">
          {pick('First company', left, b, first)}
          {pick('Second company', right, a, second)}
        </div>
      )}
      {left && right && <Pair key={JSON.stringify([left.record, right.record])} a={left} b={right} />}
    </details>
  )
}

function Pair({ a, b }: { a: Item; b: Item }) {
  const [choices, change] = useState<Record<string, string>>({})
  const [pending, filter] = useState(false)
  const report = comparePeers(a.record, b.record)
  if (!report)
    return (
      <p role="status">
        Choose different legal entities or environments. Both designs point to the same target.
      </p>
    )
  return (
    <>
      <p role="status">
        <strong>
          {report.coverage} of {report.rows.length} settings recorded on both sides
        </strong>{' '}
        · {report.same ? 'Same environment' : 'Different environments'}
      </p>
      <p>
        Names alone cannot establish equivalent setup. Your choices last until you change companies, refresh
        or leave this comparison. No baseline changes.
      </p>
      <label>
        <input id="peer-unmapped" type="checkbox" checked={pending} onChange={(e) => filter(e.target.checked)} /> Show only
        unmapped references ({report.rows.filter((r) => r.mapping && !choices[r.left.key]).length})
      </label>
      {report.rows.map(({ left, right, result, mapping }) => (
        <details key={left.key} hidden={pending && (!mapping || !!choices[left.key])}>
          <summary>
            {left.label} · {result}
            {choices[left.key] && ' · ' + choices[left.key]}
          </summary>
          <div className="peer-values">
            {[a, b].map((item, index) => {
              const field = index ? right : left
              const use = item.record.usage.rows.find((r) => r.key === field.key)
              return (
                <div key={item.record.id}>
                  <strong>{item.label}</strong>
                  <div>{field.gap || field.value}</div>
                  {field.sources.map((s) => (
                    <small key={s}>{s}</small>
                  ))}
                  {use?.uses.map((p) => (
                    <small key={p.id}>
                      {p.name} · {p.owner || 'Owner unknown'}
                    </small>
                  ))}
                </div>
              )
            })}
          </div>
          {mapping && (
            <div className="rollout-controls">
              <label>
                Interpret {left.label}
                <select
                  value={choices[left.key] ?? ''}
                  onChange={(e) => {
                    if (pending && e.target.value) document.getElementById('peer-unmapped')?.focus()
                    change({ ...choices, [left.key]: e.target.value })
                  }}
                >
                  <option value="">Unmapped</option>
                  <option>Equivalent</option>
                  <option>Different</option>
                  <option>Exclude from review</option>
                </select>
              </label>
            </div>
          )}
        </details>
      ))}
    </>
  )
}
