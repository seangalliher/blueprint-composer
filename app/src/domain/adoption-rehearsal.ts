import type { ImpactReport } from './approval-regression'
import { invoiceCases } from './invoice-simulation'
import { tolerancePoints } from './invoice-price'

export function replayWarning(row:Copy){
  if(!row.price || row.replay?.result==='Matched')return ''
  return row.replay?.result==='Route mismatch'?'Saved route mismatch':'Saved decision unverified'
}

type Copy = Pick<ImpactReport['rows'][number],'company'|'process'|'price'|'local'|'checks'|'label'|'replay'>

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
      return {...data,status:'Rule unavailable',tests:[],changed:0}
    const tests=cases.map(({title,check})=>{
      const before=check(current*100)
      const after=check(next)
      const changed=before.actual.route!==after.actual.route
      return {title,from:before.actual.route,to:after.actual.route,expected:after.expected,
        expectedBefore:before.expected,changed,failed:before.broken || after.broken || (!chosen && changed)}
    })
    const changed=tests.filter(t=>t.changed).length
    const status=tests.some(t=>t.failed)?'Unexpected route':changed?'Routes change':'Routes unchanged'
    return {...data,status,tests,changed}
  })
  return {projections,cases:cases.length,limit:draft/100,
    skipped:projections.filter(r=>!r.tests.length).length,
    approvalGaps:projections.filter(r=>r.approval==='Gap').length,
    unknown:projections.filter(r=>r.approval!=='Paths retained' && r.approval!=='Gap').length,
    failed:projections.filter(r=>r.tests.some(t=>t.failed)).length}
}
