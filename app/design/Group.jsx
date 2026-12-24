import React, { useState } from 'react'
import {
  Layers,
  List,
  Waypoints,
  Building2,
  Target,
  ArrowRight,
  Network,
  GitMerge,
  ChevronRight,
  Search,
  Handshake,
  ShieldCheck,
  Factory,
} from 'lucide-react'

import { CompanyTools, Ownership } from './Structure'
import { useStructure } from './ownershipState'
import { Bot, UserRound, Workflow } from 'lucide-react'
const areas = ['Supplier payments', 'Financial close', 'Inventory planning']
const coverage = [
  ['Shared', 'Shared', 'Local'],
  ['Local', 'Shared', 'Local'],
  ['Shared', 'Local', 'Shared'],
  ['Local', 'Separate', 'Separate'],
  ['Local', 'Separate', 'Partner'],
  ['Local', 'Shared', 'Shared'],
]
const tabs = [
  'Organization',
  'Strategy',
  'Capabilities',
  'Change plans',
  'Operating model',
]
const icons = [Building2, Target, Network, GitMerge, Bot]
const plans = [
  [
    'Acquire Alpine Works',
    'Alpine Works',
    'Validate open supplier balances',
    'Reconcile legacy references before adopting the group process.',
    'The transition lead reviews invoices above 1% variance.',
  ],
  [
    'Form Harbor Partners',
    'Harbor Partners',
    'Agree decision rights',
    'Agree who can approve an exception and what information can cross the company boundary.',
    'The JV controller works under a partner-approved policy.',
  ],
]
import { ModelButton } from './ModelMenu'
export function Group({
  navRef,
  menu,
  models,
  assign,
  entities,
  copy,
  labels,
  open,
  selected,
  choose,
  goals,
  limits,
}) {
  const [view, set] = useState(0),
    [hierarchy, layout] = useState(true),
    [term, search] = useState(''),
    [filter, scope] = useState('All'),
    [future, compare] = useState(false),
    [topic, focus] = useState(0)
  const structure = useStructure(entities, choose, () => {
    search('')
    scope('All')
  })
  const shown =
    view === 0 && structure.today
      ? entities.filter((x) => x.type === 'Subsidiary')
      : entities
  const options = shown.filter(
    (x) =>
      [x.name, x.region, x.owner, x.strategy, x.variant]
        .join(' ')
        .toLowerCase()
        .includes(term.toLowerCase().trim()) &&
      (filter === 'All' || filter === x.type),
  )
  const visible = options.find((x) => x.id === selected) || options[0]
  const i = visible?.id
  const title = [
    'Northwind Group',
    'Company strategies',
    'Capability coverage',
    'Acquisitions & joint ventures',
    'Who does the work?',
  ][view]
  const selectedPlan = i === 4 ? 1 : 0
  const change = (n) => {
    set(n)
    search('')
    scope('All')
    focus(0)
    if (n === 3 && selected !== 4) choose(3)
  }
  React.useImperativeHandle(navRef, () => (n, id) => {
    change(n)
    if (n === 0 && entities[id].type !== 'Subsidiary') structure.time(false)
    if (n === 3 && id === 4) choose(4)
  })
  const card = (x, draggable = false) => (
    <button
      className="entity"
      key={x.name}
      {...(draggable ? structure.drop(x.id) : {})}
      onClick={() => {
        choose(x.id)
        if (innerWidth <= 800)
          requestAnimationFrame(() =>
            document
              .querySelector('.group .info')
              ?.scrollIntoView({ block: 'start' }),
          )
      }}
      aria-pressed={x.id === i}
    >
      <span className="badge">
        {x.id === 4 ? <Handshake /> : x.id === 3 ? <Factory /> : <Building2 />}
      </span>
      <span>
        <b>{x.name}</b>
        <small>
          {x.region} · {x.share}
          {x.type !== 'Subsidiary' && (
            <span className="proposal">Proposed {x.type.toLowerCase()}</span>
          )}
        </small>
      </span>
      <ChevronRight />
    </button>
  )
  return (
    <div className="group">
      <header>
        <div className="logo">
          <Layers />
          Blueprint Composer
        </div>
        <ModelButton open={() => menu(i ?? selected)} />
        <span className="org">
          {visible?.name} <small>Sample</small>
        </span>
        <button className="switch" onClick={() => change(3)}>
          <GitMerge />
          Plan a change
        </button>
      </header>
      <main>
        <div className="heading">
          <h1>{title}</h1>
          <div className="stats">
            4 subsidiaries · {entities.length - 4} proposed entities
          </div>
        </div>
        <div className="tabs">
          {[0, 1, 2, 4, 3].map((n) => {
            const t = tabs[n]
            const I = icons[n]
            return (
              <button
                key={t}
                aria-pressed={n === view}
                onClick={() => change(n)}
              >
                <I />
                {t}
              </button>
            )
          })}
        </div>
        <div className="groupgrid">
          <section className="paper">
            {view === 0 && (
              <>
                <button className="groupAmbition" onClick={() => change(1)}>
                  <Target />
                  <span>
                    <em>Group strategy</em>
                    <strong>Grow without disrupting suppliers</strong>
                  </span>
                  <span className="explore">Explore objectives</span>
                  <ArrowRight />
                </button>
                <div className="tools">
                  <div
                    className="arrange"
                    role="group"
                    aria-label="Company view"
                  >
                    <button
                      aria-pressed={hierarchy}
                      onClick={() => layout(true)}
                    >
                      <Waypoints />
                      Hierarchy
                    </button>
                    <button
                      aria-pressed={!hierarchy}
                      onClick={() => layout(false)}
                    >
                      <List />
                      List
                    </button>
                  </div>
                  <label>
                    <Search />
                    <input
                      type="search"
                      aria-label="Search companies"
                      placeholder="Search companies or regions"
                      value={term}
                      onChange={(e) => search(e.target.value)}
                    />
                  </label>
                  <select
                    aria-label="Entity type"
                    value={filter}
                    onChange={(e) => scope(e.target.value)}
                  >
                    {[
                      'All',
                      'Subsidiary',
                      'Acquisition',
                      'Joint venture',
                      'Copy',
                    ].map((x) => (
                      <option key={x} value={x}>
                        {x === 'All' ? 'All entity types' : x}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="structure-switch">
                  <div className="arrange">
                    {['Today', 'Proposed'].map((t, n) => (
                      <button
                        key={t}
                        aria-pressed={structure.today === !n}
                        onClick={() => {
                          structure.time(!n)
                          search('')
                          scope('All')
                        }}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <span role="status">
                    {structure.message ||
                      (structure.today
                        ? 'Current subsidiaries only'
                        : 'Drag a company onto its proposed parent.')}
                  </span>
                  <button
                    disabled={!structure.canUndo}
                    onClick={structure.undo}
                  >
                    Undo move
                  </button>
                </div>
                {hierarchy && visible ? (
                  <Ownership
                    {...{ structure, options, entities, card }}
                    onRoot={() => change(1)}
                  />
                ) : (
                  <div className="entities">
                    {['Current structure', 'Proposed changes'].map((t, n) => {
                      const rows = options.filter(
                        (x) => (x.type !== 'Subsidiary') === Boolean(n),
                      )
                      return rows.length ? (
                        <div key={t}>
                          <em>
                            {t} · {rows.length}
                          </em>
                          <div className="directory">
                            {rows.map((x) => card(x))}
                          </div>
                        </div>
                      ) : null
                    })}
                    {!visible && (
                      <button
                        onClick={() => {
                          search('')
                          scope('All')
                        }}
                      >
                        No matches · Clear filters
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
            {view === 1 && (
              <div className="entities">
                <em>Group ambition</em>
                <h2>Grow without disrupting suppliers</h2>
                <p>
                  Choose an objective to see who contributes and how each
                  company measures it.
                </p>
                {[...new Set(entities.map((x) => x.strategy))].map((t) => {
                  const units = entities.filter((x) => x.strategy === t)
                  return (
                    <div key={t}>
                      <button
                        className="row"
                        aria-pressed={visible.strategy === t}
                        onClick={() => choose(units[0].id)}
                      >
                        <Target />
                        {t}
                        <small>{units.length}</small>
                      </button>
                      {visible.strategy === t &&
                        units.map((x) => (
                          <button
                            key={x.id}
                            className="linkrow"
                            aria-pressed={x.id === i}
                            onClick={() => choose(x.id)}
                          >
                            {x.name}
                            <b>{goals[x.id]} min</b>
                          </button>
                        ))}
                    </div>
                  )
                })}
              </div>
            )}
            {view === 2 && (
              <div className="entities">
                <em>Shared and local designs</em>
                <h2>Who uses each capability?</h2>
                <div className="tabs">
                  {areas.map((t, n) => (
                    <button
                      key={t}
                      onClick={() => focus(n)}
                      aria-pressed={topic === n}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                {entities.map((x) => (
                  <button
                    key={x.id}
                    className="linkrow"
                    onClick={() => choose(x.id)}
                    aria-pressed={i === x.id}
                  >
                    {x.name}
                    <b>{coverage[x.origin ?? x.id][topic]}</b>
                  </button>
                ))}
              </div>
            )}
            {view === 4 && (
              <div className="entities">
                <em>Invoice exception review</em>
                <label className="unitPicker">
                  Company
                  <select
                    aria-label="Company"
                    value={i}
                    onChange={(e) => choose(+e.target.value)}
                  >
                    {entities.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
                <h3>How the work fits together</h3>
                <p>
                  The invoice workflow coordinates the review. Choose what it
                  delegates and follow the handoffs below.
                </p>
                <div className="handoff-options">
                  {[
                    [
                      'inline',
                      'Read unstructured invoices with an inline agent',
                    ],
                    [
                      'lookup',
                      'Let the review agent call a receipt lookup workflow',
                    ],
                  ].map(([key, title]) => (
                    <label key={key}>
                      <input
                        type="checkbox"
                        checked={models[i][key]}
                        onChange={(e) =>
                          assign(i, { ...models[i], [key]: e.target.checked })
                        }
                      />
                      {title}
                    </label>
                  ))}
                </div>
                <ol className="handoffs">
                  {[
                    [
                      Workflow,
                      'Invoice workflow',
                      models[i].inline
                        ? 'Receive the invoice'
                        : 'Read the structured invoice',
                      0,
                    ],
                    ...(models[i].inline
                      ? [
                          [
                            Bot,
                            'Inline agent',
                            'Extract the order reference for this workflow',
                            1,
                          ],
                        ]
                      : []),
                    [
                      ShieldCheck,
                      'Matching rule',
                      'Check quantities and price tolerance',
                      0,
                    ],
                    [Bot, 'Reusable review agent', labels[i], 1],
                    ...(models[i].lookup
                      ? [
                          [
                            Workflow,
                            'Receipt lookup workflow',
                            'Return receipt details to the agent · Read only',
                            2,
                          ],
                        ]
                      : []),
                    [
                      UserRound,
                      visible.owner,
                      'Decide how to handle the exception',
                      0,
                    ],
                    [Workflow, 'Invoice workflow', 'Record the decision', 0],
                  ].map(([Icon, role, task, depth], index) => (
                    <li key={index} style={{ '--depth': depth }}>
                      <Icon />
                      <div>
                        <b>{role}</b>
                        <span>{task}</span>
                      </div>
                    </li>
                  ))}
                </ol>
                <small>
                  Only the reviewer can approve the proposed resolution. This
                  design never posts or pays an invoice.
                </small>
              </div>
            )}
            {view === 3 && (
              <div className="entities">
                <em>Planning sandbox · no ownership changes</em>
                {plans.map(([t], n) => (
                  <button
                    className="row"
                    key={t}
                    aria-pressed={selectedPlan === n}
                    onClick={() => choose(n + 3)}
                  >
                    <GitMerge />
                    {t}
                    <ChevronRight />
                  </button>
                ))}
                <div className="tabs">
                  {['Today', 'Proposed'].map((t, n) => (
                    <button
                      key={t}
                      aria-pressed={future === Boolean(n)}
                      onClick={() => compare(!!n)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <div className="scenario">
                  <em>
                    {future ? 'Proposed relationship' : 'Current relationship'}
                  </em>
                  <h2>
                    {future
                      ? visible.share + ' ownership · ' + visible.type
                      : 'Independent organizations'}
                  </h2>
                  <p>
                    {future
                      ? plans[selectedPlan][4]
                      : 'No group ownership or shared operating policy in this scenario.'}
                  </p>
                  <div className="impact">
                    <div>
                      <em>Company design</em>
                      <b>
                        {future
                          ? i === 4
                            ? 'Joint governance'
                            : 'Parent oversight'
                          : 'Separate control'}
                      </b>
                    </div>
                    <div>
                      <em>Process design</em>
                      <b>{future ? visible.variant : 'No shared process'}</b>
                    </div>
                  </div>
                  <h3>{plans[selectedPlan][2]}</h3>
                  <p>{plans[selectedPlan][3]}</p>
                </div>
              </div>
            )}
          </section>
          {visible && (
            <section className="info">
              <em>
                {visible.type !== 'Subsidiary' ? 'Proposed · ' : ''}
                {visible.type} · {visible.share}
              </em>
              <h2>{visible.name}</h2>
              <p>{visible.region}</p>
              {view === 0 && (
                <CompanyTools
                  key={i}
                  {...{
                    visible,
                    structure,
                    entities,
                    copy: (...args) => {
                      search('')
                      scope('All')
                      copy(...args)
                    },
                    goals,
                    limits,
                    labels,
                    coverage,
                    hierarchy,
                    models,
                  }}
                />
              )}
              {view === 2 && topic !== 0 ? (
                <>
                  <h3>{areas[topic]}</h3>
                  <p>
                    {coverage[visible.origin ?? i][topic]} process · Overview
                    only
                  </p>
                  <button onClick={() => focus(0)}>
                    View supplier payments
                  </button>
                </>
              ) : (
                <>
                  <button
                    className="strategyJump"
                    onClick={() => {
                      choose(i)
                      change(view === 1 ? 2 : 1)
                    }}
                  >
                    <Target />
                    {view === 1 ? 'View capabilities' : visible.strategy}
                    <ChevronRight />
                  </button>
                  <h3>Supplier payments</h3>
                  <p>{visible.note}</p>
                  <div className="numbers">
                    <div>
                      <em>Review target</em>
                      <h2>{goals[i]} min</h2>
                    </div>
                    <div>
                      <em>Tolerance</em>
                      <h2>{limits[i]}%</h2>
                    </div>
                  </div>
                  <p>
                    {visible.owner} · {visible.variant}
                  </p>
                  <button className="primary" onClick={() => open(i)}>
                    Explore process
                    <ArrowRight />
                  </button>
                </>
              )}
            </section>
          )}
        </div>
        <footer>
          <ShieldCheck />
          Sample organization · All proposed changes stay in this preview
        </footer>
      </main>
    </div>
  )
}
