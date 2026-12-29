import {useState} from 'react'
import type {Directory} from '../domain/companies'
import type {CompanyView} from '../domain/company-design'
import type {ShiftDesign} from '../domain/production-calendar'
import {access,emptyPlant,plantTarget,reviewPlants,type Observations,type Plant} from '../domain/plant-review'
import {requestJson} from '../ui/workbench'

const empty:Observations={calendar:'',shared:'',day:'',checked:'',plants:[emptyPlant,emptyPlant]}

export function PlantReview({companies,design}:{companies:Directory['companies'];design:ShiftDesign}){
  const [input,set]=useState(empty)
  const [result,show]=useState<ReturnType<typeof reviewPlants>>()
  const [error,warn]=useState('')
  const [pending,lock]=useState(false)
  function update(change:Partial<Observations>){
    show(undefined)
    warn('')
    set({...input,...change})
  }
  function changePlant(index:number,change:Partial<Plant>){
    update({plants:input.plants.map((p,i)=>i===index?{...p,...change}:p)})
  }
  async function compare(){
    lock(true)
    show(undefined)
    warn('')
    try{
      const views=await Promise.all(input.plants.map(p=>requestJson<CompanyView>('/api/company-design/'+p.id)))
      try{show(reviewPlants(design,input,views.map((v,i)=>plantTarget(v,input.plants[i].id))))}
      catch(e){warn(e instanceof Error?e.message:'Check the selected targets.')}
    }catch{warn('Could not read the local designs. Reopen the template and try again.')}
    finally{lock(false)}
  }
  const options=companies.filter(c=>c.entity)
  return <details>
    <summary>Compare working times at my sites</summary>
    <p>Choose two saved Finance targets in one environment. Enter reported hours in each plant’s local time.
      This review stays here and clears when you change the shift design. No ERP connection is used.</p>
    {options.length<2?<p>Link legal entity codes to two companies first.</p>:<>
      <fieldset className="plant-review" disabled={pending}>
        <legend>One assembly day</legend>
        <label>Working date<input type="date" value={input.day} onChange={e=>update({day:e.target.value})}/></label>
        <label>Calendar checked on (UTC)<input type="date" value={input.checked} onChange={e=>update({checked:e.target.value})}/></label>
        <label>Shared calendar name<input maxLength={80} value={input.calendar} onChange={e=>update({calendar:e.target.value,shared:'',plants:input.plants.map(p=>({...emptyPlant,id:p.id,site:p.site,station:p.station}))})}/></label>
        {input.plants.some(p=>p.mode==='shared')&&<label>Shared working hours
          <input placeholder="08:00-12:00, 13:00-17:00" maxLength={200} value={input.shared} onChange={e=>update({shared:e.target.value})}/>
        </label>}
        {input.plants.map((plant,i)=>{
          const change=(partial:Partial<Plant>)=>changePlant(i,partial)
          const prefix='Plant '+(i+1)
          return <section key={i} aria-label={prefix}>
            <label>{prefix} company<select value={plant.id} onChange={e=>change({...emptyPlant,id:e.target.value})}>
              <option value="">Choose a company</option>
              {options.map(c=><option key={c.id} value={c.id}>{c.name} · {c.entity}{c.qualifier?' · '+c.qualifier:''}</option>)}
            </select></label>
            <label>{prefix} site<input maxLength={60} value={plant.site}
              onChange={e=>change({...emptyPlant,id:plant.id,site:e.target.value})}/></label>
            <label>{prefix} station<input maxLength={60} value={plant.station}
              onChange={e=>change({...emptyPlant,id:plant.id,site:plant.site,station:e.target.value})}/></label>
            <label>{prefix} calendar status<select value={plant.mode} onChange={e=>change({...emptyPlant,
              id:plant.id,site:plant.site,station:plant.station,mode:e.target.value as Plant['mode']})}>
              {Object.entries(access).map(([id,label])=><option key={id} value={id}>{label}</option>)}
            </select></label>
            {plant.mode==='local'&&<>
              <label>{prefix} working hours<input maxLength={200} value={plant.hours} onChange={e=>change({hours:e.target.value})}/></label>
              <details>
                <summary>Check a reported site exception</summary>
                <label>Approval reference<input maxLength={100} value={plant.reference} onChange={e=>change({reference:e.target.value})}/></label>
                <label>Approved hours<input maxLength={200} value={plant.approved} onChange={e=>change({approved:e.target.value})}/></label>
                <label>Valid from<input type="date" value={plant.from} onChange={e=>change({from:e.target.value})}/></label>
                <label>Valid through<input type="date" value={plant.through} onChange={e=>change({through:e.target.value})}/></label>
              </details>
            </>}
          </section>
        })}
        <button type="button" disabled={input.plants.some(p=>!p.id)} onClick={()=>void compare()}>Compare both sites</button>
        <button type="button" onClick={()=>update(empty)}>Clear site review</button>
      </fieldset>
      {error&&<p role="alert">{error}</p>}
      {result&&<div role="status">
        <p>Reported on {input.checked} · {result.covered} of 2 sites comparable for {input.day}.
          {' '}{result.affected>0?'Shared shift differs at '+result.affected+' sites.':''}</p>
        {result.rows.map(r=><section key={r.target.id}>
          <strong>{r.target.name} · {r.target.entity} · v{r.target.version} · {r.site} · {r.station}</strong>
          <p>{r.finding} · {r.minutes===undefined?'Capacity unknown':r.minutes+' minutes · '+(r.shortage?r.shortage+' minutes short':'Enough scheduled minutes')}</p>
        </section>)}
        <p>Check calendar assignments, resource availability and material supply in a sandbox.
          This estimate assumes one station, no overtime and work that can pause for breaks.</p>
      </div>}
    </>}
  </details>
}
