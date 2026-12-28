import {useEffect,useState} from 'react'
import {impactResult,type SavedImpact} from '../domain/operating-impact'
import {spendingComparison,spendingInput,type SpendingInput,type Statement} from '../domain/operating-spending'
import {requestJson} from '../ui/workbench'

const fields={labor:'Labor paid',credits:'Credit charges',licenses:'Licenses',operations:'Other operations',implementation:'Implementation'}
const keys=Object.keys(fields) as (keyof typeof fields)[]
const amount=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:6})
type Props={row:SavedImpact;cutoff:string;editable?:boolean}
type State={entries:Statement[];superseded:boolean}

function Costs({entry,row}:{entry:SpendingInput;row:SavedImpact}){
  const {gaps,result}=spendingComparison(row,entry)
  const quality=impactResult(row).result
  return <div>
    <strong>Operating result · {quality?.status??'Insufficient evidence'}{quality?.breach?' · Reopening ceiling exceeded':''}</strong>
    <p>{entry.before.currency} · Baseline → Follow-up</p>
    {keys.map(k=><p key={k}>{fields[k]} · {entry.before[k]??'Unknown'} → {entry.after[k]??'Unknown'}</p>)}
    {result?<div>
      <p>Operating cost reduction · {amount.format(result.operatingReduction)} · Investment {amount.format(result.investment)}</p>
      <strong>Net reduction after investment · {amount.format(result.net)}</strong>
      <p>{result.roiPercent===null?'ROI unavailable at zero investment.':
        'Single-period ROI · '+amount.format(result.roiPercent)+'%'}</p>
    </div>:<><strong>ROI unavailable</strong><ul>{gaps.map(g=><li key={g}>{g}</li>)}</ul></>}
    <small>Net reduction is baseline operating spending minus follow-up spending and incremental investment.
      ROI divides that reduction by investment. Reported amounts only. No causal or annual savings claim.</small>
  </div>
}

function Records({row,cutoff,editable}:Props){
  const url='/api/company-changes/'+encodeURIComponent(row.afterReport.company)+'/impact-spending'
  const scope={process:row.process,review:row.previous,recorded:row.recorded,cutoff}
  const body=JSON.stringify(scope)
  const [state,set]=useState<State>()
  const [draft,preview]=useState<SpendingInput>()
  const [message,say]=useState('')
  const [busy,lock]=useState(false)
  const [editing,edit]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    requestJson<State>(url+'/read',{method:'POST',body,signal:controller.signal}).then(set)
      .catch(()=>{if(!controller.signal.aborted)say('Unable to read spending. Reopen the review.')})
    return ()=>controller.abort()
  },[url,body])
  async function save(input:SpendingInput){
    lock(true)
    try{
      set(await requestJson<State>(url,{method:'POST',body:JSON.stringify(input)}))
      preview(undefined)
      edit(false)
      say('Spending saved locally.')
    }catch{say('Unable to save. Reopen the review and check for a correction or a newer statement.')}
    finally{lock(false)}
  }
  return <div>
    <p>Use actual spending for these two periods. Freed hours and assumed rates do not establish cash savings.</p>
    <div role="status">{message}</div>
    {state?.superseded && <p>This operating evidence has been superseded. Statements are historical.</p>}
    {state?.entries.map((entry,i)=><details key={entry.previous} open={i===0}>
      <summary>{i?'Earlier':'Latest'} statement · v{entry.previous+1} · {entry.saved.slice(0,10)} UTC</summary>
      <p>{entry.reason}</p>
      {[entry.before,entry.after].map((c,j)=><p key={j}>{j?'Follow-up':'Baseline'} · {c.source} · {c.allocation} · {c.basis}</p>)}
      <Costs entry={entry} row={row}/>
    </details>)}
    {state && !state.entries.length && <p>No spending recorded for this review.</p>}
    {state && !state.superseded && editable && (!editing?
      <button type="button" className="button button-secondary" onClick={()=>{edit(true);say('')}}>
        {state.entries.length?'Add spending correction':'Add spending'}
      </button>:
      <form onChange={()=>{preview(undefined);say('')}} onSubmit={e=>{
        e.preventDefault()
        if(busy)return
        if(draft){void save(draft);return}
        const f=new FormData(e.currentTarget)
        const currency=String(f.get('currency')).trim().toUpperCase()
        const read=(side:string)=>({
          currency,reviewed:f.has('checked'),source:f.get(side+'source'),allocation:f.get(side+'allocation'),
          basis:f.get(side+'basis'),...Object.fromEntries(keys.map(k=>[k,f.get(side+k)||null])),
        })
        const parsed=spendingInput.safeParse({...scope,previous:state.entries.length,reason:f.get('reason'),
          before:read('before'),after:read('after')})
        if(!parsed.success){say('Check the sources, currency and amounts. Use up to six decimal places.');return}
        if(parsed.data.before.allocation.normalize('NFKC').toLowerCase()===parsed.data.after.allocation.normalize('NFKC').toLowerCase()){
          say('Give each period a different allocation reference.');return
        }
        preview(parsed.data)
        say('Check the comparison before saving.')
      }}>
        <fieldset disabled={busy}>
          <legend>Reported spending · {row.selection.compare} → {row.selection.date}</legend>
          <p>Enter each period in full. Leave unknown charges blank. Enter zero only for confirmed zero costs.
            Record implementation spending only in the follow-up. Use distinct allocation references.</p>
          <label>Reporting currency<input name="currency" required maxLength={3}
            defaultValue={row.performancePlan?.currency} readOnly={!!row.performancePlan}/></label>
          <div className="timeline-dates">
            {(['before','after'] as const).map(side=><fieldset key={side}>
              <legend>{side==='before'?'Baseline spending':'Follow-up spending'}</legend>
              <label>Expense source<input name={side+'source'} required maxLength={160}/></label>
              <label>Allocation reference<input name={side+'allocation'} required maxLength={160}/></label>
              <label>Allocation method<input name={side+'basis'} required maxLength={160}/></label>
              {keys.map(k=><label key={k}>{fields[k]}<input name={side+k} inputMode="decimal" maxLength={17}
                defaultValue={side==='before'&&k==='implementation'?'0':undefined}
                readOnly={side==='before'&&k==='implementation'}/></label>)}
            </fieldset>)}
          </div>
          <label>Reason for this entry<input name="reason" maxLength={160} required/></label>
          <label><input type="checkbox" name="checked" required/> I reviewed the source and allocations for both periods.</label>
          {draft && <Costs entry={draft} row={row}/>}
          <div className="cp-actions">
            <button className="button button-secondary" type="submit">{draft?'Save spending':'Preview spending'}</button>
            <button className="button button-secondary" type="button" onClick={()=>{preview(undefined);edit(false);say('')}}>Cancel spending entry</button>
          </div>
        </fieldset>
      </form>)}
  </div>
}
export function OperatingSpending(props:Props){
  const [open,toggle]=useState(false)
  return <div>
    <button className="button button-secondary" type="button" aria-expanded={open}
      onClick={()=>toggle(v=>!v)}>Reported cash spending</button>
    {open && <Records {...props}/>}
  </div>
}
