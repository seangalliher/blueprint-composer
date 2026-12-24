import { Atlas } from './Atlas'
import { Core } from './Core'
import { coreStatus } from './coreStatus'
import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Layers,
  Compass,
  PenTool,
  Play,
  Blocks,
  Activity,
  ChevronRight,
  ArrowRight,
  Target,
  Network,
  Workflow,
  UserRound,
  Bot,
  FileText,
  Check,
  RotateCcw,
  SlidersHorizontal,
  Globe,
  Plus,
  ShieldCheck,
  ChevronsUpDown,
} from 'lucide-react'

const modes = ['Explore', 'Design', 'Simulate', 'Build', 'Operate']
const icons = [Compass, PenTool, Play, Blocks, Activity]
const standardSteps = [
  [
    'Receive invoice',
    'Read invoice and order details',
    'Finance workflow',
    Workflow,
    'Use the invoice, purchase order and receipt. Keep source records unchanged.',
  ],
  [
    'Check evidence',
    'Compare price and quantity',
    'Matching rule',
    SlidersHorizontal,
    'Route differences above the price threshold or any receipt mismatch for investigation.',
  ],
  [
    'Explain variance',
    'Prepare a review brief',
    'Invoice agent',
    Bot,
    'Cite the receipt and purchase order. Escalate missing evidence. The agent cannot approve or pay.',
  ],
  [
    'Review exception',
    'Decide whether to proceed',
    'AP manager',
    UserRound,
    'Review the evidence and proposed resolution before allowing a note.',
  ],
  [
    'Record decision',
    'Keep the reviewed result',
    'Finance workflow',
    FileText,
    'Retain the decision with its source and reviewer. No automatic payment.',
  ],
]
const items = [
  'Invoice exception review',
  'Purchase order matching',
  'Receipt reconciliation',
]
const assets = [
  'Invoice review workflow',
  'Evidence review agent',
  'Reviewer checklist',
]
import { Group } from './Group'
import { entities as seed } from './entities'
import { ModelMenu, ModelButton } from './ModelMenu'
export function App() {
  const groupNav = React.useRef(null),
    processNav = React.useRef({})
  const [menu, setMenu] = useState(location.hash === '#workspace' ? null : 0)
  const generation = React.useRef(0)
  const [overview, browse] = useState(
    location.hash === '#workspace'
      ? null
      : { id: 0, start: 'Business processes', generation: 0 },
  )
  const jump = (id, mode, step, focus, keep = false) => {
    if (!keep)
      browse(
        mode === 'atlas'
          ? { id, start: step, generation: ++generation.current }
          : null,
      )
    setMenu(null)
    choose(id)
    if (mode === 'atlas') enter(-1)
    else if (mode === 'group') {
      enter(null)
      groupNav.current(step, id)
    } else {
      enter(id)
      processNav.current[id](mode, step, focus)
    }
    requestAnimationFrame(() => {
      window.scrollTo(0, 0)
      const main = document.querySelector('#root>div:not([hidden]) main')
      const destination = main.querySelector(
        focus === 'target' ? '.metric+label input' : focus ? '.info' : 'h1',
      )
      if (destination) {
        destination.tabIndex = destination.matches('input') ? 0 : -1
        destination.focus({ preventScroll: true })
        if (focus) destination.scrollIntoView({ block: 'nearest' })
      }
    })
  }
  const [models, setModels] = useState(
    seed.map(() => ({ inline: true, lookup: true })),
  )
  const [entities, companies] = useState(seed)
  const [labels, setLabels] = useState(seed.map(() => 'Explain variance'))
  const [selected, choose] = useState(0),
    [active, enter] = useState(location.hash === '#workspace' ? null : -1)
  const [goals, setGoals] = useState(entities.map((x) => x.goal)),
    [limits, setLimits] = useState(entities.map((x) => x.limit))
  const set = (update, id, value) =>
    update((old) => old.map((x, i) => (i === id ? value : x)))
  return (
    <>
      <div hidden={active !== null}>
        <Group
          navRef={groupNav}
          menu={setMenu}
          entities={entities}
          labels={labels}
          models={models}
          assign={(id, value) => set(setModels, id, value)}
          copy={(id, name, region) => {
            const base = entities[id]
            const next = entities.length
            setModels([...models, models[id]])
            companies([
              ...entities,
              {
                ...base,
                id: next,
                name,
                region,
                type: 'Copy',
                share: 'TBD',
                source: id,
                origin: base.origin ?? id,
                note: 'Copied design. Confirm the reviewer, local controls and supplier data before use.',
              },
            ])
            setGoals([...goals, goals[id]])
            setLimits([...limits, limits[id]])
            setLabels([...labels, labels[id]])
            choose(next)
          }}
          selected={selected}
          choose={choose}
          goals={goals}
          limits={limits}
          open={(id) => {
            choose(id)
            enter(id)
            window.scrollTo(0, 0)
          }}
        />
      </div>
      {overview && (
        <div hidden={active !== -1}>
          <Atlas
            key={overview.generation}
            label={labels[overview.id]}
            limit={limits[overview.id]}
            entity={entities[overview.id]}
            model={models[overview.id]}
            goal={goals[overview.id]}
            start={overview.start}
            menu={() => setMenu(overview.id)}
            drill={(m, s, f) => jump(overview.id, m, s, f, m !== 'group')}
          />
        </div>
      )}
      {menu !== null && (
        <ModelMenu
          models={models}
          companies={entities}
          id={menu}
          goals={goals}
          jump={jump}
          close={() => setMenu(null)}
        />
      )}
      {entities.map((x) => (
        <div key={x.id} hidden={active !== x.id}>
          <Process
            returnToModel={
              overview && overview.id === x.id
                ? () => {
                    enter(-1)
                    window.scrollTo(0, 0)
                  }
                : null
            }
            navRef={(fn) => {
              processNav.current[x.id] = fn
            }}
            openMenu={() => setMenu(x.id)}
            strategy={() => jump(x.id, 'group', 1)}
            model={models[x.id]}
            entity={x}
            label={labels[x.id]}
            rename={(v) => set(setLabels, x.id, v)}
            goal={goals[x.id]}
            target={(v) => set(setGoals, x.id, v)}
            limit={limits[x.id]}
            policy={(v) => set(setLimits, x.id, v)}
            back={() => {
              enter(null)
              window.scrollTo(0, 0)
            }}
          />
        </div>
      ))}
    </>
  )
}
function Process({
  returnToModel,
  navRef,
  openMenu,
  strategy,
  model,
  label,
  rename,
  entity,
  goal,
  target,
  limit,
  policy,
  back,
}) {
  const [mode, go] = useState(0),
    [step, pick] = useState(2),
    [snapshot, setSnapshot] = useState(false),
    [env, select] = useState(''),
    [order, cart] = useState([true, true, false]),
    [reviewed, plan] = useState(false),
    [detail, show] = useState(0),
    [menu, toggle] = useState(false),
    [request, create] = useState('')
  const revision = JSON.stringify([model, limit, env, snapshot, order, label])
  const review = reviewed === revision
  const steps = [...standardSteps]
  if (model.inline)
    steps[0] = [
      'Receive invoice',
      'Interpret the submitted invoice',
      'Inline agent',
      Bot,
      'Extract the order reference. Flag missing evidence for human review. No write access.',
    ]
  steps[2] = [...steps[2]]
  steps[2][2] = 'Reusable review agent'
  steps[2][4] =
    (model.lookup
      ? 'Call the receipt lookup workflow and use the returned evidence. '
      : 'Use the evidence supplied by the invoice workflow. ') + steps[2][4]
  const [title, action, who, Icon, description] = steps[step]
  const investigate = limit === 1
  const [context, inspect] = useState(null)
  const next = (i) => {
    inspect(null)
    go(i)
    toggle(false)
    show(0)
  }
  React.useImperativeHandle(navRef, () => (m, s, f) => {
    next(m)
    if (s != null) pick(s)
    inspect(f)
  })
  const actionButton = (i, name) => (
    <button className="primary" onClick={() => next(i)}>
      {name}
      <ArrowRight />
    </button>
  )
  return (
    <>
      <header>
        <div className="logo">
          <Layers />
          Blueprint Composer
        </div>
        <ModelButton open={openMenu} />
        <span className="org">
          {' '}
          {entity.name} <small>Sample</small>
        </span>
        <div className="target">
          <button onClick={() => toggle(!menu)} aria-expanded={menu}>
            <Globe />
            {env || 'Choose environment'}
            <ChevronsUpDown />
          </button>
          {menu && (
            <aside className="pop">
              <b>Where will you build?</b>
              <p>Explore locally or select a sample sandbox.</p>
              {['Northwind · Test', 'Northwind · Training', ''].map((x) => (
                <button
                  key={x}
                  onClick={() => {
                    setSnapshot(x === 'Northwind · Test')
                    select(x)
                    create('')
                    plan(false)
                    toggle(false)
                  }}
                >
                  {x || 'Work offline'}
                  {env === x && <Check />}
                </button>
              ))}
              <button
                onClick={() => {
                  next(3)
                  create('New sandbox')
                  plan(false)
                }}
              >
                <Plus />
                Create environment
              </button>
            </aside>
          )}
        </div>
      </header>
      <div className="shell">
        <nav>
          {modes.map((x, i) => {
            const I = icons[i]
            return (
              <button
                key={x}
                aria-current={i === mode ? 'page' : undefined}
                onClick={() => next(i)}
              >
                <I />
                {x}
              </button>
            )
          })}
          <button onClick={() => location.reload()}>
            <RotateCcw />
            Reset demo
          </button>
        </nav>
        <main>
          <div className="crumb">
            {returnToModel && (
              <button onClick={returnToModel}>← Back to overview</button>
            )}
            <button
              onClick={() => {
                next(0)
                back()
              }}
            >
              Northwind Group
            </button>
            <ChevronRight />
            <button onClick={() => next(0)}>{entity.name}</button>
            <ChevronRight />
            Source to pay
            {mode !== 0 && (
              <>
                <ChevronRight />
                Invoice exception review
              </>
            )}
          </div>
          <div className="heading">
            <h1>
              {
                [
                  entity.name + ' · Supplier payments',
                  'Invoice exception review',
                  'Test a policy change',
                  'Prepare a deployment',
                  'Are we paying faster?',
                  'Business Core',
                ][mode]
              }
            </h1>
            {mode === 5 ? (
              actionButton(2, 'Test this policy')
            ) : mode === 0 ? (
              detail === 0 ? (
                actionButton(1, 'Open blueprint')
              ) : (
                <button onClick={() => show(0)}>
                  Return to invoice example
                  <ArrowRight />
                </button>
              )
            ) : mode === 1 ? (
              actionButton(2, 'Try a scenario')
            ) : mode === 2 ? (
              actionButton(3, 'Prepare to build')
            ) : mode === 3 ? (
              actionButton(4, 'See sample results')
            ) : (
              actionButton(0, 'Review strategy')
            )}
          </div>
          <div className="goal">
            <Target />
            <b>Pay suppliers on time</b>
            <span />
            Review exceptions in {goal} minutes or less <small>Q1 target</small>
          </div>
          {mode === 0 && (
            <div className="split">
              <section className="paper">
                <div className="bar">
                  <b>Business information model</b>
                  <small>Company design</small>
                </div>
                <div className="tree">
                  <div className="root">
                    <div className="symbol">
                      <Target />
                    </div>
                    <div>
                      <em>Company strategy</em>
                      <h2>{entity.strategy}</h2>
                    </div>
                  </div>
                  <div className="stem" />
                  <div className="root cap">
                    <div className="symbol">
                      <Network />
                    </div>
                    <div>
                      <em>Business capability</em>
                      <h2>Invoice verification</h2>
                    </div>
                  </div>
                  <div className="fork" />
                  <div className="choices">
                    {items.map((x, i) => (
                      <button
                        key={x}
                        onClick={() => show(i)}
                        aria-pressed={detail === i}
                      >
                        <Workflow />
                        {x}
                        <small>
                          {['5 steps', 'Related process', 'Related process'][i]}
                        </small>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="foot">
                  <span>
                    <UserRound />
                    People
                  </span>
                  <span>
                    <Bot />
                    Agents
                  </span>
                  <span>
                    <Blocks />
                    Workflows, apps & skills
                  </span>
                </div>
              </section>
              <section className="info">
                {context === 'objective' && (
                  <>
                    <em>Strategic objective</em>
                    <h2>Pay suppliers on time</h2>
                    <p>
                      Clear exceptions before the payment due date. Track
                      on-time payments separately from review speed.
                    </p>
                    {actionButton(4, 'See results')}
                    <hr />
                  </>
                )}
                <em>Process overview</em>
                <h2>{items[detail]}</h2>
                <p>
                  {
                    [
                      'Resolve differences between the invoice, purchase order and goods received.',
                      'Check that orders and receipts agree before reviewing the invoice.',
                      'Compare goods received with invoiced quantities and flag missing receipts.',
                    ][detail]
                  }
                </p>
                {detail === 0 ? (
                  <>
                    <h3>Who does the work?</h3>
                    <p>
                      <Bot /> Review agent ·{' '}
                      {model.lookup
                        ? 'calls the receipt lookup workflow'
                        : 'uses supplied evidence'}
                    </p>
                    <p>
                      <UserRound /> {entity.owner} · decides
                    </p>
                    <hr />
                    <em>Key result · minutes per review</em>
                    <div className="metric">
                      14 <ArrowRight /> {goal}
                    </div>
                    <label>
                      Target minutes
                      <input
                        type="number"
                        min="1"
                        max="60"
                        value={goal}
                        onChange={(e) =>
                          target(
                            Math.max(1, Math.min(60, Number(e.target.value))),
                          )
                        }
                      />
                    </label>
                  </>
                ) : (
                  <p>
                    The interactive walkthrough follows invoice exception
                    review.
                  </p>
                )}
              </section>
            </div>
          )}
          {mode === 1 && (
            <div className="split">
              <section className="paper">
                <div className="bar">
                  <b>Invoice review workflow</b>
                  <small>Select any step to edit</small>
                </div>
                <div className="lanes">
                  {steps.map(([name, , role, I], i) => (
                    <div className="lane" key={name}>
                      <span>{i === 3 ? entity.owner : role}</span>
                      <div>
                        <button
                          onClick={() => {
                            inspect(null)
                            pick(i)
                          }}
                          aria-pressed={step === i}
                        >
                          <I />
                          {i === 2 ? label : name}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="foot">
                  Sample draft · Changes last until reset
                </div>
              </section>
              <section className="info">
                {context === 'app' && (
                  <>
                    <em>App concept</em>
                    <h2>Invoice review desk</h2>
                    <p>
                      Show the order, receipt and variance together so the
                      reviewer can check each source before recording a
                      decision.
                    </p>
                    <hr />
                  </>
                )}
                {context === 'skill' && (
                  <>
                    <em>Business skill concept</em>
                    <h2>Match invoice lines</h2>
                    <p>
                      Compare each billed line with the order and receipt.
                      Return evidence and flag missing quantities for review.
                    </p>
                    <hr />
                  </>
                )}
                <em>Step {step + 1} of 5</em>
                <h2>
                  <Icon /> {step === 3 ? entity.owner : who}
                </h2>
                {step === 2 ? (
                  <label>
                    Step name
                    <input
                      maxLength={36}
                      value={label}
                      onChange={(e) => rename(e.target.value)}
                      onBlur={() => {
                        if (!label.trim()) rename(title)
                      }}
                    />
                  </label>
                ) : (
                  <h3>{title}</h3>
                )}
                <p>{action}</p>
                <hr />
                <h3>Responsibility</h3>
                <p>{step === 3 ? entity.note : description}</p>
                {(step === 1 || context === 'app') && (
                  <button onClick={() => next(5)}>
                    View Business Core
                    <ChevronRight />
                  </button>
                )}
                {step === 1 && (
                  <label>
                    Price tolerance
                    <select
                      value={limit}
                      onChange={(e) => policy(+e.target.value)}
                    >
                      <option value="1">1%</option>
                      <option value="2">2%</option>
                    </select>
                  </label>
                )}
                <button
                  onClick={() => {
                    inspect(null)
                    pick((step + 1) % 5)
                  }}
                >
                  Next step
                  <ChevronRight />
                </button>
              </section>
            </div>
          )}

          {mode === 5 && (
            <Core
              snapshot={snapshot}
              entity={entity}
              env={env}
              limit={limit}
              policy={policy}
              model={model}
              chooseEnvironment={() => {
                toggle(true)
                window.scrollTo(0, 0)
              }}
              openStep={(i) => {
                pick(i)
                next(1)
              }}
            />
          )}
          {mode === 2 && (
            <div className="split">
              <section className="paper">
                <div className="bar">
                  <b>One invoice · two policies</b>
                  <small>Synthetic data</small>
                </div>
                <div className="pad">
                  <p>Ordered for $100.00 · Billed at $101.50</p>
                  <div className="metric">
                    +1.5% <small>price variance</small>
                  </div>
                  <h3>Choose a price tolerance</h3>
                  {[2, 1].map((x) => (
                    <button
                      key={x}
                      className="row"
                      aria-pressed={limit === x}
                      onClick={() => policy(x)}
                    >
                      {x}%<ArrowRight />
                      {x === 2 ? 'Routine AP review' : 'Buyer investigation'}
                      {x === limit && <Check />}
                    </button>
                  ))}
                </div>
              </section>
              <section className="info">
                <em>Predicted path</em>
                <h2>{investigate ? 'Ask the buyer' : 'Continue AP review'}</h2>
                <p>
                  The difference is {investigate ? 'above' : 'within'} your{' '}
                  {limit}% tolerance. A person still makes the final decision.
                </p>
                <button
                  onClick={() => {
                    pick(1)
                    next(1)
                  }}
                >
                  Edit rule
                  <ArrowRight />
                </button>
              </section>
            </div>
          )}
          {mode === 3 && (
            <div className="split">
              <section className="paper">
                <div className="bar">
                  <b>Shared blueprint library</b>
                  <small>Sample only</small>
                </div>
                <div className="pad">
                  {request && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (request.trim()) {
                          setSnapshot(false)
                          select(request.trim())
                          create('')
                          plan(false)
                        }
                      }}
                    >
                      <label>
                        Sandbox name
                        <input
                          maxLength={34}
                          value={request}
                          onChange={(e) => create(e.target.value)}
                        />
                      </label>
                      <button className="primary">Create sample sandbox</button>
                      <button type="button" onClick={() => create('')}>
                        Cancel
                      </button>
                    </form>
                  )}
                  <h2>Invoice exception collection</h2>
                  <p>
                    Choose what to bring into {env || 'your environment'}. The
                    workflow calls the reusable review agent.
                    {model.inline
                      ? ' The inline intake agent travels with the workflow.'
                      : ''}
                  </p>
                  {model.lookup && (
                    <p>
                      The review agent requires the read-only receipt lookup
                      workflow. Selecting the agent includes this dependency.
                    </p>
                  )}
                  {assets.map((a, i) => (
                    <label className="row" key={a}>
                      <input
                        type="checkbox"
                        checked={order[i]}
                        onChange={() => {
                          cart(order.map((v, j) => (i === j ? !v : v)))
                          plan(false)
                        }}
                      />
                      {a}
                      <small>
                        {
                          [
                            'Rule · ' + limit + '%',
                            model.lookup
                              ? 'Receipt lookup'
                              : 'Supplied evidence',
                            'Manual',
                          ][i]
                        }
                      </small>
                    </label>
                  ))}
                </div>
              </section>
              <section className="info">
                <em>Deployment review</em>
                <h2>{env || 'Choose a destination'}</h2>
                {!env && (
                  <button onClick={() => toggle(true)}>
                    Select environment
                    <ChevronRight />
                  </button>
                )}
                <p>
                  {order.filter(Boolean).length} selected
                  {order[1] && model.lookup
                    ? ' + 1 required workflow'
                    : ''} ·{' '}
                  {order[0] && !order[1]
                    ? 'Missing review agent'
                    : order.some(Boolean)
                      ? 'Blueprint dependencies included'
                      : 'Choose a blueprint'}
                </p>
                {(order[0] || order[1]) && (
                  <button className="core-link" onClick={() => next(5)}>
                    <span>
                      Business Core
                      <small>{coreStatus(entity, snapshot, limit)}</small>
                    </span>
                    <ChevronRight />
                  </button>
                )}
                {order[2] && (
                  <p>Share the checklist manually with your reviewer.</p>
                )}
                <button
                  className="primary"
                  disabled={
                    !env ||
                    !!request ||
                    !order.some(Boolean) ||
                    (order[0] && !order[1])
                  }
                  onClick={() => plan(revision)}
                >
                  Review plan
                </button>
                {review && (
                  <>
                    <h3>Sample plan ready</h3>
                    {(order[0] || order[1]) && (
                      <p>Confirm the core configuration before deployment.</p>
                    )}
                    {assets.map(
                      (a, i) =>
                        order[i] && (
                          <p key={a}>
                            {a} · {i === 2 ? 'Manual' : 'Draft'}
                          </p>
                        ),
                    )}
                    {order[1] && model.lookup && (
                      <p>Receipt lookup workflow · Draft</p>
                    )}
                    {order[0] && model.inline && (
                      <p>Inline intake agent · Included in invoice workflow</p>
                    )}
                    <p>No environment or workflow was changed.</p>
                  </>
                )}
              </section>
            </div>
          )}
          {mode === 4 && (
            <div className="split">
              <section className="paper">
                <div className="bar">
                  <b>Minutes per review</b>
                  <small>Illustrative outcomes</small>
                </div>
                <div className="pad">
                  {[
                    ['Baseline', 14],
                    ['Assisted', 10],
                    ['Target', goal],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <h3>
                        {k} · {v} min
                      </h3>
                      <div
                        className="progress"
                        style={{ width: (v / Math.max(goal, 14)) * 100 + '%' }}
                      />
                    </div>
                  ))}
                  <p>
                    Review time alone does not establish whether suppliers were
                    paid on time. Connect payment dates to verify that outcome.
                  </p>
                </div>
              </section>
              <section className="info">
                {context === 'outcome' && (
                  <>
                    <em>Business outcome</em>
                    <h2>Were suppliers paid on time?</h2>
                    <p>
                      Unknown. Compare payment dates with due dates for the same
                      invoices to measure the share paid on time.
                    </p>
                    <button onClick={strategy}>Back to company strategy</button>
                    <hr />
                  </>
                )}
                <em>Feedback to strategy</em>
                <h2>
                  {goal < 10
                    ? 10 - goal + ' min over target'
                    : 'Review target met'}
                </h2>
                <p>
                  Inspect the cases that went to the buyer. Would a different
                  tolerance reduce delays without weakening controls?
                </p>
                {actionButton(2, 'Compare policies')}
              </section>
            </div>
          )}
          <footer>
            <ShieldCheck /> Interactive concept · Sample data · No live
            connections or deployments
          </footer>
        </main>
      </div>
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
