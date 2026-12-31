import type { ImpactReport } from './approval-regression'
import { invoiceCases } from './invoice-simulation'
import { tolerancePoints } from './invoice-price'

const suiteSize=invoiceCases([100,200]).length

export function matchedReplay(test:Copy['replay']){
  return test?.result==='Matched' && test.cases===suiteSize
}

export function replayWarning(row:Copy){
  if(!row.price || matchedReplay(row.replay))return ''
  return row.replay?.result==='Route mismatch'?'Saved route mismatch':'Saved decision unverified'
}

type Copy = Pick<ImpactReport['rows'][number],'company'|'process'|'price'|'local'|'checks'|'label'|'replay'> &
  Partial<Pick<ImpactReport['rows'][number],'review'|'update'>>

function assess(row:Copy,limit:number|undefined,simulated:boolean,unexpected:boolean,changes:number){
  const failures:string[]=[],gaps:string[]=[],reviews:string[]=[]
  if(unexpected)failures.push('A simulated route differs from its expected outcome.')
  if(row.replay?.result==='Route mismatch')failures.push('The saved decision returned an unexpected route.')
  else if(!matchedReplay(row.replay))gaps.push('The saved decision has no complete '+suiteSize+'-case result.')
  if(!row.checks?.length)gaps.push('No shared approval path was verified.')
  for(const check of row.checks??[]){
    for(const issue of check.issues)failures.push(check.label+' · '+check.role+' · '+issue)
    for(const note of check.review)reviews.push(check.label+' · '+note)
  }
  if(!simulated)gaps.push('The saved invoice rule is unavailable for this simulation.')
  if(row.price?.linked===undefined)gaps.push('Confirm the company tolerance and its link to the invoice decision.')
  else if(limit!==undefined && Math.round(row.price.linked*100)!==limit)
    reviews.push('The simulated limit differs from the linked company policy of '+row.price.linked+'%.')
  if(row.price?.blocked)reviews.push('Resolve the saved company policy discrepancy before switching.')
  if(row.update)reviews.push('Compare the newer shared blueprint before adopting it.')
  reviews.push(...row.review??[])
  if(changes)reviews.push('Review the changed routes with the process owner. Simulation does not approve a change.')
  const verdict=failures.length?'Failed':!simulated?'Skipped':gaps.length?'Incomplete':reviews.length?'Review needed':'Local checks matched'
  return {verdict,reasons:[...failures,...gaps,...reviews]}
}

export function rehearseAdopters(rows:Copy[], selected:string, proposed:string){
  const draft=tolerancePoints(proposed)
  if(draft===undefined || !selected || !rows.some(r=>r.process===selected) ||
    new Set(rows.map(r=>r.process)).size!==rows.length)return
  // Include both supported workflow limits even if the target is the only adopter.
  const cases=invoiceCases([100,200,draft])
  const target=rows.find(r=>r.process===selected)!
  const projections=rows.map(row=>{
    const current=row.price?.percent
    const chosen=row.process===selected
    const next=chosen?draft:current===undefined?undefined:current*100
    const approval=!row.checks?'Unknown':row.checks.some(c=>c.issues.length)?'Gap':
      row.checks.some(c=>c.review.length)?'Review approvals':row.checks.length?'Paths retained':'No shared approval'
    const reason=chosen?'Selected for a proposed limit':row.company===target.company?
      'Another copy in the same company must keep its rule':'Another company using this process must keep its rule'
    const data={row,chosen,reason,approval}
    if(!row.local || (current!==1 && current!==2) || next===undefined)
      return {...data,status:'Rule unavailable',tests:[],changed:0,...assess(row,next,false,false,0)}
    const tests=cases.map(({title,check})=>{
      const before=check(current*100)
      const after=check(next)
      const changed=before.actual.route!==after.actual.route
      return {title,from:before.actual.route,to:after.actual.route,expected:after.expected,
        expectedBefore:before.expected,changed,failed:before.broken || after.broken || (!chosen && changed)}
    })
    const changed=tests.filter(t=>t.changed).length
    const status=tests.some(t=>t.failed)?'Unexpected route':changed?'Routes change':'Routes unchanged'
    return {...data,status,tests,changed,...assess(row,next,true,tests.some(t=>t.failed),changed)}
  })
  return {projections,cases:cases.length,limit:draft/100,
    failedDesigns:projections.filter(r=>r.verdict==='Failed').length,
    incomplete:projections.filter(r=>r.verdict==='Incomplete').length,
    review:projections.filter(r=>r.verdict==='Review needed').length,
    matched:projections.filter(r=>r.verdict==='Local checks matched').length,
    skippedDesigns:projections.filter(r=>r.verdict==='Skipped').length,
    skipped:projections.filter(r=>!r.tests.length).length,
    approvalGaps:projections.filter(r=>r.approval==='Gap').length,
    unknown:projections.filter(r=>r.approval!=='Paths retained' && r.approval!=='Gap').length,
    failed:projections.filter(r=>r.tests.some(t=>t.failed)).length}
}
