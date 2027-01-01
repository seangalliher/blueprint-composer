import {useState} from 'react'
import {Modal} from '../ui/Controls'
import {requestJson} from '../ui/workbench'
import {enterpriseDirection,type EnterpriseDirection} from '../domain/enterprise-direction'

const newResult=()=>({id:crypto.randomUUID(),metric:'',baseline:0,target:0,period:''})
const newObjective=()=>({id:crypto.randomUUID(),name:'',owner:'',results:[newResult()]})

export function EnterpriseEditor({current,saved}:{current:EnterpriseDirection|null;saved:(next:EnterpriseDirection)=>void}){
  const [draft,edit]=useState<EnterpriseDirection>()
  const [busy,setBusy]=useState(false)
  const [error,warn]=useState('')
  const close=()=>{if(!busy && confirm('Discard enterprise changes?'))edit(undefined)}
  return <>
    <button className="pf-primary" onClick={()=>{
      warn('')
      edit(structuredClone(current??{version:0,strategy:'',objectives:[]}))
    }}>{current?'Edit enterprise goals':'Set enterprise goals'}</button>
    {draft && <Modal title="Enterprise strategy and OKRs" titleId="enterprise-editor" onClose={close}>
      <form className="pf-form enterprise-form" onSubmit={async e=>{
        e.preventDefault()
        if(busy)return
        const input=enterpriseDirection.safeParse(draft)
        if(!input.success){warn('Enter a direction and complete each objective and key result.');return}
        setBusy(true)
        try{
          saved(await requestJson<EnterpriseDirection>('/api/enterprise-direction',{method:'POST',body:JSON.stringify(input.data)}))
          edit(undefined)
        }catch{warn('Could not save. Keep a copy of your changes and refresh to check for a newer version.')}
        finally{setBusy(false)}
      }}>
        <p>These goals apply to the entire enterprise. Each company keeps its own targets.</p>
        <fieldset disabled={busy}>
          <label>Enterprise strategy<textarea required maxLength={500} value={draft.strategy} onChange={e=>edit({...draft,strategy:e.target.value})}/></label>
          {draft.objectives.map((o,i)=>{
            const change=(patch:Partial<typeof o>)=>edit({...draft,objectives:draft.objectives.map(item=>item===o?{...item,...patch}:item)})
            return <fieldset key={o.id}>
              <legend>Objective {i+1}</legend>
              <label>Objective name<input required maxLength={500} value={o.name} onChange={e=>change({name:e.target.value})}/></label>
              <label>Accountable owner<input required maxLength={500} value={o.owner} onChange={e=>change({owner:e.target.value})}/></label>
              {o.results.map((r,j)=>{
                const result=(patch:Partial<typeof r>)=>change({results:o.results.map(item=>item===r?{...item,...patch}:item)})
                return <fieldset key={r.id}><legend>Key result {j+1}</legend>
                  <label>Metric<input required maxLength={500} value={r.metric} onChange={e=>result({metric:e.target.value})}/></label>
                  <div className="pf-actions">{(['baseline','target'] as const).map(k=>
                    <label key={k}>{k==='baseline'?'Baseline':'Target'}<input type="number" step="any" required defaultValue={r[k]} onChange={e=>result({[k]:e.target.valueAsNumber})}/></label>)}</div>
                  <label>Period<input required maxLength={500} value={r.period} onChange={e=>result({period:e.target.value})}/></label>
                  {o.results.length>1 && <button type="button" onClick={()=>change({results:o.results.filter(item=>item!==r)})}>Remove key result</button>}
                </fieldset>
              })}
              <div className="pf-actions"><button type="button" disabled={o.results.length>=100} onClick={()=>change({results:[...o.results,newResult()]})}>Add key result</button>
                <button type="button" onClick={()=>edit({...draft,objectives:draft.objectives.filter(item=>item!==o)})}>Remove objective</button></div>
            </fieldset>
          })}
          <button type="button" disabled={draft.objectives.length>=100} onClick={()=>edit({...draft,objectives:[...draft.objectives,newObjective()]})}>Add objective</button>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <div className="pf-actions"><button type="submit" disabled={busy} className="pf-primary">Save enterprise goals</button>
          <button type="button" disabled={busy} onClick={close}>Cancel</button></div>
      </form>
    </Modal>}
  </>
}
