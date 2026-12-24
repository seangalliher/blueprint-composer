import React, { useState, useRef } from 'react'
import { Layers, ChevronRight, Copy, Columns2 } from 'lucide-react'

export function Ownership({ structure: s, options, entities, card, onRoot }) {
  const ids = new Set()
  for (const item of options)
    for (let j = item.id; j !== -1; j = s.parent(j)) ids.add(j)
  const children = (id) =>
    entities
      .filter((x) => ids.has(x.id) && s.parent(x.id) === id)
      .sort((a, b) => Number(planned(a)) - Number(planned(b)))
  const planned = (x) => x.type !== 'Subsidiary' || s.parent(x.id) !== -1
  const branch = (x) => {
    const sub = children(x.id)
    return (
      <li key={x.id} data-planned={planned(x)}>
        <div className="company-node">
          {card(x, true)}
          {sub.length > 0 && (
            <ul aria-label={'Under ' + x.name}>{sub.map(branch)}</ul>
          )}
        </div>
      </li>
    )
  }
  const nested = Array.from(ids).some((id) => s.parent(id) !== -1)
  return (
    <section
      className={'org-chart' + (nested ? ' nested' : '')}
      aria-label="Ownership hierarchy"
    >
      <button className="parent-company" {...s.drop(-1)} onClick={onRoot}>
        <Layers />
        Northwind Group
        <ChevronRight />
      </button>
      <ul aria-label="Direct ownership interests">
        {children(-1).map(branch)}
      </ul>
      <div className="legend">
        <span>Current ownership</span>
        {!s.today && <span>Proposed ownership</span>}
      </div>
    </section>
  )
}

export function CompanyTools({
  visible: v,
  structure: s,
  entities,
  copy,
  goals,
  limits,
  labels,
  coverage,
  hierarchy,
  models,
}) {
  const dialog = useRef(null)
  const [mode, set] = useState(''),
    [other, compare] = useState(v.source ?? (v.id === 0 ? 1 : 0)),
    [title, rename] = useState(''),
    [region, locate] = useState(v.region)
  const unique =
    title.trim() &&
    !entities.some((x) => x.name.toLowerCase() === title.trim().toLowerCase())
  const show = (m) => {
    set(m)
    dialog.current.showModal()
  }
  const fields = [
    ['Parent', (x) => s.name(s.parent(x.id))],
    ['Ownership', (x) => x.share],
    ['Region', (x) => x.region],
    ['Objective', (x) => x.strategy],
    ['Reviewer', (x) => x.owner],
    ['Review target', (x) => goals[x.id] + ' min'],
    ['Price tolerance', (x) => limits[x.id] + '%'],
    [
      'Invoice intake',
      (x) => (models[x.id].inline ? 'Inline agent' : 'Structured data'),
    ],
    [
      'Review agent',
      (x) =>
        models[x.id].lookup ? 'Calls receipt lookup' : 'Uses supplied evidence',
    ],
    ['Agent task', (x) => labels[x.id]],
    ['Invoice policy', (x) => x.variant],
    ['Financial close', (x) => coverage[x.origin ?? x.id][1]],
    ['Inventory planning', (x) => coverage[x.origin ?? x.id][2]],
  ]
  const units = entities.filter(
    (x) => x.id !== v.id && (!s.today || x.type === 'Subsidiary'),
  )
  const peer = units.find((x) => x.id === other) ?? units[0]
  return (
    <div className="company-tools">
      <button
        className="back-tree"
        onClick={() =>
          document.querySelector('.group .entity[aria-pressed=true]')?.focus()
        }
      >
        Back to {hierarchy ? 'hierarchy' : 'list'}
      </button>
      {v.source !== undefined && (
        <small>Copied from {entities[v.source].name}</small>
      )}
      {s.today ? (
        <p>Parent · Northwind Group</p>
      ) : (
        <label>
          Proposed parent
          <select
            value={s.parent(v.id)}
            onChange={(e) => s.move(v.id, +e.target.value)}
          >
            {[-1, ...entities.map((x) => x.id)]
              .filter((id) => id === s.parent(v.id) || s.allowed(v.id, id))
              .map((id) => (
                <option key={id} value={id}>
                  {s.name(id)}
                </option>
              ))}
          </select>
        </label>
      )}
      <div className="company-actions">
        <button onClick={() => show('compare')}>
          <Columns2 />
          Compare
        </button>
        <button onClick={() => show('copy')}>
          <Copy />
          Copy company
        </button>
      </div>
      <dialog
        ref={dialog}
        aria-label={mode === 'copy' ? 'Copy company' : 'Compare companies'}
      >
        <div className="heading">
          <h2>{mode === 'copy' ? 'Copy company' : 'Compare companies'}</h2>
          <button onClick={() => dialog.current.close()}>Close</button>
        </div>
        {mode === 'copy' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!unique || !region.trim()) return
              dialog.current.close()
              s.time(false)
              copy(v.id, title.trim(), region.trim())
            }}
          >
            <p>
              Start with the process design, reviewer role and targets from{' '}
              {v.name}. This creates a proposed company. Ownership,
              subsidiaries, records, permissions and connections stay separate.
            </p>
            <label>
              New company name
              <input
                required
                maxLength={50}
                value={title}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            {!!title.trim() && !unique && (
              <p role="alert">Choose a unique company name.</p>
            )}
            <label>
              Country or region
              <input
                required
                maxLength={45}
                value={region}
                onChange={(e) => locate(e.target.value)}
              />
            </label>
            <button className="primary" disabled={!unique || !region.trim()}>
              Create proposed copy
            </button>
          </form>
        ) : (
          <>
            <label>
              Compare {v.name} with
              <select
                value={peer.id}
                onChange={(e) => compare(+e.target.value)}
              >
                {units.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <p>
              {fields.filter(([, fn]) => fn(v) !== fn(peer)).length} differences
              · {s.today ? 'Today' : 'Proposed structure'}
            </p>
            <table>
              <thead>
                <tr>
                  <th>Attribute</th>
                  <th>{v.name}</th>
                  <th>{peer.name}</th>
                </tr>
              </thead>
              <tbody>
                {fields.map(([k, fn]) => (
                  <tr key={k} data-diff={fn(v) !== fn(peer)}>
                    <th>{k}</th>
                    <td>{fn(v)}</td>
                    <td>{fn(peer)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </dialog>
    </div>
  )
}
