import { tolerancePoints } from './invoice-price'
import { simulateTolerance } from './invoice-simulation'
import type { ChangeView, CompanyChange } from './company-change'

export const ruleFileLimit=16384

function pattern(value:string) {
  // Never include boundary cases derived from the original company's limit.
  const points=tolerancePoints(value)
  if(points===undefined)return
  const limit=points/100+'%'
  const sample=simulateTolerance(limit,limit)
  if(!sample || sample.broken)return
  return {
    format:'composer.invoice-limit/1',limit,lineLimitUsd:100,
    cases:sample.rows.map(({line,expected})=>({line,expected})),
  }
}

export function reviewedRule(plan:Pick<CompanyChange,'version'|'id'>,data:Pick<ChangeView,'plans'|'fingerprint'>) {
  const current=data.plans.find(p=>p.id===plan.id && p.version===plan.version)
  if(!current?.reviewedBy?.trim() || current.fingerprint!==data.fingerprint)return
  const limits=current.edits.filter(e=>e.key==='tolerance')
  return limits.length===1 ? pattern(limits[0].value) : undefined
}

export function readRule(text:string) {
  if(text.length>ruleFileLimit)throw Error('File too large')
  const input:unknown=JSON.parse(text)
  const rule=input && typeof input==='object' && 'limit' in input && typeof input.limit==='string'
    ? pattern(input.limit) : undefined
  if(!rule || JSON.stringify(rule)!==JSON.stringify(input))throw Error('Unexpected rule or cases')
  return rule
}
