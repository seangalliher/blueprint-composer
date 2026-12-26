import type { goalEvidence } from './goal-evidence'
import { compareProcess, inputs, type Assumptions } from './process-comparison'
import { validEstimates, type SavedComparison } from './saved-comparison'

export type EffortSample=ReturnType<typeof goalEvidence>[number]

export function effortGap(row:EffortSample,now:number) {
  if(row.simulation)return 'Use reported cases from a deployed workflow. Simulations cannot validate effort.'
  if(!row.revisionCurrent||!row.identity)return 'Check the company design and published workflow revision.'
  const s=row.sample.summary
  if(row.gaps.length||s.minutes===null||s.count<1||s.count!==s.population||row.last>now)
    return 'Resolve the sample gaps before comparing effort.'
  const check=row.studio?.check
  const at=Date.parse(check?.checkedAt??'')
  if(check?.status!=='aligned'||check.lifecycle!=='published'||check.revision!=='same'||
     !(at>=row.last&&at<=now))return 'Check the published workflow in Studio after the last case.'
}

export function priorEstimate(row:EffortSample,plan:SavedComparison) {
  const t=row.sample.trace
  return plan.companyId===t.company&&plan.processId===t.process&&plan.blueprintId===t.blueprint&&
    plan.processVersion===t.processVersion&&plan.blueprintVersion===t.version&&plan.model===1&&
    Date.parse(plan.savedAt)<row.first&&validEstimates(plan)
}

export function effortCheck(row:EffortSample,plan:SavedComparison,option:string,confirmed:boolean,now:number) {
  if(effortGap(row,now)||!priorEstimate(row,plan))return
  const selected=compareProcess(plan.estimates).options.find(o=>o.name===option)
  if(!selected)return
  const required:(keyof Assumptions)[]=['routine','share','work']
  if(selected.early)required.push('check','prevent')
  if(selected.ai)required.push('eligible','success','review')
  const missing=required.filter(k=>!plan.edited.includes(k)).map(k=>inputs[k][0])
  if(missing.length||!confirmed)return {missing,required}
  const s=row.sample.summary
  const projected=selected.hours*60/plan.estimates.cases
  const reported=s.minutes!/s.count
  const costs = variableCost(row, plan, selected, projected, reported)
  return {missing,required,projected,reported,difference:reported-projected,costs}
}

// Reconcile the variable components only. The case report has no measured
// counterpart for the scenario's monthly overhead or implementation costs.
function variableCost(row:EffortSample,plan:SavedComparison,design:ReturnType<typeof compareProcess>['options'][number],
  projected:number,reported:number) {
  const {rates,first,sample:{summary}}=row
  if (rates.currency!=='USD') return {gap:'The scenario uses USD. This report uses '+rates.currency+'.'}
  if (!(Date.parse(rates.effective)<=first)) return {gap:'The rate date falls after the sample started or is missing.'}
  if (summary.credits===null) return {gap:'Reported credits are missing.'}
  if (!plan.edited.includes('rate') || (design.ai && !plan.edited.includes('price')))
    return {gap:'The scenario still uses an example staff rate or AI price.'}
  const {rate,price,cases}=plan.estimates
  const labor=projected*rate/60
  const ai=design.ai ? design.attempts*price/cases : 0
  const actualLabor=reported*rates.hourly/60
  const credits=summary.credits*rates.price/summary.count
  return {
    aiDesign:design.ai,labor,ai,actualLabor,credits,
    projected:labor+ai,reported:actualLabor+credits,
    timeEffect:(reported-projected)*rate/60,
    rateEffect:reported*(rates.hourly-rate)/60,
    usageEffect:credits-ai,
    difference:actualLabor+credits-labor-ai,
  }
}
