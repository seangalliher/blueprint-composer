import { useEffect, useRef, useState } from 'react'
import { Network } from 'lucide-react'
import { studioWorkflowIdentity, type ManagedProcess } from '../domain/process-catalog'
import { exactStudioMatch } from '../domain/studio-kit'
import type { Blueprint } from '../domain/contracts'
import { downloadBytes } from '../ui/workbench'
import { PerformanceSummary, type PerformanceSnapshot } from './ProcessInspection'
import './ProcessGrouping.css'

type Comparison = {
  displayName: boolean
  name: boolean
  goal: boolean
  references: boolean
  structure: boolean
  changedSteps: number[]
  extraSteps: number
  checkedAt: string
  standalone?: {
    unresolved: boolean
    agents: { number: number; positions: { saved: number; local?: number }[] }[]
  }
}

function SavedAgents({ data }: { data: NonNullable<Comparison['standalone']> }) {
  if (data.unresolved) return <p>Studio agent references could not be matched reliably. Check the saved process in Studio.</p>
  return (
    <details>
      <summary>Standalone agent references in Studio · {data.agents.length}</summary>
      <p>Numbers identify references in this comparison only. A saved reference does not confirm that an agent is available or ran.</p>
      <ul>
        {data.agents.map(agent => (
          <li key={agent.number}>
            <strong>Agent {agent.number}</strong>
            {!agent.positions.length && <small>Linked to the process without a step</small>}
            {agent.positions.map(({ saved, local }) => (
              <small key={saved}>Studio step {saved} · {local ? 'Preview step ' + local : 'No reliable local match'}</small>
            ))}
          </li>
        ))}
      </ul>
    </details>
  )
}

function ComparisonSummary({ report }: { report: Comparison }) {
  const differences = [
    !report.displayName && 'Studio display name',
    !report.name && 'Process name',
    !report.goal && 'Business goal',
    !report.references && 'Linked assets or their order',
    !report.structure && 'Definition version or additional fields',
    report.changedSteps.length > 0 && 'Changed or missing steps at positions ' + report.changedSteps.join(', '),
    report.extraSteps > 0 && 'Additional Studio steps · ' + report.extraSteps,
  ].filter((item): item is string => Boolean(item))
  return (
    <div role="status">
      <strong>{differences.length ? 'Studio differs from the preview' : 'Saved definition matches the preview'}</strong>
      {differences.length > 0 && <ul>{differences.map(d => <li key={d}>{d}</li>)}</ul>}
      <small>Checked {new Date(report.checkedAt).toLocaleString()}. Asset availability and run history are outside this comparison.</small>
    </div>
  )
}

const statusLabels = {
  ok: 'Available', draft: 'Draft', notPublished: 'Unpublished', dangling: 'Missing',
  noAccess: 'Access unavailable', unknown: 'Unknown',
}
type Status = keyof typeof statusLabels
type Availability = { agents: Status[]; workflows: Status[] } | null

function LinkedStates({ data }: { data: Availability }) {
  if (!data) return <p>Couldn’t verify linked assets. Check them in Studio.</p>
  const rows = [...data.agents, ...data.workflows]
  if (!rows.length) return <p>No assets in the saved process.</p>
  return (
    <details>
      <summary>Linked assets · {rows.filter(s => s === 'ok').length} of {rows.length} confirmed available</summary>
      <p>Numbers follow the saved process within each type. Unknown means the check was inconclusive.</p>
      <ul>
        {data.agents.map((s, i) => <li key={i}>Agent {i + 1} · {statusLabels[s]}</li>)}
        {data.workflows.map((s, i) => <li key={i}>Workflow {i + 1} · {statusLabels[s]}</li>)}
      </ul>
    </details>
  )
}

type Preview = {
  review?: { id: string; sandbox: string; environment: string }
  availability?: Availability
  performance?: PerformanceSnapshot
  recovery?: { state: 'pending' | 'verified'; sameScope: boolean; challenge?: string; currentMatch?: boolean }
  comparison?: Comparison
  draft: {
    displayName: string
    definition: {
      goal: string
      steps: {
        id: string
        label: string
        mode: 'assisted' | 'manual' | 'automated'
        assets?: { id: string }[]
      }[]
    }
  }
  links: { id: string; name: string; revision: string }[]
}

export function ProcessGrouping({
  process,
  companyId,
  companyName,
  blueprint,
}: {
  process: ManagedProcess
  companyId: string
  companyName: string
  blueprint: Blueprint
}) {
  const blueprintVersion = blueprint.version
  const [name, setName] = useState(process.name.slice(0, 30).trim())
  const [selected, setSelected] = useState<string[]>([])
  const [agentId, setAgentId] = useState('')
  const [inspect, setInspect] = useState(false)
  const [checkAssets, setCheckAssets] = useState(false)
  const compare = agentId.trim() !== ''
  const invalidId = compare && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(agentId.trim())
  const [approved, setApproved] = useState(false)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<{verified: boolean; agentId?: string}>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const choices = process.workflows.map((link) => {
    const identity = studioWorkflowIdentity(link.url)!
    const reason =
      link.blueprintVersion !== blueprintVersion
        ? 'Earlier blueprint'
        : link.verification !== 'service-verified' || !link.serviceRevision || !link.ownedFieldsHash
          ? 'Needs Studio readback'
          : ''
    return { link, identity, reason }
  })
  const picked = choices.filter((c) => selected.includes(c.link.url))
  const environment = picked[0]?.identity.environmentId
  const eligible = choices.some((c) => !c.reason)
  function reset() {
    setApproved(false)
    setCreated(undefined)
    setError('')
    setPreview(undefined)
  }
  async function check(reconcile?: string, prepareDraft = false) {
    if (!environment || busy || invalidId) return
    reset()
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    try {
      const response = await fetch('/api/studio/mcp/process-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(inspect ? 360_000 : 180_000)]),
        body: JSON.stringify({
          processId: process.id,
          processVersion: process.version,
          blueprintVersion,
          companyId,
          environment,
          displayName: name.trim(),
          ...(prepareDraft ? { prepareDraft: true } : {}),
          ...(reconcile ? { reconcile } : {}),
          ...(compare && inspect ? { inspectPerformance: true } : {}),
          ...(compare && checkAssets ? { includeAssetStates: true } : {}),
          ...(compare ? { agentId: agentId.trim() } : {}),
          workflowIds: picked.map((c) => c.identity.workflowId),
        }),
      })
      if (!response.ok) throw Error()
      const result: Preview = await response.json()
      if (compare && !result.comparison) throw Error()
      if (!controller.signal.aborted) setPreview(result)
    } catch {
      if (!controller.signal.aborted)
        setError(
          'Could not verify this group. Check your sandbox and contract in Connections, then refresh the portfolio and check each workflow revision.',
        )
    } finally {
      if (active.current === controller) {
        active.current = null
        setBusy(false)
      }
    }
  }
  async function createDraft() {
    if (active.current || busy || !approved || !preview?.review || compare) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setCreating(true)
    reset()
    try {
      const response = await fetch('/api/studio/mcp/process-create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(360_000)]),
        body: JSON.stringify({
          id: preview.review.id, confirmed: true, environment: preview.review.environment,
          displayName: preview.draft.displayName,
          workflows: preview.links.map(({id, revision}) => ({id, revision})),
        }),
      })
      if (!response.ok) throw Error()
      const result = await response.json()
      if (!controller.signal.aborted) {
        if (result.agentId) setAgentId(result.agentId)
        setCreated(result)
      }
    } catch {
      if (!controller.signal.aborted) setError('Creation could not be confirmed. Check Studio for an existing draft before starting another review.')
    } finally {
      active.current = null
      setCreating(false)
      setBusy(false)
    }
  }
  async function downloadSetup(builtAt: string) {
    if (busy || !environment || !preview?.comparison || !compare || !exactStudioMatch(preview.comparison)) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError('')
    try {
      const [{ buildProcessKit }, { zipProcessKit }] = await Promise.all([
        import('../domain/process-kit'), import('../domain/process-kit-zip'),
      ])
      const kit = await buildProcessKit(blueprint, {
        process, builtAt,
        studioMatch: {
          processId: process.id, processVersion: process.version, blueprintId: blueprint.id, blueprintVersion,
          environment, comparison: preview.comparison, links: preview.links,
        },
      })
      const bytes = await zipProcessKit(kit)
      if (!controller.signal.aborted) downloadBytes(kit.folder + '-studio-kit.zip', bytes, 'application/zip')
    } catch {
      if (!controller.signal.aborted) setError('Could not build the kit. Refresh the portfolio, check the design and compare again.')
    } finally {
      if (active.current === controller) {
        active.current = null
        setBusy(false)
      }
    }
  }
  if (!choices.length) return null
  return (
    <details
      className="process-grouping"
      onToggle={(event) => {
        if (!event.currentTarget.open) {
          active.current?.abort()
          reset()
        }
      }}
    >
      <summary>
        <Network aria-hidden="true" /> Preview a Studio process
      </summary>
      <p>
        See how workflows contribute to one business goal. Preview and comparison are read-only.
        Creating a sandbox draft requires a separate confirmation.
      </p>
      <strong>
        {companyName} · {process.name}
      </strong>
      <p>{process.outcome.description}</p>
      <fieldset disabled={busy}>
        <legend>Choose up to 10 workflows from one sandbox</legend>
        {choices.map(({ link, identity, reason }) => {
          const checked = selected.includes(link.url)
          const blocked =
            reason || (environment && identity.environmentId !== environment ? 'Different environment' : '')
          return (
            <label key={link.url}>
              <input
                type="checkbox"
                checked={checked}
                disabled={!!blocked || (!checked && picked.length >= 10)}
                onChange={() => {
                  reset()
                  setInspect(false)
                  setCheckAssets(false)
                  setSelected(checked ? selected.filter((url) => url !== link.url) : [...selected, link.url])
                }}
              />
              <span>
                {link.name}
                <small>
                  {blocked || 'Revision ' + link.serviceRevision} · {identity.environmentId}
                </small>
              </span>
            </label>
          )
        })}
        {eligible && (
          <label>
            Studio name
            <input
              type="text"
              maxLength={30}
              value={name}
              onChange={(e) => {
                reset()
                setName(e.target.value)
              }}
            />
          </label>
        )}
        {eligible && (
          <label>
            Saved process agent ID (optional)
            <input type="text" autoComplete="off" spellCheck={false} maxLength={64}
              placeholder="Compare with a Studio process" value={agentId} aria-invalid={invalidId}
              onChange={event => { reset(); setInspect(false); setCheckAssets(false); setAgentId(event.target.value) }} />
          </label>
        )}
        {eligible && compare && !invalidId && (
          <label>
            <input type="checkbox" checked={checkAssets}
              onChange={event => { reset(); setCheckAssets(event.target.checked) }} />
            <span>Check linked assets in Studio (reads up to 500 agents and workflows without running them)</span>
          </label>
        )}
        {eligible && compare && !invalidId && (
          <label>
            <input type="checkbox" checked={inspect}
              onChange={event => { reset(); setInspect(event.target.checked) }} />
            <span>Check performance if the process matches (last 7 days, first 8 assets, up to 20 runs per workflow)</span>
          </label>
        )}
        {invalidId && <small>Enter a complete process agent UUID or clear it to check workflow coverage only.</small>}
      </fieldset>
      {!eligible ? (
        <p>
          Use a workflow created and verified through Composer for this blueprint revision. Pasting a link
          alone cannot establish step coverage.
        </p>
      ) : (
        <button className="pf-primary" disabled={!name.trim() || !picked.length || busy || invalidId} onClick={() => void check()}>
          {compare ? 'Compare with Studio' : 'Check workflow coverage'}
        </button>
      )}
      {created && <p role="status">
        {created.verified ? 'Studio returned a matching process definition.' : 'Creation is unconfirmed. Check Studio before continuing. Do not retry.'}
        {created.agentId && <> Process ID · {created.agentId}</>}
      </p>}
      {busy && <p role="status">{creating ? 'Saving the draft and checking Studio…' : preview ? 'Preparing local kit…' : 'Checking the process guide and workflow definitions…'}</p>}
      {error && <p role="alert">{error}</p>}
      {preview && (
        <section aria-label="Workflow coverage">
          <h3>{preview.draft.displayName}</h3>
          <p role="status">
            Checked {preview.links.length} workflow revisions. This preview describes the design. It cannot
            confirm execution or results.
          </p>
          {preview.recovery && (
            <section aria-label="Process recovery">
              <h4>{preview.recovery.state === 'pending' ? 'Check the earlier creation attempt' : 'Existing Studio process recorded'}</h4>
              {!preview.recovery.sameScope ? (
                <p>The earlier record uses a different design or selection. Review the original company, revisions and workflows in Studio before continuing.</p>
              ) : preview.recovery.state === 'verified' ? (
                <p>{preview.recovery.currentMatch ? 'This comparison confirms the recorded process and revision.' : 'This check does not confirm the recorded revision. Review it in Studio.'}</p>
              ) : preview.recovery.challenge && preview.comparison ? (
                <>
                  <p>Confirm that {agentId.trim()} is the process you want to keep. Composer will check it again and record the match locally. This cannot tell who created it.</p>
                  <button type="button" className="pf-primary" disabled={busy}
                    onClick={() => void check(preview.recovery?.challenge)}>Recheck and record match</button>
                </>
              ) : (
                <p>Find the process in Studio and compare its ID here. Composer keeps duplicate creation blocked.</p>
              )}
            </section>
          )}
          {preview.comparison && <ComparisonSummary report={preview.comparison} />}
          {inspect && preview.comparison && (
            preview.performance && exactStudioMatch(preview.comparison) ? (
              <section aria-label="Studio performance">
                <h4>Last 7 days in Studio</h4>
                <p>Runs may include earlier versions of this process.</p>
                {!preview.performance.complete && <p>Partial or unconfirmed coverage. Some linked assets may be missing.</p>}
                <PerformanceSummary report={preview.performance} />
              </section>
            ) : <p>Performance check skipped. Compare an exact match to see run data.</p>
          )}
          {preview.availability !== undefined && <LinkedStates data={preview.availability} />}
          {preview.comparison?.standalone && <SavedAgents data={preview.comparison.standalone} />}
          {compare && exactStudioMatch(preview.comparison) && (
            <div>
              <p>Take the setup steps to another team. This draft ZIP includes the comparison date, workflow count, blueprint evidence and default cost estimates. Review the excerpts before sharing.</p>
              <button type="button" className="pf-primary" disabled={busy} onClick={() => void downloadSetup(new Date().toISOString())}>
                Download process kit with Studio setup
              </button>
            </div>
          )}
          <ol>
            {preview.draft.definition.steps.map((s, index) => (
              <li key={s.id}>
                <strong>{s.label}</strong>
                {preview.comparison?.standalone?.agents.map(agent =>
                  agent.positions.some(p => p.local === index + 1) &&
                    <small key={agent.number}>Studio references standalone agent {agent.number}</small>
                )}
                {preview.comparison?.changedSteps.includes(index + 1) && <small>Different or missing in Studio</small>}
                <small>
                  {s.assets?.length
                    ? (s.mode === 'assisted' ? 'Inline agent' : 'Decision rule') +
                      ' · ' +
                      s.assets.map((a) => preview.links.find((l) => l.id === a.id)?.name).join(', ')
                    : 'No verified automation'}
                </small>
              </li>
            ))}
          </ol>
          {!compare && !preview.recovery && !preview.review && (
            <button type="button" className="pf-primary" disabled={busy} onClick={() => void check(undefined, true)}>
              Review draft creation
            </button>
          )}
          {preview.review && (
            <fieldset disabled={busy}>
              <legend>Create one Studio process draft</legend>
              <p>{preview.review.sandbox} · {preview.review.environment}</p>
              <p>{companyName} · {process.name} · Process revision {process.version} · Blueprint revision {blueprintVersion}</p>
              <p>Studio name · {preview.draft.displayName}</p>
              <p>Goal · {preview.draft.definition.goal}</p>
              <ul>{preview.links.map(link =>
                <li key={link.id}>{link.name} · {link.id} · Revision {link.revision}</li>)}</ul>
              <p>Studio will receive the goal, steps and workflow references. Check for existing drafts and sensitive text first. This review expires in three minutes.</p>
              <label>
                <input type="checkbox" checked={approved} onChange={event => setApproved(event.target.checked)} />
                <span>I approve creating this draft in the named sandbox. No publication, sharing or execution.</span>
              </label>
              <button type="button" className="pf-primary" disabled={!approved} onClick={() => void createDraft()}>Create sandbox draft</button>
            </fieldset>
          )}
        </section>
      )}
    </details>
  )
}
