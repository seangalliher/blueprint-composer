import {useEffect,useState} from 'react'
import {companyLabel,type Company} from '../domain/companies'
import {ownershipRows,ownershipProblem,type Structure} from '../domain/ownership'
import {requestJson} from './workbench'

export function useEnterpriseHierarchy(companies:Company[],enabled:boolean){
  const [saved,load]=useState<Structure|null>()
  const [failed,warn]=useState(false)
  const [revision,refresh]=useState(0)
  useEffect(()=>{
    if(!enabled)return
    let live=true
    requestJson<Structure|null>('/api/company-ownership?date='+new Date().toISOString().slice(0,10))
      .then(value=>{if(live){load(value);warn(false)}})
      .catch(()=>{if(live)warn(true)})
    return ()=>{live=false}
  },[enabled,revision])
  const names=new Map(companies.map(c=>[c.id,companyLabel(c)]))
  const links=saved?.edges.filter(e=>names.has(e.owner)&&names.has(e.child))??[]
  const unavailable=failed || !!ownershipProblem(companies,links)
  const rows=ownershipRows(companies,unavailable?[]:links).filter(r=>!r.reference)
  const status=unavailable?'Ownership unavailable. Showing companies only.':saved===undefined?'Reading company structure…':
    links.length?'Current ownership within this scope':'No ownership links recorded in this scope.'
  return {rows,names,status,reload:()=>refresh(n=>n+1)}
}
