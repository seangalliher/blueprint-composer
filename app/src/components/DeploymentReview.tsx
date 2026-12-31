import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject, type ReactNode } from 'react'
import { companyDraftReference, draftStart, reviewDraftName } from '../domain/studio-draft'
import type { Blueprint } from '../domain/contracts'
import { attemptReview, historyPath, deploymentScope, inspectDesign, revisionKey, type Design } from '../ui/deployment-review'
import type { StudioConnectionStatus } from '../ui/studio-mcp-client'
import { loadProcessHistory } from '../ui/process-catalog-helpers'
import { AttemptReview } from './AttemptReview'
import { ExistingWorkflow, LinkedChecks } from './LinkedChecks'
import { compareLink, linkCheck } from '../ui/linked-checks'
import { WorkflowReadback } from './WorkflowReadback'
import { requestJson } from '../ui/workbench'
import { studioWorkflowIdentity, type ManagedProcess } from '../domain/process-catalog'
import { CollectionDependencies, DeploymentSupport, WorkflowReview } from './CollectionSupport'
import { DeploymentSetup } from './DeploymentSetup'
import { DeploymentSelection } from './DeploymentSelection'
import { reconcileSelection, type LocalReview, type Choice } from '../ui/deployment-selection'
import './DeploymentReview.css'

export interface DeploymentChoices {
  initialChoice?: Choice
  refreshDesigns: (snapshot: LocalReview) => void
  savedLink: (current: ManagedProcess, base: ManagedProcess) => void
  designs: Design[]
  unused: Blueprint[]
  assign: (id: string) => void
  visit: (design: Design) => void
}

type Props = DeploymentChoices & {
  status: StudioConnectionStatus | null
  selected: string
  ready: boolean
  disabled: boolean
  author: (design: Design & { blueprint: Blueprint }, lost: () => void) => ReactNode
}

export function DeploymentReview(props: Props) {
  const { designs, status, selected, ready, disabled, unused, assign } = props
  const [choices, choose] = useState<Choice[]>(()=>props.initialChoice ? [props.initialChoice] : [])
  const [query, search] = useState('')
  const [loading, setLoading] = useState(false)
  const [notice, announce] = useState('')
  const scope = deploymentScope(status, selected, ready)
  const searchBox=useRef<HTMLInputElement>(null)
  const cards=useRef(new Map<string, HTMLElement>())
  const pendingFocus=useRef('')
  useLayoutEffect(()=>{
    const card=cards.current.get(pendingFocus.current)
    pendingFocus.current=''
    if(card){
      card.focus({preventScroll:true})
      card.scrollIntoView({block:'nearest'})
    }
  },[choices])
  function changed(snapshot:LocalReview,active='') {
    const result=reconcileSelection(choices,designs,snapshot)
    if(!result.removed.length && !result.revised.length) return false
    props.refreshDesigns(snapshot)
    const messages=result.removed.map(item=>item.name+' · '+item.reason)
    if(messages.length) announce(messages.slice(0,3).join('. ')+
      (messages.length>3?' and '+(messages.length-3)+' more':'')+
      '. Removed from this selection. Check the company before selecting again.')
    pendingFocus.current=result.revised.includes(active)?active:result.revised[0] ?? ''
    if(!pendingFocus.current) searchBox.current?.focus()
    choose(result.choices)
    return true
  }
  function reselect(design:Design) {
    const {id,name}=design.process
    pendingFocus.current=id
    choose(old=>old.map(c=>c.id===id ? {id,name,pin:revisionKey(design)} : c))
  }
  const terms=query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const shown = designs.filter(({process, company, entity, blueprint, origin}) => {
    const text=[company, entity, process.name, process.businessArea, blueprint?.name, origin?.collection?.name,
      blueprint && draftStart(blueprint).label]
      .join(' ').toLowerCase()
    return terms.every(term=>text.includes(term))
  })
  const visible=new Set(shown.map(d=>d.process.id))
  const hidden=choices.filter(choice=>!visible.has(choice.id)).length
  const remove = (id: string) => choose(old => old.filter(c => c.id !== id))
  return <section aria-label="Blueprint selection" className="deploy-review">
    <div><h3>Choose process blueprints</h3>
      <p>Select designs for this session. Review and confirm each draft separately.</p></div>
    <DeploymentSelection designs={designs} choices={choices} restore={choose} disabled={disabled} busy={loading} lock={setLoading}/>
    <input ref={searchBox} className="deploy-search" type="search" aria-label="Find a blueprint or company" placeholder="Search by company, entity code or process"
      value={query} onChange={e => search(e.target.value)} />
    {terms.length>0 && <div className="deploy-filter">
      <p role="status">{shown.length} of {designs.length} shown{hidden>0 && <strong> · {hidden} selected outside these results</strong>}</p>
      <button type="button" className="button button-secondary" onClick={()=>{search('');searchBox.current?.focus()}}>Clear search</button>
    </div> }
    <div className="deploy-options">
      {shown.map(d => <label key={d.process.id}>
        <input type="checkbox" disabled={disabled || loading} checked={choices.some(c => c.id === d.process.id)}
          onChange={e => e.target.checked
            ? choose(old => [...old, {id:d.process.id, name:d.process.name, pin:revisionKey(d)}])
            : remove(d.process.id)} />
        <span><strong>{d.process.name}</strong><small>{d.company} · {d.process.businessArea} · {d.origin?.credits.length ? 'Library' : 'Local'}{d.blueprint && ' · v' + d.blueprint.version + ' · ' + draftStart(d.blueprint).label}</small></span>
      </label>)}
      {!shown.length && <p>{designs.length ? 'No matching processes.' : 'Save a process first or assign a library design below.'}</p>}
    </div>
    {unused.length > 0 && <details><summary>Designs without a process ({unused.length})</summary>
      <p>Assign an owner and a process before review. This opens a separate design and ends this selection.</p>
      {unused.map(b => <button className="button button-secondary" type="button" disabled={disabled} key={b.id} onClick={() => assign(b.id)}>Assign {b.name} · v{b.version}</button>)}
    </details>}
    {notice && <p role="alert">{notice} <button type="button" onClick={()=>announce('')}>Dismiss</button></p>}
    {!!choices.length && <ReviewSet key={JSON.stringify([scope,choices])} {...props}
      disabled={disabled || loading} choices={choices} enabled={!!scope} remove={remove} reselect={reselect} cards={cards} changed={changed}/>}
  </section>
}

type CheckSelection = (snapshot:LocalReview,active?:string)=>boolean

async function readLocalDesigns(signal:AbortSignal):Promise<LocalReview> {
  const [directory,records,boot]=await Promise.all([
    requestJson<LocalReview['directory']>('/api/companies',{signal}),
    requestJson<LocalReview['records']>('/api/process-catalog',{signal}),
    requestJson<LocalReview['boot']>('/api/bootstrap',{signal}),
  ])
  return {directory,records,boot}
}

function ReviewSet({ choices, designs, enabled, status, selected, remove, author, visit, disabled, savedLink, reselect, cards, changed }: Props & {
  changed: CheckSelection
  choices: Choice[]
  enabled: boolean
  remove: (id:string) => void
  reselect: (design:Design) => void
  cards: RefObject<Map<string, HTMLElement>>
}) {
  const [active, select] = useState('')
  const [comparison, resetComparison] = useState(0)
  const [check,setCheck]=useState<'checking'|'failed'|'done'>()
  const finishCheck=useEffectEvent((snapshot:LocalReview)=>{
    if(!changed(snapshot)) setCheck('done')
    else setCheck(undefined)
  })
  useEffect(()=>{
    if(check!=='checking') return
    const controller=new AbortController()
    void readLocalDesigns(controller.signal).then(snapshot=>{
      if(!controller.signal.aborted) finishCheck(snapshot)
    }).catch(()=>{if(!controller.signal.aborted) setCheck('failed')})
    return ()=>controller.abort()
  },[check])
  const checking=check==='checking'
  const env = status?.environment
  const items = choices.map(c => {
    const d = designs.find(d => d.process.id === c.id)
    return { c, d, review:d && inspectDesign(d, c.pin, status?.signedIn ? env?.id : undefined) }
  })
  const recorded = items.filter(item => item.review?.receipts.length).length
  const proposed = items.filter(item => item.review?.start?.reason).length
  const scope = deploymentScope(status, selected, enabled)
  const links = scope && env?.type?.toLowerCase() === 'sandbox' && status?.signInKey && items.length > 1
    ? items.flatMap(({ d, review }) => d && review ? review.receipts.map(link => ({
        link, design: d, request: linkCheck(d, link, env.id, status.signInKey!),
      })) : [])
    : []
  return <>
    <div className="deploy-summary">
      <strong>{choices.length} selected</strong>
      {!active && <button type="button" className="button button-secondary" disabled={disabled || checking}
        onClick={()=>setCheck('checking')}>Check local designs</button>}
      {!active && check && <span role="status">{checking?'Checking all selected designs…':
        check==='failed'?'Could not check all local designs. Try again.':
        'No further local changes found. Existing review requirements still apply.'}</span>}
      {proposed>0 && <span>Design only · {proposed} with automatic starts</span>}
      <span>{status?.signedIn && env ? 'Studio · '+env.name+' · '+(env.type ?? 'Unknown type') : 'Local planning'}</span>
      {status?.signedIn && env && <>
        <span>{recorded} of {items.length} linked here</span>
        <small>Connected ID · {env.id}</small>
      </>}
    </div>
    {!enabled && <p role="status">{env && status?.signedIn && selected && env.id !== selected
      ? 'The selection has changed. Choose Use environment above to switch. Links still refer to '+env.name+'.'
      : 'Review locally. To continue in Studio, choose a non-default sandbox or developer environment above and check readiness and maker access.'}</p>}
    {enabled && <p>Reviewing as {status?.account}. Check Studio history before retrying an interrupted operation.</p>}
    {items.length>1 && !items.some(item=>item.c.id===active && enabled && !item.review?.blocked) && <AttemptReview
      key={JSON.stringify([selected,status?.signInKey,env?.id,items.map(({d})=>d && revisionKey(d))])}
      items={items} disabled={disabled} environment={scope ? env?.id : undefined}/>}
    {scope && links.length > 0 && <LinkedChecks
      key={JSON.stringify([comparison,items.map(({d}) => d && revisionKey(d)), links.map(({link}) => link)])}
      selected={items.map(({c,d}) => ({
        id: c.id, name: d?.process.name ?? c.name, company: d?.company,
        state: !d ? 'unavailable' : revisionKey(d) !== c.pin ? 'changed' : 'current',
      }))}
      locate={id => {
        const card = cards.current.get(id)
        card?.focus({ preventScroll: true })
        card?.scrollIntoView({ block: 'start' })
      }}
      rows={links} scope={scope} disabled={disabled}/>}
    <DeploymentSupport disabled={disabled || !!active} target={enabled && env?.type?.toLowerCase()==='sandbox' && status?.signInKey &&
      items.some(({d})=>d?.origin?.collection)
      ? {environmentId:env.id,signInKey:status.signInKey} : undefined}>
    {items.map(({c,d,review}) => {
      if (!d || !review) return <p key={c.id}>{c.name} is unavailable. <button disabled={disabled} onClick={() => remove(c.id)}>Remove</button></p>
      const { process:p, blueprint:b, origin, company } = d
      const collection = origin?.collection
      const { receipts, controls, agents, blocked, start } = review
      const canOpen = enabled && !blocked && !!b
      return <section key={p.id} className="deploy-item" aria-label={p.name} tabIndex={-1}
        ref={card => {
          if (card) cards.current.set(p.id, card)
          else cards.current.delete(p.id)
        }}>
        {c.changes && <div className="deploy-check">
          <strong>{c.pin==='outdated'?'Changed during review':'Changed since saving'}</strong>
          <ul>{c.changes.map(change=><li key={change}>{change}</li>)}</ul>
        </div>}
        <div className="deploy-heading">
          <div><small>{company} · {p.ownerRole}</small>
            {d.companyVersion && <small>Company v{d.companyVersion} · {d.entity ? 'Legal entity '+d.entity : 'No ERP mapping'}</small>}<h4>{p.name}</h4></div>
          <small>Process v{p.version} · {b ? 'Blueprint v'+b.version : 'Missing design'}</small>
        </div>
        {b && d.companyId!=='shared' && d.companyVersion && revisionKey(d)===c.pin &&
          <DeploymentSetup key={JSON.stringify([c.pin,selected,status?.signInKey,status?.signedIn,env?.id])}
            selection={{company:d.companyId,version:d.companyVersion,entity:d.entity ?? '',
              process:p.id,processVersion:p.version,blueprint:b.id,revision:b.version,
              environment:status?.signedIn && env?.id===selected ? selected : undefined}}/>}
        {start && <p>Workflow start · {start.label}{start.reason && ' · Design only'}</p>}
        {b && !blocked && !receipts.length && companyDraftReference(p.id) && <p>Proposed Studio name · {reviewDraftName(p, b.version)}</p>}
        <details>
          <summary>{agents.length} agent {agents.length===1?'step':'steps'} · {controls.length} {controls.length===1?'control':'controls'} to review{collection && ' · '+collection.name+' v'+collection.revision}</summary>
          {!blocked && <p>Check each proposed advisory step during workflow validation.</p>}
          <ul>{[...agents,...controls].map(n => <li key={n.id}>{n.lane} · {n.label} ({n.kind})</li>)}</ul>
          {collection && <>
            <strong>Dependencies to arrange separately</strong>
            <p>Independent reviewer · {collection.assets.workflow.reviewer}</p>
            <p>App owner · {collection.assets.app.ownerRole || 'Unassigned'}</p>
            <CollectionDependencies assets={collection.assets} blueprint={b}/>
            <p>Company setup, standalone agents, apps and skills require separate review. This action installs none of them.</p>
          </>}
        </details>
        {receipts.map(w => {
          const identity = studioWorkflowIdentity(w.url)
          return <div className="deploy-receipt" key={JSON.stringify([w.url,revisionKey(d),w.serviceRevision])}>
            <p>Recorded {w.lifecycle} · {w.name} · Blueprint v{w.blueprintVersion}
              {b?.version !== w.blueprintVersion && ' (different revision)'} · {w.verification}
              {w.serviceRevision && ' · Studio revision '+w.serviceRevision}</p>
            {enabled && env?.type?.toLowerCase() === 'sandbox' && status?.signInKey &&
              identity && b && p.blueprintId === b.id && w.verification === 'service-verified' &&
              (d.companyId === 'shared' || d.companyVersion !== undefined) &&
              <WorkflowReadback processId={p.id} disabled={disabled}
                onRead={items.length>1 ? ()=>resetComparison(n=>n+1) : undefined}
                continuation={items.length===1 && c.pin===revisionKey(d) ? report=>
                  compareLink({design:d,link:w,request:linkCheck(d,w,env.id,status.signInKey!)},report)==='Matches saved link'
                    ? <ExistingWorkflow link={w}/> : null : undefined}
                workflow={{name:w.name, stage:w.lifecycle, version:w.blueprintVersion, current:b.version === w.blueprintVersion,
                  verification:w.verification, serviceRevision:w.serviceRevision,
                  environment:identity.environmentId, workflowId:identity.workflowId}}
                deployment={{company:d.companyId === 'shared' ? null : {id:d.companyId,version:d.companyVersion!},
                  environmentId:env.id, signInKey:status.signInKey, processVersion:p.version,
                  blueprintId:b.id, blueprintVersion:b.version}} />}
          </div>
        })}
        {blocked && (start?.reason || !receipts.length || c.pin !== revisionKey(d)) && <p>{blocked}</p>}
        {b && b.id===p.blueprintId && c.pin!==revisionKey(d) && (d.companyId==='shared' || !!d.companyVersion) &&
          <div className="deploy-check">
            <small>Check the company, owner, linked workflows and versions above. Changing the selection closes any open review. No Studio draft is created.</small>
            <button className="button button-secondary" type="button" disabled={disabled}
              onClick={()=>reselect(d)}>Select current revision</button>
          </div>}
        {canOpen && <WorkflowReview><button className="button button-primary" type="button" disabled={disabled || checking} aria-expanded={active===p.id}
          onClick={() => {setCheck(undefined);select(active===p.id ? '' : p.id)}}>{active===p.id?'Close review':'Review in Studio'}</button></WorkflowReview>}
        {blocked && <button className="button button-secondary" type="button" disabled={disabled} onClick={() => visit(d)}>Open process</button>}
        {canOpen && b && active===p.id && <CheckHistory changed={(snapshot,id)=>{
          if(!changed(snapshot,id)) return false
          select('')
          return true
        }} design={{...d,blueprint:b}} author={author} environment={env!.id} savedLink={savedLink}/>}
      </section>
    })}
    </DeploymentSupport>
  </>
}

function CheckHistory({design, author, environment, savedLink, changed}: {
  changed: CheckSelection
  environment:string; savedLink: Props['savedLink']; design: Design & {blueprint: Blueprint}; author: Props['author']}) {
  const [state, setState] = useState<'checking'|'clear'|'failed'|'inspect'|'detached'|'unavailable'>('checking')
  const [receipt, lookup] = useState<'idle'|'loading'|'missing'|'error'>('idle')
  const {process:p,blueprint:b} = design
  useEffect(() => {
    if (receipt !== 'loading') return
    const controller = new AbortController()
    void requestJson<ManagedProcess[]>('/api/process-catalog', { signal:controller.signal }).then(records => {
      if (controller.signal.aborted) return
      const current = records.find(record => record.id === p.id)
      if (!current || current.blueprintId !== b.id || current.version < p.version) return lookup('error')
      const linked = current.workflows.some(w =>
        studioWorkflowIdentity(w.url)?.environmentId === environment.toLowerCase() &&
        w.verification === 'service-verified' && w.blueprintVersion === b.version)
      if (!linked || current.version === p.version) return lookup('missing')
      lookup('idle')
      savedLink(current,p)
    }).catch(() => { if (!controller.signal.aborted) lookup('error') })
    return () => controller.abort()
  }, [receipt,p,b,environment,savedLink])
  const checked=useEffectEvent((snapshot:LocalReview)=>{
    if(!changed(snapshot,p.id)) setState('clear')
  })
  useEffect(() => {
    if (state !== 'checking') return
    const controller = new AbortController()
    void loadProcessHistory(p.id,11,controller.signal).then(history => {
      if (controller.signal.aborted) return
      const review=attemptReview(p,history,environment)
      if(review!=='clear') return setState(review==='incomplete'?'failed':review==='active' || review==='uncertain'?'inspect':review)
      void readLocalDesigns(controller.signal).then(snapshot=>{
        if(!controller.signal.aborted) checked(snapshot)
      }).catch(()=>{if(!controller.signal.aborted) setState('unavailable')})
    }).catch(() => { if (!controller.signal.aborted) setState('failed') })
    return () => controller.abort()
  }, [p,state,environment])
  if (state==='clear') return author(design,()=>setState('inspect'))
  if (state==='checking') return <p role="status">Checking saved attempts and local design…</p>
  if (state==='unavailable') return <div>
    <p role="alert">Could not check the local design. Studio review is paused.</p>
    <button className="button button-secondary" onClick={()=>setState('checking')}>Retry local check</button>
  </div>
  return <div>
    <p role="alert">{state==='failed' ? 'Could not verify the complete draft history.' :
      state==='detached' ? 'A saved draft has no matching link. Inspect the existing workflow in Studio before creating another.' :
      'Draft creation is unconfirmed. Check the process and Studio before attempting another draft.'}</p>
    {(state==='inspect' || state==='detached') && <>
      <button type="button" className="button button-secondary" disabled={receipt==='loading'}
        onClick={()=>lookup('loading')}>Refresh saved link</button>
      <p role="status">{receipt==='loading' ? 'Checking local records…'
        : receipt==='missing' ? 'No new verified link here yet. A draft may still exist in Studio. Check history before retrying.'
        : receipt==='error' ? 'Could not confirm this process revision. Reload the portfolio and check history.'
        : 'Look for a verified link saved locally for this blueprint and environment. This sends no Studio request.'}</p>
    </>}
    <a href={historyPath(design)}>Open process history</a>
    {state==='failed' && <button className="button button-secondary" onClick={()=>setState('checking')}>Check history again</button>}
  </div>
}
