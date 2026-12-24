import { companyLabel } from '../domain/companies'
import { useEffect, useState } from 'react'
import type { Company } from '../domain/companies'
import {
  businessModel,
  sameRevision,
  type BusinessModel,
  type ProcessLink,
} from '../domain/business-model'
import { Modal } from '../ui/Controls'
import { requestJson } from '../ui/workbench'
import { GoalHistory } from './GoalHistory'
import './Strategy.css'

type Props = {
  company: Company
  processes: (ProcessLink & { name: string })[]
  selected?: string
  choose: (id: string) => void
}
const result = () => ({
  id: crypto.randomUUID(),
  metric: '',
  period: '',
  baseline: 0,
  target: 0,
  capabilities: [] as string[],
})
const objective = () => ({
  id: crypto.randomUUID(),
  name: '',
  owner: '',
  results: [result()],
})
const capability = () => ({
  id: crypto.randomUUID(),
  name: '',
  processes: [] as ProcessLink[],
})

export function CompanyGoals({ company, processes, selected, choose }: Props) {
  const [model, setModel] = useState<BusinessModel | null>()
  const [draft, setDraft] = useState<BusinessModel>()
  const [error, warn] = useState('')
  const [busy, setBusy] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let live = true
    requestJson<BusinessModel | null>('/api/company-model/' + company.id)
      .then((data) => {
        if (live) setModel(data)
      })
      .catch(() => {
        if (live) warn('Could not load company goals.')
      })
    return () => {
      live = false
    }
  }, [company.id, attempt])
  if (model === undefined)
    return (
      <p role="status">
        {error ? (
          <>
            {error}{' '}
            <button
              onClick={() => {
                warn('')
                retry(attempt + 1)
              }}
            >
              Try again
            </button>
          </>
        ) : (
          'Loading company goals…'
        )}
      </p>
    )
  const find = (link: ProcessLink) =>
    processes.find((p) => sameRevision(p, link))
  const previous = model && model.companyVersion !== company.version
  const start = () => {
    warn('')
    setDraft(
      model ?? {
        companyId: company.id,
        companyVersion: company.version,
        version: 0,
        strategy: '',
        objectives: [objective()],
        capabilities: [capability()],
      },
    )
  }
  const close = () => {
    if (!busy && window.confirm('Discard changes to company goals?'))
      setDraft(undefined)
  }
  return (
    <section className="company-goals" aria-label="Company goals">
      <div className="pf-between">
        <strong>
          {model?.strategy ??
            'What should ' + companyLabel(company) + ' achieve?'}
        </strong>
        <div className="model-actions">
          {model && (
            <GoalHistory current={model} company={companyLabel(company)} />
          )}
          <button onClick={start}>
            {model ? 'Edit company goals' : 'Set company goals'}
          </button>
        </div>
      </div>
      {previous && (
        <p role="status">
          Your company profile changed. Review these links before using them.
        </p>
      )}
      {model && (
        <details open>
          <summary>Company objectives · Revision {model.version}</summary>
          {model.objectives.map((o) => (
            <div className="goal-row" key={o.id}>
              <div>
                <strong>{o.name}</strong>
                <small>{o.owner}</small>
              </div>
              <div>
                {o.results.map((r) => (
                  <div key={r.id}>
                    <strong>
                      {r.metric} · {r.baseline} → {r.target}
                    </strong>{' '}
                    · {r.period}
                    {model.capabilities
                      .filter((c) => r.capabilities.includes(c.id))
                      .map((c) => (
                        <div key={c.id}>
                          {c.name}{' '}
                          {c.processes.map((l) => {
                            const p = find(l)
                            return p && !previous ? (
                              <button
                                key={l.processId}
                                aria-pressed={selected === p.processId}
                                onClick={() => choose(p.processId)}
                              >
                                {p.name}
                              </button>
                            ) : (
                              <span key={l.processId}>
                                {' '}
                                · Process link needs review
                              </span>
                            )
                          })}
                        </div>
                      ))}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </details>
      )}
      {draft && (
        <Modal
          className="strategy"
          title={'Company goals · ' + companyLabel(company)}
          titleId="company-goals"
          onClose={close}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (busy) return
              const data = new FormData(e.currentTarget)
              const read = (key: string) => String(data.get(key) ?? '')
              const parsed = businessModel.safeParse({
                ...draft,
                companyVersion: company.version,
                strategy: read('strategy'),
                objectives: draft.objectives.map((o) => ({
                  ...o,
                  name: read(o.id),
                  owner: read(o.id + 'owner'),
                  results: o.results.map((r) => ({
                    ...r,
                    metric: read(r.id),
                    period: read(r.id + 'period'),
                    baseline: Number(read(r.id + 'base')),
                    target: Number(read(r.id + 'target')),
                    capabilities: data.getAll(r.id + 'links'),
                  })),
                })),
                capabilities: draft.capabilities.map((c) => ({
                  ...c,
                  name: read(c.id),
                  processes: processes
                    .filter((p) =>
                      data.getAll(c.id + 'links').includes(p.processId),
                    )
                    .map((p) => ({
                      processId: p.processId,
                      processVersion: p.processVersion,
                      blueprintId: p.blueprintId,
                      blueprintVersion: p.blueprintVersion,
                    })),
                })),
              })
              if (!parsed.success) {
                warn('Complete all fields and review the links.')
                return
              }
              setBusy(true)
              warn('')
              try {
                setModel(
                  await requestJson<BusinessModel>('/api/company-model', {
                    method: 'POST',
                    body: JSON.stringify(parsed.data),
                  }),
                )
                setDraft(undefined)
              } catch {
                warn(
                  'Could not confirm the revision. Refresh and check for changes before saving again.',
                )
              } finally {
                setBusy(false)
              }
            }}
          >
            <fieldset disabled={busy}>
              <label>
                Company strategy
                <input
                  name="strategy"
                  defaultValue={draft.strategy}
                  maxLength={500}
                  required
                />
              </label>
              {previous && (
                <label className="goal-check">
                  <input required type="checkbox" />I reviewed the changed
                  company profile.
                </label>
              )}
              <h3>Which capabilities support your work?</h3>
              {draft.capabilities.map((c, i) => (
                <div className="strategy-path" key={c.id}>
                  <label>
                    Capability {i + 1}
                    <input
                      required
                      name={c.id}
                      value={c.name}
                      maxLength={500}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          capabilities: draft.capabilities.map((x) =>
                            x.id === c.id ? { ...x, name: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </label>
                  {processes.map((p) => (
                    <label key={p.processId} className="goal-check">
                      <input
                        type="checkbox"
                        name={c.id + 'links'}
                        value={p.processId}
                        defaultChecked={c.processes.some((l) =>
                          sameRevision(l, p),
                        )}
                      />
                      {p.name}
                    </label>
                  ))}
                  {c.processes.some((l) => !find(l)) && (
                    <label className="goal-check">
                      <input type="checkbox" required />
                      Remove outdated links and use only the checked revisions.
                    </label>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    capabilities: [...draft.capabilities, capability()],
                  })
                }
              >
                Add capability
              </button>
              {draft.objectives.map((o, i) => (
                <fieldset key={o.id}>
                  <h3>Objective {i + 1}</h3>
                  <div className="strategy-goal">
                    <label>
                      Owner
                      <input
                        name={o.id + 'owner'}
                        required
                        maxLength={500}
                        defaultValue={o.owner}
                      />
                    </label>
                    <label>
                      Strategic objective
                      <input
                        name={o.id}
                        required
                        maxLength={500}
                        defaultValue={o.name}
                      />
                    </label>
                  </div>
                  {o.results.map((r) => (
                    <div key={r.id}>
                      <div className="strategy-result">
                        <label>
                          Key result metric
                          <input
                            required
                            name={r.id}
                            defaultValue={r.metric}
                            maxLength={500}
                          />
                        </label>
                        <label>
                          Baseline
                          <input
                            type="number"
                            step="any"
                            name={r.id + 'base'}
                            required
                            defaultValue={
                              model?.objectives.some((x) =>
                                x.results.some((y) => y.id === r.id),
                              )
                                ? r.baseline
                                : ''
                            }
                          />
                        </label>
                        <label>
                          Target
                          <input
                            type="number"
                            step="any"
                            name={r.id + 'target'}
                            required
                            defaultValue={
                              model?.objectives.some((x) =>
                                x.results.some((y) => y.id === r.id),
                              )
                                ? r.target
                                : ''
                            }
                          />
                        </label>
                      </div>
                      <div className="strategy-path">
                        <label>
                          Period
                          <input
                            required
                            name={r.id + 'period'}
                            maxLength={500}
                            defaultValue={r.period}
                          />
                        </label>
                        {draft.capabilities.map((c, j) => (
                          <label key={c.id} className="goal-check">
                            <input
                              type="checkbox"
                              name={r.id + 'links'}
                              value={c.id}
                              defaultChecked={r.capabilities.includes(c.id)}
                            />
                            {c.name || 'Capability ' + (j + 1)}
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        objectives: draft.objectives.map((x) =>
                          x.id === o.id
                            ? { ...x, results: [...x.results, result()] }
                            : x,
                        ),
                      })
                    }
                  >
                    Add key result
                  </button>
                </fieldset>
              ))}
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    objectives: [...draft.objectives, objective()],
                  })
                }
              >
                Add objective
              </button>
              <footer>
                {error && <span role="alert">{error}</span>}
                <button type="button" onClick={close}>
                  Cancel
                </button>
                <button className="pf-primary">Save company goals</button>
              </footer>
            </fieldset>
          </form>
        </Modal>
      )}
    </section>
  )
}
