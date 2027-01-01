import { FinanceBuildScope } from './FinanceBuildScope'
import { FinancePreview } from './FinancePreview'
import { useState } from 'react'
import { financeOrigin, financeRequest } from '../domain/core-finance-starter'
import { financePaths } from '../domain/company-design'
import type { Company } from '../domain/companies'
import { Modal } from '../ui/Controls'
import { ApiResponseError, requestJson } from '../ui/workbench'
import type { MappingState } from '../domain/erp-mcp'

const defaults={currency:'USD',calendar:'Fiscal',ledger:'Shared'}

export function FinanceStarter({created,disabled}:{created:(company:Company)=>void;disabled:boolean}) {
  const [values,change]=useState(defaults)
  const [paths,select]=useState<readonly string[]>(financePaths)
  function toggle(path:string){
    select(current=>financePaths.filter(p=>p===path?!current.includes(p):current.includes(p)))
  }
  const [open,show]=useState(false)
  const [busy,wait]=useState(false)
  const [error,say]=useState('')
  const [mapping,review]=useState<MappingState>()
  const [selected,pick]=useState(false)
  const target=mapping?.state==='configured'?mapping.target:undefined
  async function inspect(){
    wait(true)
    pick(false)
    say('')
    try{
      review(await requestJson<MappingState>('/api/finance/mapping',{method:'POST',body:JSON.stringify({action:'inspect'})}))
    }catch{review({state:'blocked'})}
    finally{wait(false)}
  }
  return <>
    <button disabled={disabled} className="pf-primary" onClick={()=>{say('');review(undefined);pick(false);select(financePaths);change(defaults);show(true)}}>Start with Core Finance</button>
    {open && <Modal className="company-design finance-starter" title="Start a company from Core Finance" titleId="finance-starter" onClose={()=>{if(!busy)show(false)}}>
      <form onSubmit={async event=>{
        event.preventDefault()
        const values=new FormData(event.currentTarget)
        const input=financeRequest.safeParse({...financeOrigin,...Object.fromEntries(values),paths:values.getAll('paths')})
        if(!input.success) {say('Choose at least one process path and complete the company and ledger fields.');return}
        if(selected && target && input.data.entity===target.companyId.toUpperCase()){
          say('Choose a new legal entity code. '+target.companyId+' is the existing lookup company.')
          return
        }
        wait(true)
        try {
          const path='/api/company-blueprints/core-finance'
          const company=await requestJson<Company>(selected?path+'/mapped':path,{method:'POST',
            body:JSON.stringify(selected?{company:input.data,target}:input.data)})
          show(false)
          created(company)
        } catch (error) {
          if(error instanceof ApiResponseError && error.code==='TARGET_CHANGED'){
            say('The saved sandbox changed. Review it again or choose to save without a target.')
          }else say('Check Home for an existing company with this name or code before trying again.')
        }
        finally {wait(false)}
      }}>
        <FinancePreview paths={paths} toggle={toggle} disabled={busy || disabled}>
          <FinanceBuildScope paths={paths} values={values}/>
        </FinancePreview>
        <fieldset className="pf-form" disabled={busy || disabled}>
          <legend>Dynamics 365 Finance · v{financeOrigin.version}</legend>
          <p>Create a local model. Review these proposed values before connecting to Finance.</p>
          <div className="finance-fields">
            <label>Company name<input name="name" maxLength={160} required/></label>
            <label>Legal entity code<input name="entity" pattern="[A-Za-z0-9]{1,4}" maxLength={4} required/></label>
            <label>Design owner<input name="owner" maxLength={160} required/></label>
            <label>Country code<input name="country" pattern="[A-Za-z]{2}" maxLength={2} required placeholder="US"/></label>
          </div>
          <strong>Business Process Catalog</strong>
          <div className="finance-paths">{financePaths.map(path=><label key={path}><input type="checkbox" name="paths" value={path} checked={paths.includes(path)} onChange={()=>toggle(path)}/>{path}</label>)}</div>
          <strong>General ledger</strong>
          <p>These are example references. Confirm the names in your environment.</p>
          <div className="finance-fields">
            <label>Accounting currency<input name="currency" value={values.currency} onChange={e=>change({...values,currency:e.target.value})} pattern="[A-Za-z]{3}" maxLength={3} required/></label>
            <label>Fiscal calendar<input name="calendar" value={values.calendar} onChange={e=>change({...values,calendar:e.target.value})} maxLength={160} required/></label>
            <label>Chart of accounts<input name="ledger" value={values.ledger} onChange={e=>change({...values,ledger:e.target.value})} maxLength={160} required/></label>
          </div>
          <div className="finance-destination">
            <button type="button" onClick={inspect}>{target?'Refresh saved sandbox':'Review saved sandbox'}</button>
            {target?<div>
              <label><input type="checkbox" checked={selected} onChange={e=>{pick(e.target.checked);say('')}}/>Use {target.host}</label>
              <small>Environment {target.environment} · {target.companyId} is for lookups only.</small>
            </div>:mapping && <p role="status">{mapping.state==='empty'?'Set up a sandbox in Settings → Connections → Dynamics 365 Finance.':'Saved sandbox unavailable. Check Connections in the desktop app.'}</p>}
            <p>{selected?'Only the environment ID is added to the model. No sign-in or deployment.':'No target selected. You can choose one later in Core setup.'}</p>
          </div>
          <button className="pf-primary" type="submit">{busy?'Saving…':'Save company model'}</button>
          {error && <p role="alert">{error}</p>}
        </fieldset>
      </form>
    </Modal>}
  </>
}
