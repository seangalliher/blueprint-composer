import {useState} from 'react'
import type {CompanyView} from '../domain/company-design'
import {companyLabel,type Directory} from '../domain/companies'
import {canonicalJson} from '../domain/process-packs'
import {defaults,inputs,plantPlan,policies,policyKeys,preparePlant,readPlant,
  type Mappings,type PlantBlueprint,type PolicyChoices} from '../domain/manufacturing-design'
import {downloadText,requestJson} from '../ui/workbench'

export function ManufacturingDesign({companies}:{companies:Directory['companies']}){
  const [source,setSource]=useState<PlantBlueprint>()
  const [incoming,preview]=useState<PlantBlueprint>()
  const [choices,choose]=useState<PolicyChoices>(defaults)
  const [id,pick]=useState('')
  const [mapping,map]=useState<Mappings>({})
  const [view,show]=useState<CompanyView>()
  const [prepared,prepare]=useState('')
  const [busy,lock]=useState(false)
  const [message,say]=useState('')
  const plan=view&&plantPlan(view,id,mapping,choices)
  function clear(){
    prepare('')
    say('')
  }
  function reset(next?:PlantBlueprint){
    clear()
    setSource(next)
    choose(next?.policy??defaults)
    preview(undefined)
    pick('')
    show(undefined)
    map({})
  }
  async function open(file:File){
    lock(true)
    clear()
    preview(undefined)
    try{
      if(file.size>8192)throw Error()
      preview(readPlant(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())))
    }catch{say('Choose a discrete plant v1 file. Your current design is unchanged.')}
    finally{lock(false)}
  }
  async function verify(action:'load'|'preview'|'download'){
    lock(true)
    say('')
    try{
      const current=await requestJson<CompanyView>('/api/company-design/'+id)
      const checked=plantPlan(current,id,mapping,choices)
      show(current)
      if(!plan||plan.fingerprint!==checked.fingerprint||canonicalJson(plan.target)!==canonicalJson(checked.target)){
        map({})
        prepare('')
        if(plan)say('The target or design changed. Check the new plan and map the site again.')
        return
      }
      if(!checked.ready)return
      if(action==='preview')prepare(preparePlant(choices,source))
      if(action==='download'&&prepared){
        downloadText('discrete-plant-v1.json',prepared)
        say('Download requested. Open the file to map a different plant.')
      }
    }catch{
      show(undefined)
      map({})
      prepare('')
      say('Check the saved Finance design, legal entity and environment in Core setup.')
    }finally{lock(false)}
  }
  return <details className="template-layers">
    <summary>Build or open a plant blueprint</summary>
    <section>
      <strong>Discrete manufacturing · Profile v1</strong>
      <p>Choose operating policies, then check their dependencies for a company. Only policies, dependency order and anonymous revision history travel with the design.</p>
      <details>
        <summary>What this version checks</summary>
        <p>Composer checks saved Finance prerequisites, required site mappings and dependency order.</p>
        <p>Review inventory posting, warehouse and item setup, working times, calendar assignments, resources, production controls and costing with a functional owner.</p>
        <p>Excluded from v1 · Products, formulas, routes, orders, transactions, live scheduling and ERP changes.</p>
      </details>
      <fieldset className="plant-review" disabled={busy}>
        <legend>{source?'Imported revision '+source.lineage.length:'New design'}</legend>
        <label>Open plant blueprint<input type="file" accept=".json" onChange={e=>{
          const file=e.target.files?.[0]
          e.target.value=''
          if(file)void open(file)
        }}/></label>
        {incoming?<div>
          <p>Revision {incoming.lineage.length} · Source and history unverified. Continuing clears current mappings.</p>
          <ul>{policyKeys.map(k=><li key={k}>{policies[k][0]} · {incoming.policy[k]}</li>)}</ul>
          <button type="button" onClick={()=>reset(incoming)}>Use these plant policies</button>
          <button type="button" onClick={()=>preview(undefined)}>Cancel import</button>
        </div>:<>
          {policyKeys.map(k=><label key={k}>{policies[k][0]}
            <select value={choices[k]} onChange={e=>{clear();choose({...choices,[k]:e.target.value})}}>
              {policies[k].slice(1).map(value=><option key={value}>{value}</option>)}
            </select>
          </label>)}
          <label>Plant blueprint destination<select value={id} onChange={e=>{
            clear()
            show(undefined)
            map({})
            pick(e.target.value)
          }}>
            <option value="">Choose a saved Finance design</option>
            {companies.filter(c=>c.entity).map(c=><option key={c.id} value={c.id}>{companyLabel(c)} · {c.entity}</option>)}
          </select></label>
          <button type="button" disabled={!id} onClick={()=>void verify('load')}>Check plant dependencies</button>
          {plan&&<>
            <h3>{plan.target.name} · {plan.target.entity} · Design v{plan.target.version}</h3>
            <p>{plan.target.mode} · Environment {plan.target.environment}</p>
            <p>Enter local references for this review only. A filled field cannot prove the record exists.</p>
            {plan.rows.map(row=><section key={row.key}>
              <strong>{row.number}. {row.task}</strong>
              {row.choice&&<p>{row.choice}</p>}
              {row.field&&<label>{inputs[row.field]}<input maxLength={80} value={mapping[row.field]??''}
                onChange={e=>{clear();map({...mapping,[row.field!]:e.target.value})}}/></label>}
              {row.key==='ledger'&&row.missing.length>0&&<p>Complete in Core setup · {row.missing.join(', ')}</p>}
              {!!row.blocked.length&&<p>Waiting for steps {row.blocked.join(', ')}</p>}
            </section>)}
            <p role="status">{plan.ready?'Mappings complete. Functional testing is still required.':'Complete the missing prerequisites before export.'}</p>
            {source?.lineage.length===64?<p>Revision limit reached.</p>:
              <button type="button" disabled={!plan.ready} onClick={()=>void verify('preview')}>Preview plant export</button>}
            {prepared&&<>
              <p>Review the exact file. It contains no company, site or approval.</p>
              <pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{prepared}</pre>
              <button type="button" onClick={()=>void verify('download')}>Download reviewed plant blueprint</button>
            </>}
          </>}
          <button type="button" onClick={()=>reset()}>Clear plant design</button>
        </>}
      </fieldset>
      {message&&<p role="status">{message}</p>}
    </section>
  </details>
}
