import { createContext, useContext, type ReactNode, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import type { Blueprint } from '../domain/contracts'
import { draftStart } from '../domain/studio-draft'
import type { Collection } from '../domain/collections'

const status = z.enum(['matched', 'absent', 'unverified'])
const evidence = z.enum(['candidate', 'management', 'unseen'])
const hint = {
  candidate: 'Possible delivery action found. Its contract needs review.',
  management: 'Management tool found without a recognized delivery action.',
  unseen: 'No recognized tool or delivery action in this sandbox.',
}
const inputSummary = z.object({
  action: z.enum(['create', 'install', 'deploy', 'publish']),
  required: z.number().int().positive(),
  definition: z.boolean(),
  reference: z.boolean(),
}).optional()
const support = z.object({
  inputs: z.object({
    app: inputSummary, runtime: inputSummary, skill: inputSummary, businessSkill: inputSummary,
  }).optional(),
  environment: z.string().min(1),
  checkedAt: z.iso.datetime(),
  workflow: status,
  agent: status,
  process: status,
  evidence: z.object({ app: evidence, runtime: evidence, skill: evidence, businessSkill: evidence }),
})
const messages = {
  matched: 'Creation schema matches',
  absent: 'Create action unavailable',
  unverified: 'Creation schema unverified',
}

const Report = createContext<z.infer<typeof support> | undefined>(undefined)
type Target = { environmentId:string; signInKey:string }

type Design = { assets: Collection['assets']; blueprint?: Blueprint }
const ReviewHold = createContext(false)

export function WorkflowReview({ children }: { children: ReactNode }) {
  return useContext(ReviewHold) ? null : children
}

export function CollectionSupport(props: Design) {
  return <SupportCheck><CollectionDependencies {...props} /></SupportCheck>
}

export function DeploymentSupport({ target, disabled, children }: {
  target?: Target; disabled:boolean; children:ReactNode
}) {
  return target ? <SupportCheck target={target} disabled={disabled}>{children}</SupportCheck> : children
}

function SupportCheck({target,disabled,children}:{target?:Target; disabled?:boolean; children:ReactNode}) {
  const [report, setReport] = useState<z.infer<typeof support>>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  async function check() {
    if (busy) return
    setBusy(true)
    setReport(undefined)
    setError('')
    const controller = new AbortController()
    active.current = controller
    try {
      const result = await fetch('/api/studio/mcp/collection-support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({target}),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]),
      })
      if (!result.ok) {
        const problem = await result.json()
        if (problem.code === 'STUDIO_CONTRACT_CHANGED') {
          setError('Verify the updated service contract in Connections, then check again.')
          return
        }
        throw Error()
      }
      setReport(support.parse(await result.json()))
    } catch {
      if (!controller.signal.aborted)
        setError(
          'Check unavailable. In Connections, sign in, select a sandbox and verify the Studio contract. You can still preview and export these designs.',
        )
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return (
    <ReviewHold.Provider value={busy || !!error || (!!report && report.workflow !== 'matched')}>
    <Report.Provider value={report}>
    <section aria-label="Studio support">
      {!target && <h4>What can I use in Studio?</h4>}
      <p>
        Check the selected sandbox without sending the collection. Nothing will be installed, published or
        run.
      </p>
      <button type="button" className="button button-secondary" disabled={busy || disabled} onClick={check}>
        {busy ? 'Checking Studio…' : report ? 'Check again' : 'Check Studio support'}
      </button>
      {error && <p role="alert">{error}</p>}
      {report && (
        <p role="status">
          {report.environment} · Checked {new Date(report.checkedAt).toLocaleString()}. A matching schema
          confirms the service interface only. Permissions and connections still need review.{' '}
          {target && 'Expand each collection below for its results. '}
          App, runtime and skill checks describe available actions. Composer cannot deploy these designs.
        </p>
      )}
      {target && (error || (report && report.workflow !== 'matched')) && (
        <p>New workflow reviews paused. Verify workflow creation in Connections and check Studio support again.</p>
      )}
      {!target && children}
    </section>
    {target && children}
    </Report.Provider>
    </ReviewHold.Provider>
  )
}

export function CollectionDependencies({assets,blueprint}:Design) {
  const report = useContext(Report)
  function delivery(key: keyof z.infer<typeof support>['evidence']) {
    if (!report) return
    const inputs = report.inputs?.[key]
    if (report.evidence[key] !== 'candidate' || !inputs) return hint[report.evidence[key]]
    const action = { create: 'Create', install: 'Install', deploy: 'Deploy', publish: 'Publish' }[inputs.action]
    const includes = [inputs.definition && 'a definition', inputs.reference && 'an ID'].filter(Boolean).join(' and ')
    return action + ' lists ' + inputs.required + ' required input' + (inputs.required === 1 ? '' : 's') +
      (includes ? ', including ' + includes : '') + '. Compatibility unverified.'
  }
  const start = blueprint && draftStart(blueprint)
  const step = (id:string, kind:string) =>
    blueprint?.nodes.find(n => n.id === id && n.kind === kind)?.label || 'Review missing step binding'
  const next = !start ? 'Blueprint unavailable.'
    : start.reason ? start.label + ' · Design only. ' + start.reason
    : report?.workflow === 'absent' ? 'This sandbox does not offer workflow creation.'
    : report?.workflow === 'unverified' ? 'Verify the workflow contract in Connections.'
    : 'Manual draft only. Validate the blueprint and connections before creation.'
  return (
      <dl>
        <dt>Workflow · {assets.workflow.name}</dt>
        <dd>
          {report ? messages[report.workflow] : 'Unchecked'} · {next}
          <div>Approval · {step(assets.workflow.reviewStep,'approval')}</div>
        </dd>
        <dt>Process · {assets.process.name}</dt>
        <dd>
          {report ? messages[report.process] : 'Unchecked'} · Preview workflow coverage. Saving a Studio
          process is unavailable.
        </dd>
        <dt>Agent · {assets.agent.name}</dt>
        <dd>
          Standalone agent · {report ? messages[report.agent] : 'Unchecked'}. This design uses an inline agent
          within the workflow.
          <div>Inline review · {step(assets.agent.agentStep,'agent')}</div>
        </dd>
        <dt>App · {assets.app.name}</dt>
        <dd>
          Design only. {delivery('app')}
          <div>Review screen · {step(assets.app.reviewStep,'approval')}</div>
        </dd>
        <dt>Managed runtime</dt>
        <dd>
          Design only. Arrange hosting separately. {delivery('runtime')}
        </dd>
        <dt>Skill · {assets.skill.name}</dt>
        <dd>Exportable instructions. {delivery('skill')}
          <div>Rule · {step(assets.skill.ruleStep,'rule')}</div></dd>
        <dt>Business skill · {assets.businessSkill.name}</dt>
        <dd>Exportable procedure. {delivery('businessSkill')}
          <div>Read · {step(assets.businessSkill.readStep,'read')}</div></dd>
        <dt>Company · {assets.company.name}</dt>
        <dd>Local configuration. Importing this design does not create a legal entity.</dd>
      </dl>
  )
}
