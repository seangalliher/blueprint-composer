import { SetupSummary } from './TemplateRequirements'
import { FinanceSummary } from './TemplateFinance'
import { useState } from 'react'
import { readCompanyFile } from '../domain/company-file'
import type { CompanyTemplate } from '../domain/companies'
import { collectionKey } from '../domain/collections'
import { PACK_LIMITS } from '../domain/process-packs'
import { downloadText, requestJson } from '../ui/workbench'

const endpoint = '/api/companies/templates/'

export function TemplateExchange({source,busy,lock,cancel,done,initial}:{
  initial?:ReturnType<typeof readCompanyFile>
  source?:CompanyTemplate
  busy:boolean
  lock:(value:boolean)=>void
  cancel:()=>void
  done:(template:CompanyTemplate)=>void
}) {
  const [file,preview] = useState<ReturnType<typeof readCompanyFile>|undefined>(initial)
  const [error,warn] = useState('')
  const [author,credit] = useState('')
  const [changes,describe] = useState('')
  const [name,rename] = useState(initial?.name ?? '')
  const [owners,assign] = useState<string[]>(initial?.designs.map(()=>'') ?? [])
  const [reviewed,agree] = useState(false)
  const content = JSON.stringify(file)
  async function prepare(upload?:File) {
    lock(true)
    warn('')
    try {
      if (upload && upload.size > PACK_LIMITS.bytes) throw Error()
      const text = upload ? new TextDecoder('utf-8',{fatal:true}).decode(await upload.arrayBuffer())
        : JSON.stringify(await requestJson(endpoint+'export',{method:'POST',body:JSON.stringify({id:source?.id,author,changes})}))
      const parsed = readCompanyFile(text)
      rename(parsed.name)
      assign(parsed.designs.map(()=>''))
      preview(parsed)
    } catch {
      warn(source ? 'Check the shared versions, distinct process names and public sharing rights. The file must fit in 2 MB.'
        : 'Choose a company template under 2 MB with distinct, reusable public process designs.')
    } finally { lock(false) }
  }
  async function save() {
    if (!file || !reviewed || busy) return
    if (source) {
      downloadText('company-template.json',content)
      return
    }
    lock(true)
    warn('')
    try {
      done(await requestJson<CompanyTemplate>(endpoint+'import',{method:'POST',body:JSON.stringify({content,name,owners,reviewed})}))
    } catch { warn('Check My library before retrying. Choose a unique template name and check every role and design.') }
    finally { lock(false) }
  }
  return <div className="pf-form template-exchange">
    <button disabled={busy} onClick={cancel}>Back to templates</button>
    <strong>{source ? 'Share '+source.name : 'Import a company template'}</strong>
    {!file ? source ? <>
      <p>Share process designs and linked collection assets. Source evidence, company records and workflow connections stay here.</p>
      <label>Public contributor name<input value={author} maxLength={160} disabled={busy} onChange={e=>credit(e.target.value)}/></label>
      <label>What changed?<input value={changes} maxLength={200} disabled={busy} onChange={e=>describe(e.target.value)}/></label>
      <button disabled={busy || !author.trim() || !changes.trim()} onClick={()=>void prepare()}>Review template file</button>
    </> : <>
      <p>Preview a shared template before creating local drafts. No company, connections or live workflows will be created.</p>
      <label>Choose company template<input type="file" accept=".json" disabled={busy} onChange={e=>{
        const f=e.target.files?.[0]
        e.target.value=''
        if(f)void prepare(f)
      }}/></label>
    </> : <>
      <p>{file.name} · {file.designs.length} designs</p>
      {file.finance && <FinanceSummary values={file.finance}/>}
      {!source && <label>Local template name<input disabled={busy} value={name} maxLength={160} onChange={e=>rename(e.target.value)}/></label>}
      {file.designs.map(({required,pack,requirements},index)=>{
        const p = pack.processes[0].process
        const collection = pack.extensions[collectionKey]
        return <section key={index}>
          <strong>{p.name} · {required?'Required':'Optional'}</strong>
          <p>{p.businessArea} · {p.outcome.metric} · {pack.blueprints[0].nodes.length} steps</p>
          {collection && <p>{collection.name} · {collection.assets.app.name} · {collection.assets.agent.name}</p>}
          {requirements && <SetupSummary file={requirements}/>}
          <details><summary>Steps and credits</summary>
            <ol>{pack.blueprints[0].nodes.map(n=><li key={n.id}>{n.lane} · {n.label}</li>)}</ol>
            {pack.sources.map(s=><p key={s.id}>{s.owner} · {s.rights.basis}</p>)}
          </details>
          {!source && <label>Owner role for {p.name}<input maxLength={160} disabled={busy} value={owners[index]}
            onChange={e=>assign(owners.map((v,i)=>i===index?e.target.value:v))}/></label>}
        </section>
      })}
      <details><summary>Review the complete file</summary><textarea aria-label="Company template JSON" rows={8} readOnly value={content}/></details>
      <label><input type="checkbox" disabled={busy} checked={reviewed} onChange={e=>agree(e.target.checked)}/>
        {source?'I checked the text for private details and can share my contribution under CC BY 4.0. Earlier terms still apply.'
          :'I reviewed the designs and their declared sources. Credits are supplied by the contributor.'}</label>
      <button className="pf-primary" disabled={busy || !reviewed || (!source && (!name.trim() || owners.some(o=>!o.trim())))}
        onClick={()=>void save()}>{source?'Download company template':'Import local designs'}</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </div>
}
