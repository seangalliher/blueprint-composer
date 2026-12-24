import { useEffect, useState, type ReactNode } from 'react'
import {
  parseResponse,
  type publishStudioMcpWorkflow,
} from '../ui/studio-mcp-client'
import { coverageSchema } from '../domain/studio-coverage'
import type { Blueprint } from '../domain/contracts'
import type { StudioMcpValidation } from '../ui/studio-mcp-client'

export function WorkflowCoverage({
  blueprint,
  plan,
}: {
  blueprint: Blueprint
  plan: Pick<
    StudioMcpValidation['plan'],
    'coverage' | 'omittedControls' | 'unconfiguredNodeCount' | 'handoffs'
  >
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
      {plan.handoffs && plan.handoffs.length > 1 && (
        <details>
          <summary>Review handoffs between {plan.handoffs.length} agents</summary>
          <p>Each agent receives the case details. The next agent also receives the preceding review as one structured record.</p>
          <ol>
            {plan.handoffs.map((role) => (
              <li key={role.step}>
                <strong>{nodes.get(role.step)?.label ?? role.step}</strong>
                <div>{role.label} · <code>{role.model}</code></div>
                <div>
                  {role.previous
                    ? 'Receives the review from ' + (nodes.get(role.previous)?.label ?? role.previous)
                    : 'Starts with the supplied case'}
                </div>
                <div>Returns {role.fields.join(', ')}</div>
              </li>
            ))}
          </ol>
          <p>These are the bindings in the submitted definition. Verify the saved draft separately before running it.</p>
        </details>
      )}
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

type DraftScope = Omit<
  Parameters<typeof publishStudioMcpWorkflow>[0],
  'confirmScope'
>

export function RetainedReview({
  blueprint,
  scope,
  children,
}: {
  blueprint: Blueprint
  scope: DraftScope
  children: ReactNode
}) {
  const body = JSON.stringify(scope)
  const [retry, refresh] = useState(0)
  const [load, set] = useState<{
    body: string
    rows?: ReturnType<typeof coverageSchema.parse>
  }>()
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    void fetch('/api/studio/mcp/draft-coverage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal,
    })
      .then((response) => parseResponse(response, coverageSchema))
      .then((rows) => {
        if (!signal.aborted) set({ body, rows })
      })
      .catch(() => {
        if (!signal.aborted) set({ body })
      })
    return () => controller.abort()
  }, [body, retry])
  if (!load || load.body !== body)
    return <p role="status">Checking the saved workflow…</p>
  const coverage = load.rows
  if (
    !coverage ||
    coverage.length !== blueprint.nodes.length ||
    coverage.some((s, i) => s.id !== blueprint.nodes[i].id)
  )
    return (
      <p role="alert">
        The saved steps could not be verified. Reload the process before
        publishing.{' '}
        <button
          type="button"
          onClick={() => {
            set(undefined)
            refresh((n) => n + 1)
          }}
        >
          Check saved steps again
        </button>
      </p>
    )
  return (
    <>
      <WorkflowCoverage
        blueprint={blueprint}
        plan={{
          coverage,
          unconfiguredNodeCount: coverage.filter((s) => s.status === 'Missing')
            .length,
        }}
      />
      {children}
    </>
  )
}
