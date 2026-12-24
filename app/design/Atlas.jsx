import React from 'react'
import { ObjectTree } from './ObjectTree'
import { ListTree } from 'lucide-react'
import {
  Layers,
  ArrowLeft,
  ChevronRight,
  Workflow,
  UserRound,
  Bot,
  Blocks,
  GraduationCap,
  ShoppingCart,
  Landmark,
  Wallet,
  ChartLine,
  Truck,
  Factory,
  Search,
  ArrowRight,
  Flag,
  Target,
  Network,
} from 'lucide-react'
const inPhase = (p, x) =>
  x === 'All' ||
  p.phase === x ||
  (x === 'Operate' && p.operatingRevision != null)
const phases = ['Design', 'Simulate', 'Build', 'Operate']
const badge = (p) => (
  <span className="phase" data-phase={p.phase}>
    {p.phase}
  </span>
)
import { portfolio, resources } from './portfolio'
import { systemFor } from './coreStatus'
const areaIcons = [ShoppingCart, Landmark, Wallet, ChartLine, Truck, Factory]
const icons = [UserRound, Bot, Workflow, Blocks, GraduationCap]
export function Atlas({
  entity,
  goal,
  model,
  start,
  companies,
  switchCompany,
  drill,
  label,
  limit,
}) {
  const { areas, strategies, processes, directory } = portfolio(
    entity,
    goal,
    model,
  )
  const [tree, showTree] = React.useState(() => innerWidth >= 1000)
  const [trail, set] = React.useState([{ page: start }])
  const { page, item, phase = 'All', term = '' } = trail.at(-1)
  const kind = resources.indexOf(page)
  const process = page === 'Process' ? processes[item] : null
  const area = page === 'Area' ? areas[item] : null
  const matches = (text) =>
    text.toLowerCase().includes(term.trim().toLowerCase())
  const name = process?.name ?? area?.name ?? page
  const move = (next) => {
    set(next)
    requestAnimationFrame(() => {
      window.scrollTo(0, 0)
      document.querySelector('.atlas h1')?.focus({ preventScroll: true })
    })
  }
  const go = (page, item) => move([...trail, { page, item }])
  const back = () => move(trail.slice(0, -1))
  const link = (p) => (
    <button
      className="atlas-link"
      key={p.id}
      onClick={() => go('Process', p.id)}
    >
      <span>
        {p.name}
        {p.operatingRevision && (
          <span className="revision">
            v{p.operatingRevision} operating · v{p.operatingRevision + 1} in
            simulation
          </span>
        )}
      </span>
      {!p.operatingRevision && badge(p)}
      <ChevronRight />
    </button>
  )
  const areaLink = (a) => (
    <button className="atlas-link" key={a.id} onClick={() => go('Area', a.id)}>
      {a.name}
      <ChevronRight />
    </button>
  )
  const h = (a) => {
    const Icon = areaIcons[a.id]
    return (
      <div className="atlas-area">
        <Icon />
        {a.name}
      </div>
    )
  }
  const directoryItem =
    kind >= 0 && item != null
      ? directory[kind].find((x) => x.name === item)
      : null
  const catalog =
    kind >= 0
      ? directory[kind].filter((x) =>
          matches(
            [x.name, ...x.uses.map((p) => p.name + ' ' + p.area.name)].join(
              ' ',
            ),
          ),
        )
      : []
  const first = trail.length === 1
  const intro = {
    'Business Core':
      'Follow the records managed by ' +
      systemFor(entity) +
      ' to the processes that depend on them.',
    'Business processes':
      'Explore the operating model. A process can be live while its next version is in simulation.',
    'Company strategy':
      'Follow a strategy to the objectives and processes that support it.',
    'Business OKRs':
      'Compare the baseline, latest sample and target for each objective.',
    'Operational results':
      'See how the work is performing against each target.',
    'Business outcomes':
      'Check whether operating improvements translated into business value.',
    People: 'Explore roles and responsibilities across processes.',
    'AI agents':
      'See which processes use each agent and where a person takes over.',
    Workflows: 'Follow each workflow to the processes it supports.',
    Apps: 'Explore the tools used across processes.',
    Skills: 'See where teams and agents reuse the same instructions.',
  }
  const Icon = icons[kind]
  const found = processes.filter((p) =>
    [p.name, p.area.name, p.area.objective, p.area.capability].some(matches),
  )
  const visible = found.filter((p) => inPhase(p, phase))
  const coverage = areas.filter((a) => visible.some((p) => p.area === a))
  return (
    <div className="atlas">
      <header>
        <div className="logo">
          <Layers />
          Blueprint Composer
        </div>

        <button aria-expanded={tree} onClick={() => showTree(!tree)}>
          <ListTree />
          Object tree
        </button>
        <select
          aria-label="Model company"
          value={entity.id}
          onChange={(e) => switchCompany(+e.target.value)}
        >
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button onClick={() => drill('group', 0)}>Structure</button>
        <small>Sample</small>
      </header>
      <div className="atlas-frame">
        {tree && (
          <ObjectTree
            entity={entity}
            areas={areas}
            processes={processes}
            strategies={strategies}
            directory={directory}
            go={(destination, id) => {
              if (innerWidth < 1000) showTree(false)
              move(
                id == null
                  ? [{ page: destination }]
                  : [
                      {
                        page: ['Area', 'Process'].includes(destination)
                          ? 'Business processes'
                          : destination,
                      },
                      { page: destination, item: id },
                    ],
              )
            }}
            page={page}
            item={item}
            close={() => showTree(false)}
          />
        )}
        <main>
          <div className="atlas-crumb">
            {!first && (
              <button onClick={back}>
                <ArrowLeft />
                Back
              </button>
            )}
            {page !== 'Business processes' && (
              <button onClick={() => go('Business processes')}>
                <Network />
                Process map
              </button>
            )}
            {process && (
              <>
                <ChevronRight />
                <button onClick={() => go('Area', process.area.id)}>
                  {process.area.name}
                </button>
              </>
            )}
          </div>
          <div className="atlas-heading">
            <div>
              <h1 tabIndex={-1}>{directoryItem?.name ?? name}</h1>
              <p>
                {directoryItem
                  ? page +
                    ' · Used by ' +
                    directoryItem.uses.length +
                    (directoryItem.uses.length === 1
                      ? ' linked process'
                      : ' linked processes')
                  : process
                    ? process.area.objective
                    : area
                      ? area.capability
                      : (intro[page] ??
                        'Follow each connection to the business processes it supports.')}
              </p>
            </div>
            {((kind >= 0 && !directoryItem) ||
              page === 'Business processes') && (
              <label>
                <Search />
                <input
                  aria-label="Search overview"
                  placeholder="Find by name or process"
                  value={term}
                  onChange={(e) =>
                    set([
                      ...trail.slice(0, -1),
                      { page, phase, term: e.target.value },
                    ])
                  }
                />
              </label>
            )}
          </div>
          {page === 'Business Core' && (
            <>
              <div className="atlas-banner">
                <Landmark />
                {systemFor(entity)} · {entity.region}
                <button onClick={() => drill(5)}>Compare invoice policy</button>
              </div>
              <div className="atlas-grid">
                {[
                  'Purchase orders, receipts and invoices',
                  'Ledger and bank statements',
                  'Customer balances and payments',
                  'Forecasts and planned supply',
                  'Inventory and shipments',
                  'Fixed assets and warranties',
                ].map((title, i) => (
                  <section key={title}>
                    {h(areas[i])}
                    <h2>{title}</h2>
                    {processes.filter((p) => p.area.id === i).map(link)}
                  </section>
                ))}
              </div>
            </>
          )}
          {page === 'Business outcomes' && (
            <button onClick={() => go('Company strategy')}>
              Feedback to strategy
            </button>
          )}
          {page === 'Business processes' && (
            <div
              className="phase-filter"
              role="group"
              aria-label="Process phase"
            >
              {['All', ...phases].map((x) => (
                <button
                  key={x}
                  data-phase={x}
                  aria-pressed={phase === x}
                  onClick={() =>
                    set([...trail.slice(0, -1), { page, term, phase: x }])
                  }
                >
                  {x} <span>{found.filter((p) => inPhase(p, x)).length}</span>
                </button>
              ))}
            </div>
          )}
          {page === 'Business processes' && (
            <div className="atlas-grid">
              {coverage.map((a) => (
                <section key={a.id}>
                  <button className="area-top" onClick={() => go('Area', a.id)}>
                    {h(a)}
                    <ChevronRight />
                  </button>
                  <p>{a.objective}</p>
                  {visible.filter((p) => p.area === a).map(link)}
                </section>
              ))}
              {!coverage.length && (
                <p>No matching processes. Try another phase or search.</p>
              )}
            </div>
          )}
          {area && (
            <>
              <div className="atlas-banner">
                <Flag />
                {area.strategy}
                <ArrowRight />
                {area.objective}
                <b>
                  {area.metric} ≤ {area.target} {area.unit}
                </b>
              </div>
              <div className="atlas-grid">
                {processes
                  .filter((p) => p.area === area)
                  .map((p) => (
                    <section key={p.id}>
                      {badge(p)}
                      <h2>{p.name}</h2>
                      {p.operatingRevision && (
                        <p>v1 is operating. You’re exploring v2.</p>
                      )}
                      <p>
                        {p.steps[0]} → {p.steps[3]}
                      </p>
                      <p>
                        <UserRound /> {p.links[0][0]} · <Bot /> {p.links[1][0]}
                      </p>
                      <button onClick={() => go('Process', p.id)}>
                        Explore process
                        <ArrowRight />
                      </button>
                    </section>
                  ))}
              </div>
            </>
          )}
          {process && (
            <>
              <section className="atlas-path">
                <div className="atlas-heading">
                  <h2>How the work flows</h2>
                  {process.operatingRevision ? (
                    <span className="version-pair">
                      <span className="phase" data-phase="Operate">
                        v1 · Operating
                      </span>
                      <span className="phase" data-phase="Simulate">
                        v2 · In simulation
                      </span>
                    </span>
                  ) : (
                    badge(process)
                  )}
                  {process.id === 0 && (
                    <div className="phase-actions">
                      <button className="primary" onClick={() => drill(1)}>
                        Open editable blueprint
                        <ArrowRight />
                      </button>
                      <button onClick={() => drill(2)}>Simulate</button>
                      <button onClick={() => drill(3)}>Build</button>
                      <button onClick={() => drill(4)}>Review results</button>
                    </div>
                  )}
                </div>{' '}
                <div className="atlas-line" data-invoice={process.id === 0}>
                  {(process.id === 0
                    ? [
                        'Receive invoice',
                        'Check evidence · ' + limit + '%',
                        label,
                        'Review exception',
                        'Record decision',
                      ]
                    : process.steps
                  ).map((title, i) => {
                    const slot =
                        process.id === 0
                          ? [model.inline ? 1 : 2, 4, 1, 0, 2][i]
                          : [2, 1, 0, 2][i],
                      resource =
                        process.links[slot][
                          process.id === 0 && i === 0 && model.inline ? 1 : 0
                        ],
                      I = icons[slot]
                    return (
                      <button
                        key={i}
                        onClick={() => go(resources[slot], resource)}
                      >
                        <small>
                          <I /> {resource}
                        </small>
                        <strong>{title}</strong>
                      </button>
                    )
                  })}
                </div>
              </section>
              <h2>Who and what supports this process</h2>
              <div className="atlas-resources">
                {resources.map((r, i) => {
                  const I = icons[i]
                  return (
                    <section key={r}>
                      <button className="area-top" onClick={() => go(r)}>
                        <I />
                        {r}
                      </button>
                      {process.links[i].map((x) => (
                        <button
                          className="atlas-link"
                          key={x}
                          onClick={() => go(r, x)}
                        >
                          {x}
                          <ChevronRight />
                        </button>
                      ))}
                    </section>
                  )
                })}
              </div>
              <div className="atlas-banner">
                Business Core · {systemFor(entity)}
                {!process.id && (
                  <>
                    <button onClick={() => drill(5)}>View core policy</button>
                    <button onClick={() => drill('group', 4)}>
                      Explore handoffs
                    </button>
                  </>
                )}
              </div>
            </>
          )}

          {kind >= 0 && !directoryItem && (
            <div className="atlas-grid" data-kind={kind}>
              {catalog.map((x) => (
                <section key={x.name}>
                  <button className="area-top" onClick={() => go(page, x.name)}>
                    <span className="atlas-area">
                      <Icon />
                      {x.name}
                    </span>
                    <ChevronRight />
                  </button>
                  <p>
                    {x.uses.length}{' '}
                    {x.uses.length === 1 ? 'process' : 'processes'} ·{' '}
                    {[...new Set(x.uses.map((p) => p.area.name))].join(' / ')}
                  </p>
                  {x.uses.map(link)}
                </section>
              ))}
              {!catalog.length && <p>No results for this search.</p>}
            </div>
          )}
          {directoryItem && (
            <div className="atlas-grid">
              {directoryItem.uses.map((p) => (
                <section key={p.id}>
                  {h(p.area)}
                  <h2>{p.name}</h2>
                  <p>
                    {kind === 0
                      ? p.steps[2]
                      : kind === 1
                        ? item === 'Inline intake agent'
                          ? 'Read the incoming invoice'
                          : p.steps[1]
                        : kind === 2
                          ? item === 'Receipt lookup'
                            ? 'Find the receipt for the matching order line'
                            : p.steps[0] + ' → ' + p.steps[3]
                          : kind === 3
                            ? 'Used by ' +
                              p.links[0][0] +
                              ' to ' +
                              p.steps[2].toLowerCase()
                            : 'Supports ' + p.links[1][0] + ' during review'}
                  </p>
                  <button onClick={() => go('Process', p.id)}>
                    View process
                    <ArrowRight />
                  </button>
                </section>
              ))}
            </div>
          )}
          {page === 'Company strategy' && (
            <div className="atlas-grid">
              {strategies.map((s, i) => (
                <section key={s}>
                  <div className="atlas-area">
                    <Flag />
                    Strategy 0{i + 1}
                  </div>
                  <h2>{s}</h2>
                  {areas
                    .filter((a) => a.strategy === s)
                    .map((a) => (
                      <div key={a.id}>
                        <p>
                          <Target /> {a.objective}
                        </p>
                        {areaLink(a)}
                      </div>
                    ))}
                </section>
              ))}
            </div>
          )}
          {[
            'Business OKRs',
            'Operational results',
            'Business outcomes',
            'Strategic objectives',
            'Business capabilities',
          ].includes(page) && (
            <div className="atlas-grid">
              {areas.map((a) => {
                const outcome = page === 'Business outcomes',
                  cap = page === 'Business capabilities',
                  objective = page === 'Strategic objectives'
                return (
                  <section key={a.id}>
                    {h(a)}
                    <h2>
                      {outcome ? a.outcome : cap ? a.capability : a.objective}
                    </h2>
                    {cap ? (
                      processes.filter((p) => p.area === a).map(link)
                    ) : (
                      <>
                        {objective ? (
                          <p>
                            {a.strategy} · {a.metric} ≤ {a.target} {a.unit}
                          </p>
                        ) : outcome ? (
                          <>
                            <p>
                              {a.result == null
                                ? 'Awaiting payment evidence'
                                : a.result + '% observed in sample'}{' '}
                              · Goal {a.desired}%
                            </p>
                            {!a.id && (
                              <button onClick={() => drill(4, null, 'outcome')}>
                                Review evidence
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            <p>
                              {a.metric} · {a.unit}
                            </p>
                            <div className="atlas-numbers">
                              {[
                                ['Baseline', a.base],
                                ['Sample', a.actual],
                                ['Target', a.target],
                              ].map(([k, v]) => (
                                <div key={k}>
                                  {k}
                                  <strong>{v}</strong>
                                </div>
                              ))}
                            </div>
                            <div className="atlas-meter">
                              <div
                                style={{
                                  width:
                                    (100 * a.actual) /
                                      Math.max(a.base, a.actual, a.target) +
                                    '%',
                                }}
                              />
                              <i
                                style={{
                                  left:
                                    (100 * a.target) /
                                      Math.max(a.base, a.actual, a.target) +
                                    '%',
                                }}
                              />
                            </div>
                            {!a.id && (
                              <button
                                onClick={() =>
                                  page === 'Business OKRs'
                                    ? drill(0, null, 'target')
                                    : drill(4)
                                }
                              >
                                {page === 'Business OKRs'
                                  ? 'Edit review target'
                                  : 'Compare review times'}
                              </button>
                            )}
                          </>
                        )}
                        {areaLink(a)}
                      </>
                    )}
                  </section>
                )
              })}
            </div>
          )}
          <footer>
            Illustrative company · {areas.length} process areas ·{' '}
            {processes.length} processes · Invoice exception review is the
            editable example.
          </footer>
        </main>
      </div>
    </div>
  )
}
