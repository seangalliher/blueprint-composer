import { coverage } from '../domain/catalog-coverage'
import { CatalogStarts } from './CatalogStarts'
import { useState } from 'react'
import { ArrowRight, BookOpen } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { requestJson } from '../ui/workbench'

import { recommend, defaultScenario, type CatalogItem as Item } from '../domain/catalog-design'
export function BusinessCatalog({
  library,
  initialQuery,
  processes,
  visit,
  blueprints,
  sample,
  start,
  saved,
  guide,
}: {
  library?: { items: Item[]; item: Item; back: () => void }
  initialQuery: string
  processes: ManagedProcess[]
  visit: (p: ManagedProcess) => void
  blueprints: Blueprint[]
  sample: boolean
  start: (id: string) => void
  saved: (process: ManagedProcess) => void
  guide: React.ReactNode
}) {
  const [items, list] = useState<Item[]>(library?.items ?? [])
  const [query, search] = useState(initialQuery)
  const [area, filter] = useState('')
  const [product, select] = useState('ERP')
  const [item, choose] = useState<Item | undefined>(library?.item)
  const [scenario, selectScenario] = useState(() => library ? defaultScenario(library.item) : -1)
  const [edited, markEdited] = useState(false)
  const inspect = coverage(blueprints, processes)
  const [filterStatus, statusTo] = useState('')
  const selected = item && inspect(item.id)
  const mapping = selected?.match
  const plan = item && recommend(item, scenario)
  const [pending, wait] = useState(false)
  const [error, warn] = useState('')
  const [limit, more] = useState(30)
  function show(row: Item) {
    choose(row)
    selectScenario(defaultScenario(row))
    markEdited(false)
    warn('')
  }
  function openEntry(id: string) {
    void work(async () => {
      const all = items.length
        ? items
        : await requestJson<Item[]>('/api/bpc/load', { method: 'POST', body: '{}' })
      list(all)
      const row = all.find((x) => x.id === id)
      if (!row) throw Error()
      show(row)
    })
  }
  async function work(action: () => Promise<void>, message?: string) {
    wait(true)
    warn('')
    try {
      await action()
    } catch {
      warn(
        message ??
          (item
            ? 'Check your owner and steps. Use up to 20 short lines. Refresh the portfolio before retrying.'
            : 'Could not load the verified workbook. Check access to download.microsoft.com or use a starter below.'),
      )
    } finally {
      wait(false)
    }
  }
  const match = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase())
  const rows = items.filter(
    (x) =>
      (!filterStatus || inspect(x.id).status.toLowerCase().includes(filterStatus)) &&
      (!area || x.area === area) &&
      (!product ||
        (product === 'ERP'
          ? /Finance|Supply Chain Management/.test(x.products)
          : x.products.includes(product))) &&
      match([x.id, x.name, x.group, x.area, ...x.scenarios].join(' ')),
  )
  const starters = blueprints.filter(
    (b) =>
      b.generator === 'curated' &&
      !b.id.startsWith('bpc-') &&
      b.bpc &&
      match(b.name + ' ' + b.bpc.bpcAreaTitle),
  )
  return (
    <>
      <p>
        Dynamics 365 Finance and Supply Chain Management · Start with a process, then design a Copilot Studio
        workflow.
      </p>
      {error && <p role="alert">{error}</p>}
      {item && plan ? (
        <article key={item.id}>
          <button onClick={() => {
            if (edited && !confirm('Leave edited steps?')) return
            if (library) library.back()
            else choose(undefined)
          }} disabled={pending}>
            {library ? '← Back to library' : '← Back to catalog'}
          </button>
          <p>
            November 2026 / {item.area} / {item.group} · {item.id}
          </p>
          <h2>{item.name}</h2>
          <p>
            {selected?.status} · {item.products}
          </p>
          {selected?.records.map((p) => (
            <button key={p.id} className="pf-row" onClick={() => visit(p)}>
              <strong>{p.name}</strong>
              <span>
                {p.ownerRole} · {p.workflows.length} linked workflows · Runtime tests unconfirmed · Inspect
                revision <ArrowRight />
              </span>
            </button>
          ))}
          {mapping && (
            <section className="pf-welcome">
              <small>Curated alternative · Requires local review</small>
              <h3>{mapping.title}</h3>
              <div className="catalog-flow">
                <div>
                  <small>01 · Evidence</small>
                  <strong>{mapping.flows[0]}</strong>
                  {mapping.inputs}
                </div>
                <div>
                  <small>02 · Agent</small>
                  <strong>{mapping.agent}</strong>Proposed skill · {mapping.skill}
                </div>
                <div>
                  <small>03 · {mapping.role} approval</small>
                  <strong>{mapping.flows[1]}</strong>Proposed app · {mapping.app}
                </div>
              </div>
              <p>
                Confirm the Fin &amp; Ops Apps connector, data access, skill and app before implementation.
              </p>
              <button
                className="pf-primary"
                disabled={pending}
                onClick={() =>
                  void work(async () =>
                    saved(
                      await requestJson<ManagedProcess>('/api/bpc/starter', {
                        method: 'POST',
                        body: JSON.stringify({ id: item.id, owner: mapping.role }),
                      }),
                    ),
                  )
                }
              >
                Use {mapping.title} starter
              </button>
              <small>Creates an independent draft. No runtime test or deployment.</small>
              <details>
                <summary>Related processes</summary>
                {items
                  .filter((x) => mapping.related.includes(x.id))
                  .map((x) => (
                    <button
                      key={x.id}
                      className="pf-row"
                      disabled={pending}
                      onClick={() => {
                        if (!edited || confirm('Leave edited steps?')) show(x)
                      }}
                    >
                      {x.name} · {inspect(x.id).status}
                    </button>
                  ))}
              </details>
            </section>
          )}
          {!!item.scenarios.length && (
            <label className="pf-scenario">
              Microsoft scenario
              <select
                value={scenario}
                disabled={pending}
                onChange={(e) => {
                  if (edited && !confirm('Replace the edited steps with this scenario’s recommendations?'))
                    return
                  selectScenario(Number(e.target.value))
                  markEdited(false)
                }}
              >
                <option value={-1}>Across applications</option>
                {item.scenarios.map((x, i) => (
                  <option key={i} value={i}>
                    {x}
                  </option>
                ))}
              </select>
            </label>
          )}
          <h3>Design from this scenario</h3>
          <p>Proposed roles, agents, connectors and approvals need review before implementation.</p>
          <div className="pf-grid pf-design">
            <section>
              <small>01 · Evidence</small>
              <strong>{plan.connectors.join(' or ') || 'Confirm the data source'}</strong>Gather{' '}
              {plan.evidence}.
            </section>
            <section>
              <small>02 · Review agent</small>
              <strong>{plan.agent}</strong>
              {plan.check}.
            </section>
            <section>
              <small>03 · Human approval</small>
              <strong>{plan.owner}</strong>Review {plan.approval}. Return incomplete cases for correction.
            </section>
          </div>
          <p>
            The Studio draft uses an advisory agent with supplied case details. Configure data connections and
            the Approvals action separately in Studio.
          </p>
          {!!plan.recipes.length && (
            <section>
              <h3>Prepare the evidence with Cowork</h3>
              <p>
                These read-only recipes match this process. You can tailor a task under Agents after saving.
              </p>
              {plan.recipes.map((r) => (
                <a
                  key={r.slug}
                  href={'https://coworkcookbook.com/recipes/' + r.slug}
                  target="_blank"
                  rel="noreferrer"
                >
                  {r.title} ↗
                </a>
              ))}
            </section>
          )}
          {item.id === '75.50.020.000' && (
            <section className="pf-welcome">
              <h3>Vendor invoice exceptions</h3>
              <p>Use the reviewed invoice procedure for the guided sandbox check.</p>
              {guide}
            </section>
          )}
          <form
            className="pf-form"
            onSubmit={(event) => {
              event.preventDefault()
              const data = new FormData(event.currentTarget)
              void work(async () =>
                saved(
                  await requestJson<ManagedProcess>('/api/bpc/start', {
                    method: 'POST',
                    body: JSON.stringify({
                      id: item.id,
                      scenario,
                      separateEvidence: data.has('separateEvidence'),
                      owner: data.get('owner'),
                      steps: data.get('steps'),
                    }),
                  }),
                ),
              )
            }}
          >
            <h3>Adapt this process</h3>
            <label>
              Owner role
              <input required name="owner" maxLength={160} defaultValue={plan.owner} />
            </label>
            <label>
              Review the suggested steps and adjust them to your procedure, one per line.
              <textarea
                required
                name="steps"
                key={scenario}
                rows={7}
                maxLength={12000}
                onChange={() => markEdited(true)}
                defaultValue={plan.steps.join('\n')}
              />
            </label>
            <label style={{ display: 'block' }}>
              <input type="checkbox" name="separateEvidence" /> Add a separate evidence intake agent before
              analysis
            </label>
            <small>
              Useful when records come from several sources. This adds one agent step and may increase runtime
              costs. Include at least two steps.
            </small>
            <button className="pf-primary" disabled={pending}>
              Create workflow blueprint <ArrowRight />
            </button>
            <small>
              Review the blueprint and select Create workflow to configure Studio. These suggested steps
              require your review.
            </small>
          </form>
        </article>
      ) : (
        <>
          {!sample && !items.length && (
            <CatalogStarts
              pending={pending}
              work={(action) =>
                work(
                  action,
                  'Review the process name, owner and steps. Enter up to 20 steps of 500 characters each.',
                )
              }
              saved={saved}
              open={openEntry}
            />
          )}
          <div className="pf-tools">
            <input
              type="search"
              aria-label="Find catalog process"
              value={query}
              onChange={(e) => search(e.target.value)}
              placeholder="Process, scenario or ID"
            />
            {!sample && !items.length && (
              <button
                className="pf-primary"
                disabled={pending}
                onClick={() =>
                  void work(async () =>
                    list(await requestJson<Item[]>('/api/bpc/load', { method: 'POST', body: '{}' })),
                  )
                }
              >
                {pending ? 'Reading Microsoft workbook…' : 'Load Microsoft catalog'}
              </button>
            )}
          </div>
          {!sample && !items.length && (
            <p>November 2026 · Downloads 5.3 MB from Microsoft once. The workbook stays on this PC.</p>
          )}
          {!!items.length && (
            <article>
              <div className="pf-tools">
                <select
                  aria-label="Coverage"
                  value={filterStatus}
                  onChange={(e) => {
                    statusTo(e.target.value)
                    more(30)
                  }}
                >
                  <option value="">Any coverage</option>
                  <option value="curated">Curated starters</option>
                  <option value="reviewed">Reviewed designs</option>
                  <option value="draft">Drafts</option>
                  <option value="no coverage">No coverage</option>
                </select>
                <select aria-label="Application" value={product} onChange={(e) => select(e.target.value)}>
                  <option value="ERP">Finance + Supply Chain</option>
                  <option>Finance</option>
                  <option>Supply Chain Management</option>
                  <option value="">All applications</option>
                </select>
                <select aria-label="Catalog area" value={area} onChange={(e) => filter(e.target.value)}>
                  <option value="">All areas</option>
                  {[...new Set(items.map((x) => x.area))].sort().map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </div>
              <p>
                {rows.length} of {items.length} processes · November 2026
              </p>
              {rows.slice(0, limit).map((x) => (
                <button
                  key={x.id}
                  className="pf-row"
                  onClick={() => {
                    choose(x)
                    selectScenario(defaultScenario(x))
                    markEdited(false)
                  }}
                >
                  <span>
                    <strong>{x.name}</strong>
                    <small>
                      {x.area} / {x.group} · {x.id} · {inspect(x.id).status}
                    </small>
                  </span>
                  <ArrowRight />
                </button>
              ))}
              {rows.length > limit && <button onClick={() => more(limit + 30)}>Show more</button>}
            </article>
          )}
          {!items.length && !!starters.length && <h2>Offline starters</h2>}
          {!sample && !items.length && !starters.length && (
            <p>No matching starter. Load the Microsoft catalog to search all processes.</p>
          )}

          <div className="pf-grid">
            {!items.length &&
              starters.map((b) => (
                <button className="pf-tile" key={b.id} onClick={() => start(b.id)}>
                  <BookOpen />
                  <small>{b.bpc?.bpcAreaTitle}</small>
                  <strong>{b.name}</strong>Use starter →
                </button>
              ))}
          </div>
        </>
      )}
    </>
  )
}
