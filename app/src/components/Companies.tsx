import { collectionFit } from '../domain/collection-fit'
import { CompanyFit } from './LayerReview'
import { CompanyDifferences } from './CompanyDifferences'
import { InvoiceTrials } from './InvoiceTrials'
import { invoicePolicy } from '../domain/invoice-price'
import { companyLabel } from '../domain/companies'
import { CompanyTemplates } from './CompanyTemplates'
import { CompanyRollout } from './CompanyRollout'
import {CompanyDesign} from './CompanyDesign'
import { useState, type FormEvent } from 'react'
import { Building2, Plus } from 'lucide-react'
import type { Company, Directory } from '../domain/companies'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint } from '../domain/contracts'
import { requestJson } from '../ui/workbench'
import { Modal } from '../ui/Controls'

export function Companies({intent,origins, directory, companyId, select, records, designs, focus, open, refresh, disabled}:{
  intent?: 'create' | 'attach' | 'core'
  origins?: import('../domain/contracts').BootstrapData['origins']
  directory:Directory; companyId:string; select:(id:string)=>void; records:ManagedProcess[]
  designs:Blueprint[]; focus?:ManagedProcess; open:(p:ManagedProcess,company?:string)=>void; refresh:()=>void; disabled:boolean
}) {
  const {companies,adoptions} = directory
  const [filter,narrow] = useState({query:'',state:'All'})
  const [reviewId,inspect] = useState('')
  const reviewing = companies.find(c=>c.id===reviewId)
  const [panel,show] = useState('')
  const [error,warn] = useState('')
  const [busy,lock] = useState(false)
  const [editing,edit] = useState<Company>()
  const [target,pick] = useState('')
  const [source,choose] = useState('')
  const display=(id:string)=>{const c=companies.find(x=>x.id===id);return c?companyLabel(c):'Unknown company'}
  const company = companies.find(c=>c.id===companyId)
  const link = adoptions.find(a=>a.processId===focus?.id)
  const base = records.find(p=>p.id===(link?.sourceId ?? focus?.id))
  const shared = records.filter(p=>!adoptions.some(a=>a.processId===p.id))
  const available = shared.filter(p=>!adoptions.some(a=>a.sourceId===p.id && a.companyId===companyId))
  const options = companies.filter(c=>!adoptions.some(a=>a.sourceId===base?.id && a.companyId===c.id))
  const current = focus ?? available.find(p=>p.id===source)
  const blueprint = designs.find(b=>b.id===current?.blueprintId)
  const selected = companies.find(c=>c.id===target)
  const fit=panel==='adopt' && !link && selected && blueprint ?
    collectionFit(selected.id,blueprint,directory,records,designs,origins) : undefined
  function change(next:string) { show(next);warn('') }
  function manage(c?:Company) { edit(c);change('profile') }
  function customize() {
    choose(available[0]?.id ?? '')
    pick(link?.companyId ?? (focus ? options[0]?.id : companyId) ?? '')
    change('adopt')
  }
  async function save(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const values = Object.fromEntries(new FormData(e.currentTarget))
    lock(true)
    try {
      if (panel==='profile') {
        const c = await requestJson<Company>('/api/companies',{method:'POST',body:JSON.stringify({...values,id:editing?.id,version:editing?.version ?? 1})})
        refresh()
        if (focus && !link && !editing) { pick(c.id);change('adopt');return }
        select(c.id)
      } else {
        if (!current || !blueprint || !selected || fit?.invalid) return
        const saved = await requestJson<ManagedProcess>('/api/companies/adopt',{method:'POST',body:JSON.stringify({
          ...values,processId:current.id,processVersion:current.version,blueprintVersion:blueprint.version,
          companyId:selected.id,companyVersion:selected.version,
        })})
        refresh()
        open(saved,selected.id)
      }
      change('')
    } catch { warn(panel==='profile' ? 'Add a distinct location or business unit for same-named companies. Refresh if the company has changed.' : 'Check the fields and refresh. The process may have changed or already belong to this company.') }
    finally { lock(false) }
  }
  const siblings = adoptions.filter(a=>a.sourceId===base?.id)
  const latest = designs.find(b=>b.id===base?.blueprintId)
  const changed = link && (link.baseId!==latest?.id || link.baseVersion!==latest?.version || link.sourceVersion!==base?.version)
  return <>
    {intent === 'create' ? <button className="pf-primary" disabled={disabled} onClick={()=>manage()}><Plus/>Create company</button>
      : intent === 'core' ? <button disabled={disabled || !company} onClick={()=>change('design')}>Review core setup</button>
      : intent === 'attach' ? <button className="pf-primary" disabled={disabled || !company || !focus || !options.includes(company) || !!link}
          onClick={()=>{pick(companyId);change('adopt')}}>Review for {company && companyLabel(company)}</button>
      : !focus ? <div className="pf-tools company-switch">
      <Building2/><select aria-label="Company" disabled={disabled} value={companyId} onChange={e=>select(e.target.value)}>
        <option value="">All companies</option><option value="shared">Shared &amp; unassigned</option>
        {companies.map(c=><option key={c.id} value={c.id}>{companyLabel(c)}{c.entity && ' · '+c.entity}</option>)}
      </select>
      <button disabled={disabled} onClick={()=>change('manage')}>Manage companies</button>
      {company && <button disabled={disabled} onClick={()=>change('design')}>Company design</button>}
      {company && <button disabled={disabled || !available.length} onClick={customize}><Plus/>Use shared process</button>}
    </div> : <section className="company-summary">
      <div className="pf-between"><h2><Building2/> {link ? display(link.companyId) : siblings.length ? 'Shared process' : 'Unassigned'}</h2>
        <div className="pf-tools">
          {link && base && <button onClick={()=>open(base)}>View shared process</button>}
          {link || options.length ? <button disabled={disabled} onClick={customize}>{link?'Customize for company':'Use in a company'}</button>
          : <button disabled={disabled} onClick={()=>manage()}><Plus/>Add company</button>}
        </div></div>
      {link?.template && <small>Company template · {link.template.name}</small>}
      {link && <><small>Based on {base?.name} · process v{link.sourceVersion} · blueprint v{link.baseVersion}{link.reviewer && ' · Reviewer '+link.reviewer}</small>
        {invoicePolicy(link.sourceId) !== undefined && <p>
          Adopted price rule · {invoicePolicy(link.sourceId) ? '1%' : '2%'} or $100 per line.
          Confirm the rule in Studio validation before creating a draft. Edited steps require restoring
          the adopted design. Company notes and goals stay local.
        </p>}
        {invoicePolicy(link.sourceId)!==undefined && <InvoiceTrials key={link.processId} company={link.companyId} process={link.processId}/>}
        {changed && <p role="status">Shared design updated. Your local steps are unchanged. Review the shared process before editing.</p>}
        <div className="company-context">{[['Today',link.today],['Target',focus.outcome.description],['What changes',link.changes]].map(([title,value])=>
          <div key={title}><small>{title}</small>{value || 'To define'}</div>)}</div></>}
      {!!siblings.length && <details open={!link}><summary>Compare companies ({siblings.length})</summary>
        {base&&<CompanyDifferences key={JSON.stringify([focus.id,siblings.map(a=>a.processId)])} focus={focus.id}
          variants={[{name:'Shared design',p:base,b:latest},...siblings.flatMap(adoption=>{
            const p=records.find(r=>r.id===adoption.processId)
            return p?[{name:display(adoption.companyId),p,adoption,b:designs.find(d=>d.id===p.blueprintId)}]:[]
          })]}/>}
        {siblings.map(a=>{
          const p=records.find(r=>r.id===a.processId)
          return p && <button className="pf-row" key={p.id} onClick={()=>open(p)}><span>{display(a.companyId)}
            <small>{p.ownerRole} · {a.reviewer || 'Reviewer pending'} · {p.outcome.metric}</small>
            {a.changes && <small>{a.changes}</small>}</span><em>{p.workflows.length} linked · {a.baseVersion===latest?.version && a.sourceVersion===base?.version && a.baseId===latest?.id ? 'Current base':'Review update'}</em></button>
        })}</details>}
    </section>}
    {panel==='rollout' && !reviewing && <CompanyRollout companies={companies} filter={filter} change={narrow}
      close={()=>change('')} inspect={inspect}/>}
    {panel==='rollout' && reviewing && <CompanyDesign progress refresh={refresh} key={reviewing.id} id={reviewing.id}
      compare={()=>inspect('')} close={()=>inspect('')}
      open={id=>{const p=records.find(r=>r.id===id);if(p){inspect('');change('');open(p,reviewing.id)}}}/>}
    {panel==='design'&&company&&<CompanyDesign compare={companies.length>1?()=>{inspect('');change('rollout')}:undefined} refresh={refresh} key={company.id} id={company.id} close={()=>change('')} open={id=>{const p=records.find(r=>r.id===id);if(p){change('');open(p,company.id)}}}/>}
    {panel && panel!=='rollout' && panel!=='design' && <Modal title={panel==='templates'?'Company templates':panel==='manage'?'Companies':panel==='profile'?editing?'Edit company':'Add company':link?'Customize for company':'Use shared process'} titleId="company-dialog" onClose={()=>{if(!busy)change('')}}>
      {panel==='templates' ? <CompanyTemplates refresh={refresh} origins={origins} directory={directory} shared={shared} designs={designs} initial={companyId}
        busy={busy} lock={lock} finish={id => { refresh(); select(id); change('') }}/>
      : panel==='manage' ? <div className="pf-form"><p>Companies organize this local workspace. Each company can tailor a shared process independently.</p>
        {companies.map(c=><div className="pf-between" key={c.id}><button onClick={()=>{select(c.id);change('')}}>{companyLabel(c)} · {adoptions.filter(a=>a.companyId===c.id).length} {adoptions.filter(a=>a.companyId===c.id).length===1?'process':'processes'}</button>
          <button onClick={()=>manage(c)} aria-label={'Edit '+companyLabel(c)}>Edit</button></div>)}
        <div className="pf-tools"><button className="pf-primary" onClick={()=>manage()}>Add company</button>
        <button onClick={()=>change('templates')}>Company templates</button></div></div>
      : <form className="pf-form" onSubmit={save}>
        {panel==='profile' ? <>
          <label>Company name<input autoFocus name="name" required maxLength={160} defaultValue={editing?.name}/></label>
          <label>Location or business unit (optional)<input name="qualifier" maxLength={60} defaultValue={editing?.qualifier} placeholder="For example, Canada"/></label>
          <p>Use this to distinguish companies with the same name. You can map a Dynamics 365 legal entity later.</p>
          <label>Legal entity code (optional)<input name="entity" maxLength={24} defaultValue={editing?.entity}/></label>
          <small>This label does not connect to Dynamics 365 or control access.</small>
        </> : <>
          {!focus && <label>Shared process<select value={source} onChange={e=>choose(e.target.value)}>{available.map(p=><option key={p.id} value={p.id}>{p.name} · {p.businessArea}</option>)}</select></label>}
          {intent==='attach' && <p>Local draft · {current?.name} · Blueprint v{blueprint?.version}</p>}
          {focus && !link && intent!=='attach' ? <label>Company<select value={target} onChange={e=>pick(e.target.value)}>{options.map(c=><option key={c.id} value={c.id}>{companyLabel(c)}</option>)}</select></label> : <strong>{selected&&companyLabel(selected)}</strong>}
          <CompanyFit fit={fit}/>
          {current && <div className="company-fields" key={current.id}>
            <label>Process owner<input name="owner" required defaultValue={current.ownerRole} maxLength={500}/></label>
            <label>Reviewer role<input name="reviewer" defaultValue={link?.reviewer} maxLength={160}/></label>
            <label>Today<textarea name="today" defaultValue={link?.today} maxLength={700} placeholder="How does the team work today?"/></label>
            <label>Target<textarea name="goal" required defaultValue={current.outcome.description} maxLength={500}/></label>
            <label>What changes<textarea name="changes" defaultValue={link?.changes} maxLength={700} placeholder="Local rules, exceptions or rollout needs"/></label>
            <label>Success measure<input name="metric" required defaultValue={current.outcome.metric} maxLength={500}/></label>
            <label>Direction<select name="direction" defaultValue={current.outcome.direction}>{['reduce','increase','maintain'].map(d=><option key={d}>{d}</option>)}</select></label>
          </div>}
          <small>{link?'Reviewer roles are planning notes. Edit steps on the Blueprint tab.':'Creates a separate draft without workflow links or approvals. Review step text and instructions for local requirements.'}</small>
        </>}
        {error && <p role="alert">{error}</p>}
        <button className="pf-primary" disabled={busy || (panel==='adopt' && (!selected || !current || fit?.invalid))}>{panel==='profile'?'Save company':link?'Save changes':'Create company draft'}</button>
      </form>}
    </Modal>}
  </>
}
