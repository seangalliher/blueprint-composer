import type { Blueprint } from './contracts'

export const inputs = {
  cases: ['Monthly cases', 1000, 10000000],
  routine: ['Required minutes per case', 6, 10000],
  share: ['Cases needing investigation (%)', 30, 100],
  work: ['Minutes per investigation', 20, 10000],
  rate: ['Hourly staff cost ($)', 48, 100000],
  cash: ['Released time convertible to cash (%)', 0, 100],
  prevent: ['Investigations prevented (%)', 40, 100],
  check: ['Added check per case (minutes)', 1, 10000],
  rules: ['Earlier checks per month ($)', 100, 10000000],
  eligible: ['Investigations eligible for AI (%)', 80, 100],
  success: ['AI briefs accepted after review (%)', 85, 100],
  review: ['Minutes to verify each AI brief', 4, 10000],
  price: ['AI cost per attempt ($)', 0.3, 100000],
  fixed: ['Monthly AI overhead ($)', 150, 10000000],
  setup: ['One-time AI setup ($)', 2400, 100000000],
} as const
export type Assumptions = Record<keyof typeof inputs, number>
export const levers = Object.keys(inputs) as (keyof Assumptions)[]
export const illustrative = Object.fromEntries(levers.map(k=>[k,inputs[k][1]])) as Assumptions

export function compareProcess(a: Assumptions) {
  if (levers.some(k=>!Number.isFinite(a[k]) || a[k]<0 || a[k]>inputs[k][2]) ||
      !Number.isInteger(a.cases) || a.cases<1) throw Error('Check the scenario inputs.')
  const initial = a.cases*a.share/100
  const baseline = (a.cases*a.routine+initial*a.work)/60
  function model(name:string, early:boolean, ai:boolean) {
    const prevented = early ? initial*a.prevent/100 : 0
    const remaining = initial-prevented
    const attempts = ai ? remaining*a.eligible/100 : 0
    const accepted = attempts*a.success/100
    const manual = remaining-accepted
    const hours = (a.cases*(a.routine+(early?a.check:0))+manual*a.work+attempts*a.review)/60
    const released = baseline-hours
    const spend = (early?a.rules:0)+(ai?a.fixed+attempts*a.price:0)
    const savings = released*a.rate*(released>0?a.cash/100:1)-spend
    return {name,early,ai,prevented,attempts,manual,hours,released,spend,
      cost: (hours*a.rate+spend)/a.cases, savings, year: savings*12-(ai?a.setup:0)}
  }
  const today=model('Today',false,false)
  const checks=model('Earlier checks',true,false)
  const assisted=model('AI briefs',false,true)
  const combined=model('Checks + AI',true,true)
  const bestPlain=checks.year>today.year?checks:today
  const bestAI=combined.year>assisted.year?combined:assisted
  const incremental=bestAI.year-bestPlain.year
  const monthly=bestAI.savings-bestPlain.savings
  return {options:[today,checks,assisted,combined],bestPlain,bestAI,incremental,
    payback:monthly>0?a.setup/monthly:null}
}

// Keep the benchmark independent of the entered unit price. Both AI designs
// can cross break-even at different prices because checks change the volume.
export function attemptBudgets(a:Assumptions) {
  const {options,bestPlain}=compareProcess({...a,price:0})
  return options.filter(o=>o.ai).map(o=>{
    const monthly=(o.year-bestPlain.year)/12
    return {name:o.name,attempts:o.attempts,monthly,
      breakEven:o.attempts>0 && monthly>=0 ? monthly/o.attempts : null}
  })
}

// Re-select both alternatives at each percentage. The cheapest design can switch.
export function cashRange(a:Assumptions){
  const winning:number[]=[]
  for(let cash=0;cash<=100;cash++){
    if(compareProcess({...a,cash}).incremental>=0.005)winning.push(cash)
  }
  if(!winning.length)return 'AI never saves more cash in year one at whole percentages from 0 to 100%.'
  const first=winning[0]
  if(winning.length!==101-first)return 'AI leads at some percentages starting at '+first+'%. Compare each setting.'
  return 'AI leads on first-year cash from '+first+'% of released time converted to savings (whole percentages).'
}

export function opportunities(b:Blueprint) {
  const suggestions = []
  for (const n of b.nodes) {
    if(n.kind==='trigger'||n.kind==='end')continue
    const text = n.label+' '+n.description
    if (n.kind==='approval') suggestions.push({n,kind:'Keep human review',reason:'Keep rejection and escalation available. Check whether a better brief would save review time.'})
    else if (n.kind==='read'||n.kind==='rule'||/\b(read|check|verify|match|validate|collect)\b/i.test(text))
      suggestions.push({n,kind:'Check earlier',reason:'Could required inputs be checked on arrival? Count only investigations avoided without skipping a control.'})
    else if (n.kind==='agent'||(['action','decision'].includes(n.kind)&&/\b(investigate|explain|research|analyze|review|summarize|compare)\b/i.test(text)))
      suggestions.push({n,kind:'Test an AI brief',reason:'Could a draft with evidence shorten investigation? Include verification time and full manual fallback.'})
  }
  return suggestions
}
