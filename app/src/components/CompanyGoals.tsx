import { companyLabel } from '../domain/companies'
import { useState } from 'react'
import type { useCompanyGoals } from './useCompanyGoals'
import type { Strategy } from '../domain/strategy'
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
  goals: ReturnType<typeof useCompanyGoals>
  canvas?: 'strategy' | 'goals' | `goal:${string}`
  seed?: Strategy
  owner?: string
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

export function CompanyGoals({ company, processes, selected, choose, goals, seed, owner, canvas }: Props) {
  const { model, saved: setModel } = goals
  const [draft, setDraft] = useState<BusinessModel>()
  const [copied, setCopied] = useState('')
  const [error, warn] = useState('')
  const [busy, setBusy] = useState(false)
  if (model === undefined)
    return (
      <p role="status">
        {goals.failed ? <>Could not load company goals. <button onClick={goals.retry}>Try again</button></> : 'Loading company goals…'}
      </p>
    )
  const processIndex = new Map(processes.map(p => [p.processId, p]))
  const find = (link: ProcessLink) => {
    const p = processIndex.get(link.processId)
    return p && sameRevision(p, link) ? p : undefined
  }
  const capabilities = new Map(model?.capabilities.map(c => [c.id, c]))
  const objectives = model?.objectives.filter(o => !canvas?.startsWith('goal:') || canvas === 'goal:' + o.id)
  const previous = model && model.companyVersion !== company.version
  const copy = () => {
    if (!seed || !find(seed) || seed.processId !== selected || previous) return
    const cap = capability()
    cap.name = seed.capability
    cap.processes = [{ processId: seed.processId, processVersion: seed.processVersion,
      blueprintId: seed.blueprintId, blueprintVersion: seed.blueprintVersion }]
    const item = objective()
    item.name = seed.objective
    item.owner = owner ?? ''
    const target = item.results[0]
    target.metric = seed.metric
    target.period = seed.period
    target.target = seed.target
    target.capabilities = [cap.id]
    setCopied(target.id)
    warn('')
    setDraft({
      companyId: company.id, companyVersion: company.version, version: model?.version ?? 0,
      strategy: model?.strategy ?? '', objectives: [...(model?.objectives ?? []), item],
      capabilities: [...(model?.capabilities ?? []), cap],
    })
  }
  const start = () => {
    setCopied('')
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
        {canvas ? <div className="canvas-direction">
          <small>{canvas==='strategy'?'Company strategy':'Objectives and key results'}</small>
          <h2>{canvas==='strategy' ? model?.strategy ?? 'What should '+companyLabel(company)+' achieve?'
            : model ? (canvas==='goals'?companyLabel(company):objectives?.[0]?.name) : 'No objectives yet'}</h2>
          {!model && <p>{canvas==='strategy'?'Set a direction, then connect it to the work that supports it.'
            :'Define an objective, who owns it and how you’ll measure progress.'}</p>}
        </div> : <strong>
          {model?.strategy ??
            'What should ' + companyLabel(company) + ' achieve?'}
        </strong>}
        <div className="model-actions">
          {model && (
            <GoalHistory current={model} company={companyLabel(company)} />
          )}
          {seed && !previous && find(seed) && <button onClick={copy}>Use process objective</button>}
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
          {objectives?.map((o) => (
            <div className="goal-row" key={o.id}>
              <div>
                {canvas && <small className="goal-caption">Objective</small>}
                <strong>{o.name}</strong>
                <small>{o.owner}</small>
              </div>
              <div>
                {o.results.map((r) => (
                  <div key={r.id} id={'company-result-' + r.id} tabIndex={-1} className="company-result">
                    {canvas && canvas!=='strategy' ? <>
                      <strong>{r.metric} · {r.period}</strong>
                      <small className="goal-caption">Baseline → Target</small>
                      <strong className="result-target">{r.baseline} → {r.target}</strong>
                    </> : <>
                      {canvas && <small className="goal-caption">Key result</small>}
                      <strong>{r.metric} · {r.baseline} → {r.target}</strong> · {r.period}
                    </>}
                    {canvas && r.capabilities.length>0 && <small className="goal-caption">Capabilities and processes</small>}
                    {r.capabilities
                      .map(id => capabilities.get(id)!)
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
              {copied && <p>A new objective and capability were copied from the selected process. Confirm the owner, supply the baseline and review the target before saving. The process strategy stays separate.</p>}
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
                                || copied === r.id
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
