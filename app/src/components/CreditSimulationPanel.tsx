import { useMemo, useState } from 'react'
import { CircleAlert, Coins, Cpu, Database, TrendingUp } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import {
  DEFAULT_CREDIT_SIMULATION_INPUTS,
  DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
  formatMoneyUsd,
  parseCreditSimulationInputs,
  projectBlueprintCreditOutcomes,
  SIMULATION_PATHS,
  type BlueprintCreditOutcomeProjection,
  type CreditSimulationInputs,
  type SimulationPath,
} from '../domain/credit-simulation'
import { StartLoadPanel } from './StartLoadPanel'
import { Badge } from '../ui/Controls'
import './CreditSimulationPanel.css'

export interface CreditSimulationPanelProps {
  blueprint: Blueprint
  /** When supplied (e.g. from Guided Demo), synchronizes the inspected path with the parent simulator. */
  selectedPath?: SimulationPath
  /** Optional controlled input state so parent flows (such as Guided Demo steps) share edited assumptions. */
  inputs?: CreditSimulationInputs
  onInputsChange?: (next: CreditSimulationInputs) => void
  /** 'full' shows path breakdown + editable assumptions + monthly ROI; 'summary' shows the monthly Outcomes ROI projection. */
  variant?: 'full' | 'summary'
}

const parseInputs = parseCreditSimulationInputs

export function CreditSimulationPanel({
  blueprint,
  selectedPath,
  inputs: controlledInputs,
  onInputsChange,
  variant = 'full',
}: CreditSimulationPanelProps) {
  const [localPath, setLocalPath] = useState<SimulationPath>('normal')
  const [localInputs, setLocalInputs] = useState<CreditSimulationInputs>(DEFAULT_CREDIT_SIMULATION_INPUTS)

  const inputs = controlledInputs ?? localInputs
  const updateInput = (field: keyof CreditSimulationInputs, value: string) => {
    const next = { ...inputs, [field]: value }
    if (onInputsChange) onInputsChange(next)
    else setLocalInputs(next)
  }

  const activePath = selectedPath ?? localPath
  const parsed = useMemo(() => parseInputs(inputs), [inputs])

  const evaluation = useMemo<{ projection?: BlueprintCreditOutcomeProjection; error?: string }>(() => {
    if (!parsed.assumptions) return {}
    try {
      return { projection: projectBlueprintCreditOutcomes(blueprint, parsed.assumptions) }
    } catch (failure) {
      return {
        error: failure instanceof Error
          ? `${failure.message} Reduce monthly cases, baseline minutes, or rates so totals stay within safe numeric limits.`
          : 'Combined assumptions exceed safe numeric bounds.',
      }
    }
  }, [blueprint, parsed.assumptions])

  const validationMessages = Object.values(parsed.errors).filter((msg): msg is string => Boolean(msg))
  const projection = evaluation.projection
  const run = projection?.paths[activePath]
  const baseline = useMemo(() => {
    if (!projection || (inputs.readAccess !== 'connector' && inputs.actionAccess !== 'connector')) return
    try {
      return projectBlueprintCreditOutcomes(blueprint, { ...projection.assumptions, readAccess: 'mcp', actionAccess: 'mcp' })
    } catch {
      // The alternative can exceed safe money bounds even when the selected scenario fits.
      return undefined
    }
  }, [blueprint, projection, inputs.readAccess, inputs.actionAccess])
  // The full panel is a section under a page heading; the summary variant nests one level deeper.
  const Heading = variant === 'summary' ? 'h4' : 'h3'

  return (
    <section className="credit-sim-panel" aria-label="Copilot Credit and ROI simulation">
      <header className="credit-sim-heading">
        <div>
          <Heading><Coins size={15} />{variant === 'summary' ? 'Modeled Copilot Credit cost & ROI projection' : 'Copilot Credit, token & Dynamics 365 ERP MCP simulation'}</Heading>
          <p>Choose by operation. A Finance connector can list records directly or invoke ERP MCP. Each direct connector step counts as one workflow operation. The estimate excludes separate connector licensing. Agent turns are counted separately.</p>
        </div>
        <Badge tone="warning">Modeled projection</Badge>
      </header>

      <div className="credit-sim-inputs">
        <label className="field">
          Monthly cases
          <input type="number" min={1} max={1000000} step={50} aria-invalid={Boolean(parsed.errors.monthlyCases)} value={inputs.monthlyCases} onChange={event => updateInput('monthlyCases', event.target.value)} />
        </label>
        <label className="field">
          USD / Copilot Credit
          <input type="number" min={0} max={100} step={0.001} placeholder="Unknown" aria-invalid={Boolean(parsed.errors.creditPrice)} value={inputs.creditPrice} onChange={event => updateInput('creditPrice', event.target.value)} />
        </label>
        <label className="field">
          Manual baseline (min/case)
          <input type="number" min={0} max={10000} step={1} aria-invalid={Boolean(parsed.errors.baselineMinutes)} value={inputs.baselineMinutes} onChange={event => updateInput('baselineMinutes', event.target.value)} />
        </label>
        <label className="field">
          Human role rate (USD/hr)
          <input type="number" min={0} max={10000} step={5} placeholder="Unknown" aria-invalid={Boolean(parsed.errors.hourlyRate)} value={inputs.hourlyRate} onChange={event => updateInput('hourlyRate', event.target.value)} />
        </label>
        {(['readAccess', 'actionAccess'] as const).map(field =>
          <label className="field" key={field}>
            {field === 'readAccess' ? 'Read steps' : 'Action steps'}
            <select value={inputs[field] ?? 'mcp'} onChange={event => updateInput(field, event.target.value)}>
              <option value="mcp">ERP MCP · {field === 'readAccess' ? DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS.erpMcpToolCallsPerReadStep : DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS.erpMcpToolCallsPerActionStep} calls</option>
              <option value="connector">Direct connector</option>
            </select>
          </label>)}
      </div>

      {(validationMessages.length > 0 || evaluation.error) && (
        <div className="inline-alert" role="alert">
          <CircleAlert size={16} />
          <span>{evaluation.error ?? validationMessages.join(' ')}</span>
        </div>
      )}

      {projection && run && <>
        {baseline && <p role="status">Monthly credits with ERP MCP for both reads and actions would be {baseline.monthlyCredits.toLocaleString()}. Your selection models {projection.monthlyCredits.toLocaleString()}.</p>}
        <dl className="credit-sim-kpis">
          <div>
            <dt><Coins size={14} />Monthly Copilot Credits</dt>
            <dd><span className="mono">{projection.monthlyCredits.toLocaleString()}</span><small>{projection.expectedCreditsPerCase} credits / weighted case</small></dd>
          </div>
          <div>
            <dt><Database size={14} />Monthly ERP MCP calls</dt>
            <dd><span className="mono">{projection.monthlyMcpToolCalls.toLocaleString()}</span><small>{projection.monthlyTokens.toLocaleString()} est. tokens / mo</small></dd>
          </div>
          <div>
            <dt><Cpu size={14} />Modeled monthly credit cost</dt>
            <dd><span className="mono">{formatMoneyUsd(projection.monthlyCreditCost)}</span><small>Baseline manual: {formatMoneyUsd(projection.monthlyBaselineHumanCost)}</small></dd>
          </div>
          <div>
            <dt><TrendingUp size={14} />Projected net savings / ROI</dt>
            <dd><span className="mono">{formatMoneyUsd(projection.monthlyNetSavings)}</span><small>{projection.modeledRoiPercent !== null ? `${projection.modeledRoiPercent}% modeled credit ROI` : 'ROI unknown (set rates)'}</small></dd>
          </div>
        </dl>

        {variant === 'full' && (
          <>
            <StartLoadPanel key={JSON.stringify([blueprint.id,blueprint.version])} base={projection} design={blueprint.nodes.find(n=>n.kind==='trigger')?.startPlan}/>
            {!selectedPath && (
              <div className="credit-sim-paths" role="group" aria-label="Simulated workflow path">
                {SIMULATION_PATHS.map(entry => (
                  <button
                    key={entry.id}
                    type="button"
                    className={activePath === entry.id ? 'button button-primary' : 'button button-secondary'}
                    aria-pressed={activePath === entry.id}
                    onClick={() => setLocalPath(entry.id)}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
            )}

            <div className="credit-sim-run-meta">
              <span>Path: <strong>{SIMULATION_PATHS.find(p => p.id === activePath)?.label}</strong></span>
              <span>Credits/run: <strong className="mono">{run.totalCredits}</strong> ({run.totalAgentCredits} agent + {run.totalMcpActionCredits} ERP MCP + {run.totalOrchestrationCredits} flow)</span>
              <span>Tokens/run: <strong className="mono">{run.totalTokens.toLocaleString()}</strong> ({run.totalMcpTokens.toLocaleString()} MCP schema/payload)</span>
              <span>Est. case cost: <strong className="mono">{formatMoneyUsd(run.estimatedTotalCaseCost)}</strong></span>
            </div>

            <div className="table-scroll">
              <table className="data-table credit-sim-table">
                <thead>
                  <tr>
                    <th scope="col">Step</th>
                    <th scope="col">Kind / Model</th>
                    <th scope="col">ERP MCP calls</th>
                    <th scope="col">Est. tokens</th>
                    <th scope="col">Credits</th>
                    <th scope="col">Human min</th>
                  </tr>
                </thead>
                <tbody>
                  {run.steps.map(step => (
                    <tr key={step.nodeId}>
                      <td><strong>{step.label}</strong></td>
                      <td>{step.kind}{(step.kind === 'read' || step.kind === 'action') && (inputs[step.kind === 'read' ? 'readAccess' : 'actionAccess'] === 'connector' ? ' / Direct connector' : ' / ERP MCP')}{step.modelLabel ? ` / ${step.modelLabel} (${step.modelTierMultiplier}x)` : ''}</td>
                      <td className="mono">{step.mcpToolCalls}</td>
                      <td className="mono">{step.totalTokens.toLocaleString()}</td>
                      <td className="mono">{step.totalCredits}</td>
                      <td className="mono">{step.humanMinutes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <p className="credit-sim-disclaimer">{projection.disclaimers[0]} {projection.disclaimers[2]}</p>
      </>}
    </section>
  )
}
