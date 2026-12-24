import React, { useState } from 'react'
import {
  Layers,
  List,
  Waypoints,
  Building2,
  Globe,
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
export function Group({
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
        <span className="org">
          <Globe />
          Company model <small>Sample</small>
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
                <div className="tabs">
                  {['Workflow-led', 'Agent-led'].map((m) => (
                    <button
                      key={m}
                      onClick={() => assign(i, m)}
                      aria-pressed={models[i] === m}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                <p>
                  {models[i] === 'Agent-led'
                    ? 'An intake agent interprets the invoice and flags missing evidence. A fixed rule still checks the amounts.'
                    : 'A workflow reads the structured invoice and routes missing information to the reviewer.'}
                </p>
                {[
                  [
                    models[i] === 'Agent-led' ? Bot : Workflow,
                    models[i] === 'Agent-led'
                      ? 'Intake agent'
                      : 'Finance workflow',
                    'Receive invoice',
                  ],
                  [Workflow, 'Matching rule', 'Check evidence'],
                  [Bot, 'Invoice agent', labels[i]],
                  [UserRound, visible.owner, 'Review exception'],
                  [Workflow, 'Finance workflow', 'Record decision'],
                ].map(([Icon, role, task], index) => (
                  <div key={index} className="workstep">
                    <Icon />
                    <b>{task}</b>
                    <span>{role}</span>
                  </div>
                ))}
                <p>
                  Five steps ·{' '}
                  {models[i] === 'Agent-led'
                    ? '2 agent tasks and 2 workflow tasks'
                    : '1 agent task and 3 workflow tasks'}{' '}
                  · 1 human decision
                </p>
                <small>
                  Design only. Task counts do not measure staffing or cost
                  savings.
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
