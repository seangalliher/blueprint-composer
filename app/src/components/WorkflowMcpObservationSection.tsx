import { useMemo, useRef, useState } from 'react'
import { CircleAlert, Coins, LoaderCircle, RefreshCw, ShieldCheck } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import { DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS, formatMoneyUsd, projectBlueprintCreditOutcomes } from '../domain/credit-simulation'
import { studioWorkflowIdentity, type WorkflowLink } from '../domain/process-catalog'
import { Badge } from '../ui/Controls'
import {
  checkStudioMcpWorkflowDrift,
  fetchStudioMcpRunDiagnostics,
  fetchStudioMcpWorkflowConsumption,
  fetchStudioMcpWorkflowRuns,
  type StudioRunDiagnosticsResult,
  type StudioWorkflowConsumption,
  type StudioWorkflowDrift,
  type StudioWorkflowRunsReport,
} from '../ui/studio-mcp-client'

export interface WorkflowMcpObservationSectionProps {
  processId: string
  workflow: WorkflowLink
  blueprint: Blueprint | undefined
}

function defaultDateRange(): { startDate: string; endDate: string } {
  const end = new Date()
  const start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000)
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  }
}

export function WorkflowMcpObservationSection({ processId, workflow, blueprint }: WorkflowMcpObservationSectionProps) {
  const identity = studioWorkflowIdentity(workflow.url)
  const [consumption, setConsumption] = useState<StudioWorkflowConsumption | null>(null)
  const [consumptionBusy, setConsumptionBusy] = useState(false)
  const [consumptionError, setConsumptionError] = useState<string | null>(null)
  const [drift, setDrift] = useState<StudioWorkflowDrift | null>(null)
  const [driftBusy, setDriftBusy] = useState(false)
  const [driftError, setDriftError] = useState<string | null>(null)
  const [runsReport, setRunsReport] = useState<StudioWorkflowRunsReport | null>(null)
  const [runsBusy, setRunsBusy] = useState(false)
  const [runsError, setRunsError] = useState<string | null>(null)
  const [diagnostics, setDiagnostics] = useState<StudioRunDiagnosticsResult | null>(null)
  const [diagBusyRunId, setDiagBusyRunId] = useState<string | null>(null)
  const [diagError, setDiagError] = useState<string | null>(null)
  const consumptionSeqRef = useRef(0)
  const driftSeqRef = useRef(0)
  const runsSeqRef = useRef(0)
  const diagSeqRef = useRef(0)

  const modeled = useMemo(
    () => (blueprint ? projectBlueprintCreditOutcomes(blueprint, DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS) : null),
    [blueprint],
  )

  if (!identity) return null

  async function loadConsumption() {
    if (!identity) return
    const seq = ++consumptionSeqRef.current
    const { startDate, endDate } = defaultDateRange()
    setConsumptionBusy(true)
    setConsumptionError(null)
    try {
      const report = await fetchStudioMcpWorkflowConsumption(identity.workflowId, startDate, endDate, identity.environmentId)
      if (consumptionSeqRef.current !== seq) return
      if (
        report.environmentId.toLowerCase() !== identity.environmentId.toLowerCase()
        || report.workflowId.toLowerCase() !== identity.workflowId.toLowerCase()
      ) {
        setConsumption(null)
        setConsumptionError('Measured usage response did not match this workflow and environment; it was discarded.')
        return
      }
      setConsumption(report)
    } catch (failure) {
      if (consumptionSeqRef.current !== seq) return
      setConsumption(null)
      setConsumptionError(failure instanceof Error ? failure.message : 'Could not read measured Copilot Credit usage.')
    } finally {
      if (consumptionSeqRef.current === seq) setConsumptionBusy(false)
    }
  }

  async function runDriftCheck() {
    if (!identity) return
    const seq = ++driftSeqRef.current
    setDriftBusy(true)
    setDriftError(null)
    try {
      const report = await checkStudioMcpWorkflowDrift({
        processId,
        environmentId: identity.environmentId,
        workflowId: identity.workflowId,
      })
      if (driftSeqRef.current !== seq) return
      if (
        report.environmentId.toLowerCase() !== identity.environmentId.toLowerCase()
        || report.workflowId.toLowerCase() !== identity.workflowId.toLowerCase()
      ) {
        setDrift(null)
        setDriftError('Service drift response did not match this workflow and environment; it was discarded.')
        return
      }
      setDrift(report)
    } catch (failure) {
      if (driftSeqRef.current !== seq) return
      setDrift(null)
      setDriftError(failure instanceof Error ? failure.message : 'Could not check service drift.')
    } finally {
      if (driftSeqRef.current === seq) setDriftBusy(false)
    }
  }

  async function loadRuns() {
    if (!identity) return
    const seq = ++runsSeqRef.current
    setRunsBusy(true)
    setRunsError(null)
    try {
      const report = await fetchStudioMcpWorkflowRuns(identity.workflowId, 10)
      if (runsSeqRef.current !== seq) return
      if (
        report.environmentId.toLowerCase() !== identity.environmentId.toLowerCase()
        || report.workflowId.toLowerCase() !== identity.workflowId.toLowerCase()
      ) {
        setRunsReport(null)
        setRunsError('Run list response did not match this workflow and environment; it was discarded.')
        return
      }
      setRunsReport(report)
    } catch (failure) {
      if (runsSeqRef.current !== seq) return
      setRunsReport(null)
      setRunsError(failure instanceof Error ? failure.message : 'Could not load recent workflow runs.')
    } finally {
      if (runsSeqRef.current === seq) setRunsBusy(false)
    }
  }

  async function importRunDiagnostics(runId: string) {
    if (!identity) return
    const seq = ++diagSeqRef.current
    setDiagBusyRunId(runId)
    setDiagError(null)
    try {
      const result = await fetchStudioMcpRunDiagnostics(identity.workflowId, runId, identity.environmentId)
      if (diagSeqRef.current !== seq) return
      if (
        result.diagnostics.environmentId.toLowerCase() !== identity.environmentId.toLowerCase()
        || result.diagnostics.workflowId.toLowerCase() !== identity.workflowId.toLowerCase()
      ) {
        setDiagnostics(null)
        setDiagError('Run diagnostics response did not match this workflow and environment; it was discarded.')
        return
      }
      setDiagnostics(result)
    } catch (failure) {
      if (diagSeqRef.current !== seq) return
      setDiagnostics(null)
      setDiagError(failure instanceof Error ? failure.message : 'Could not import run diagnostics.')
    } finally {
      if (diagSeqRef.current === seq) setDiagBusyRunId(null)
    }
  }

  return (
    <section className="pc-section" aria-label="Copilot Studio MCP usage and drift">
      <h3><Coins size={15} />Modeled vs. measured Copilot Credits &amp; service drift</h3>
      <p className="pc-source-note">
        Modeled projections and measured Copilot Studio usage are kept separate. Service usage reports are delayed aggregate estimates; a missing figure is never zero.
      </p>

      <dl className="pc-summary-facts">
        <div>
          <dt>Modeled monthly projection (stated assumptions)</dt>
          <dd>
            {modeled
              ? `${modeled.monthlyCredits.toLocaleString('en-US')} credits / ${modeled.monthlyCreditCost.state === 'known' ? formatMoneyUsd(modeled.monthlyCreditCost) : modeled.monthlyCreditCost.reason} (${modeled.assumptions.monthlyCases.toLocaleString('en-US')} cases/mo)`
              : 'Blueprint revision not loaded'}
          </dd>
        </div>
        <div>
          <dt>Measured Copilot Studio usage (delayed estimate)</dt>
          <dd>
            {consumption
              ? consumption.status === 'known' && consumption.creditsUsed !== null
                ? `${consumption.creditsUsed.toLocaleString('en-US')} ${consumption.unit ?? 'Copilot Credits'} (requested ${consumption.startDate} to ${consumption.endDate})`
                : `Unavailable (missing is not zero; requested ${consumption.startDate} to ${consumption.endDate})`
              : 'Not queried yet'}
          </dd>
        </div>
        {consumption && (
          <div>
            <dt>Reporting cutoff</dt>
            <dd className="mono">{consumption.reportingCutoff ?? 'Unavailable (not reported by service)'}</dd>
          </div>
        )}
      </dl>

      {consumption && <p className="pc-source-note">{consumption.note}</p>}
      {consumptionError && <div className="inline-alert" role="alert"><CircleAlert size={15} /><span>{consumptionError}</span></div>}

      <div className="tool-group">
        <button type="button" className="button button-secondary" disabled={consumptionBusy} onClick={() => void loadConsumption()}>
          {consumptionBusy ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
          Read measured usage (last 30 days)
        </button>
        {workflow.verification === 'service-verified' && (
          <>
            <button type="button" className="button button-secondary" disabled={driftBusy} onClick={() => void runDriftCheck()}>
              {driftBusy ? <LoaderCircle size={14} className="spin" /> : <ShieldCheck size={14} />}
              Check service drift
            </button>
            <button type="button" className="button button-secondary" disabled={runsBusy} onClick={() => void loadRuns()}>
              {runsBusy ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />}
              Load recent runs &amp; measured diagnostics
            </button>
          </>
        )}
      </div>

      {driftError && <div className="inline-alert" role="alert"><CircleAlert size={15} /><span>{driftError}</span></div>}
      {drift && (
        <div className="boundary-note boundary-note-stack" role="status">
          <Badge tone={drift.status === 'aligned' ? 'success' : 'warning'}>
            {drift.status === 'aligned' ? 'Service-aligned' : drift.status === 'drifted' ? 'Drift detected' : 'Missing in environment'}
          </Badge>
          {drift.revision && <span> Revision <code className="mono">{drift.revision}</code>.</span>}
          {drift.driftReasons.length > 0 && <span> {drift.driftReasons.join(' ')}</span>}
        </div>
      )}

      {runsError && <div className="inline-alert" role="alert"><CircleAlert size={15} /><span>{runsError}</span></div>}
      {runsReport && (
        <div className="boundary-note boundary-note-stack" role="status">
          <p>
            <strong>Recent observed runs ({runsReport.counts.total})</strong> — {runsReport.counts.succeeded} succeeded, {runsReport.counts.failed} failed, {runsReport.counts.running} running.
          </p>
          {runsReport.runs.length > 0 && (
            <ul>
              {runsReport.runs.map(run => (
                <li key={run.runId}>
                  <code className="mono">{run.runId}</code> — {run.status}
                  {run.durationSeconds !== null ? ` (${run.durationSeconds}s)` : ''}{' '}
                  <button
                    type="button"
                    className="text-button"
                    disabled={diagBusyRunId !== null}
                    onClick={() => void importRunDiagnostics(run.runId)}
                  >
                    {diagBusyRunId === run.runId ? 'Importing…' : 'Import measured diagnostics (native-node-test)'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {diagError && <div className="inline-alert" role="alert"><CircleAlert size={15} /><span>{diagError}</span></div>}
      {diagnostics && (
        <div className="boundary-note boundary-note-stack" role="status">
          <Badge tone="accent">Measured (native-node-test) — separate from modeled projection</Badge>
          <dl className="pc-summary-facts">
            <div><dt>Run ID</dt><dd className="mono">{diagnostics.diagnostics.runId}</dd></div>
            <div><dt>Measured status</dt><dd>{diagnostics.diagnostics.status}</dd></div>
            <div><dt>Measured duration</dt><dd>{diagnostics.diagnostics.durationSeconds !== null ? `${diagnostics.diagnostics.durationSeconds}s` : 'Unknown'}</dd></div>
            <div>
              <dt>Measured actions</dt>
              <dd>
                {diagnostics.diagnostics.actionCount !== null
                  ? `${diagnostics.diagnostics.actionCount}${diagnostics.diagnostics.actionsTruncated ? '+' : ''} (${diagnostics.diagnostics.succeededActionCount ?? 0} succeeded / ${diagnostics.diagnostics.failedActionCount ?? 0} failed)`
                  : 'Unknown (action diagnostics unavailable)'}
              </dd>
            </div>
            <div><dt>Linked blueprint revision (tested run revision unverified)</dt><dd className="mono">{blueprint ? `${blueprint.id} v${blueprint.version}` : `v${workflow.blueprintVersion}`} — diagnostics do not confirm which revision ran</dd></div>
          </dl>
        </div>
      )}
    </section>
  )
}
