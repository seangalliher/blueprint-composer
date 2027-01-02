import type { OutcomeReview } from '../domain/outcome-review'

// A review decision isn't a measurement. Use only comparable reported readings.
// The baseline-to-target change supplies direction. Equal values don't specify one.
export function roomResult(review:Pick<OutcomeReview,'reading'|'aligned'|'reasons'|'target'>,confirmed:boolean){
  const {reading,aligned,reasons,target:{baseline,target}}=review
  if(!confirmed || !aligned || reasons.length || reading===null)return
  if(target===baseline && reading!==target)return 'Direction unspecified'
  return (target>baseline ? reading>=target : reading<=target) ? 'Target met' : 'Target missed'
}

type Report={
  review:Pick<OutcomeReview,'start'|'end'|'reading'|'aligned'|'reasons'|'target'>
  context:string
}

// Reports can arrive out of order. Keep separate cohorts in history and
// withhold the room verdict when there isn't one comparable closed period.
export function roomPeriod(targets:{reports:Report[]}[],now:number){
  const reports=targets.flatMap(t=>t.reports)
  if(!reports.length)return
  const end=reports.reduce((date,r)=>r.review.end>date?r.review.end:date,'')
  if(Date.parse(end)+86400000>now)return
  const latest=targets.map(t=>t.reports.filter(r=>r.review.end===end))
  const start=latest[0][0]?.review.start
  if(!start || latest.some(rows=>rows.length!==1 || rows[0].review.start!==start))return
  const results=latest.map(([r])=>roomResult(r.review,r.context==='Scope confirmed at review'))
  if(results.some(status=>status!=='Target met' && status!=='Target missed'))return
  return {start,end,missed:results.includes('Target missed')}
}
