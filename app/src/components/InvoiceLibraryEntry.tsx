import { useEffect, useRef, useState } from 'react'
import { invoiceStarter } from '../domain/library-pack'
import { getSeedBlueprints } from '../domain/seeds'
import type { ProcessPack } from '../domain/process-packs'
import { requestJson } from '../ui/workbench'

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
    <p>Save the starter once in your local library. Review the shared version before adding a company draft. No deployment.</p>
    <button disabled={disabled || busy} onClick={prepare}>{busy?'Opening…':'Save and review blueprint'}</button>
    {failed && <p role="alert">Could not open the starter. Check your local library before retrying.</p>}
  </details>
}
