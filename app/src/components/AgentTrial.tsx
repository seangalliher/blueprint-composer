import { useState } from 'react'
import { replayCall, retryCases } from '../domain/agent-replay'
import type { WorkflowStart } from '../domain/workflow-start'

export function AgentTrial({ plan }: { plan: Extract<WorkflowStart, { kind: 'agent' }> }) {
  const [duration, time] = useState('45')
  const [retry, repeat] = useState('35')
  const [scenario, choose] = useState<(typeof retryCases)[number]>('Same request')
  const trial = replayCall(plan, duration, retry, scenario)
  return (
    <details className="start-advice finance-replay">
      <summary>What if the agent asks twice?</summary>
      <p>
        Try a read-only status lookup. The first request passes the access check. The workflow reserves one
        case key. A second request arrives at the time you choose.
      </p>
      <label>
        Second request
        <select value={scenario} onChange={(e) => choose(retryCases[e.target.selectedIndex])}>
          {retryCases.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      {scenario !== 'Completion unknown' && (
        <label>
          Seconds to finish
          <input inputMode="numeric" maxLength={6} value={duration} onChange={(e) => time(e.target.value)} />
        </label>
      )}
      <label>
        Seconds until the second request
        <input inputMode="numeric" maxLength={6} value={retry} onChange={(e) => repeat(e.target.value)} />
      </label>
      <div role="status">
        {trial.error ? (
          <p>{trial.error}</p>
        ) : (
          trial.original && (
            <>
              <p>
                <strong>
                  At {trial.original.at}s · {trial.original.answer}
                </strong>
              </p>
              <p>
                Second request at {trial.again}s · {trial.answer}
              </p>
              <p>
                {trial.finished === null
                  ? 'Completion unconfirmed.'
                  : trial.onTime
                    ? 'The workflow finishes within the deadline.'
                    : 'The caller stops waiting. The workflow still finishes at ' + trial.finished + 's.'}
              </p>
            </>
          )
        )}
      </div>
      <small>
        Local example only. It assumes a scoped case key, a fresh permission check on every call and a stored
        result. It cannot verify these controls, run a workflow or grant approval.
      </small>
    </details>
  )
}
