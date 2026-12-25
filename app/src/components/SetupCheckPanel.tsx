import { useEffect, useState } from 'react'
import { CheckCircle2, CircleAlert, Info, RefreshCw, TriangleAlert } from 'lucide-react'
import { Badge } from '../ui/Controls'

export interface SetupCheckItem {
  id: 'node' | 'env' | 'port' | 'browser' | 'studio-bridge' | 'copilot-host'
  label: string
  required: boolean
  status: 'ok' | 'warn' | 'fail' | 'skipped'
  summary: string
  fix?: string
}

export interface SetupCheckReport {
  desktopBuild?: string | null
  checkedAt: string
  ok: boolean
  checks: SetupCheckItem[]
}

const statusTone: Record<SetupCheckItem['status'], 'success' | 'warning' | 'danger' | 'neutral'> = {
  ok: 'success',
  warn: 'warning',
  fail: 'danger',
  skipped: 'neutral',
}

const statusLabel: Record<SetupCheckItem['status'], string> = {
  ok: 'Passed',
  warn: 'Action optional',
  fail: 'Needs fix',
  skipped: 'Not configured',
}

function StatusIcon({ status }: { status: SetupCheckItem['status'] }) {
  if (status === 'ok') return <CheckCircle2 size={16} aria-hidden="true" />
  if (status === 'fail') return <CircleAlert size={16} aria-hidden="true" />
  if (status === 'warn') return <TriangleAlert size={16} aria-hidden="true" />
  return <Info size={16} aria-hidden="true" />
}

function BuildReference({label}:{label:string}) {
  const [status,say] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(label)
      say('Build details copied. No workspace or account information included.')
    } catch { say('Select the build details above and copy them manually.') }
  }
  return <div className="boundary-note">
    <p style={{overflowWrap:'anywhere'}}>{label}</p>
    <button type="button" className="button button-secondary" onClick={copy}>Copy build details</button>
    <span role="status">{status}</span>
  </div>
}

export function SetupCheckPanel({ refreshToken = 0 }: { refreshToken?: number }) {
  const [state, setState] = useState<{
    report: SetupCheckReport | null
    error: string | null
    loadedRequest: string | null
  }>({ report: null, error: null, loadedRequest: null })
  const [manualRefresh, setManualRefresh] = useState(0)
  const requestKey = `${refreshToken}:${manualRefresh}`
  const loading = state.loadedRequest !== requestKey

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/setup-check', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Setup check could not be loaded from the local API.')
        const data = await response.json() as SetupCheckReport
        if (!data || !Array.isArray(data.checks)) throw new Error('The API returned an incomplete setup check.')
        setState({ report: data, error: null, loadedRequest: requestKey })
      })
      .catch(failure => {
        if (controller.signal.aborted) return
        setState(current => ({
          report: current.report,
          error: failure instanceof Error ? failure.message : 'Setup check failed.',
          loadedRequest: requestKey,
        }))
      })
    return () => controller.abort()
  }, [requestKey])

  const { report, error } = state

  return (
    <section className="setup-check-panel" aria-labelledby="setup-check-title">
      <header className="setup-check-heading">
        <div>
          <h3 id="setup-check-title">First-run setup check</h3>
          <p>Read-only prerequisite check for this machine. Never modifies files or prints secrets.</p>
        </div>
        <div className="tool-group">
          {report && <Badge tone={report.ok ? 'success' : 'danger'}>{report.ok ? 'Prerequisites met' : 'Action required'}</Badge>}
          <button type="button" className="button button-secondary" disabled={loading} onClick={() => setManualRefresh(count => count + 1)}>
            <RefreshCw size={15} className={loading ? 'spin' : ''} />
            {loading ? 'Checking' : 'Re-run check'}
          </button>
        </div>
      </header>
      {report?.desktopBuild && <BuildReference key={report.desktopBuild} label={report.desktopBuild}/>}
      {report?.desktopBuild===null && <p>Build details unavailable. Check the installer and checksum supplied with your download.</p>}
      {error && <div className="inline-alert" role="alert">{error}</div>}
      {report && (
        <ul className="setup-check-list">
          {report.checks.map(check => (
            <li key={check.id} className={`setup-check-item status-${check.status}`}>
              <div className="setup-check-row">
                <span className="setup-check-label"><StatusIcon status={check.status} /><strong>{check.label}</strong></span>
                <Badge tone={statusTone[check.status]}>{statusLabel[check.status]}</Badge>
              </div>
              <p className="setup-check-summary">{check.summary}</p>
              {check.fix && <p className="setup-check-fix"><span>Fix:</span> <code className="mono">{check.fix}</code></p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
