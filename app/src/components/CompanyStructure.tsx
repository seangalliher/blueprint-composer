import { companyLabel } from '../domain/companies'
import { useEffect, useState, useRef, useLayoutEffect } from 'react'
import { Building2, CornerDownRight, Network, List, Undo2 } from 'lucide-react'
import type { Company } from '../domain/companies'
import {
  ownershipProblem,
  ownershipRows,
  responsibilityProblem,
  type Responsibility,
  type Structure,
  type Holding,
} from '../domain/ownership'
import { Modal } from '../ui/Controls'
import { requestJson } from '../ui/workbench'
import { CompanyResponsibilities } from './CompanyResponsibilities'
import { EnterpriseHistory } from './EnterpriseHistory'
import './CompanyStructure.css'

const api = '/api/company-ownership'
export type DirectoryPlace = {
  company: string
  tree: boolean
  term: string
  asOf: string
  scroll: number
}
type Props = {
  place?: DirectoryPlace
  rememberPlace: (place: DirectoryPlace | undefined) => void
  companies: Company[]
  company: string
  open: (id: string) => void
  changed?: () => void
}
export function CompanyStructure(props: Props) {
  const [visible, show] = useState(false)
  return (
    <>
      <button onClick={() => show(true)}>
        <Network />
        Company structure
      </button>
      {visible && <StructureEditor {...props} close={() => show(false)} />}
    </>
  )
}

function StructureEditor({
  companies,
  company,
  open,
  changed,
  place,
  rememberPlace,
  close,
}: Props & { close: () => void }) {
  const [selected, pick] = useState(
    companies.find((c) => c.id === company)?.id ?? companies[0].id,
  )
  const [data, set] = useState<Structure>()
  const [dragging, drag] = useState('')
  const restore = place?.company === company ? place : undefined
  const [history, browse] = useState(false)
  const [tree, hierarchy] = useState(restore?.tree ?? true)
  const [term, search] = useState(restore?.term ?? '')
  const [asOf, date] = useState(restore?.asOf ?? '')
  const list = useRef<HTMLDivElement>(null)
  const initialScroll = useRef(restore?.scroll)
  useLayoutEffect(() => {
    if (data && list.current && initialScroll.current !== undefined) {
      list.current.scrollTop = initialScroll.current
      initialScroll.current = undefined
    }
  }, [data])
  const [undo, remember] = useState<Structure>()
  const [assignments, assign] = useState<Responsibility[]>()
  const [error, warn] = useState('')
  const [busy, saving] = useState(false)
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const [effective, when] = useState(today)
  const [draft, change] = useState<Holding[]>()
  const [source, derive] = useState<{version:number;company:string}>()
  const [reason,explain] = useState('')
  const draftNotice = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(()=>{if(source)draftNotice.current?.focus()},[source])
  const ids = new Map(companies.map((c) => [c.id, c]))
  const label = (c: Company) =>
    companyLabel(c) + (c.entity ? ' · ' + c.entity : '')
  const ownerName = (id: string) => companyLabel(ids.get(id)!)
  useEffect(() => {
    let live = true
    requestJson<Structure | null>(api + (asOf ? '?date=' + asOf : ''))
      .then((saved) => {
        if (!live) return
        if (saved && (ownershipProblem(companies, saved.edges) || responsibilityProblem(companies, saved.responsibilities ?? []))) {
          warn(
            'The company directory changed. Refresh the workspace before editing ownership.',
          )
          return
        }
        set(saved ?? { version: 0, effective: '', edges: [] })
        when(saved && saved.effective > today ? saved.effective : today)
      })
      .catch(() => {
        if (live) warn('Could not load company structure. Close and try again.')
      })
    return () => {
      live = false
    }
  }, [asOf, today, companies])
  const edges = draft ?? data?.edges ?? []
  const duties = assignments ?? data?.responsibilities ?? []
  const problem = ownershipProblem(companies, edges) || responsibilityProblem(companies, duties)
  const rows = ownershipRows(companies, problem ? (data?.edges ?? []) : edges)
  const visible = rows.filter(
    (r) =>
      (tree || !r.reference) &&
      label(r.company).toLowerCase().includes(term.trim().toLowerCase()),
  )
  const current = ids.get(selected)!
  function move(owner: string) {
    if (!dragging || busy || asOf || problem || owner === dragging) return
    const currentOwners = edges.filter((e) => e.child === dragging)
    if (currentOwners.length > 1) return
    const next = [
      ...edges.filter((e) => e.child !== dragging),
      {
        owner,
        child: dragging,
        basisPoints: currentOwners[0]?.basisPoints ?? 10000,
      },
    ]
    const reason = ownershipProblem(companies, next)
    warn(reason)
    if (!reason) {
      change(next)
      pick(dragging)
    }
    drag('')
  }
  async function save(values: Holding[], restoring?: Structure) {
    if (!data || busy || asOf) return
    saving(true)
    warn('')
    try {
      const saved = await requestJson<Structure>(api, {
        method: 'POST',
        body: JSON.stringify({
          effective,
          version: data.version,
          derivedFrom: source?.version,
          origin: source && {company:source.company,reason},
          edges: values,
          responsibilities: restoring ? restoring.responsibilities ?? [] : duties,
        }),
      })
      remember(restoring ? undefined : data)
      assign(undefined)
      set(saved)
      changed?.()
      derive(undefined)
      change(undefined)
    } catch {
      warn(
        'Could not save. Check the date and ownership, then reopen to review the latest revision.',
      )
    } finally {
      saving(false)
    }
  }
  return (
    <Modal
      title="Company structure"
      titleId="ownership-title"
      className="ownership"
      onClose={() => {
        if (!busy && (!draft || confirm('Discard changes to company structure?'))) {
          rememberPlace(undefined)
          close()
        }
      }}
    >
      <p>
        Ownership, services and decision authority are independent. Changes stay in this workspace.
      </p>
      <div className="ownership-tools">
        <button disabled={busy || !!draft || !!assignments} aria-pressed={history}
          onClick={()=>browse(!history)}>{history?'Back to structure':'History'}</button>
        {!history && <>
        <button aria-pressed={tree} onClick={() => hierarchy(true)}>
          <Network />
          Hierarchy
        </button>
        <button aria-pressed={!tree} onClick={() => hierarchy(false)}>
          <List />
          List
        </button>
        <input
          aria-label="Find company"
          placeholder="Find company"
          value={term}
          onChange={(e) => search(e.target.value)}
        />
        <label>
          As of{' '}
          <input
            disabled={busy || !!draft}
            type="date"
            value={asOf}
            onChange={(e) => {
              date(e.target.value)
              set(undefined)
              remember(undefined)
              warn('')
            }}
          />
        </label>
        {asOf && (
          <button
            onClick={() => {
              date('')
              set(undefined)
              warn('')
            }}
          >
            Latest
          </button>
        )}
        </>}
      </div>
      {history && <EnterpriseHistory companies={companies} asOf={asOf} latest={data}
        stage={(proposal,id)=>{
          if(busy || asOf || !data || proposal.version!==data.version || draft || assignments)return
          pick(id)
          search('')
          change(proposal.edges)
          assign(proposal.responsibilities)
          explain('')
          derive(proposal.derivedFrom ? {version:proposal.derivedFrom,company:id} : undefined)
          when(data.effective>today?data.effective:today)
          warn('')
          browse(false)
        }}/>}
      {!history && error && <p role="alert">{error}</p>}
      {!history && data && (
        <>
          <p role="status">
            {companies.length} companies ·{' '}
            {data.version
              ? 'Revision ' + data.version + ' · Effective ' + data.effective
              : 'No relationships recorded'}
            {draft ? ' · Unsaved changes' : ''}
          </p>
          {source && <p tabIndex={-1} ref={draftNotice}>Draft from structure v{source.version} · Review changes and the effective date before saving a new local revision.</p>}
          {source && <label>Reason for change (optional, saved locally)
            <input value={reason} maxLength={240} disabled={busy} placeholder="Leave out sensitive details" onChange={e=>explain(e.target.value)}/>
          </label>}
          {tree && !asOf && (
            <p>
              Drag a company onto its owner or edit direct owners. For joint
              ownership, adjust each stake in the editor.
            </p>
          )}
          <div className="ownership-view">
            <div
              className="ownership-tree"
              ref={list}
              role="group"
              aria-label="Company directory"
            >
              {!visible.length && <p>No matching companies</p>}
              {visible.map(({ company: c, depth, via, reference, parents }) => (
                <button
                  key={c.id + '-' + via?.owner}
                  draggable={
                    tree && !busy && !asOf && !problem && parents.length <= 1
                  }
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('application/x-company', c.id)
                    drag(c.id)
                  }}
                  onDragOver={(event) => {
                    if (dragging && dragging !== c.id) event.preventDefault()
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    move(c.id)
                  }}
                  onDragEnd={() => drag('')}
                  onClick={() => {
                    pick(c.id)
                    warn('')
                  }}
                  aria-pressed={selected === c.id}
                  style={{
                    paddingInlineStart:
                      10 + (tree ? Math.min(depth, 6) * 15 : 0),
                  }}
                >
                  {tree && via ? <CornerDownRight /> : <Building2 />}
                  <span>
                    {label(c)}
                    <small>
                      {tree && via
                        ? (reference ? 'Partner reference · ' : '') +
                          via.basisPoints / 100 +
                          '% owned by ' +
                          ownerName(via.owner)
                        : parents
                            .map(
                              (p) =>
                                ownerName(p.owner) +
                                ' ' +
                                p.basisPoints / 100 +
                                '%',
                            )
                            .join(', ') || 'No owner recorded'}
                    </small>
                  </span>
                </button>
              ))}
            </div>
            <div className="ownership-edit" key={selected}>
              <h3>{label(current)}</h3>
              <button
                disabled={!!draft || busy}
                onClick={() => {
                  close()
                  rememberPlace({
                    company: selected,
                    tree,
                    term,
                    asOf,
                    scroll: list.current?.scrollTop ?? 0,
                  })
                  open(selected)
                }}
              >
                Open company model
              </button>
              <CompanyResponsibilities companies={companies} selected={selected}
                records={duties} locked={busy} historical={!!asOf}
                update={next => {
                  change(edges)
                  assign(next)
                  warn('')
                }}
                select={pick}
              />
              <h4>Direct owners</h4>
              {!edges.some((e) => e.child === selected) && (
                <p>No owner recorded</p>
              )}
              {edges.map((e, i) =>
                e.child !== selected ? null : (
                  <div key={e.owner}>
                    <label>
                      {label(ids.get(e.owner)!)} (%)
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        max="100"
                        disabled={!!asOf || busy}
                        value={e.basisPoints ? e.basisPoints / 100 : ''}
                        onChange={(event) =>
                          change(
                            edges.map((x, j) =>
                              j === i
                                ? {
                                    ...x,
                                    basisPoints: Math.round(
                                      Number(event.target.value) * 100,
                                    ),
                                  }
                                : x,
                            ),
                          )
                        }
                      />
                    </label>
                    {!asOf && (
                      <button
                        disabled={busy}
                        onClick={() => change(edges.filter((x) => x !== e))}
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ),
              )}
              {!asOf && (
                <>
                  <select
                    aria-label="Add owner"
                    disabled={busy}
                    value=""
                    onChange={(event) =>
                      change([
                        ...edges,
                        {
                          child: selected,
                          owner: event.target.value,
                          basisPoints: Math.max(
                            0,
                            10000 -
                              edges
                                .filter((e) => e.child === selected)
                                .reduce((s, e) => s + e.basisPoints, 0),
                          ),
                        },
                      ])
                    }
                  >
                    <option value="" disabled>
                      Add owner…
                    </option>
                    {companies
                      .filter(
                        (c) =>
                          c.id !== selected &&
                          !edges.some(
                            (e) => e.child === selected && e.owner === c.id,
                          ),
                      )
                      .map((c) => (
                        <option value={c.id} key={c.id}>
                          {label(c)}
                        </option>
                      ))}
                  </select>
                  {problem && <p role="alert">{problem}</p>}
                  {(draft || undo) && (
                    <label>
                      Effective from
                      <input
                        type="date"
                        min={data.effective}
                        value={effective}
                        disabled={busy}
                        onChange={(e) => when(e.target.value)}
                      />
                    </label>
                  )}
                  {draft ? (
                    <div>
                      <button
                        className="pf-primary"
                        disabled={
                          busy ||
                          !!problem ||
                          !effective ||
                          effective < data.effective
                        }
                        onClick={() => save(draft)}
                      >
                        Save structure
                      </button>
                      <button
                        disabled={busy}
                        onClick={() => {
                          change(undefined)
                          derive(undefined)
                          assign(undefined)
                          warn('')
                        }}
                      >
                        Discard
                      </button>
                    </div>
                  ) : (
                    undo && (
                      <button
                        disabled={
                          busy || !effective || effective < data.effective
                        }
                        onClick={() => save(undo.edges, undo)}
                      >
                        <Undo2 />
                        Undo last save
                      </button>
                    )
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </Modal>
  )
}
