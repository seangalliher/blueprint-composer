import { companyLabel } from '../domain/companies'
import { indexLocalAssets } from '../domain/object-tree'
import { useExistingAssets } from '../ui/use-existing-assets'
import { ExistingAssets } from './ExistingAssets'
import { GroupCoverage } from './GroupCoverage'
import { ChangePlans } from './ChangePlans'
import { ObjectTree, type TreePlace } from './ObjectTree'
import { ListTree, ListChecks } from 'lucide-react'
import { CompanyRollout } from './CompanyRollout'
import { CompanyDesign } from './CompanyDesign'
import { useState, useMemo, type ReactNode } from 'react'
import {
  ArrowRight,
  Bot,
  Building2,
  Database,
  ChevronRight,
  Network,
  Search,
  Target,
  UserRound,
} from 'lucide-react'
import type { Blueprint, BootstrapData } from '../domain/contracts'
import type { Directory } from '../domain/companies'
import type { ManagedProcess } from '../domain/process-catalog'
import { current, type Strategy } from '../domain/strategy'
import { participation } from '../ui/swimlanes'
import { assetLinks, workflowNotes } from '../domain/object-tree'
import { invoiceCollection } from '../domain/collections'
import { useCompanyGoals } from './useCompanyGoals'
import { traceGoals } from '../domain/goal-trace'
import { GoalEvidence } from './GoalEvidence'
import { GoalTrace } from './GoalTrace'
import { CompanyGoals } from './CompanyGoals'
import { CompanyStructure, type DirectoryPlace } from './CompanyStructure'
import { ModelIndex, type IndexPlace } from './ModelIndex'
import './CompanyModel.css'

export type ModelPlace = TreePlace | IndexPlace
type Selection = { term: string; processId: string }
type Props = {
  sharedGoals?:ReturnType<typeof useCompanyGoals>
  workspace?: 'Strategy' | 'People and tools'
  chooseProcess?: (id:string)=>void
  restore?: ModelPlace
  refresh:()=>void
  place?: DirectoryPlace
  rememberPlace: (place: DirectoryPlace | undefined) => void
  directory: Directory
  records: ManagedProcess[]
  blueprints: Blueprint[]
  origins?: BootstrapData['origins']
  plans: Strategy[]
  company: string
  sample: boolean
  selection: Selection
  change: (next: Selection) => void
  follow: (p: ManagedProcess, tab: 'Workflows' | 'Outcomes', place?: ModelPlace) => void
  inspect: (p: ManagedProcess, step?: string, place?: ModelPlace) => void
  strategy: (p: ManagedProcess, b: Blueprint) => ReactNode
  switchCompany: (id: string, processId: string) => void
}

export function CompanyModel({
  sharedGoals,
  workspace,
  chooseProcess,
  refresh,
  restore: initialPlace,
  place,
  rememberPlace,
  directory,
  records,
  blueprints,
  origins,
  plans,
  company,
  sample,
  selection,
  change,
  inspect,
  follow,
  strategy,
  switchCompany,
}: Props) {
  const [restore, setRestore] = useState(initialPlace)
  const [tree, showTree] = useState(!!initialPlace && 'object' in initialPlace)
  const [foundation, showCore] = useState('')
  const [group, compare] = useState(false)
  const [filter, narrow] = useState({query:'',state:'All'})
  const [progress, startProgress] = useState(false)
  const assets=useExistingAssets(sample)
  const entries = useMemo(() => {
    const lookup=indexLocalAssets(assets.items)
    const adoption = new Map(directory.adoptions.map((a) => [a.processId, a]))
    const companies = new Map(directory.companies.map((c) => [c.id, c]))
    const strategies = new Map(plans.map((s) => [s.processId, s]))
    const designs = new Map(blueprints.map((b) => [b.id, b]))
    return records.map((p) => {
      const a = adoption.get(p.id)
      const org = a && companies.get(a.companyId)
      const name = sample
        ? 'Northwind'
        : org
          ? companyLabel(org)
          : a
            ? 'Unknown company'
            : 'Shared & unassigned'
      const b = designs.get(p.blueprintId)
      const s = strategies.get(p.id)
      const valid = !!(b && s && current(s, p, b))
      const collection =
        b &&
        (origins?.[b.id]?.collection ??
          (sample && p.id === 'process-invoice-exception-triage'
            ? invoiceCollection()
            : undefined))
      const links = collection ? assetLinks(collection) : []
      const existing=lookup(p,b,org)
      const reviewer=a?.blueprintId===p.blueprintId ? a.reviewer : undefined
      const terms = [
        reviewer,
        ...existing.map(x=>x.title+' '+x.detail),
        ...links.map((l) => l.asset.name),
        ...p.workflows.map((w) => w.name + workflowNotes(w, b)),
        p.name,
        p.businessArea,
        name,
        org?.entity,
        p.ownerRole,
        s?.objective,
        s?.capability,
        s?.metric,
        ...(valid
          ? (s?.assignments.map(
              (item) => item.owner + ' ' + item.contribution,
            ) ?? [])
          : []),
        ...(b?.nodes.map((n) => n.label) ?? []),
      ]
        .join(' ')
        .toLowerCase()
      return {
        p,
        b,
        s,
        valid,
        existing,terms,reviewer,
        collection,
        links,
        name,
        org,
        companyId: a?.companyId ?? 'shared',
        source: a?.sourceId ?? p.id,
      }
    })
  }, [records, directory, blueprints, plans, sample, origins, assets.items])
  const org = sample ? undefined : directory.companies.find(c => c.id === company)
  const ownGoals = useCompanyGoals(sharedGoals?undefined:org?.id)
  const goals = sharedGoals??ownGoals
  const traces = useMemo(() => traceGoals(org, goals.model, entries), [org, goals.model, entries])
  const { term, processId } = selection
  const query = term.trim().toLowerCase()
  const matches = entries.filter(
    (e) =>
      (!company || e.companyId === company) &&
      (e.terms.includes(query) || traces.get(e.p.id)?.terms.includes(query)),
  )
  const active = matches.find((e) => e.p.id === processId) ?? matches[0]
  const siblings =
    active &&
    entries.filter((e) => e.source === active.source && e.p.id !== active.p.id)
  const plan = active?.valid ? active.s : undefined
  const collection = active?.collection
  const methods = active?.b && participation(active.b, collection)
  const goalPanel=org && (
        <CompanyGoals
          key={org.id}
          company={org}
          goals={goals}
          seed={plan}
          owner={active?.p.ownerRole}
          selected={active?.p.id}
          choose={(id) => {
            if(chooseProcess) return chooseProcess(id)
            change({ term: '', processId: id })
            showTree(false)
            requestAnimationFrame(() => document.getElementById('process-strategy')?.focus())
          }}
          processes={entries.flatMap((e) =>
            e.companyId === company && e.b
              ? [
                  {
                    name: e.p.name,
                    processId: e.p.id,
                    processVersion: e.p.version,
                    blueprintId: e.b.id,
                    blueprintVersion: e.b.version,
                  },
                ]
              : [],
          )}
        />
      )
  if(workspace==='Strategy') return <div className="company-model studio-layer">{goalPanel}</div>
  return (
    <div className={workspace?'company-model studio-layer':'company-model'}>
      {workspace ? <details><summary>Company goals</summary>{goalPanel}</details> : goalPanel}
      <section aria-label="Find a process"
        onChangeCapture={restore ? () => setRestore(undefined) : undefined}
        onClickCapture={restore ? () => setRestore(undefined) : undefined}>
        {!workspace && <div className="model-shortcuts">
          <button aria-pressed={tree} onClick={() => showTree(!tree)}>
            <ListTree />
            Browse model
          </button>
          {!sample && <ExistingAssets update={assets.update} entries={entries} current={active?.p.id}
            visit={(e,step)=>inspect(e.p,step)}/>}
          {!sample && directory.companies.length > 0 && (
            <CompanyStructure
              place={place}
              rememberPlace={rememberPlace}
              companies={directory.companies}
              company={company}
              open={(id) => switchCompany(id, '')}
            />
          )}
          {!sample && directory.companies.length>0 && <GroupCoverage go={switchCompany}/>}
          {org && <ChangePlans key={org.id} company={org.id}/>}
          {org && (
            <button onClick={() => { startProgress(false); showCore(org.id) }}>
              <Database />
              Business Core
            </button>
          )}
          {!sample && directory.companies.length>0 && <button onClick={()=>{ startProgress(true); if(org) showCore(org.id); else compare(true) }}>
            <ListChecks/>Implementation
          </button>}
        </div>}
        {!sample && group && !foundation && <CompanyRollout companies={directory.companies}
          filter={filter} change={narrow} close={()=>compare(false)}
          inspect={id=>{startProgress(true); showCore(id)}}/>}
        {!sample && foundation && directory.companies.some(c=>c.id===foundation) && (
          <CompanyDesign
            refresh={refresh}
            foundation
            progress={progress}
            key={foundation}
            id={foundation}
            compare={directory.companies.length>1 ? ()=>{showCore(''); compare(true)} : undefined}
            close={() => showCore('')}
            open={(id) => {
              showCore('')
              compare(false)
              if (foundation!==company) switchCompany(foundation,id)
              else change({ processId: id, term: '' })
            }}
          />
        )}
        {assets.failed && <small role="status">Local asset references unavailable. Open Existing assets to retry.</small>}
        <label className="model-search">
          <Search />
          <input
            aria-label="Search company model"
            value={term}
            placeholder="Find a goal, process, role or asset"
            onChange={(e) => change({ term: e.target.value, processId: '' })}
          />
        </label>
        {(workspace || tree) && restore && 'object' in restore && !sample &&
          !assets.items && !assets.failed && restore.assignmentId ?
          <p role="status">Restoring the selected assignment…</p> :
          workspace || tree ? (
          <ObjectTree
            local={!sample}
            key={company}
            restore={restore && 'object' in restore ? restore : undefined}
            entries={workspace?entries.filter(e=>e.companyId===company):entries}
            traces={traces}
            companyVersion={org?.version}
            goalsState={org ? goals.failed ? 'failed' : goals.model === undefined ? 'loading' : 'ready' : undefined}
            matches={matches}
            company={company}
            term={term.trim()}
            inspect={inspect}
            workflows={(p,origin) => follow(p, 'Workflows',origin)}
            select={(p) => {
              if(chooseProcess) return chooseProcess(p.id)
              change({ term: '', processId: p.id })
              showTree(false)
            }}
          />
        ) : (
          <ModelIndex sample={sample}
            restore={restore && 'mode' in restore ? restore : undefined}
            matches={matches}
            active={active}
            select={(p) => change({ term, processId: p.id })}
            inspect={inspect}
            workflows={(p,origin) => follow(p, 'Workflows',origin)}
            term={term}
          />
        )}
      </section>
      {workspace ? null : !active ? (
        <section>
          <h2>
            {term ? 'No matching processes' : 'No processes in this selection'}
          </h2>
          {term ? (
            <button onClick={() => change({ term: '', processId: '' })}>
              Clear search
            </button>
          ) : (
            <p>Choose another company or add a process from the portfolio.</p>
          )}
        </section>
      ) : (
        <section aria-label="Strategy and process" tabIndex={-1} id="process-strategy">
          <div className="pf-between">
            <strong>
              <Building2 /> {active.name}
              {active.org?.entity ? ' · ' + active.org.entity : ''}
            </strong>
            {active.b && strategy(active.p, active.b)}
          </div>
          <GoalTrace key={active.p.id} trace={traces.get(active.p.id)}>
            <GoalEvidence inspect={step=>inspect(active.p,step)} entry={active} trace={traces.get(active.p.id)} />
          </GoalTrace>
          {!org && !sample && active.org && <button onClick={() => switchCompany(active.companyId, active.p.id)}>View company goals</button>}
          <div className="model-chain">
            <div>
              <Target />
              <small>Process objective</small>
              <h2>
                {plan?.objective ??
                  (active.s
                    ? 'Earlier revision · review strategy'
                    : 'Set an objective in Strategy')}
              </h2>
              {plan && (
                <p>
                  Target · {plan.metric} · {plan.direction} to {plan.target} ·{' '}
                  {plan.period}
                </p>
              )}
            </div>
            <div>
              <Network />
              <small>Business capability</small>
              <strong>{plan?.capability ?? 'Unconfirmed'}</strong>
            </div>
            <div>
              <UserRound />
              <small>
                {active.p.businessArea} · {active.p.ownerRole}
              </small>
              <strong>{active.p.name}</strong>
              {active.b && (
                <>
                  <div className="model-actions">
                    <button onClick={() => inspect(active.p)}>
                      Open process map <ArrowRight />
                    </button>
                    <button onClick={() => follow(active.p, 'Workflows')}>
                      Review workflows
                    </button>
                    <button onClick={() => follow(active.p, 'Outcomes')}>
                      View outcomes
                    </button>
                  </div>
                  <small>
                    {sample
                      ? 'Sample only'
                      : active.p.workflows.length
                        ? 'Check run history to verify linked workflows.'
                        : 'Local design · No workflow linked'}
                  </small>
                </>
              )}
            </div>
          </div>
          {active.b && (
            <>
              <h3>People and agents</h3>
              {active.b.nodes
                .filter(
                  (n) =>
                    n.kind === 'agent' ||
                    n.kind === 'approval' ||
                    plan?.assignments.some((a) => a.stepId === n.id),
                )
                .map((n) => {
                  const a = plan?.assignments.find((x) => x.stepId === n.id)
                  const Icon = n.kind === 'agent' ? Bot : UserRound
                  return (
                    <button
                      key={n.id}
                      className="model-role"
                      onClick={() => inspect(active.p, n.id)}
                    >
                      <Icon />
                      <span>
                        <strong>{n.label}</strong>
                        {a?.owner || 'Owner unassigned'}
                        {a?.contribution ? ' · ' + a.contribution : ''}
                        {a?.authority && (
                          <small>Authority · {a.authority}</small>
                        )}
                        {a?.quality && <small>Quality target · {a.quality}</small>}
                        {n.kind === 'agent' && a && a.budget !== null && <small>Credit budget per case · {a.budget}</small>}
                        {a?.escalation && (
                          <small>Escalation · {a.escalation}</small>
                        )}
                        <small>
                          Suggested ·{' '}
                          {methods?.get(n.id)?.method ?? 'Review needed'}
                        </small>
                      </span>
                      <ArrowRight />
                    </button>
                  )
                })}
              {!plan?.assignments.length && (
                <p>
                  Use Strategy to assign responsibilities to specific steps.
                </p>
              )}
            </>
          )}
          {active.b && collection && (
            <details
              className="model-assets"
              key={active.p.id + '-' + term}
              open={
                !!term.trim() &&
                active.links.some((l) =>
                  l.asset.name
                    .toLowerCase()
                    .includes(term.trim().toLowerCase()),
                )
              }
            >
              <summary>
                Workflow, app and skills · {collection.name} v
                {collection.revision}
              </summary>
              <p>
                Design dependencies · Select an asset to see its step on the
                map.
              </p>
              {active.links.map(({ type, asset, step }) => {
                const n = active.b?.nodes.find((node) => node.id === step)
                return (
                  <button
                    className="model-role"
                    key={type}
                    disabled={!n}
                    onClick={() => inspect(active.p, step)}
                  >
                    <Network />
                    <span>
                      <small>{type}</small>
                      <strong>{asset.name}</strong>
                      {asset.purpose}
                      <small>
                        {n?.label ?? 'Step missing · Review this design'}
                      </small>
                    </span>
                    <ArrowRight />
                  </button>
                )
              })}
            </details>
          )}
          {!!siblings?.length && (
            <>
              <h3>Other versions of this process</h3>
              {siblings.map((e) => (
                <button
                  className="model-role"
                  key={e.p.id}
                  onClick={() => switchCompany(e.companyId, e.p.id)}
                >
                  <Building2 />
                  <span>
                    <strong>{e.name}</strong>
                    {e.valid && e.s
                      ? e.s.metric + ' · ' + e.s.target + ' · ' + e.s.period
                      : 'No current target'}
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </>
          )}
        </section>
      )}
    </div>
  )
}
