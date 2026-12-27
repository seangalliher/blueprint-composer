import {
  type ReactNode,
  useState,
  useRef,
  useLayoutEffect,
  useEffect,
  useMemo,
} from 'react'
import {
  Bot,
  Blocks,
  Workflow,
  UserRound,
  GraduationCap,
  ArrowLeft,
  ChevronRight,
} from 'lucide-react'
import { AssignmentEvidence } from './ProcessComponents'
import { componentKey, indexObjects, matchingObjects, modelGroups, workflowAlignment, type WorkflowAlignment, type ModelGroup, type TreeEntry } from '../domain/object-tree'
import type { ManagedProcess } from '../domain/process-catalog'
import type { GoalTrace as Trace } from '../domain/goal-trace'
import { ProcessPurpose } from './ProcessPurpose'
import { GoalTrace } from './GoalTrace'
import { current, gaps } from '../domain/strategy'
import { requestJson } from '../ui/workbench'
import { studioWorkflowIdentity } from '../domain/process-catalog'
import { mapKey, mapStatus, mapSummary, type MapSummary } from '../domain/workflow-baseline'
import './ObjectTree.css'

type Coverage=ReturnType<typeof mapStatus> | 'All maps'
type MapIndex=Map<string,MapSummary>
function useMapIndex(company:string|undefined) {
  const [data,set]=useState<{company:string;index:MapIndex|null}>()
  useEffect(()=>{
    if(!company)return
    const controller=new AbortController()
    const {signal}=controller
    requestJson<unknown>('/api/workflow-baselines/company/'+encodeURIComponent(company),{signal})
      .then(raw=>{
        const rows=mapSummary.array().parse(raw)
        const index=new Map(rows.map(r=>[mapKey(r.target),r]))
        if(index.size!==rows.length || rows.some(r=>r.target.company!==company))throw Error()
        if(!signal.aborted)set({company,index})
      })
      .catch(()=>{if(!signal.aborted)set({company,index:null})})
    return ()=>controller.abort()
  },[company])
  return company && data?.company===company ? data.index : undefined
}

export function AgentResponsibility({ entry, step }: { entry: TreeEntry; step?: string }) {
  const { b, p, s } = entry
  if (!b || !step || !b.nodes.some(n => n.id === step && n.kind === 'agent')) return null
  if (s && (!entry.valid || !current(s, p, b)))
    return <p>Review the agent assignment for this revision.</p>
  const assignment = s?.assignments.find(a => a.stepId === step)
  return (
    <div className="agent-responsibility">
      <strong>Accountable role · {assignment?.owner || 'Unassigned'}</strong>
      {assignment?.contribution && <span>Agent objective · {assignment.contribution}</span>}
      {assignment?.escalation && <span>Escalation · {assignment.escalation}</span>}
      {gaps(assignment, true) && <small>Complete this assignment in Strategy on the process map.</small>}
      {assignment && (
        <details>
          <summary>Design limits and targets</summary>
          <div>Authority · {assignment.authority || 'Unspecified'}</div>
          <div>Quality target · {assignment.quality || 'Unspecified'}</div>
          <div>Credit budget per case · {assignment.budget ?? 'Unspecified'}</div>
          <small>These are design goals. Verify permissions and actual usage separately.</small>
        </details>
      )}
    </div>
  )
}

function symbol(kind: string) {
  if(kind.startsWith('Existing '))return kind==='Existing agent'?Bot:kind==='Existing app'?Blocks:
    kind==='Existing cowork task'?Workflow:GraduationCap
  if (kind === 'Agent' || kind === 'Agent step' || kind==='Initiating agent' || kind==='Referenced agent') return Bot
  if (kind === 'Workflow' || kind === 'Linked workflow' || kind==='Cowork task') return Workflow
  if (kind === 'App' || kind==='Referenced app') return Blocks
  if (kind === 'Skill' || kind === 'Business skill' || kind==='Referenced skill') return GraduationCap
  return UserRound
}
type Scope = 'All workflows' | 'Needs review' | 'Current target'
export type TreePlace = { activityDate?:string; step?:string; assignmentId?:string; group:ModelGroup; scope?:Scope; coverage?:Coverage; workflowUrl?:string; object:string; process:string; branch:string }

type Props = {
  local?:boolean
  companyVersion?:number
  goalsState?: 'loading' | 'failed' | 'ready'
  restore?: TreePlace
  traces: Map<string, Trace>
  entries: TreeEntry[]
  company: string
  matches: TreeEntry[]
  term: string
  select: (p: ManagedProcess) => void
  inspect: (p: ManagedProcess, step: string | undefined, place: TreePlace) => void
  workflows: (p: ManagedProcess, place: TreePlace) => void
}
// Keep the native disclosure keyboard behavior without mounting hidden branches.
function Branch({
  initial,
  title,
  children,
}: {
  initial: boolean
  title: ReactNode
  children: () => ReactNode
}) {
  const [expanded, setExpanded] = useState(initial)
  return (
    <details
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>{title}</summary>
      {expanded && children()}
    </details>
  )
}

export function ObjectTree(props: Props) {
  const [group, choose] = useState<ModelGroup>(props.restore?.group ?? 'All')
  const [filter, setFilter] = useState<Scope>(props.restore?.scope ?? 'All workflows')
  const show = group === 'Workflows' && !!props.goalsState
  const scope = show ? filter : 'All workflows'
  const [selected,setCoverage]=useState<Coverage>(props.restore?.coverage ?? 'All maps')
  const index=useMapIndex(show && props.companyVersion ? props.company : undefined)
  const coverage=show && index ? selected : 'All maps'
  return (
    <div className="company-objects" role="region" aria-label="Company Model">
      <label className="model-group">Show in each process
        <select value={group} onChange={event => choose(event.target.value as ModelGroup)}>
          <option value="All">All roles and assets</option>
          {Object.keys(modelGroups).map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      {show && <label className="model-group">Business alignment
        <select value={scope} onChange={event => setFilter(event.target.value as Scope)}>
          <option>All workflows</option>
          <option>Needs review</option>
          <option>Current target</option>
        </select>
      </label>}
      {show && index && <label className="model-group">Local blueprint maps
        <select value={coverage} onChange={e=>setCoverage(e.target.value as Coverage)}>
          <option>All maps</option>
          <option>Map saved</option>
          <option>Earlier map</option>
          <option>No saved map</option>
        </select>
      </label>}
      {show && index===null && <p role="status">Saved map status unavailable. The workflow links are still available.</p>}
      {show && props.goalsState !== 'ready' && <p role="status">{props.goalsState === 'failed'
        ? 'Alignment unavailable. Retry in company goals.' : 'Checking company targets…'}</p>}
      {scope !== 'All workflows' && props.goalsState !== 'ready' ? null :
        <ModelBranches key={JSON.stringify([props.term, group, scope, coverage])} {...props} index={index} coverage={coverage} group={group} scope={scope} />}
    </div>
  )
}

function ModelBranches({
  group, scope, goalsState, index, coverage, companyVersion, local,
  restore,
  traces,
  entries,
  company,
  matches,
  term,
  select,
  inspect,
  workflows,
}: Props & { group: ModelGroup; scope:Scope; coverage:Coverage; index?:MapIndex|null }) {
  const { objects, processes } = useMemo(
    () => indexObjects(entries, company),
    [entries, company],
  )
  const alignment = useMemo(() => {
    const status = new Map<string, Map<string, WorkflowAlignment>>()
    if (group === 'Workflows' && goalsState === 'ready') {
      for (const o of objects.values()) {
        if (o.kind !== 'Linked workflow') continue
        status.set(o.id, new Map(o.uses.map(use => [use.entry.p.id, workflowAlignment(use, traces.get(use.entry.p.id))])))
      }
    }
    return status
  }, [objects, group, goalsState, traces])
  const summaries=useMemo(()=>{
    const labels=new Map<string,Map<string,{status:Coverage;description:string}>>()
    if(!index || !companyVersion)return labels
    for(const o of objects.values()){
      if(o.kind!=='Linked workflow')continue
      for(const {entry:{p,b,companyId},source} of o.uses) {
        if(!source || companyId!==company || !b)continue
        const identity=studioWorkflowIdentity(source.url)
        if(!identity)continue
        const record=index.get(mapKey({company,process:p.id,blueprint:b.id,linkedAt:source.linkedAt,...identity}))
        const status=mapStatus(record,{companyVersion,processVersion:p.version,blueprintVersion:b.version})
        const description=record ? status+' · '+record.steps+(record.steps===1?' step':' steps')+
          ' · Read '+new Date(record.checkedAt).toLocaleDateString() : status
        if(!labels.has(o.id))labels.set(o.id,new Map())
        labels.get(o.id)!.set(p.id,{status,description})
      }
    }
    return labels
  },[objects,index,company,companyVersion])
  const [origin] = useState(() => {
    if (restore?.group!==group || !matches.some(e=>e.p.id===restore.branch) ||
      !processes.get(restore.branch)?.some(o=>o.id===restore.object)) return
    const uses=objects.get(restore.object)?.uses.filter(u=>u.entry.p.id===restore.process &&
      u.assignmentId===restore.assignmentId && (!('step' in restore) || u.step===restore.step))
    if (uses?.length===1) return {...restore,step:uses[0].step}
  })
  const branch = useRef(origin?.branch ?? '')
  const activity=useRef(new Map<string,string>())
  function activityKey(process:string,step?:string,assignmentId?:string){
    return JSON.stringify([selected,process,step,assignmentId])
  }
  const [selected, pick] = useState(origin?.object ?? '')
  const active = objects.get(selected)
  const processCount=new Set(active?.uses.map(u=>u.entry.p.id)).size
  const previous = useRef<HTMLButtonElement | null>(null)
  const back = useRef<HTMLButtonElement | null>(null)
  const restoredUse=useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    if (selected) (restoredUse.current ?? back.current)?.focus()
    else previous.current?.focus()
  }, [selected])
  const filtered = new Map<string, ReturnType<typeof matchingObjects>>()
  const areas = new Map<string, TreeEntry[]>()
  for (const e of matches) {
    const linked = processes.get(e.p.id)
    if (!linked) continue
    const visible = matchingObjects(linked, group).filter(o => {
      if(coverage!=='All maps' && summaries.get(o.id)?.get(e.p.id)?.status!==coverage)return false
      if (scope === 'All workflows') return true
      const status = alignment.get(o.id)?.get(e.p.id)
      return !!status && (scope === 'Current target' ? status === 'Current target' : status !== 'Current target')
    })
    if (!visible.length) continue
    filtered.set(e.p.id, visible)
    if (!areas.has(e.p.businessArea)) areas.set(e.p.businessArea, [])
    areas.get(e.p.businessArea)!.push(e)
  }
  return (
    <div>
      <div hidden={!!active}>
        <p role="status">{filtered.size === 0 ? 'No matching processes.' :
          filtered.size + (filtered.size === 1 ? ' matching process' : ' matching processes')}</p>
        {scope !== 'All workflows' && <p>Linked workflows only. A current target connects this use to a company key result. It does not prove impact.</p>}
        {coverage!=='All maps' && <p>Saved maps describe the last Studio read. Earlier maps predate a local revision. Open the workflow to compare with Studio.</p>}
        {filtered.size > 0 && <small>Counts show how many processes use each item.</small>}
        {[...areas].map(([area, rows]) => (
          <Branch
            key={area}
            initial={rows.some(e=>e.p.id===origin?.branch) || areas.size === 1 || ((!!term || group !== 'All') && areas.size <= 10)}
            title={
              <>
                {area} · {rows.length}
              </>
            }
          >
            {() =>
              rows.map(({ p, name }) => (
                <Branch
                  key={p.id}
                  initial={
                    p.id === origin?.branch || rows.length === 1 || ((!!term || group !== 'All') && filtered.size <= 10)
                  }
                  title={
                    <>
                      {p.name}
                      <small>{name}</small>
                    </>
                  }
                >
                  {() => (
                    <>
                      <button onClick={() => select(p)}>
                        Show process details
                        <ChevronRight />
                      </button>
                      {filtered.get(p.id)?.map((o) => {
                        const Icon = symbol(o.kind)
                        return (
                          <button
                            key={o.id}
                            ref={origin?.branch===p.id && o.id===origin.object ? previous : undefined}
                            onClick={(event) => {
                              branch.current = p.id
                              previous.current = event.currentTarget
                              pick(o.id)
                            }}
                          >
                            <Icon />
                            <span>
                              <small>{o.kind}</small>
                              {o.title}
                              {alignment.has(o.id) && <small>{alignment.get(o.id)?.get(p.id)}</small>}
                              {summaries.get(o.id)?.has(p.id) && <small>{summaries.get(o.id)?.get(p.id)?.description}</small>}
                              {o.kind === 'Agent owner' && <small>{o.uses[0].detail}</small>}
                            </span>
                            <b aria-label={'Used by ' + new Set(o.uses.map(u=>u.entry.p.id)).size}>
                              {new Set(o.uses.map(u=>u.entry.p.id)).size}
                            </b>
                          </button>
                        )
                      })}
                    </>
                  )}
                </Branch>
              ))
            }
          </Branch>
        ))}
      </div>
      {active && (
        <div>
          <button ref={back} onClick={() => pick('')}>
            <ArrowLeft />
            Back to model
          </button>
          <h2 className="object-title">{active.title}</h2>
          <small>
            {active.kind} · Used by {processCount}{' '}
            {processCount === 1 ? 'process' : 'processes'}
          </small>
          {active.uses.map(({ entry, detail, workflow, step, missing, priorRevision, source, assignmentId }) => (
            <div className="object-use" key={JSON.stringify([entry.p.id,step])}
              ref={origin?.object===active.id && (origin.assignmentId || origin.activityDate!==undefined) &&
                origin.process===entry.p.id && origin.step===step &&
                origin.assignmentId===assignmentId ? restoredUse : undefined}
              tabIndex={-1} role="group" aria-label={entry.name+' · '+entry.p.name+' · '+(entry.b?.nodes.find(n=>n.id===step)?.label ?? 'Whole process')}>
              <small>
                {entry.name} · {entry.p.businessArea}
              </small>
              <strong>{entry.p.name}</strong>
              <small>Process v{entry.p.version} · {entry.b?'Blueprint v'+entry.b.version:'Blueprint unavailable'}</small>
              <p>{detail}</p>
              {alignment.has(active.id) && <small>{alignment.get(active.id)?.get(entry.p.id)} · Process owner · {entry.p.ownerRole}</small>}
              {summaries.get(active.id)?.has(entry.p.id) && <small>{summaries.get(active.id)?.get(entry.p.id)?.description}</small>}
              {priorRevision || missing ? (
                <small>Current goals are unconfirmed for this {priorRevision ? 'workflow revision' : 'missing step'}.</small>
              ) : (
                <>
                  {['Agent', 'Agent step', 'Agent owner'].includes(active.kind) && (
                    <AgentResponsibility entry={entry} step={step} />
                  )}
                  <GoalTrace trace={traces.get(entry.p.id)} />
                  <ProcessPurpose p={entry.p} b={entry.b} plan={entry.s} />
                  {local && entry.companyId!=='shared' && entry.b && <AssignmentEvidence
                    key={JSON.stringify([entry.p.version,entry.b.id,entry.b.version,assignmentId])}
                    scope={{company:entry.companyId,source:entry.p.id,version:entry.p.version,
                      blueprint:entry.b.id,revision:entry.b.version}}
                    initial={origin?.object===active.id && origin.process===entry.p.id && origin.step===step &&
                      origin.assignmentId===assignmentId ? origin.activityDate : undefined}
                    remember={date=>{
                      const key=activityKey(entry.p.id,step,assignmentId)
                      if(date===undefined) activity.current.delete(key)
                      else activity.current.set(key,date)
                    }}
                    id={componentKey(entry.companyId,active.id,assignmentId)} step={step}/>}
                </>
              )}
              <button onClick={() => select(entry.p)}>
                Show process details
              </button>
              {workflow && step && !missing && !priorRevision && <button onClick={() => inspect(entry.p,step,{
                activityDate:activity.current.get(activityKey(entry.p.id,step,assignmentId)),
                group, scope, coverage, step, assignmentId, object:active.id, process:entry.p.id, branch:branch.current,
              })}>Show workflow step on map<ChevronRight /></button>}
              {missing ? (
                <p>Referenced step unavailable</p>
              ) : (
                <button
                  onClick={() => {
                    const place:TreePlace = {activityDate:activity.current.get(activityKey(entry.p.id,step,assignmentId)),
                      group, scope, coverage, step, assignmentId, object:active.id, process:entry.p.id, branch:branch.current}
                    if (workflow) workflows(entry.p, source && active.kind!=='Linked workflow' ? {...place,workflowUrl:source.url} : place)
                    else inspect(entry.p, step, place)
                  }}
                >
                  {workflow
                    ? source && active.kind!=='Linked workflow' ? 'Open '+source.name : 'Review linked workflows'
                    : step
                      ? 'Show on process map'
                      : 'Open process map'}
                  <ChevronRight />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
