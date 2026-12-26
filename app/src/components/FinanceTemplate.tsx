import { useState } from 'react'
import type { Design } from '../domain/company-design'
import { financeTemplate, type FinanceTemplate } from '../domain/core-foundation'
import { conflictingDefinitions, definitions, financeValues, reuseFinance } from '../domain/finance-template'
import { downloadText } from '../ui/workbench'

export function FinanceDefinitions({
  draft,
  linked,
  entity,
  apply,
}: {
  linked?: import('../domain/company-design').CompanyView['linkedFinance']
  draft: Design
  entity: string
  apply: (d: Design) => void
}) {
  const [expanded,expand] = useState(false)
  const [name, rename] = useState('')
  const [version, number] = useState('1')
  const [incoming, preview] = useState<FinanceTemplate>()
  const [busy, lock] = useState(false)
  const [status, say] = useState('')
  const conflicts = conflictingDefinitions(linked ?? [])
  const selected = linked?.find(item=>item.finance===incoming)
  const source = draft.core?.template
  const values = financeValues(draft)
  const changed = definitions.filter(([k]) => source && source[k] !== values[k])
  const file = financeTemplate.safeParse({
    schema: 'composer.finance.v1',
    name,
    version: Number(version),
    ...values,
  })
  return (
    <>
      {source && (
        <p>
          Based on {source.name} · v{source.version} ·{' '}
          {changed.length
            ? 'Local changes to ' + changed.map(([, label]) => label).join(', ')
            : 'Shared values unchanged'}
        </p>
      )}
      {!!linked?.length && <section aria-label="Finance from adopted templates">
        <strong>Finance from adopted templates</strong>
        {!!conflicts.length && <p role="status">These templates disagree on {conflicts.join(', ')}. Review the differences before choosing a set.</p>}
        {linked.map(item=><div key={item.id}>
          <p>{item.name} · {item.processes.join(', ')}</p>
          <button type="button" aria-pressed={selected?.id===item.id && expanded} disabled={busy} onClick={()=>{
            preview(item.finance)
            expand(true)
            say('')
          }}>Compare {item.finance.name} · v{item.finance.version}{linked.length>1 && ' from '+item.name}</button>
        </div>)}
      </section>}
      <details open={expanded} onToggle={e=>expand(e.currentTarget.open)}>
        <summary>Reuse finance settings</summary>
        <p>
          Only the four definitions below, the template name and version travel with this file. Keep
          internal names private. Your company ledger, currency and recorded evidence stay local.
        </p>
        <label>
          Open finance template
          <input
            type="file"
            accept=".json"
            disabled={busy}
            onChange={async (e) => {
              const input = e.currentTarget
              const selected = input.files?.[0]
              input.value = ''
              preview(undefined)
              say('')
              if (!selected) return
              lock(true)
              try {
                if (selected.size > 16384) throw Error()
                preview(financeTemplate.parse(JSON.parse(await selected.text())))
              } catch {
                say('Choose a valid finance template up to 16 KB. No fields changed.')
              } finally {
                lock(false)
              }
            }}
          />
        </label>
        {selected && <p role="status">Comparing {selected.name} with the current draft for {entity}.</p>}
        <ul>
          {definitions.map(([k, label]) => (
            <li key={k}>
              <strong>{label}</strong> · {values[k] || 'Not set'}
              {incoming && (values[k] === incoming[k] ? ' · Same' : ' → ' + incoming[k])}
            </li>
          ))}
        </ul>
        {incoming ? (
          <>
            <p>
              {incoming.name} · v{incoming.version} · Replace all four targets in this draft? Check the
              local ledger and dependencies before saving.
            </p>
            <button
              type="button"
              onClick={() => {
                apply(reuseFinance(draft, entity, incoming))
                preview(undefined)
                say('Applied to the local draft. Review and save to keep these settings.')
              }}
            >
              Apply four settings
            </button>
            <button type="button" onClick={() => preview(undefined)}>
              Cancel import
            </button>
          </>
        ) : (
          <>
            <label>
              Template name
              <input maxLength={160} value={name} onChange={(e) => rename(e.target.value)} />
            </label>
            <label>
              Template version
              <input
                type="number"
                min={1}
                max={999999}
                value={version}
                onChange={(e) => number(e.target.value)}
              />
            </label>
            {!file.success && (
              <small>Complete the four definitions, template name and version to download.</small>
            )}
            <button
              type="button"
              disabled={busy || !file.success}
              onClick={() => {
                if (file.success)
                  downloadText('finance-template.json', JSON.stringify(file.data, null, 2))
              }}
            >
              Download finance template
            </button>
          </>
        )}
        <p role="status">{status}</p>
      </details>
    </>
  )
}
