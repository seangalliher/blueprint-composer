import { useEffect, useRef, useState } from 'react'
import type { Collection } from '../domain/collections'
import type { collectionFit } from '../domain/collection-fit'
import { invoiceStarter } from '../domain/library-pack'
import { getSeedBlueprints } from '../domain/seeds'
import type { ProcessPack } from '../domain/process-packs'
import { requestJson } from '../ui/workbench'

export function InvoiceScope({collection,fit,company,existing}:{
  collection:Collection;fit:ReturnType<typeof collectionFit>;company?:string;existing:boolean
}){
  const {workflow,agent,app,skill,businessSkill}=collection.assets
  return <section className="invoice-scope" aria-label="Invoice blueprint scope">
    <div><strong>What the blueprint proposes</strong>
      <p>{skill.purpose} {agent.purpose}</p>
      <p>{workflow.reviewer} · {workflow.policy}</p>
    </div>
    <div><strong>Included in the design</strong>
      <ul>
        <li>{workflow.name} · {workflow.target} workflow</li>
        <li>{agent.name} · AI agent</li>
        <li>{app.name} · app</li>
        <li>{skill.name} · skill</li>
        <li>{businessSkill.name} · business skill</li>
      </ul>
    </div>
    <div><strong>{company?'In '+company:'Company fit'}</strong>
      <p>{!company?'Select a destination to check existing designs.':existing?'This process already has a company draft.':
        !fit || fit.invalid?'Check the required designs before adding this process.':
        fit.uses.length?'Also referenced by '+fit.uses.map(u=>u.name).join(', ')+'. Review differences below.':
        'No other process references this collection.'}</p>
      <p>Adding a draft does not deploy components, grant access or change Finance records.</p>
    </div>
    <div><strong>What you can test in Deploy</strong>
      <p>For a new Core Finance company, a separate Studio check looks for a prior test note on a draft invoice. The optional missing receipt test recommends a reviewer. It skips agent review and approval.</p>
    </div>
  </section>
}

export function InvoiceLibraryEntry({disabled,review}:{disabled:boolean;review:(id:string)=>void}) {
  const [busy,lock]=useState(false)
  const [failed,fail]=useState(false)
  const generation=useRef(0)
  useEffect(()=>()=>{generation.current++},[])
  async function prepare(){
    const turn=++generation.current
    lock(true)
    fail(false)
    try{
      const seed=getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!
      const pack=await invoiceStarter(seed)
      const key='finance-invoice-v'+pack.revision
      if(turn!==generation.current)return
      const result=await requestJson<{pack:ProcessPack}>('/api/packs/import',{method:'POST',body:JSON.stringify({
        content:JSON.stringify(pack),localOwner:'Accounts payable',namespace:key,idempotencyKey:key,
        suppliedSanitized:true,workspaceId:'local',
      })})
      if(turn===generation.current)review(result.pack.processes[0].process.id)
    }catch{
      if(turn===generation.current)fail(true)
    }finally{
      if(turn===generation.current)lock(false)
    }
  }
  return <details>
    <summary>Vendor invoice exceptions</summary>
    <p>Compare the invoice with orders and receipts. Prepare a note for human review.</p>
    <p>The starter never posts invoices or releases payments. Saving it adds a local library copy only.</p>
    <button disabled={disabled || busy} onClick={prepare}>{busy?'Opening…':'Save and review blueprint'}</button>
    {failed && <p role="alert">Could not open the starter. Check your local library before retrying.</p>}
  </details>
}
