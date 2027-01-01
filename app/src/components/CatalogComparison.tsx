import { useEffect, useMemo, useRef, useState } from 'react'
import { compareCatalog, categories } from '../domain/catalog-comparison'
import type { CatalogItem } from '../domain/catalog-design'
import type { Blueprint } from '../domain/contracts'
import { uploadCatalog, type CatalogUploadResult } from './CatalogPanel'
import { errorMessage } from '../ui/workbench'

export function CatalogComparison({baseline,designs}:{baseline:CatalogItem[];designs:Blueprint[]}){
  const [file,setFile]=useState<CatalogUploadResult>()
  const [pending,wait]=useState(false)
  const [error,warn]=useState('')
  const [kind,filter]=useState('')
  const [query,search]=useState('')
  const [limit,more]=useState(10)
  const input=useRef<HTMLInputElement>(null)
  const active=useRef<AbortController>(undefined)
  useEffect(()=>()=>active.current?.abort(),[])
  function reset(){
    active.current?.abort()
    wait(false)
    warn('')
    setFile(undefined)
    search('')
    filter('')
    more(10)
  }
  async function read(source:File){
    reset()
    const controller=new AbortController()
    active.current=controller
    wait(true)
    try{
      const incoming=await uploadCatalog(source,controller.signal)
      if(!controller.signal.aborted)setFile(incoming)
    }catch(e){if(!controller.signal.aborted)warn(errorMessage(e))}
    finally{if(!controller.signal.aborted)wait(false)}
  }
  const rows=useMemo(()=>file?compareCatalog(baseline,file,designs):[],[baseline,file,designs])
  const results=rows.filter(row=>(!kind || row.kind===kind) &&
    [row.id,row.original?.name,row.candidate?.title,...row.linked.map(d=>d.name)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  return <details className="catalog-compare">
    <summary>Compare a local workbook</summary>
    <p>Preview changes against November 2026 by process ID. Use a local .xlsx extract up to 5 MiB. This leaves the catalog, company designs and deployments unchanged.</p>
    <div className="pf-tools">
      <label>Comparison workbook<input ref={input} type="file" accept=".xlsx" disabled={pending} onChange={e=>{
        const source=e.target.files?.[0]
        if(source)void read(source)
      }}/></label>
      {(file || pending || error) && <button type="button" onClick={()=>{
        reset()
        if(input.current){input.current.value='';input.current.focus()}
      }}>{pending?'Cancel comparison':'Clear comparison'}</button>}
    </div>
    {pending && <p role="status">Comparing process references…</p>}
    {error && <p role="alert">{error}</p>}
    {file && <section aria-label="Workbook comparison">
      <strong>{file.filename} · {file.sheetName} · Unverified local file</strong>
      {file.issues.length>0 && <details><summary>Workbook notes · {file.issues.length}</summary>
        <ul>{file.issues.slice(0,30).map((issue,i)=><li key={i}>{issue}</li>)}</ul>
        {file.issues.length>30 && <p>Showing the first 30 notes.</p>}
      </details>}
      {!rows.length?<p role="alert">No process IDs in the expected format, such as 75.50.020.000. Check the ID column.</p>:<>
        <p>Missing means the row was omitted or unavailable. Only explicit statuses count as inactive. Check titles and available parent names. Scenarios, steps and products need separate review.</p>
        <div className="pf-tools">
          <label>Change<select value={kind} onChange={e=>{filter(e.target.value);more(10)}}>
            <option value="">All references ({rows.length})</option>
            {categories.map(key=><option value={key} key={key}>{key} ({rows.filter(r=>r.kind===key).length})</option>)}
          </select></label>
          <input type="search" aria-label="Search comparison" placeholder="Process ID, title or saved design" value={query}
            onChange={e=>{search(e.target.value);more(10)}}/>
        </div>
        <p role="status">{results.length} references · {results.filter(r=>r.linked.length).length} linked to saved November designs</p>
        {results.slice(0,limit).map(r=><details key={r.id}>
          <summary>{r.kind} · {r.id} · {r.candidate?.title ?? r.original?.name ?? 'Check source rows'}</summary>
          {r.original && <p>November 2026 · {r.original.area} / {r.original.group} / {r.original.name}</p>}
          {r.candidate && <p>Local row {r.candidate.row} · {[r.area?.title,r.group?.title,r.candidate.title].filter(Boolean).join(' / ')} · {r.candidate.status || 'Status unknown'}</p>}
          {r.kind==='Conflict' && <p>Check for duplicate IDs or unresolved parent rows before mapping this process.</p>}
          {r.linked.map((b,i)=><p key={i}>Saved design · {b.name} · v{b.version} · Still pinned to November 2026</p>)}
        </details>)}
        {limit<results.length && <button type="button" onClick={()=>more(limit+10)}>More differences and references</button>}
      </>}
    </section>}
  </details>
}
