import type { Collection } from '../domain/collections'

export function StarterOptions({
  collection,
  name,
  busy,
  edit,
  apply,
}: {
  collection: Collection
  name: string
  busy: boolean
  edit: () => void
  apply: (data: { title: string; reviewer: string; metric: string }) => void
}) {
  const { workflow, process, agent } = collection.assets
  return (
    <details className="pf-step starter-options" onToggle={event => {
      const panel = event.currentTarget
      if (panel.open && panel.getBoundingClientRect().bottom > window.innerHeight)
        panel.scrollIntoView({block:'start'})
    }}>
      <summary>
        Make it yours · {workflow.reviewer} · {process.metric}
      </summary>
      <p>
        {agent.name} reviews the supplied evidence and suggests a next step. A person reviews the proposed
        resolution.
      </p>
      <form
        onChange={edit}
        onSubmit={(event) => {
          event.preventDefault()
          const data = new FormData(event.currentTarget)
          apply({
            title: String(data.get('title')),
            reviewer: String(data.get('reviewer')),
            metric: String(data.get('metric')),
          })
        }}
      >
        <fieldset disabled={busy} aria-label="Local draft">
          <label>
            Process name
            <input name="title" defaultValue={name} required maxLength={100} />
          </label>
          <label>
            Reviewer role
            <input name="reviewer" defaultValue={workflow.reviewer} required maxLength={100} />
          </label>
          <label>
            Measure to reduce
            <input name="metric" defaultValue={process.metric} required maxLength={160} />
          </label>
        </fieldset>
        <div className="pf-between">
          <small>Use sample values. Changes stay in this preview until you save.</small>
          <button disabled={busy}>Update preview</button>
        </div>
      </form>
    </details>
  )
}
