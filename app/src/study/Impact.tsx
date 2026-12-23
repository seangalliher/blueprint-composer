import { useRef, useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { invoiceCollection } from '../domain/collections'
import '../index.css'
import './impact.css'

const collection = invoiceCollection()
const tracks = [
  {
    asset: 'Matching agent',
    step: 'Explain price and quantity differences',
    goal: 'Shorter reviews',
    control: 'AP owner signs off',
    uses: [0, 1],
  },
  {
    asset: collection.assets.app.name,
    step: 'Review the proposed note',
    goal: 'Fewer reopened cases',
    control: 'Hold incomplete cases',
    uses: [0, 2],
  },
]
const units = [
  { name: 'Northwind', volume: 80 },
  { name: 'Lakeside', volume: 120 },
  { name: 'Summit', volume: 160 },
]
const spatial = 'Layered'
const flat = 'Flat'
const headings = ['Companies', 'Goal', 'Control', 'Monthly increase']
const questions = [
  'Which companies use this version?',
  'Which goal does it support?',
  'Which control must stay?',
  'What is the combined monthly increase?',
]
type Result = {
  asset: string
  view: string
  seconds: number
  task: 'Agent' | 'App'
  correct: boolean[]
  changedView: boolean
}
function resultsCsv(sequence: string, results: Result[]) {
  const rows = results.map((r, i) => [
    sequence,
    i + 1,
    r.task,
    r.changedView ? spatial : r.view,
    r.view,
    r.changedView,
    r.seconds,
    ...r.correct.map(Number),
  ])
  return [['Sequence', 'Round', 'Task', 'Assigned', 'Finished', 'Fallback', 'Seconds', ...headings], ...rows]
    .map((row) => row.join(','))
    .join('\r\n')
}

export function Study() {
  const [order, choose] = useState(-1)
  const [results, record] = useState<Result[]>([])
  const [active, focus] = useState(-1)
  const [fallback, flatten] = useState(false)
  const round = results.length
  const sequence = 'ABCD'[order]
  useEffect(() => {
    const narrow = window.matchMedia('(max-width:959px)')
    const check = () => {
      if (narrow.matches) flatten(true)
    }
    check()
    narrow.addEventListener('change', check)
    return () => narrow.removeEventListener('change', check)
  }, [round, order])
  const start = useRef(0)
  const title = useRef<HTMLHeadingElement>(null)
  const index = ((order >> 1) + round) % 2
  const deep = (order + round) % 2 === 1 && !fallback
  function move() {
    focus(-1)
    flatten(false)
    requestAnimationFrame(() => {
      title.current?.focus()
      start.current = performance.now()
    })
  }
  const task = tracks[index]
  const pairs = tracks.map((t) => t.uses.map((i) => units[i].name).join(' + '))
  const charges = tracks.map((t) => '$' + t.uses.reduce((total, i) => total + units[i].volume, 0) / 2)
  const options = [pairs, tracks.map((t) => t.goal), tracks.map((t) => t.control), charges]
  return (
    <main className="impact">
      <header>
        <span>BLUEPRINT COMPOSER / DESIGN STUDY 25</span>
        <small>Synthetic data · Local only</small>
      </header>
      <h1 tabIndex={-1} ref={title}>
        {order < 0
          ? 'What changes downstream?'
          : round === 2
            ? 'Your study results'
            : task.asset + ' is changing'}
      </h1>
      {order < 0 ? (
        <>
          <p>
            Trace two changes through an invoice process. Select an asset to highlight the affected companies.
            Each round has four questions. Timing begins when you start. Results stay in this tab unless you
            download them.
          </p>
          <p>Choose the start assigned by your facilitator. You can switch to flat view at any time.</p>
          <div className="start-grid">
            {['A', 'B', 'C', 'D'].map((letter, i) => (
              <button
                key={letter}
                onClick={() => {
                  choose(i)
                  move()
                }}
              >
                Start {letter}
              </button>
            ))}
          </div>
        </>
      ) : round === 2 ? (
        <section>
          <p>Sequence {sequence} · Download before clearing to keep a copy.</p>
          {results.map((r) => (
            <article key={r.asset}>
              <h2>
                {r.asset} · {r.view}
              </h2>
              <p>
                {r.correct.filter(Boolean).length}/4 correct · {r.seconds} seconds{' '}
                {r.changedView ? '· Switched to flat view' : ''}
              </p>
              {r.correct.includes(false) && (
                <p>Missed · {headings.filter((_, i) => !r.correct[i]).join(', ')}</p>
              )}
            </article>
          ))}
          <p>
            <a
              download={'impact-' + sequence + '.csv'}
              href={'data:text/csv;charset=utf-8,' + encodeURIComponent(resultsCsv(sequence, results))}
            >
              Download anonymous results (CSV)
            </a>
          </p>
          <button
            onClick={() => {
              choose(-1)
              record([])
              move()
            }}
          >
            Clear results and restart
          </button>
        </section>
      ) : (
        <>
          <p>
            Round {round + 1} of 2 · {deep ? spatial : flat} view. Each affected case will cost $0.50 more.
            Select a design to trace its dependencies.
          </p>
          {deep && <button onClick={() => flatten(true)}>Switch to flat view</button>}
          <div className="study-grid">
            <section className="draft" data-depth={deep} aria-label="Invoice exception process">
              <h2>{collection.assets.process.name}</h2>
              <div className="planes">
                {tracks.map((t, i) => (
                  <button
                    key={t.asset}
                    onClick={() => focus(active === i ? -1 : i)}
                    aria-pressed={active === i}
                  >
                    <small>
                      {i ? 'APP' : 'AGENT'}　 /　 0{i + 1}
                    </small>
                    <strong>{t.asset}</strong>
                    <span>{t.step}</span>
                    <span>Goal · {t.goal}</span>
                    <span>Control · {t.control}</span>
                    <span>{pairs[i]}</span>
                  </button>
                ))}
              </div>
              <h3>Monthly cases</h3>
              <div className="volumes">
                {units.map((u, i) => (
                  <div key={u.name} data-hit={active >= 0 && tracks[active].uses.includes(i)}>
                    {u.name}
                    <strong>{u.volume}</strong>
                  </div>
                ))}
              </div>
              <p role="status">
                {active >= 0
                  ? 'Affected companies · ' + pairs[active]
                  : 'Select either asset to highlight its companies.'}
              </p>
            </section>
            <form
              key={round}
              onSubmit={(event) => {
                event.preventDefault()
                const answers = new FormData(event.currentTarget)
                record([
                  ...results,
                  {
                    asset: task.asset,
                    view: deep ? spatial : flat,
                    changedView: fallback && (order + round) % 2 === 1,
                    seconds: Math.round((event.timeStamp - start.current) / 100) / 10,
                    task: index === 0 ? 'Agent' : 'App',
                    correct: options.map((o, i) => answers.get(headings[i]) === o[index]),
                  },
                ])
                move()
              }}
            >
              <h2>Trace the impact</h2>
              {options.map((opts, i) => (
                <label key={headings[i]}>
                  {questions[i]}
                  <select name={headings[i]} defaultValue="" required>
                    <option value="" disabled>
                      Choose an answer
                    </option>
                    {[...opts].sort().map((opt) => (
                      <option key={opt}>{opt}</option>
                    ))}
                  </select>
                </label>
              ))}
              <button>{round ? 'Finish study' : 'Next change'}</button>
            </form>
          </div>
        </>
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<Study />)
