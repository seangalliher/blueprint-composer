import { useState } from 'react'
import { Target, ArrowRight, UserRound, Bot } from 'lucide-react'
import { Modal } from '../ui/Controls'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Directory } from '../domain/companies'
import { binding, current, conflicts, gaps, strategy, type Strategy, type Mandate } from '../domain/strategy'
import './Strategy.css'

type Props = {
  p: ManagedProcess
  b: Blueprint
  company: string
  plans: Strategy[]
  directory: Directory
  records: ManagedProcess[]
  label: (p: ManagedProcess) => string
  step?: string
  save: (plan: Strategy) => Promise<void>
  jump: (id: string) => void
  sample: boolean
}
const empty = (stepId: string): Mandate => ({
  stepId,
  owner: '',
  contribution: '',
  quality: '',
  authority: '',
  budget: null,
  escalation: '',
})
export function StrategyLink(props: Props) {
  const [visible, show] = useState(false)
  const { p, b, plans, directory } = props
  const plan = plans.find((x) => x.processId === p.id)
  const warnings = plan ? conflicts(plan, plans, directory) : []
  const unassigned = b.nodes.filter(
    (n) => n.kind === 'agent' && !plan?.assignments.find((a) => a.stepId === n.id)?.owner,
  )
  return (
    <>
      <button
        className="strategy-link"
        aria-label="Strategy"
        onClick={() => show(true)}
        title={plan?.objective ?? 'Set a company objective'}
      >
        <Target />
        Strategy
        {warnings.length
          ? ' · Compare targets'
          : plan && !current(plan, p, b)
            ? ' · Review'
            : unassigned.length
              ? ' · ' + unassigned.length + ' unassigned'
              : plan
                ? ' · ' + plan.target
                : ''}
      </button>
      {visible && <StrategyPanel {...props} close={() => show(false)} plan={plan} />}
    </>
  )
}

function StrategyPanel({
  p,
  b,
  company,
  plans,
  directory,
  records,
  label,
  step,
  save,
  jump,
  sample,
  plan,
  close,
}: Props & { plan?: Strategy; close: () => void }) {
  const [objective, setObjective] = useState(plan?.objective ?? '')
  const [capability, setCapability] = useState(plan?.capability ?? p.businessArea)
  const [period, setPeriod] = useState(plan?.period ?? '')
  const [target, setTarget] = useState(plan ? String(plan.target) : '')
  const [assignments, assign] = useState(
    plan?.blueprintId === b.id ? plan.assignments.filter((a) => b.nodes.some((n) => n.id === a.stepId)) : [],
  )
  const [chosen, select] = useState(step ?? b.nodes.find((n) => n.kind === 'agent')?.id)
  const [dirty, mark] = useState(false)
  const [busy, lock] = useState(false)
  const [error, warn] = useState('')
  const node = b.nodes.find((n) => n.id === chosen) ?? b.nodes[0]
  const agent = node.kind === 'agent'
  const participant = assignments.find((a) => a.stepId === node.id) ?? empty(node.id)
  const missing = b.nodes.filter((n) => !assignments.find((a) => a.stepId === n.id)?.owner.trim())
  const incomplete = b.nodes.filter(
    (n) =>
      n.kind === 'agent' &&
      gaps(
        assignments.find((a) => a.stepId === n.id),
        true,
      ),
  )
  const patch = (value: Partial<Mandate>) =>
    assign((old) => [...old.filter((a) => a.stepId !== node.id), { ...participant, ...value }])
  const draft = {
    ...binding(p, b),
    objective,
    capability,
    period,
    target: Number(target),
    assignments,
    version: plan?.version ?? 0,
  }
  const variants = target.trim() ? conflicts(draft, plans, directory) : []
  const leave = () => !busy && (!dirty || confirm('Discard unsaved strategy changes?'))
  const stale = plan && !current(plan, p, b)
  return (
    <Modal
      className="strategy"
      onKeyDown={(event) => event.stopPropagation()}
      title="Strategy & accountability"
      titleId="strategy-title"
      onClose={() => {
        if (leave()) close()
      }}
    >
      <form
        onChange={() => mark(true)}
        onSubmit={async (e) => {
          e.preventDefault()
          const parsed = strategy.safeParse(draft)
          if (!target.trim() || !parsed.success) {
            warn('Enter a capability, objective, numeric target and review period.')
            return
          }
          lock(true)
          try {
            await save(parsed.data)
            close()
          } catch {
            warn('Could not save. Check for a newer process or strategy revision and refresh.')
          } finally {
            lock(false)
          }
        }}
      >
        <div className="strategy-path">
          <strong>{company}</strong>
          <ArrowRight />
          {p.businessArea}
          <ArrowRight />
          {p.name}
        </div>
        <fieldset disabled={busy}>
          <div className="strategy-goal">
            <label>
              Business capability
              <input
                required
                maxLength={500}
                value={capability}
                onChange={(e) => setCapability(e.target.value)}
              />
            </label>
            <label>
              Company objective
              <input
                required
                maxLength={500}
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                placeholder="Pay suppliers on time"
              />
            </label>
          </div>
          <div className="strategy-result">
            <div>
              <small>Process outcome · {p.ownerRole}</small>
              <strong>{p.outcome.description}</strong>
              <span>
                {p.outcome.direction} · {p.outcome.metric}
              </span>
            </div>
            <label>
              KPI target
              <input
                required
                type="number"
                step="any"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </label>
            <label>
              Review period
              <input
                required
                maxLength={500}
                placeholder="Q1 2027"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
              />
            </label>
          </div>
          {stale && (
            <p role="alert">
              Process or blueprint changed. Review all assignments before saving against v{b.version}. Removed
              steps will lose their assignments.
            </p>
          )}
          {variants.map(({ other, differences }) => {
            const peer = records.find((r) => r.id === other.processId)
            return (
              <details key={other.processId}>
                <summary>
                  {peer ? label(peer) : 'Related design'} · {differences.join(' · ')}
                </summary>
                <p>
                  {other.objective} · {other.direction} {other.metric} to {other.target} · {other.period}
                </p>
                {other.assignments
                  .filter((a) => a.quality || a.budget !== null)
                  .map((a) => (
                    <p key={a.stepId}>
                      {b.nodes.find((n) => n.id === a.stepId)?.label ?? a.stepId} ·{' '}
                      {a.quality || 'No quality target'} · {a.budget ?? 'Unknown'} credits per case
                    </p>
                  ))}
              </details>
            )
          })}
          <div className="strategy-work">
            <div>
              <h3>Process steps</h3>
              <small>
                {missing.length} unassigned · {incomplete.length} incomplete agent plans
              </small>
              <div className="strategy-list">
                {b.nodes.map((n) => {
                  const role = assignments.find((a) => a.stepId === n.id)
                  return (
                    <button
                      type="button"
                      key={n.id}
                      aria-pressed={node.id === n.id}
                      onClick={() => select(n.id)}
                    >
                      {n.kind === 'agent' ? <Bot /> : <UserRound />}
                      <span>
                        {n.label}
                        <small>{role?.owner.trim() || 'Unassigned'}</small>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
            <div>
              <small>
                {agent ? 'Agent' : node.kind} · {node.lane}
              </small>
              <h3>{node.label}</h3>
              <label>
                Accountable person or role
                <input
                  maxLength={500}
                  value={participant.owner}
                  onChange={(e) => patch({ owner: e.target.value })}
                  placeholder="AP manager"
                />
              </label>
              <label>
                {agent ? 'Agent objective' : 'Contribution to the goal'}
                <textarea
                  maxLength={500}
                  value={participant.contribution}
                  onChange={(e) => patch({ contribution: e.target.value })}
                />
              </label>
              {agent && (
                <>
                  <label>
                    Authority limits
                    <input
                      maxLength={500}
                      value={participant.authority}
                      onChange={(e) => patch({ authority: e.target.value })}
                      placeholder="Read and recommend only"
                    />
                  </label>
                  <div className="strategy-goal">
                    <label>
                      Credits per case
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="Unknown"
                        value={participant.budget ?? ''}
                        onChange={(e) =>
                          patch({ budget: e.target.value === '' ? null : e.target.valueAsNumber })
                        }
                      />
                    </label>
                    <label>
                      Quality target
                      <input
                        maxLength={500}
                        value={participant.quality}
                        onChange={(e) => patch({ quality: e.target.value })}
                        placeholder="98% evidence accuracy"
                      />
                    </label>
                  </div>
                  <label>
                    Escalation to a human
                    <input
                      maxLength={500}
                      value={participant.escalation}
                      onChange={(e) => patch({ escalation: e.target.value })}
                      placeholder="Missing receipt → AP manager"
                    />
                  </label>
                </>
              )}
            </div>
          </div>
        </fieldset>
        <footer>
          {error && <span role="alert">{error}</span>}
          <small>
            {sample ? 'Northwind sample · This visit only' : 'Local plan · No permissions granted'}
          </small>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (leave()) {
                close()
                jump(node.id)
              }
            }}
          >
            Show on map
          </button>
          <button type="submit" disabled={busy}>
            {sample ? 'Save sample plan' : 'Save strategy'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
