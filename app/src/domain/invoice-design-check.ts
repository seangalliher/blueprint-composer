import { checkPriceRule, currentStep, type CompanyView } from './company-design'

// Only a saved, explicitly linked tolerance governs a company workflow (AD-0053).
export function invoiceDesignCheck(view:CompanyView, company:string, id:string, revision:number) {
  const saved=view.history[0]
  const process=view.current.processes.find(p=>p.id===id)
  if(view.current.company.id!==company || saved?.company!==company ||
    !process?.priceRule || process.revision!==revision) return
  const rule=checkPriceRule(process,saved.draft)
  if(!rule)return
  const step=process.steps.find(s=>s.id==='step-4' && s.kind==='decision')
  const confirmed=rule.currentInvoiceStep && !!step && rule.points!==undefined
  const status=!confirmed?'unknown':rule.blocked?'clash':'aligned'
  const percent=rule.points===100?1:rule.points===200?2:undefined
  const reason=view.priceSwitchBlocks?.[id] ||
    (process.workflows.length?'This workflow already has links. Review them before changing the rule.':
      process.drift || saved.fingerprint!==view.fingerprint ||
      saved.draft.requirements?.some(link=>!currentStep(view.current.processes,link))
        ? 'Review changes in the company design before switching the workflow.':
        !percent?'Only the 1% and 2% examples support a local switch.':undefined)
  return {
    status,step,process,rule,saved,reason,percent:status==='clash' && !reason?percent:undefined,
    title:status==='clash'?'Finance and the workflow use different invoice limits':
      status==='aligned'?'The invoice percentages match':'Can’t check the invoice limit',
  } as const
}

export type InvoiceDesignCheck=NonNullable<ReturnType<typeof invoiceDesignCheck>>
