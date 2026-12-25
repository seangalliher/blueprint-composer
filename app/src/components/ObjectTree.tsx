import {
  type ReactNode,
  useState,
  useRef,
  useLayoutEffect,
  useMemo,
} from 'react'
import {
  Bot,
  Blocks,
  Workflow,
  UserRound,
  GraduationCap,
  ArrowLeft,
  ChevronRight,
} from 'lucide-react'
import { indexObjects, type TreeEntry } from '../domain/object-tree'
import type { ManagedProcess } from '../domain/process-catalog'
import type { GoalTrace as Trace } from '../domain/goal-trace'
import { ProcessPurpose } from './ProcessPurpose'
import { GoalTrace } from './GoalTrace'
import './ObjectTree.css'

function symbol(kind: string) {
  if (kind === 'Agent' || kind === 'Agent step') return Bot
  if (kind === 'Workflow' || kind === 'Linked workflow') return Workflow
  if (kind === 'App') return Blocks
  if (kind === 'Skill' || kind === 'Business skill') return GraduationCap
  return UserRound
}
type Props = {
  traces: Map<string, Trace>
  entries: TreeEntry[]
  company: string
  matches: TreeEntry[]
  term: string
  select: (p: ManagedProcess) => void
  inspect: (p: ManagedProcess, step?: string) => void
  workflows: (p: ManagedProcess) => void
}
// Keep the native disclosure keyboard behavior without mounting hidden branches.
function Branch({
  initial,
  title,
  children,
}: {
  initial: boolean
  title: ReactNode
  children: () => ReactNode
}) {
  const [expanded, setExpanded] = useState(initial)
  return (
    <details
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>{title}</summary>
      {expanded && children()}
    </details>
  )
}

export function ObjectTree({
  traces,
  entries,
  company,
  matches,
  term,
  select,
  inspect,
  workflows,
}: Props) {
  const { objects, processes } = useMemo(
    () => indexObjects(entries, company),
    [entries, company],
  )
  const [selected, pick] = useState('')
  const active = objects.get(selected)
  const previous = useRef<HTMLButtonElement | null>(null)
  const back = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    if (selected) back.current?.focus()
    else previous.current?.focus()
  }, [selected])
  const areas = new Map<string, TreeEntry[]>()
  for (const e of matches) {
    if (!processes.has(e.p.id)) continue
    if (!areas.has(e.p.businessArea)) areas.set(e.p.businessArea, [])
    areas.get(e.p.businessArea)!.push(e)
  }
  return (
    <div
      className="company-objects"
      role="region"
      aria-label="Company Model"
    >
      <div hidden={!!active}>
        <small>
          Expand a process to see its roles and dependencies. Counts show linked
          processes in this scope.
        </small>
        {!areas.size && <p>No matching processes.</p>}
        {[...areas].map(([area, rows]) => (
          <Branch
            key={area}
            initial={areas.size === 1 || (!!term && areas.size <= 10)}
            title={
              <>
                {area} · {rows.length}
              </>
            }
          >
            {() =>
              rows.map(({ p, name }) => (
                <Branch
                  key={p.id}
                  initial={
                    rows.length === 1 || (!!term && matches.length <= 10)
                  }
                  title={
                    <>
                      {p.name}
                      <small>{name}</small>
                    </>
                  }
                >
                  {() => (
                    <>
                      <button onClick={() => select(p)}>
                        Show process details
                        <ChevronRight />
                      </button>
                      {processes.get(p.id)?.map((o) => {
                        const Icon = symbol(o.kind)
                        return (
                          <button
                            key={o.id}
                            onClick={(event) => {
                              previous.current = event.currentTarget
                              pick(o.id)
                            }}
                          >
                            <Icon />
                            <span>
                              <small>{o.kind}</small>
                              {o.title}
                            </span>
                            <b aria-label={'Used by ' + o.uses.length}>
                              {o.uses.length}
                            </b>
                          </button>
                        )
                      })}
                    </>
                  )}
                </Branch>
              ))
            }
          </Branch>
        ))}
      </div>
      {active && (
        <div>
          <button ref={back} onClick={() => pick('')}>
            <ArrowLeft />
            Back to model
          </button>
          <h2 className="object-title">{active.title}</h2>
          <small>
            {active.kind} · Used by {active.uses.length}{' '}
            {active.uses.length === 1 ? 'process' : 'processes'}
          </small>
          {active.uses.map(({ entry, detail, workflow, step, missing, priorRevision }) => (
            <div className="object-use" key={entry.p.id}>
              <small>
                {entry.name} · {entry.p.businessArea}
              </small>
              <strong>{entry.p.name}</strong>
              <p>{detail}</p>
              {priorRevision || missing ? (
                <small>Current goals are unconfirmed for this {priorRevision ? 'workflow revision' : 'missing step'}.</small>
              ) : (
                <>
                  <GoalTrace trace={traces.get(entry.p.id)} />
                  <ProcessPurpose p={entry.p} b={entry.b} plan={entry.s} />
                </>
              )}
              <button onClick={() => select(entry.p)}>
                Show process details
              </button>
              {missing ? (
                <p>Referenced step unavailable</p>
              ) : (
                <button
                  onClick={() =>
                    workflow ? workflows(entry.p) : inspect(entry.p, step)
                  }
                >
                  {workflow
                    ? 'Review linked workflows'
                    : step
                      ? 'Show on process map'
                      : 'Open process map'}
                  <ChevronRight />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
