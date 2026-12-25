import type { ManagedProcess } from '../domain/process-catalog'
import type { Strategy } from '../domain/strategy'
import { current } from '../domain/strategy'
import type { Blueprint } from '../domain/contracts'

export function ProcessPurpose({ p, b, plan }: {
  p: ManagedProcess
  b?: Blueprint
  plan?: Strategy
}) {
  const goal = plan && b && current(plan, p, b) ? plan : undefined
  const verb = { reduce: 'Reduce', maintain: 'Maintain', increase: 'Increase' }[p.outcome.direction]
  return (
    <div className="process-purpose">
      <div>{goal?.objective ?? p.outcome.description}</div>
      <small>
        {verb} · {p.outcome.metric}
        {goal ? <> · Target {goal.target} · {goal.period}</> :
          plan ? ' · Review the goal for this revision' : ' · No target set'}
      </small>
    </div>
  )
}
