import { useState } from 'react'
import { financeTemplate, type FinanceTemplate } from '../domain/core-foundation'
import { definitions } from '../domain/finance-template'
import type { CompanyTemplate } from '../domain/companies'
import { requestJson } from '../ui/workbench'

export function FinanceSummary({values}:{values:FinanceTemplate}) {
  return <section>
    <strong>Finance · {values.name} · v{values.version}</strong>
    <ul>{definitions.map(([key,label])=><li key={key}>{label} · {values[key]}</li>)}</ul>
    <p>Suggested settings only. Compare and apply separately in a Dynamics 365 company draft.</p>
  </section>
}

export function TemplateFinance({template,busy,lock,done}:{
  template:CompanyTemplate
  busy:boolean
  lock:(busy:boolean)=>void
  done:(saved:CompanyTemplate)=>void
}) {
  const [next,choose] = useState<FinanceTemplate|null>()
  const [name,rename] = useState('')
  const [error,warn] = useState('')
  async function read(file:File) {
    lock(true)
    warn('')
    choose(undefined)
    try {
      if (file.size > 16384) throw Error()
      const finance = financeTemplate.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())))
      if (JSON.stringify(finance)===JSON.stringify(template.finance)) return warn('These settings are already linked.')
      choose(finance)
    } catch { warn('Choose a finance template from Core setup, up to 16 KB.') }
    finally { lock(false) }
  }
  async function save() {
    if (next===undefined || busy) return
    lock(true)
    try {
      done(await requestJson<CompanyTemplate>('/api/companies/templates/finance',{method:'POST',
        body:JSON.stringify({id:template.id,name,finance:next ?? undefined})}))
    } catch { warn('Refresh the designs and check for a copy with this name before retrying.') }
    finally { lock(false) }
  }
  return <details className="template-layers">
    <summary>{template.finance?'Change linked finance settings':'Include finance settings'}</summary>
    <p>Choose a file saved from Core setup → Reuse finance settings. Only the four definitions, name and version travel with the copy.</p>
    <label>Link finance file<input type="file" accept=".json" disabled={busy} onChange={e=>{
      const f=e.target.files?.[0]
      e.target.value=''
      if (f) void read(f)
    }}/></label>
    {template.finance && <button disabled={busy} onClick={()=>{choose(null);warn('')}}>Make a copy without finance</button>}
    {next!==undefined && <>
      {next ? <FinanceSummary values={next}/> : <p>This copy will contain process designs only.</p>}
      <label>New template name<input disabled={busy} maxLength={160} value={name} onChange={e=>rename(e.target.value)}/></label>
      <button disabled={busy||!name.trim()||name.trim().toLowerCase()===template.name.toLowerCase()}
        onClick={()=>void save()}>Save template copy</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </details>
}
