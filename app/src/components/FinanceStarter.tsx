import { FinancePreview } from './FinancePreview'
import { useState } from 'react'
import { financeOrigin, financeRequest } from '../domain/core-finance-starter'
import { financePaths } from '../domain/company-design'
import type { Company } from '../domain/companies'
import { Modal } from '../ui/Controls'
import { requestJson } from '../ui/workbench'

export function FinanceStarter({created,disabled}:{created:(company:Company)=>void;disabled:boolean}) {
  const [paths,select]=useState<readonly string[]>(financePaths)
  function toggle(path:string){
    select(current=>financePaths.filter(p=>p===path?!current.includes(p):current.includes(p)))
  }
  const [open,show]=useState(false)
  const [busy,wait]=useState(false)
  const [error,say]=useState('')
  return <>
    <button disabled={disabled} className="pf-primary" onClick={()=>{say('');select(financePaths);show(true)}}>Start with Core Finance</button>
    {open && <Modal className="company-design finance-starter" title="Start a company from Core Finance" titleId="finance-starter" onClose={()=>{if(!busy)show(false)}}>
      <form onSubmit={async event=>{
        event.preventDefault()
        const values=new FormData(event.currentTarget)
        const input=financeRequest.safeParse({...financeOrigin,...Object.fromEntries(values),paths:values.getAll('paths')})
        if(!input.success) {say('Choose at least one process path and complete the company and ledger fields.');return}
        wait(true)
        try {
          const company=await requestJson<Company>('/api/company-blueprints/core-finance',{method:'POST',body:JSON.stringify(input.data)})
          show(false)
          created(company)
        } catch {say('Check Home for an existing company with this name or code before trying again.')}
        finally {wait(false)}
      }}>
        <FinancePreview paths={paths} toggle={toggle} disabled={busy || disabled}/>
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
            <label>Accounting currency<input name="currency" defaultValue="USD" pattern="[A-Za-z]{3}" maxLength={3} required/></label>
            <label>Fiscal calendar<input name="calendar" defaultValue="Fiscal" maxLength={160} required/></label>
            <label>Chart of accounts<input name="ledger" defaultValue="Shared" maxLength={160} required/></label>
          </div>
          <button className="pf-primary" type="submit">{busy?'Saving…':'Save company model'}</button>
          {error && <p role="alert">{error}</p>}
        </fieldset>
      </form>
    </Modal>}
  </>
}
