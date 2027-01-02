import type { OutcomeReview } from '../domain/outcome-review'

// A review decision isn't a measurement. Use only comparable reported readings.
// The baseline-to-target change supplies direction. Equal values don't specify one.
export function roomResult(review:Pick<OutcomeReview,'reading'|'aligned'|'reasons'|'target'>,confirmed:boolean){
  const {reading,aligned,reasons,target:{baseline,target}}=review
  if(!confirmed || !aligned || reasons.length || reading===null)return
  if(target===baseline && reading!==target)return 'Direction unspecified'
  return (target>baseline ? reading>=target : reading<=target) ? 'Target met' : 'Target missed'
}
