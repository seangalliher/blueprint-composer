import { useState, type Ref } from 'react'
import { InvoiceCaseGuide } from './InvoiceCaseGuide'
import { CollectionSupport } from './CollectionSupport'
import type { Blueprint } from '../domain/contracts'
import { matchInvoice, type Collection } from '../domain/collections'
import type { customizePack } from '../domain/library-pack'

const labels = {
  company: 'Company',
  process: 'Process',
  workflow: 'Workflow',
  app: 'App',
  agent: 'Agent',
  skill: 'Skill',
  businessSkill: 'Business skill',
}

export function CollectionPanel({
  selected,
  caseRef,
  checkStudio,
  collection: c,
  blueprint,
  owner,
  reviewer,
  metric,
  apply,
  dirty,
  busy,
}: {
  selected?: (keyof typeof labels)[]
  caseRef?: Ref<HTMLSelectElement>
  checkStudio?: boolean
  owner?: string
  blueprint: Blueprint
  collection: Collection
  reviewer?: string
  metric?: string
  apply?: (edits: Parameters<typeof customizePack>[1]) => void
  dirty?: () => void
  busy?: boolean
}) {
  const [expanded, expand] = useState(false)
  const [index, select] = useState(0)
  const [decision, decide] = useState('')
  const row = c.cases[index] ?? c.cases[0]
  const { company, app, workflow, skill, agent, businessSkill, process } = c.assets
  const role = reviewer ?? workflow.reviewer
  const approval = blueprint.nodes.find((n) => n.id === workflow.reviewStep && n.kind === 'approval')
  const notes = {
    company: company.inputs.join(' · '),
    workflow: workflow.target + ' · ' + workflow.policy,
    process: (metric ?? process.metric) + ' · ' + process.objective,
    app: app.target + ' design',
    agent: agent.instructions,
    skill: skill.prompt,
    businessSkill: businessSkill.procedure,
  }
  return (
    <section className="pf-form">
      <h3>
        {c.name} · Collection v{c.revision}
      </h3>
      <p>
        Seven linked designs ·{' '}
        {company.source === 'manual'
          ? 'Manual evidence · no ERP required'
          : 'Dynamics 365 Finance · connection required for live data'}
      </p>
      {selected && <section aria-label="Review priorities">
        <h4>Selected in Blueprint Explorer</h4>
        <p>Review these first. Saving adds all seven linked designs to your library.</p>
        {selected.map(k => <details key={k} className="pf-step">
          <summary>{labels[k]} · {c.assets[k].name}</summary>
          <p>{c.assets[k].purpose}</p>
          <p>{notes[k]}</p>
        </details>)}
      </section>}
      <details className="pf-step" onToggle={event => expand(event.currentTarget.open)}>
        <summary>Review access and deployment</summary>
        <p>
          Exportable · All seven designs travel together in a collection file. Import grants no access. Review
          the instructions before connecting any systems.
        </p>
        <dl>
          <dt>Accountability</dt>
          <dd>
            {owner ? 'Local process owner · ' + owner : 'Assign a local process owner on import.'}
          </dd>
          <dt>App owner role</dt>
          <dd>
            {app.ownerRole ?? 'Unassigned'} · This role grants no access or approval rights.
          </dd>
          <dt>Evidence · {businessSkill.name}</dt>
          <dd>
            {company.source === 'manual'
              ? 'Use supplied records only.'
              : 'Plan for read-only access in the selected company.'}{' '}
            {company.inputs.join(' · ')}
          </dd>
          <dt>Recommendation · {agent.name}</dt>
          <dd>Uses {skill.name}. Advisory only. A person decides whether to keep the draft.</dd>
          <dt>Review · {role}</dt>
          <dd>
            {app.name} → {workflow.name} → {approval?.label ?? 'Review step unavailable'}. The preview uses
            sample quantities. Neither action posts an invoice or authorizes payment.
          </dd>
        </dl>
        <p>
          Design only · Importing the collection installs nothing. To adapt the matching prompt, open the
          saved process and choose Agents → Business skill → Use collection skill. Review the draft before
          downloading SKILL.md for manual upload.
        </p>
        {checkStudio && expanded && <CollectionSupport assets={c.assets} blueprint={blueprint} />}
      </details>
      {apply && (
        <form
          className="pf-form"
          onChange={dirty}
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const field = (key: string) => String(data.get(key))
            apply({
              title: field('title'),
              app: field('app'),
              appOwnerRole: field('appOwnerRole'),
              reviewer: field('reviewer'),
              source: field('source') === 'manual' ? 'manual' : 'dynamics365',
              prompt: field('prompt'),
            })
          }}
        >
          <div className="company-fields">
            <label>
              Collection name
              <input name="title" required maxLength={100} defaultValue={c.name} />
            </label>
            <label>
              App title
              <input name="app" required maxLength={100} defaultValue={app.name} />
            </label>
            <label>
              App owner role
              <input name="appOwnerRole" maxLength={100} defaultValue={app.ownerRole ?? ''}
                placeholder="e.g. Finance systems lead" aria-describedby="app-owner-hint" />
            </label>
            <label>
              Reviewer role
              <input name="reviewer" required maxLength={80} defaultValue={workflow.reviewer} />
            </label>
            <label>
              Evidence source
              <select name="source" defaultValue={company.source}>
                <option value="manual">Manual records</option>
                <option value="dynamics365">Dynamics 365 Finance</option>
              </select>
            </label>
          </div>
          <small id="app-owner-hint">
            The optional app owner role is exported. Use a job title and leave it blank for older Composer versions.
          </small>
          <label>
            Matching skill prompt
            <textarea name="prompt" rows={3} required maxLength={1200} defaultValue={skill.prompt} />
          </label>
          <button disabled={busy}>Apply to preview</button>
        </form>
      )}
      <div className="company-fields">
        <div>
          {(Object.keys(labels) as Array<keyof typeof labels>).map((k) => {
            const a = c.assets[k]
            return (
              <details className="pf-step" key={k}>
                <summary>
                  {labels[k]} · {a.name}
                </summary>
                <p>{a.purpose}</p>
                <p>{notes[k]}</p>
                {a.requires.length > 0 && (
                  <small>Uses {a.requires.map((r) => c.assets[r].name).join(' · ')}</small>
                )}
              </details>
            )
          })}
        </div>
        <article className="pf-form">
          <small>App preview · synthetic quantities only</small>
          <h3>{app.name}</h3>
          <label>
            Try a case
            <select
              ref={caseRef}
              value={index}
              onChange={(e) => {
                select(Number(e.target.value))
                decide('')
              }}
            >
              {c.cases.map((r, i) => (
                <option key={i} value={i}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <div className="pf-tools">
            {app.fields.map((k) => (
              <span key={k}>
                <strong>{row[k]}</strong> {k}
              </span>
            ))}
          </div>
          <p>
            {matchInvoice(row) === 'match'
              ? 'Quantities match. Check pricing and duplicates separately.'
              : 'Quantities differ. Investigate before proceeding.'}
          </p>
          {row.invoiced !== row.received && <p>
            The invoice lists {Math.abs(row.invoiced-row.received)} {Math.abs(row.invoiced-row.received) === 1 ? 'unit' : 'units'}{' '}
            {row.invoiced > row.received ? 'more' : 'fewer'} than the receipt confirms.
            Check the receipt before deciding whether to keep the draft.
          </p>}
          <small>Reviewer · {reviewer ?? workflow.reviewer}</small>
          <div className="pf-tools">
            {app.actions.map((a) => (
              <button type="button" key={a} onClick={() => decide(a)}>
                {a}
              </button>
            ))}
          </div>
          <p role="status">
            {decision === 'Keep draft'
              ? 'Simulation only · Draft retained for review. No payment authorized.'
              : decision
                ? 'Simulation only · Returned to the investigator for more evidence.'
                : 'No invoice or approval will be changed.'}
          </p>
          <InvoiceCaseGuide blueprint={blueprint} collection={c} row={row} reviewer={role} measure={metric ?? process.metric}/>
        </article>
      </div>
    </section>
  )
}
