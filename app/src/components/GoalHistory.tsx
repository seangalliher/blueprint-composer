import { useEffect, useState } from 'react'
import type { BusinessModel } from '../domain/business-model'
import { Modal } from '../ui/Controls'
import { requestJson } from '../ui/workbench'

export function GoalHistory({
  current,
  company,
}: {
  current: BusinessModel
  company: string
}) {
  const [version, select] = useState<number>()
  const [snapshot, show] = useState<BusinessModel | null>()
  useEffect(() => {
    if (!version) return
    let live = true
    requestJson<BusinessModel | null>(
      '/api/company-model/' + current.companyId + '/' + version,
    )
      .then((data) => {
        if (live)
          show(
            data?.companyId === current.companyId && data.version === version
              ? data
              : null,
          )
      })
      .catch(() => {
        if (live) show(null)
      })
    return () => {
      live = false
    }
  }, [current.companyId, version])
  function change(v?: number) {
    show(undefined)
    select(v)
  }
  if (current.version < 2) return null
  return (
    <>
      <button onClick={() => change(current.version - 1)}>
        Review history
      </button>
      {version && (
        <Modal
          className="strategy"
          title={'Goal history · ' + company}
          titleId="goal-history"
          onClose={() => change()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <div className="goal-history">
            <div className="pf-between">
              <button
                disabled={version <= 1}
                onClick={() => change(version - 1)}
              >
                Earlier
              </button>
              <strong>
                Revision {version} of {current.version} · Read only
              </strong>
              <button
                disabled={version >= current.version - 1}
                onClick={() => change(version + 1)}
              >
                Later
              </button>
            </div>
            {snapshot === null ? (
              <p role="alert">
                Could not load this revision. Close history and try again.
              </p>
            ) : !snapshot ? (
              <p role="status">Loading revision…</p>
            ) : (
              <>
                <div className="goal-row">
                  <b>Earlier · {snapshot.strategy}</b>
                  <b>Current · {current.strategy}</b>
                </div>
                {[
                  ...new Set(
                    [...snapshot.objectives, ...current.objectives].map(
                      (o) => o.id,
                    ),
                  ),
                ].map((id) => (
                  <div className="goal-row" key={id}>
                    {[snapshot, current].map((m) => {
                      const o = m.objectives.find((x) => x.id === id)
                      return (
                        <div key={m.version}>
                          {!o ? (
                            <small>Absent in revision {m.version}</small>
                          ) : (
                            <>
                              <small>
                                Revision {m.version} · {o.owner}
                              </small>
                              <strong>{o.name}</strong>
                              {o.results.map((r) => (
                                <div key={r.id}>
                                  <p>
                                    {r.metric} · {r.baseline} → {r.target} ·{' '}
                                    {r.period}
                                  </p>
                                  {m.capabilities
                                    .filter((c) =>
                                      r.capabilities.includes(c.id),
                                    )
                                    .map((c) => (
                                      <small key={c.id}>
                                        {c.name} · {c.processes.length} linked{' '}
                                        {c.processes.length === 1
                                          ? 'process'
                                          : 'processes'}
                                      </small>
                                    ))}
                                </div>
                              ))}
                            </>
                          )}
                        </div>
                      )
                    })}
                  </div>
                ))}
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
