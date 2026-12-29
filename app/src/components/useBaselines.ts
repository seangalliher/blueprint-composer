import { useState, useEffect } from 'react'
import type { Register } from '../domain/setup-baseline'
import { requestJson } from '../ui/workbench'

export function useBaselines(company:string) {
  const [data,set] = useState<Register>()
  const [error,fail] = useState(false)
  const [pending,lock] = useState(false)
  useEffect(()=>{
    const abort=new AbortController()
    requestJson<Register>('/api/setup-baselines/'+company,{signal:abort.signal})
      .then(value=>{if(!abort.signal.aborted)set(value)})
      .catch(()=>{if(!abort.signal.aborted)fail(true)})
    return ()=>abort.abort()
  },[company])
  async function record(input:unknown){
    lock(true)
    try {
      set(await requestJson<Register>('/api/setup-baselines',{method:'POST',body:JSON.stringify(input)}))
    } catch {fail(true)}
    finally {lock(false)}
  }
  return {data,error,pending,record}
}
