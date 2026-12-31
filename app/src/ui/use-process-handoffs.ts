import { useEffect, useState } from 'react'
import { currentRoute, endpoint, routeBook, routeChange, type RouteBook, type RouteChange } from '../domain/process-handoffs'
import type { Company } from '../domain/companies'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint } from '../domain/contracts'
import { requestJson } from './workbench'

export function useProcessHandoffs(org:Company|undefined,processes:ManagedProcess[],designs:Blueprint[]){
  const [book,set]=useState<RouteBook>()
  const [retry,reload]=useState(0)
  const [failed,fail]=useState('')
  const company=org?.id
  const path='/api/process-handoffs/'+company
  useEffect(()=>{
    if(!company)return
    const request=new AbortController()
    requestJson(path,{signal:request.signal}).then(result=>{
      const data=routeBook.parse(result)
      if(data.company!==company)throw Error()
      if(!request.signal.aborted){
        set(old=>old?.company===company && old.revision>data.revision?old:data)
        fail('')
      }
    }).catch(()=>{if(!request.signal.aborted)fail(company)})
    return ()=>request.abort()
  },[company,path,retry])
  const active=org && book?.company===org.id && failed!==company?book:undefined
  const byId=new Map(designs.map(b=>[b.id,b]))
  const refs=new Map(processes.map(p=>[p.id,endpoint(p,byId.get(p.blueprintId))]))
  const links=(active?.items??[]).map(item=>({...item,current:!!org && currentRoute(item,org.version,id=>refs.get(id))}))
  async function save(change:RouteChange){
    if(!active || !routeChange.safeParse(change).success)return false
    const result=routeBook.parse(await requestJson(path,{method:'POST',body:JSON.stringify(change)}))
    if(result.company!==company)throw Error()
    set(old=>old?.company===company && old.revision<result.revision?result:old)
    return true
  }
  return {active,refs,links,save,failed:!!company && company===failed,refresh:()=>reload(n=>n+1)}
}
