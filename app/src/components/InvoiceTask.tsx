import { useState } from 'react'
import type { Blueprint } from '../domain/contracts'
import type { Collection } from '../domain/collections'
import type { ManagedProcess } from '../domain/process-catalog'
import {
  recipe,
  tools,
  fields,
  invoiceTargets,
  initialTask,
  buildTask,
  rehearse,
  copyText,
  config,
  type Config,
  type Handoff,
} from '../domain/invoice-handoff'
import './InvoiceTask.css'
const docs = 'https://learn.microsoft.com/en-us/'
const studio = docs + 'microsoft-copilot-studio/workflows-experience/'
const erp = docs + 'dynamics365/fin-ops-core/'
const labels = {
  company: 'Company token',
  invoice: 'Invoice token',
  order: 'Order token',
  response: 'Response destination',
  reviewer: 'Human reviewer',
}
function load(key: string): Handoff[] {
  const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
  if (
    !Array.isArray(saved) ||
    saved.some(
      (x) => !x?.recipe?.commit || !config.safeParse(x.config).success || typeof x.prompt !== 'string',
    )
  )
    throw Error()
  return saved
}
function options() {
  return (
    <details>
      <summary>Which step belongs where?</summary>
      <p>
        Use a rule for exact quantity and tolerance checks. Keep posting, exceptions and final decisions with
        a person.
      </p>
      <p>
        <a href={erp + 'fin-ops/copilot/copilot-erp-rai-faq'} target="_blank" rel="noreferrer">
          Copilot Chat
        </a>{' '}
        suits a single question. Check access to the ERP apps agent in Finance. Studio Chat uses its own agent
        selection.
      </p>
      <p>
        <a href={studio + 'microsoft-365-copilot-node-workflow'} target="_blank" rel="noreferrer">
          Cowork
        </a>{' '}
        gathers evidence across records. A{' '}
        <a href={erp + 'dev-itpro/copilot/mcp/erp-business-skills'} target="_blank" rel="noreferrer">
          business skill
        </a>{' '}
        can provide reusable ERP procedures through ERP MCP or Work IQ when the preview is enabled.
      </p>
      <p>
        Use an{' '}
        <a href={studio + 'agent-node-workflow'} target="_blank" rel="noreferrer">
          inline agent
        </a>{' '}
        when instructions, tools and structured outputs belong to this workflow alone.
      </p>
    </details>
  )
}
export function InvoiceTask({
  p,
  b,
  c,
  sample,
}: {
  p: ManagedProcess
  b: Blueprint
  c?: Collection
  sample: boolean
}) {
  const targets = invoiceTargets(b, c)
  const key = 'composer.invoice.handoff.' + JSON.stringify([p.id, b.id])
  const [log, save] = useState(() => {
    try {
      return sample ? [] : load(key)
    } catch {
      return null
    }
  })
  const prior = log?.at(-1)
  const [v, set] = useState(() => prior?.config ?? initialTask(targets[0]?.id ?? '', p.ownerRole))
  const [reviewed, confirm] = useState(false)
  const [missing, simulate] = useState(false)
  const [message, tell] = useState('')
  if (!targets.length) return null
  function edit(patch: Partial<Config>) {
    set({ ...v, ...patch })
    confirm(false)
    tell('')
  }
  let h: Handoff | undefined
  try {
    h = buildTask(v, p, b, c)
  } catch {
    h = undefined
  }
  const plan = h,
    example = plan && rehearse(plan.config, missing ? null : 8)
  function pin() {
    if (!plan || !reviewed || sample) return
    try {
      const next = [...load(key), plan]
      localStorage.setItem(key, JSON.stringify(next))
      save(next)
      tell('Saved on this device. Nothing was run.')
    } catch {
      tell('Cannot save here. Download a copy instead.')
    }
  }
  function download() {
    if (!plan || !reviewed) return
    const url = URL.createObjectURL(new Blob([copyText(plan)], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'invoice-handoff-v' + b.version + '.txt'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
  return (
    <details className="pf-step invoice-task">
      <summary>
        Investigate an invoice with Cowork · {log?.length ? log.length + ' saved' : 'Map a recipe'}
      </summary>
      <div className="pf-form">
        <strong>
          {recipe.title} · v{recipe.version}
        </strong>
        <small>
          {recipe.author} ·{' '}
          <a href={recipe.terms} target="_blank" rel="noreferrer">
            {recipe.license}
          </a>{' '}
          ·{' '}
          <a target="_blank" rel="noreferrer" href={recipe.url}>
            Original recipe
          </a>
        </small>
        <p>
          {recipe.changes} Original dependencies · {recipe.originalSkills.join(', ')}.
        </p>
        {options()}
        {log === null && (
          <p role="alert">Saved handoffs unavailable. Earlier versions have been left untouched.</p>
        )}
        {prior &&
          (prior.revision !== b.version ||
            prior.recipe.commit !== recipe.commit ||
            prior.processVersion !== p.version) && (
            <p role="alert">
              Source or design changed. Review the copied settings against the current version. Earlier
              handoffs are preserved.
            </p>
          )}
        {!!log?.length && (
          <details>
            <summary>Earlier handoffs</summary>
            {log.map((old, i) => (
              <div key={i}>
                <p>
                  Copy {i + 1} · {old.recipe.version} · Blueprint v{old.revision}
                </p>
                <textarea readOnly aria-label={'Earlier handoff ' + (i + 1)} value={copyText(old)} />
                <button type="button" onClick={() => edit(old.config)}>
                  Restore copy {i + 1}
                </button>
              </div>
            ))}
          </details>
        )}
        <div className="handoff-grid">
          <label>
            Process step
            <select value={v.step} onChange={(e) => edit({ step: e.target.value })}>
              {!targets.some((t) => t.id === v.step) && <option value={v.step}>Choose replacement</option>}
              {targets.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Cowork plugin
            <select value={v.plugin} onChange={(e) => edit({ plugin: e.target.value as Config['plugin'] })}>
              {tools.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        <p>
          Tenant availability unknown.{' '}
          {v.plugin === tools[0] ? (
            <>
              Confirm{' '}
              <a href={erp + 'fin-ops/copilot/use-copilot-cowork-erp'} target="_blank" rel="noreferrer">
                ERP apps
              </a>{' '}
              access, Finance &amp; Operations connection and AP read permissions. This path excludes Dynamics
              365 Sales.
            </>
          ) : (
            <>
              Confirm admin installation of{' '}
              <a href={docs + 'copilot/cowork/cowork-work-iq'} target="_blank" rel="noreferrer">
                Business apps in Work IQ
              </a>
              , connected environment and invoice data access. This is an alternative to the recipe’s ERP
              plugin.
            </>
          )}
        </p>
        <p>Use field names only. Replace the double braces with dynamic content in Studio.</p>
        <div className="handoff-grid">
          {fields.map((k) => (
            <label key={k}>
              {labels[k]}
              <input value={v[k]} onChange={(e) => edit({ [k]: e.target.value })} />
            </label>
          ))}
        </div>
        <label>
          Evidence instructions
          <textarea
            rows={4}
            maxLength={3000}
            value={v.instructions}
            onChange={(e) => edit({ instructions: e.target.value })}
          />
        </label>
        <div className="handoff-grid">
          {(['credits', 'price', 'attempts'] as const).map((k, i) => (
            <label key={k}>
              {['Credits per task', 'USD per credit', 'Planned attempts'][i]}
              <input
                type="number"
                min={k === 'attempts' ? 1 : 0}
                step={k === 'attempts' ? 1 : 'any'}
                value={v[k]}
                onChange={(e) => edit({ [k]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
        {plan && example ? (
          <>
            <div className="handoff-case">
              <strong>Local rehearsal · USD {plan.usd.toFixed(2)} illustrative credit cost</strong>
              <p>
                {Object.entries(example.inputs)
                  .map(([k, value]) => k + ' = ' + value)
                  .join(' · ')}
              </p>
              <p>
                {plan.output} · {example.output[plan.config.response]}
              </p>
              <button
                type="button"
                onClick={() => {
                  simulate(!missing)
                  confirm(false)
                }}
              >
                {missing ? 'Restore receipt' : 'Try missing receipt'}
              </button>
            </div>
            <p>
              In Studio, add Copilot and choose Run a Cowork task. Leave Task empty for a new case. Map
              Response to {v.response} and require {v.reviewer} review. On failure, verify the task status
              before resuming the same case.
            </p>
            <label>
              Task instructions
              <textarea readOnly rows={6} value={plan.prompt} />
            </label>
            <label className="handoff-confirm">
              <input type="checkbox" checked={reviewed} onChange={(e) => confirm(e.target.checked)} /> I
              reviewed the mappings, permissions needed and human checkpoint.
            </label>
            <div className="pf-tools">
              <button
                type="button"
                disabled={!reviewed}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(plan.prompt)
                    tell('Instructions copied. Replace tokens in Studio.')
                  } catch {
                    tell('Select the instructions and copy manually.')
                  }
                }}
              >
                Copy instructions
              </button>
              <button type="button" disabled={!reviewed} onClick={download}>
                Download handoff
              </button>
              {!sample && (
                <button type="button" disabled={!reviewed || !log} onClick={pin}>
                  Save handoff version
                </button>
              )}
            </div>
            <small>Designer handoff only. No workflow, permission or task has been created.</small>
          </>
        ) : (
          <p role="alert">
            Choose a valid step and human approval. Use distinct token names beginning with a letter, 1–10
            attempts and nonnegative rates.
          </p>
        )}
        <p role="status">{message}</p>
      </div>
    </details>
  )
}
