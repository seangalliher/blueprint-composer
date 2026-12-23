import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import type { Collection } from '../domain/collections'

const status = z.enum(['matched', 'absent', 'unverified'])
const evidence = z.enum(['candidate', 'management', 'unseen'])
const hint = {
  candidate: 'Possible delivery action found. Its contract needs review.',
  management: 'Management tool found without a recognized delivery action.',
  unseen: 'No recognized tool or delivery action in this sandbox.',
}
const support = z.object({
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

export function CollectionSupport({ assets }: { assets: Collection['assets'] }) {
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
        body: '{}',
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
    <section aria-label="Studio support">
      <h4>What can I use in Studio?</h4>
      <p>
        Check the selected sandbox without sending the collection. Nothing will be installed, published or
        run.
      </p>
      <button type="button" disabled={busy} onClick={check}>
        {busy ? 'Checking Studio…' : report ? 'Check again' : 'Check Studio support'}
      </button>
      {error && <p role="alert">{error}</p>}
      {report && (
        <p role="status">
          {report.environment} · Checked {new Date(report.checkedAt).toLocaleString()}. A matching schema
          confirms the service interface only. Permissions and connections still need review.
          App, runtime and skill checks use tool and action names only. Composer cannot deploy these designs.
        </p>
      )}
      <dl>
        <dt>Workflow · {assets.workflow.name}</dt>
        <dd>
          {report ? messages[report.workflow] : 'Unchecked'} · Open Workflows to validate this blueprint and
          its connections before deployment.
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
        </dd>
        <dt>App · {assets.app.name}</dt>
        <dd>
          Design only. {report && hint[report.evidence.app]}
        </dd>
        <dt>Managed runtime</dt>
        <dd>
          Design only. {report && hint[report.evidence.runtime]}
        </dd>
        <dt>Skill · {assets.skill.name}</dt>
        <dd>Exportable instructions. {report && hint[report.evidence.skill]}</dd>
        <dt>Business skill · {assets.businessSkill.name}</dt>
        <dd>Exportable procedure. {report && hint[report.evidence.businessSkill]}</dd>
        <dt>Company · {assets.company.name}</dt>
        <dd>Local configuration. Importing this design does not create a legal entity.</dd>
      </dl>
    </section>
  )
}
