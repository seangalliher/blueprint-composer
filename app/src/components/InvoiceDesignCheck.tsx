import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, ArrowRight } from 'lucide-react'
import { trialResult } from '../domain/invoice-trial'
import type { InvoiceDesignCheck } from '../domain/invoice-design-check'
import type { CompanyView } from '../domain/company-design'
import { ClashFollowUp } from './ClashFollowUp'
import { saveInvoiceLimit } from '../ui/invoice-limit'
import './InvoiceDesignCheck.css'

export function InvoiceLimitReview({check,view,panel,inspect,settings,refresh,blocked}:{
  check:InvoiceDesignCheck;view:CompanyView;panel:HTMLDivElement|null
  inspect:()=>void;settings:()=>void;refresh:()=>void;blocked:boolean
}) {
  const [state,set]=useState<'start'|'review'|'saving'|'failed'>('start')
  const {process,step,rule,saved,percent,reason,status}=check
  const proposal=useRef<HTMLElement>(null)
  const pending=state==='saving'
  useEffect(()=>{
    if(state==='review' && window.matchMedia('(max-width:900px)').matches){
      proposal.current?.focus()
      proposal.current?.scrollIntoView({block:'center'})
    }
  },[state])
  async function apply(){
    if(!percent || state!=='review' || blocked)return
    set('saving')
    try{
      await saveInvoiceLimit(view,process.id,percent)
      refresh()
    }catch{
      set('failed')
    }
  }
  const review=state==='review' || pending
  const save=<button className="desk-add pf-primary" disabled={blocked || pending} onClick={apply}>
    {pending?'Saving…':'Save '+percent+'% revision'}</button>
  return <div className="invoice-limit" data-status={status}>
    {panel && status==='clash' && createPortal(
      state==='failed' ? <button className="desk-add" onClick={refresh}>Reload design</button> :
      review ? <div className="limit-desktop">{save}</div> :
      percent ? <button className="desk-add" disabled={blocked} onClick={()=>{inspect();set('review')}}>Review fix <ArrowRight/></button> :
        <button className="desk-add" disabled={blocked} onClick={settings}>Review policy</button>,panel)}
    {status==='unknown' ? <p>{!rule.linked?'No company tolerance is linked to this workflow.':
      !step?'The price decision is missing. Review the adopted steps.':rule.message}</p> : <>
      <div className="limit-source"><strong>Finance design v{saved.version} · {rule.points!/100}%</strong>
        <span>Invoice tolerance · {saved.draft.owner}</span></div>
      <div className="limit-source"><strong>Workflow v{process.revision} · {process.priceRule}%</strong>
        <span>{step?.label} · {process.owner}</span></div>
    </>}
    {status==='clash' && <>
      <p><AlertTriangle aria-hidden="true"/> Resolve this difference before creating a Studio draft.</p>
      {reason && <p>{reason}</p>}
      {state==='start' && step && <ClashFollowUp view={view} owner={saved.draft.owner}
        target={{company:saved.company,process:process.id,processVersion:process.version,blueprint:process.blueprint,
          revision:process.revision,step:step.id,policy:saved.version}} blocked={blocked} refresh={refresh}/>}
      {percent && review && <section ref={proposal} aria-label="Proposed workflow change" tabIndex={-1}>
        <h3>Use {percent}% in the workflow</h3>
        <p>On a sample $101.50 invoice for a $100 order, the route changes from
          {' '}<strong>{trialResult(process.priceRule!).route}</strong> to <strong>{trialResult(percent).route}</strong>.</p>
        <p>The $100 line limit stays. Composer keeps the owner, reviewer and linked settings. It adds the shared example if missing and saves a new local draft for review.</p>
        <p>Finance and Copilot Studio stay unchanged.</p>
        <div className="limit-mobile">{save}</div>
        <button disabled={pending} onClick={()=>set('start')}>Cancel</button>
      </section>}
      {state==='failed' && <p role="alert">Couldn’t confirm the switch. Reload to check the saved revisions before trying again.</p>}
    </>}
    {state==='start' && <>
      {step && rule.currentInvoiceStep && <button onClick={inspect}>Show decision</button>}
      {(status!=='clash' || percent) && <button disabled={blocked} onClick={settings}>Review company policy</button>}
    </>}
  </div>
}
