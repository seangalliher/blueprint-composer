import { useEffect, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { companyLabel, type Company } from '../domain/companies'
import type { CompanyView } from '../domain/company-design'
import { companyProgress } from '../domain/implementation-progress'
import { readSavedFinance } from '../ui/finance-results'
import { ledgerSelection } from '../domain/ledger-check'
import { Modal } from '../ui/Controls'
import { requestJson } from '../ui/workbench'
import { peerSetup } from '../domain/peer-setup'
import { PeerComparison } from './PeerComparison'
import './CompanyRollout.css'

type Row = ReturnType<typeof companyProgress> & {record:ReturnType<typeof peerSetup>}
type Filter = {query:string; state:string}

async function read(id:string,signal:AbortSignal) {
  const view = await requestJson<CompanyView>('/api/company-design/'+id,{signal})
  if(view.current.company.id!==id) throw new Error('Company changed')
  const scope = ledgerSelection(view)
  return {...companyProgress(view,scope && await readSavedFinance(scope,signal)),record:peerSetup(view)}
}

export function CompanyRollout({companies,filter,change,close,inspect}:{
  companies:Company[]; filter:Filter; change:(next:Filter)=>void; close:()=>void; inspect:(id:string)=>void
}) {
  const [rows,set] = useState<Record<string,Row|null>>({})
  const [generation,refresh] = useState(0)
  useEffect(()=>{
    const controller = new AbortController()
    const {signal} = controller
    const queue = companies.values()
    async function load() {
      for(const company of queue) {
        if(signal.aborted) return
        const result = await read(company.id,signal).catch(()=>null)
        if(signal.aborted) return
        set(previous=>({...previous,[company.id]:result}))
      }
    }
    for(let i=0;i<3;i++) void load()
    return ()=>controller.abort()
  },[companies,generation])
  const entries = companies.map(c=>{
    const row = rows[c.id]
    const state = row===null ? 'Unavailable' : row?.state ?? 'Loading'
    return {c,row,state}
  })
  const loaded = entries.filter(e=>e.row!==undefined)
  const states = ['All','Needs review','Check needed','Creation pending','Draft','Owner reviewed','Not started','Unavailable']
  const matches = entries.filter(({c,row,state})=>(filter.state==='All'||state===filter.state) &&
    [companyLabel(c),c.entity,row?.owner,row?.target,row?.pack].join(' ').toLowerCase().includes(filter.query.trim().toLowerCase()))
  return <Modal title="Implementation by company" className="company-design" titleId="company-rollout" onClose={close}>
    <div className="rollout-grid">
      <p>Compare saved plans and workflow status at the last check. Setup checks alone don’t confirm creation.</p>
      <PeerComparison key={generation} options={entries.flatMap(({c,row})=>row?.record && c.entity===row.record.entity ? [{label:companyLabel(c)+' · '+c.entity,record:row.record}]:[])}/>
      <div className="rollout-controls">
        <label>Find companies<input type="search" placeholder="Company, owner or environment" value={filter.query}
          onChange={e=>change({...filter,query:e.target.value})}/></label>
        <label>Progress<select value={filter.state} onChange={e=>change({...filter,state:e.target.value})}>
          {states.map(s=><option key={s} value={s}>{s} ({s==='All'?entries.length:entries.filter(e=>e.state===s).length})</option>)}
        </select></label>
        <button className="button button-secondary" onClick={()=>{set({}); refresh(generation+1)}}>Refresh</button>
      </div>
      <small role="status">{loaded.length===entries.length ? matches.length+' of '+entries.length+' companies shown' :
        'Reading local plans · '+loaded.length+' of '+entries.length}</small>
      {!matches.length && loaded.length===entries.length && <button className="button button-secondary" onClick={()=>change({query:'',state:'All'})}>Clear filters</button>}
      {matches.map(({c,row,state})=><article key={c.id} className="rollout-company" data-review={state==='Needs review'||state==='Unavailable'}>
        <div><strong>{companyLabel(c)}{c.entity && ' · '+c.entity}</strong>
          {row?.version && <small>{row.pack} · v{row.version} · {row.owner || 'No owner'}</small>}
          {row?.target && row.target!=='Independent' && <small>{row.target}</small>}</div>
        <div><b>{state}</b>{row && <><span>{row.evidence}</span>
          {row.checked && <small>Checked {new Date(row.checked).toLocaleDateString()}</small>}
          <small>{row.processes ? 'Published workflows · '+row.published+'/'+row.processes+(row.processes===1?' process':' processes') : 'No linked processes'}</small></>}</div>
        <div>{row?.next ?? (row===null?'Could not read this company. Refresh to retry.':'Reading plan…')}
          <button className="button button-secondary" aria-label={'Open progress for '+companyLabel(c)+(c.entity?' '+c.entity:'')} onClick={()=>inspect(c.id)}>Open progress <ArrowRight size={16}/></button></div>
      </article>)}
    </div>
  </Modal>
}
