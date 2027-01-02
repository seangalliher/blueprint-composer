import { useEffect, useState } from 'react'
import { registration, type MappingState, type Registration } from '../domain/erp-mcp'
import { requestJson } from '../ui/workbench'

const labels={
  host:'Finance hostname',
  environment:'Power Platform environment ID',
  tenantId:'Microsoft Entra tenant ID',
  clientId:'Application (client) ID',
  companyId:'Existing company code',
} as const
const keys=Object.keys(labels) as (keyof typeof labels)[]
const call=(input:object)=>requestJson<MappingState>('/api/finance/mapping',{method:'POST',body:JSON.stringify(input)})

type Memory='unavailable'|'enabled'|'remembered'|'off'|'blocked'
function RememberFinance(){
  const [mode,setMode]=useState<Memory>()
  const [busy,setBusy]=useState(false)
  async function change(action:'enable'|'forget'){
    setBusy(true)
    try{
      const result=await requestJson<{state:Memory}>('/api/finance/sign-in',{method:'POST',body:JSON.stringify({action})})
      setMode(result.state)
    }catch{setMode('blocked')}
    finally{setBusy(false)}
  }
  useEffect(()=>{
    let active=true
    void requestJson<{state:Memory}>('/api/finance/sign-in',{method:'POST',body:JSON.stringify({action:'status'})})
      .then(result=>{if(active)setMode(result.state)})
      .catch(()=>{if(active)setMode('blocked')})
    return ()=>{active=false}
  },[])
  if(!mode || mode==='unavailable')return null
  return <div>
    <h3>Development sandbox sign-in</h3>
    <p role="status">{mode==='blocked'?'Could not check saved sign-in.':mode==='off'?'Composer won’t remember your Finance sign-in.':
      mode==='remembered'?'Finance remembers your sign-in on this PC.':'Your next Finance sign-in will be remembered.'}</p>
    <p>Windows protects the sign-in for your account on this PC. It works for reads and changes in this sandbox. Each action still needs your review.</p>
    {mode==='off'?<button disabled={busy} onClick={()=>void change('enable')}>Remember my next Finance sign-in</button>:
      <button disabled={busy} onClick={()=>void change('forget')}>Sign out and forget</button>}
  </div>
}

export function FinanceMapping(){
  const [state,update]=useState<MappingState>()
  const [review,show]=useState<Registration>()
  const [busy,lock]=useState(false)
  const [error,warn]=useState('')
  useEffect(()=>{
    let active=true
    call({action:'inspect'}).then(result=>{if(active)update(result)})
      .catch(()=>{if(active)update({state:'blocked'})})
    return ()=>{active=false}
  },[])
  if(!state || state.state==='desktop')return null
  const target=state.state==='configured'?state.target:review
  async function save(){
    if(busy || !review)return
    lock(true)
    warn('')
    try{
      const result=await call({action:'save',approved:true,target:review})
      if(result.state==='invalid'){
        warn('Check that all three IDs are valid, distinct and nonzero.')
        show(undefined)
      }else update(result)
    }catch{update({state:'blocked'})}
    finally{lock(false)}
  }
  return <article className="finance-mapping">
    <h2>Dynamics 365 Finance</h2>
    <details>
      <summary>{state.state==='configured'?'Sandbox mapping · '+state.target.host:state.state==='empty'?'Set up a Finance sandbox':'Check local mapping'}</summary>
      {state.state==='blocked'?<p role="alert">Setup is locked. Ask your administrator to check the workspace mapping and any existing deployment permissions.</p>:<>
        <p>Use an administrator-approved sandbox and public client. This saves identifiers on this computer. It does not sign you in or grant access to Finance.</p>
        {state.state==='empty' && <form className="pf-form" hidden={!!review} autoComplete="off" onSubmit={event=>{
          event.preventDefault()
          const values=new FormData(event.currentTarget)
          const fields=Object.fromEntries(keys.map(key=>[key,String(values.get(key)??'').trim()]))
          const parsed=registration.safeParse({...fields,host:fields.host.toLowerCase(),companyId:fields.companyId.toUpperCase(),sandbox:true})
          if(!parsed.success){
            const key=parsed.error.issues[0].path[0] as keyof typeof labels
            warn('Check '+labels[key]+'.')
            event.currentTarget.querySelector<HTMLInputElement>('input[name="'+key+'"]')?.focus()
            return
          }
          warn('')
          show(parsed.data)
        }}>
          <p>Enter the hostname without https:// and a company you can already access for lookups. Use the three GUIDs supplied by your administrator. Never enter a password, client secret or token.</p>
          {keys.map(key=><label key={key}>{labels[key]}<input name={key} required maxLength={key==='host'?90:key==='companyId'?4:36}
            placeholder={key==='host'?'example.operations.dynamics.com':key==='companyId'?'DAT':undefined}/></label>)}
          <button className="pf-primary">Review sandbox mapping</button>
        </form>}
        {target && <dl>{keys.map(key=><div key={key}><dt>{labels[key]}</dt><dd>{target[key]}</dd></div>)}</dl>}
        {state.state==='configured' && <p>Saved locally. Review your company in Finance configuration to start a check. Mapping changes require your workspace administrator.</p>}
        {state.state==='configured' && <RememberFinance/>}
        {state.state==='empty' && review && <form className="pf-form" onSubmit={event=>{event.preventDefault();void save()}}>
          <label className="mapping-confirm"><input type="checkbox" required/> I confirmed these identifiers belong to the approved nonproduction sandbox.</label>
          <div className="pf-actions">
            <button type="button" disabled={busy} onClick={()=>show(undefined)}>Edit mapping</button>
            <button className="pf-primary" disabled={busy}>Save sandbox mapping</button>
          </div>
        </form>}
        {error && <p role="alert">{error}</p>}
      </>}
    </details>
  </article>
}
