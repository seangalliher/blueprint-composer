import { useEffect, useRef, useState } from 'react'

export type PerformanceSnapshot = {
  checkedAt: string
  complete: boolean
  coverage: number | null
  withinTarget: number | null
}

function percent(value: number | null) {
  return value === null ? 'Unavailable' : value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + '%'
}

type Report = PerformanceSnapshot & { agentId: string; environmentId: string }

export function PerformanceSummary({ report }: { report: PerformanceSnapshot }) {
  return (
    <>
      <p>
        Evidence coverage · {percent(report.coverage)}
        <br />
        Within the time target · {percent(report.withinTarget)}
      </p>
      <small>
        Checked {new Date(report.checkedAt).toLocaleString()}. These measures describe execution. Verify
        the business outcome separately.
      </small>
    </>
  )
}

export function ProcessInspection({
  environment,
  disabled,
  signInKey,
}: {
  environment: string
  disabled: boolean
  signInKey: string
}) {
  const [id, setId] = useState('')
  const [report, setReport] = useState<Report>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      pending.current?.abort()
    },
    [],
  )
  const agentId = id.trim().toLowerCase()
  const valid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(agentId)
  async function inspect() {
    if (!valid || pending.current || disabled) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setReport(undefined)
    setMessage('Reading the last seven days…')
    try {
      const result = await fetch('/api/studio/mcp/process-inspection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ environment, agentId, signInKey }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(105000)]),
      })
      if (!result.ok) throw Error()
      const data: Report = await result.json()
      if (data.agentId !== agentId || data.environmentId !== environment.toLowerCase()) throw Error()
      setReport(data)
      setMessage(data.complete ? '' : 'Partial or unconfirmed coverage. Some linked assets may be missing.')
    } catch {
      setMessage(
        'Unable to verify this process. Check the saved process agent ID, sandbox and Studio connection.',
      )
    } finally {
      pending.current = null
      setBusy(false)
    }
  }
  return (
    <details>
      <summary>Inspect an existing Studio process</summary>
      <p className="studio-mcp-meta">
        Read the last seven days in this sandbox, up to 20 runs per workflow and the first eight linked
        assets. This leaves your local blueprint unchanged.
      </p>
      <div className="tool-group">
        <label>
          Process agent ID{' '}
          <input
            placeholder="Saved Studio process UUID"
            autoComplete="off"
            spellCheck={false}
            disabled={busy || disabled}
            value={id}
            onChange={(event) => {
              setId(event.target.value)
              setReport(undefined)
              setMessage('')
            }}
          />
        </label>
        <button
          type="button"
          className="text-button"
          disabled={!valid || busy || disabled}
          onClick={() => void inspect()}
        >
          Check performance
        </button>
      </div>
      <div role="status">
        {id.trim() && !valid ? 'Enter a complete process agent UUID.' : message}
        {report && <PerformanceSummary report={report} />}
      </div>
    </details>
  )
}
