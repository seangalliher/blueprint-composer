import { useState } from 'react'
import { setup } from '../domain/core-foundation'
import type { CompanyTemplate } from '../domain/companies'
import type { Blueprint } from '../domain/contracts'
import { matchesRequirements, requirementFile, type RequirementFile } from '../domain/requirement-template'
import { requestJson } from '../ui/workbench'

export function SetupSummary({file}:{file:RequirementFile}) {
  return <details className="setup-summary">
    <summary>{file.rows.length} setup {file.rows.length===1?'requirement':'requirements'} · {file.name} · v{file.version}</summary>
    <ul>{file.rows.map((r,i)=><li key={i}>
      <strong>{r.label} → {setup.find(([key])=>key===r.setting)?.[1]}</strong>
      <p>{r.reason}</p>
    </li>)}</ul>
  </details>
}

export function TemplateRequirements({template,processes,busy,lock,done}:{
  template:CompanyTemplate
  processes:{item:CompanyTemplate['items'][number];p?:{name:string};b?:Blueprint;stale:boolean}[]
  busy:boolean
  lock:(busy:boolean)=>void
  done:(saved:CompanyTemplate)=>void
}) {
  const [index,select]=useState(0)
  const [file,preview]=useState<RequirementFile|null>()
  const [name,rename]=useState('')
  const [error,warn]=useState('')
  const {item,b,stale}=processes[index]
  async function read(upload:File) {
    if (!b || stale) return
    lock(true)
    warn('')
    preview(undefined)
    try {
      if (upload.size>512*1024) throw Error()
      const data=requirementFile.parse(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await upload.arrayBuffer())))
      if (!matchesRequirements(b.nodes,data)) return warn('Match every step by name and type. Remove duplicate links and ambiguous names.')
      if (JSON.stringify(item.requirements)===JSON.stringify(data)) return warn('These links are already included.')
      preview(data)
    } catch { warn('Choose a process requirements file up to 512 KB.') }
    finally { lock(false) }
  }
  async function save() {
    if (file===undefined || busy) return
    lock(true)
    try {
      done(await requestJson<CompanyTemplate>('/api/companies/templates/requirements',{method:'POST',
        body:JSON.stringify({id:template.id,name,processId:item.processId,requirements:file})}))
    } catch { warn('Check the shared revision and choose a unique template name. Check My library before retrying.') }
    finally { lock(false) }
  }
  return <details className="template-layers">
    <summary>Manage setup requirements</summary>
    <p>Choose a process and a requirements file from Business Core. Review the step names, settings and reasons before sharing.</p>
    <label>Process for setup links<select disabled={busy} value={index} onChange={e=>{
      select(Number(e.target.value));preview(undefined);warn('')
    }}>{processes.map(({item,p},i)=><option key={item.processId} value={i}>{p?.name ?? item.processId}</option>)}</select></label>
    {!stale && <label>Link requirements file<input type="file" accept=".json" disabled={busy} onChange={e=>{
      const upload=e.target.files?.[0]
      e.target.value=''
      if (upload) void read(upload)
    }}/></label>}
    {stale && <p>Review the shared revision before adding links. If a step changed, remove its process requirements in a copy first.</p>}
    {item.requirements && <button disabled={busy} onClick={()=>{preview(null);warn('')}}>Remove this process’s requirements in a copy</button>}
    {file!==undefined && <>
      {file ? <SetupSummary file={file}/> : <p>The other processes and finance settings stay in the copy.</p>}
      <label>Name for the copy<input disabled={busy} value={name} maxLength={160} onChange={e=>rename(e.target.value)}/></label>
      <button disabled={busy||!name.trim()||name.trim().toLowerCase()===template.name.toLowerCase()} onClick={()=>void save()}>Save requirements copy</button>
    </>}
    {error && <p role="alert">{error}</p>}
  </details>
}
