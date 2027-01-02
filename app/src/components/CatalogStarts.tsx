import { useState } from 'react'
import { Layers, ShieldCheck, FileText, PencilRuler, ArrowRight } from 'lucide-react'
import { mappings } from '../domain/catalog-coverage'
import type { ManagedProcess } from '../domain/process-catalog'
import { requestJson } from '../ui/workbench'

type Props = {
  saved: (p: ManagedProcess) => void
  pending: boolean
  work: (fn: () => Promise<void>) => Promise<void>
  open: (id: string) => void
}
export function CatalogStarts({ saved, pending, work, open }: Props) {
  const [method, select] = useState<'procedure' | 'steps'>()
  return (
    <section className="catalog-starts">
      <div className="pf-grid">
        {mappings.map((m) => (
          <button className="pf-tile" disabled={pending} key={m.id} data-library-entry={'start:'+m.id} onClick={() => open(m.id)}>
            {m.area === 'Source to pay' ? <Layers size={22} /> : <ShieldCheck size={22} />}
            <small>
              {m.area} · {m.id}
            </small>
            <strong>{m.title}</strong>
            <span>
              View in Microsoft catalog <ArrowRight size={14} />
            </span>
          </button>
        ))}
        <div className="pf-tile">
          <small>Independent of Dynamics 365</small>
          <strong>Bring your own process</strong>
          <button className="pf-link" disabled={pending} onClick={() => select('procedure')}>
            <FileText size={15} /> Paste a procedure
          </button>
          <button className="pf-link" disabled={pending} onClick={() => select('steps')}>
            <PencilRuler size={15} /> Start from scratch
          </button>
        </div>
      </div>
      {method && (
        <form
          key={method}
          className="pf-form"
          onSubmit={(e) => {
            e.preventDefault()
            const payload = { ...Object.fromEntries(new FormData(e.currentTarget)), mode: method }
            void work(async () =>
              saved(
                await requestJson<ManagedProcess>('/api/design/local', {
                  method: 'POST',
                  body: JSON.stringify(payload),
                }),
              ),
            )
          }}
        >
          <h3>{method === 'procedure' ? 'Paste a procedure' : 'Start from scratch'}</h3>
          <label>
            Process name
            <input required name="name" maxLength={120} />
          </label>
          <label>
            Business area
            <input required name="area" maxLength={120} />
          </label>
          <label>
            Process owner
            <input required name="owner" maxLength={120} />
          </label>
          <label>
            {method === 'procedure'
              ? 'Procedure text · numbered steps, bullets or a step table'
              : 'First steps · up to 20 lines'}
            <textarea name="text" rows={5} maxLength={12000} required />
          </label>
          <small>
            Local draft with a human review. Unstructured prose needs a manual review. No credentials, catalog
            or ERP connection required.
          </small>
          <div>
            <button className="pf-primary" disabled={pending}>
              Draw process
            </button>{' '}
            <button type="button" disabled={pending} onClick={() => select(undefined)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
