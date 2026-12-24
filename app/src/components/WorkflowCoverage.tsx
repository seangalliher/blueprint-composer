import type { Blueprint } from '../domain/contracts'
import type { StudioMcpValidation } from '../ui/studio-mcp-client'

export function WorkflowCoverage({
  blueprint,
  plan,
}: {
  blueprint: Blueprint
  plan: StudioMcpValidation['plan']
}) {
  const steps = plan.coverage
  if (!steps)
    return (
      <p>
        Step coverage unavailable. Review {plan.unconfiguredNodeCount}{' '}
        unconfigured controls in Studio.{' '}
        {plan.omittedControls?.map((c) => c.label).join(', ')}
      </p>
    )
  const nodes = new Map(blueprint.nodes.map((n) => [n.id, n]))
  const gaps = steps.filter(
    (s) => s.status === 'Missing' || s.status === 'Review check',
  )
  return (
    <section className="studio-coverage" aria-label="Workflow coverage">
      <strong>What will run in Studio</strong>
      <p>
        Agents run in sequence. A branch note does not control which agent runs
        next.
      </p>
      {gaps.length > 0 && (
        <p>
          <strong>
            {gaps.length} {gaps.length === 1 ? 'step needs' : 'steps need'}{' '}
            configuration.
          </strong>{' '}
          Treat this as a review draft only.
        </p>
      )}
      <details open={gaps.length > 0}>
        <summary>Review all {steps.length} steps</summary>
        <ol>
          {steps.map((s) => (
            <li key={s.id}>
              <strong>{nodes.get(s.id)?.label ?? s.id}</strong>
              <div>
                <b>{s.status}</b> · {s.behavior}
              </div>
            </li>
          ))}
        </ol>
      </details>
    </section>
  )
}
