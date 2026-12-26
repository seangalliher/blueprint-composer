import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { companyLabel, type Company } from '../domain/companies'
import type { Blueprint } from '../domain/contracts'
import { currentState, type CurrentState } from '../domain/current-state'
import { studioWorkflowIdentity, type ManagedProcess, type WorkflowLink } from '../domain/process-catalog'
import { baseline, differences, type Baseline } from '../domain/workflow-baseline'
import { fetchStudioConnectionStatus } from '../ui/studio-mcp-client'
import { requestJson } from '../ui/workbench'
import { MapHandoff } from './MapHandoff'
import { CurrentStateMap } from './CurrentStateMap'

export function WorkflowBaselines({company,process,blueprint,link}:{
  company:Company;process:ManagedProcess;blueprint:Blueprint;link:WorkflowLink
}) {
  const [rows,show]=useState<Baseline[]>()
  const [selection,choose]=useState('')
  const [preview,display]=useState<{map:CurrentState;ticket:string}>()
  const [forget,confirm]=useState(false)
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const request=useRef<AbortController|null>(null)
  useEffect(()=>()=>request.current?.abort(),[])
  const identity=studioWorkflowIdentity(link.url)
  if(!identity)return null
  const target={company:company.id,companyVersion:company.version,process:process.id,processVersion:process.version,
    blueprint:blueprint.id,blueprintVersion:blueprint.version,...identity,linkedAt:link.linkedAt}
  const head=rows?.[0]
  const old=rows?.find(row=>row.id===selection) ?? head
  const changes=preview && head ? differences(head.map,preview.map) : undefined
  const stale=old && (old.target.companyVersion!==company.version || old.target.processVersion!==process.version ||
    old.target.blueprintVersion!==blueprint.version)
  async function run(mode:'history'|'preview'|'save'|'forget'|'note',edit?:{step:number;value:import('../domain/workflow-baseline').Handoff|null}) {
    if(busy)return
    const controller=new AbortController()
    request.current=controller
    const {signal}=controller
    wait(true)
    fail('')
    display(undefined)
    confirm(false)
    const post=(path:string,body:unknown)=>requestJson<unknown>('/api/'+path,{method:'POST',body:JSON.stringify(body),signal},60_000)
    try {
      if(mode==='history') {
        const history=z.array(baseline).max(10).parse(await post('workflow-baselines/history',target))
        if(!signal.aborted){show(history);choose('')}
      } else if(mode==='preview') {
        const status=await fetchStudioConnectionStatus(fetch,signal)
        if(!status.signedIn || !status.ready || !status.contractVerified || !status.signInKey ||
          status.environment?.id.toLowerCase()!==target.environmentId)throw Error()
        const response=await post('studio/mcp/baseline-preview',{target,previous:head?.id ?? null,signInKey:status.signInKey})
        const result=z.strictObject({map:currentState,ticket:z.uuid()}).parse(response)
        const after=await fetchStudioConnectionStatus(fetch,signal)
        if(!after.signedIn || !after.ready || !after.contractVerified || status.signInKey!==after.signInKey ||
          after.environment?.id.toLowerCase()!==target.environmentId || result.map.workflowId!==target.workflowId ||
          result.map.environmentId!==target.environmentId)throw Error()
        if(!signal.aborted){choose('');display(result)}
      } else if(mode==='save' && preview && rows) {
        const row=baseline.parse(await post('studio/mcp/baseline-save',{ticket:preview.ticket,target,confirmed:true}))
        if(!signal.aborted){choose('');show([row,...rows])}
      } else if(mode==='note' && edit && head && rows) {
        const updated=baseline.parse(await post('workflow-baselines/handoff',{target,latest:head.id,
          revision:head.review?.revision ?? 0,...edit}))
        if(!signal.aborted)show([updated,...rows.slice(1)])
      } else if(mode==='forget' && head) {
        z.strictObject({removed:z.literal(true)}).parse(await post('workflow-baselines/forget',{target,latest:head.id,revision:head.review?.revision}))
        if(!signal.aborted){choose('');show([])}
      }
    } catch {
      if(!signal.aborted) {
        if(mode!=='preview')show(undefined)
        fail(mode==='preview'?'Could not check the definition. Check the Studio account, environment and current link.':
          'Could not confirm local history. Reopen it before retrying. A preview expires after five minutes.')
      }
    } finally {if(!signal.aborted)wait(false)}
  }
  return <details className="cs-history" onToggle={e=>{
    if(e.currentTarget.open){if(!rows)void run('history')}
    else {request.current?.abort();wait(false);display(undefined);show(undefined);confirm(false);fail('')}
  }}>
    <summary>Current-state blueprints</summary>
    <div className="pc-picker">
      <strong>{companyLabel(company)} · {process.name}</strong>
      <small>Workflow · {link.name} · {target.workflowId}</small>
      {busy && <p role="status">Checking…</p>}
      {error && <p role="alert">{error}</p>}
      {!busy && !rows && <button className="pf-link" onClick={()=>void run('history')}>Reload local history</button>}
      {rows && <>
        {head ? <p role="status">{rows.length} saved locally · Latest review {new Date(head.savedAt).toLocaleString()}</p>
          : <p>No map saved for this company and workflow. Read the Studio definition to review its paths.</p>}
        {link.blueprintVersion===blueprint.version ?
          <button className="button button-secondary" disabled={busy} onClick={()=>void run('preview')}>
            {head?'Compare with Studio':'Read current Studio map'}
          </button> : <p>Review the workflow link for this revision before saving another map.</p>}
        {preview && <>
          {changes && <div role="status">
            <strong>Compared with the latest saved map</strong>
            {changes.length ? <ul>{changes.map((c,i)=><li key={i}>{c}</li>)}</ul> : <p>No visible structural differences.</p>}
            <small>Labels and paths can change. Expressions, connector settings, data and run results are outside this comparison.</small>
          </div>}
          <CurrentStateMap map={preview.map}/>
          <p>Save these step names and paths locally for {companyLabel(company)}. They may contain business information. No Studio change.</p>
          {rows.length<10 ? <button className="button button-primary" disabled={busy} onClick={()=>void run('save')}>Save reviewed map</button>
            : <p>Ten maps saved. Clear history to start a new set.</p>}
          <button className="pf-link" onClick={()=>display(undefined)}>Discard preview</button>
        </>}
        {old && <>
          <label className="field">Saved map
            <select value={old.id} disabled={busy || !!preview} onChange={e=>choose(e.target.value)}>
              {rows.map((r,i)=><option key={r.id} value={r.id}>#{rows.length-i} · {new Date(r.savedAt).toLocaleString()}</option>)}
            </select>
          </label>
          <small>Company v{old.target.companyVersion} · Process v{old.target.processVersion} · Blueprint v{old.target.blueprintVersion}</small>
          {stale && <p>Historical context. The company, process or design has changed since this review.</p>}
          <CurrentStateMap key={old.id} map={old.map} saved review={old.review?.items}
            annotate={step=><MapHandoff key={old.review?.revision ?? 0} step={step} entry={old.review?.items.find(i=>i.step===step)}
              editable={!preview && !stale && old===head && link.blueprintVersion===blueprint.version} busy={busy}
              submit={value=>void run('note',{step,value})}/>}/>
          {!preview && (forget ? <div>
            <p>Remove all {rows.length} maps for this link? Your Studio workflow and process link stay in place.</p>
            <button className="pf-link" onClick={()=>confirm(false)}>Keep history</button>
            <button className="pf-link" onClick={()=>void run('forget')}>Confirm removal</button>
          </div> : <button className="pf-link" disabled={busy} onClick={()=>confirm(true)}>Clear saved maps</button>)}
        </>}
      </>}
    </div>
  </details>
}
