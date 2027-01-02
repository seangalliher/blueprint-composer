import { expect, it } from 'vitest'
import { approvalRoles, changeReviewer } from './approval-roles'
import { controlChanges } from './control-changes'
import { initialLinks, inspectLinks } from './step-map'
import { checkApprovals, draftApprovalChecks, sharedRevisionReview } from './approval-regression'
import { getSeedBlueprints } from './seeds'
import type { Blueprint, NodeKind } from './contracts'

function node(id:string,kind:NodeKind) {
  return {id,kind,label:id,description:id,lane:'Manager',evidenceIds:[]}
}
function edge(from:string,to:string) {
  return {id:from+'-'+to,from,to}
}
const shared:Blueprint = {
  ...getSeedBlueprints()[0],
  nodes:[node('start','trigger'),node('review','approval'),node('save','action'),node('finish','end'),node('stop','end')],
  edges:[edge('start','review'),edge('review','save'),edge('review','stop'),edge('save','finish'),edge('save','review')],
}

it.each([' TBD ', 'unknown', 'Unassigned', '  '])('treats a placeholder reviewer as missing across draft, company and version checks · %s', lane => {
  const next = structuredClone(shared)
  next.nodes[1].lane = lane
  expect(controlChanges(shared, next)[0].warning).toContain('Assign a control owner')
  expect(checkApprovals(shared, next)?.[0].issues).toContain('No role assigned.')
  expect(inspectLinks(shared, next, initialLinks(shared, next)).forward[1].concerns).toContain('Missing owner')
})

it.each(['action','agent'] as const)('checks a new shared role with upstream %s even without a route edit',kind=>{
  const before=structuredClone(shared)
  before.nodes.push({...node('prepare',kind),lane:'AP clerk'})
  before.edges[0]=edge('start','prepare')
  before.edges.push(edge('prepare','review'))
  const draft=structuredClone(before)
  draft.nodes.at(-1)!.lane='  MANAGER  '
  const warning='Verify independent review · Manager now covers approval and upstream '+kind+' · prepare'
  expect(draftApprovalChecks(before,draft)?.findings[0].review).toContain(warning)
  expect(inspectLinks(before,draft,initialLinks(before,draft)).forward[1].concerns).toContain(warning)
  expect(checkApprovals(draft,draft)?.[0].review).toEqual([])
  draft.nodes.at(-1)!.lane='AP clerk'
  expect(draftApprovalChecks(before,draft)).toBeUndefined()
  draft.nodes[1].lane='AP   clerk'
  expect(draftApprovalChecks(before,draft)?.findings[0].review).toContain(warning.replace('Manager','AP   clerk'))
  draft.nodes[1].lane='Controller'
  expect(draftApprovalChecks(before,draft)).toBeUndefined()
  draft.nodes[1].lane='TBD'
  expect(checkApprovals(before,draft)?.[0].review.join(' ')).not.toContain('Verify independent')
})

it('flags two successive invoice sign-offs moving to one role even across a decision',()=>{
  const before=structuredClone(shared)
  before.nodes.push({...node('receipt review','approval'),lane:'Receiving'},node('route','decision'))
  before.edges[0]=edge('start','receipt review')
  before.edges.push(edge('receipt review','route'),edge('route','review'),edge('route','stop'))
  const after=structuredClone(before)
  after.nodes.at(-2)!.lane=' MANAGER '
  const warning='Verify independent sign-offs · Manager now covers both approvals · receipt review'
  expect(draftApprovalChecks(before,after)?.findings[0].review).toContain(warning)
  expect(checkApprovals(before,after)?.[0].review).toContain(warning)
  expect(inspectLinks(before,after,initialLinks(before,after)).forward[1].concerns).toContain(warning)
  expect(draftApprovalChecks(after,before)).toBeUndefined()
  expect(checkApprovals(after,after)?.[0].review).toEqual([])
  after.nodes.at(-2)!.lane='TBD'
  expect(checkApprovals(before,after)?.[0].review.join(' ')).not.toContain('both approvals')
})

it('traces separate sign-offs combined into a renamed decision while excluding unrelated approvals',()=>{
  const before=structuredClone(shared)
  before.nodes.push({...node('receipt','approval'),lane:'Receiving'},
    {...node('alternate','approval'),lane:'Buyer'},{...node('retry','approval'),lane:'Controller'})
  before.edges[0]=edge('start','receipt')
  before.edges.push(edge('receipt','review'),edge('start','alternate'),edge('alternate','stop'),
    edge('save','retry'),edge('retry','review'))
  const after=structuredClone(shared)
  after.nodes[1].id='combined'
  after.nodes[1].lane='Finance'
  for(const e of after.edges){
    if(e.from==='review')e.from='combined'
    if(e.to==='review')e.to='combined'
  }
  const links=[...initialLinks(before,after),...['receipt','review','alternate','retry'].map(from=>({from,to:'combined'}))]
  const warnings=inspectLinks(before,after,links).forward[1].concerns.filter(c=>c.includes('independent sign-offs'))
  expect(warnings).toEqual(['Verify independent sign-offs · Combined with earlier approval · receipt · Receiving'])
  const same=structuredClone(before)
  for(const n of same.nodes)if(n.kind==='approval')n.lane='Manager'
  expect(checkApprovals(before,same)?.[0].review.filter(c=>c.includes('both approvals'))).toEqual([
    'Verify independent sign-offs · Manager now covers both approvals · receipt'])
})

it('tracks merged preparation across renamed IDs without flagging a parallel branch or a retry-only action',()=>{
  const before=structuredClone(shared)
  before.nodes.push(node('first','action'),{...node('second','action'),lane:'Clerk'},node('parallel','action'))
  before.edges[0]=edge('start','first')
  before.edges.push(edge('first','second'),edge('second','review'),edge('start','parallel'),edge('parallel','finish'))
  const after=structuredClone(before)
  after.nodes=after.nodes.filter(n=>n.id!=='second')
  after.nodes.find(n=>n.id==='first')!.id='merged'
  after.edges=after.edges.filter(e=>e.to!=='second')
  after.edges[0]=edge('start','merged')
  after.edges.find(e=>e.from==='second')!.from='merged'
  const links=[...initialLinks(before,after),{from:'first',to:'merged'},{from:'second',to:'merged'}]
  const concerns=inspectLinks(before,after,links).forward[1].concerns
  expect(concerns.filter(c=>c.includes('Verify independent'))).toEqual([
    'Verify independent review · Manager now covers approval and upstream action · first'])
  expect(inspectLinks(before,after,links.slice(0,-1)).forward[1].concerns.join(' ')).not.toContain('Verify independent')
})

it('warns when an approval exit can newly skip a still-reachable action on the way to the same end',()=>{
  const before=structuredClone(shared)
  before.nodes.push(node('route','decision'))
  before.edges[1]={...edge('review','route'),label:'Approve'}
  // Rejection already reaches the common end without saving. Only approval requires the action.
  before.edges[2]={...edge('review','finish'),label:'Reject'}
  before.edges.push(edge('route','save'))
  const after=structuredClone(before)
  after.edges.push(edge('route','finish'))
  const warning='Approve can now reach finish without action · save'
  expect(checkApprovals(before,after)?.[0].issues).toContain(warning)
  expect(inspectLinks(before,after,initialLinks(before,after)).forward[1].concerns).toContain(warning)
  expect(checkApprovals(after,after)?.[0].issues).not.toContain(warning)
  expect(inspectLinks(after,after,initialLinks(after,after)).forward[1].concerns).not.toContain(warning)
})

it('checks a split reviewer by mapped identity and stops at a further approval',()=>{
  const before=structuredClone(shared)
  before.edges[1].label='Approve'
  const after=structuredClone(before)
  after.nodes[2].id='record'
  after.edges=after.edges.map(e=>({...e,from:e.from==='save'?'record':e.from,to:e.to==='save'?'record':e.to}))
  after.nodes.push(node('delegate','approval'),node('route','decision'))
  after.edges.push(edge('start','delegate'),{...edge('delegate','route'),label:'Approve'},edge('route','record'),edge('route','review'))
  const links=[...initialLinks(before,after),{from:'review',to:'delegate'},{from:'save',to:'record'}]
  const review=()=>inspectLinks(before,after,links).forward[1].concerns.filter(s=>s.includes('without action'))
  expect(review()).toEqual([])
  after.edges.push(edge('route','finish'))
  expect(review()).toEqual(['delegate · Approve can now reach finish without action · save'])
  after.edges.push({...edge('delegate','finish'),label:'Approve'})
  expect(review()).toEqual([])
})

it('surfaces both sides of an unmatched approval exit without guessing that it was renamed', () => {
  const before = structuredClone(shared)
  before.edges[1].label = 'Approved'
  before.edges[2].label = 'Rejected'
  const after = structuredClone(before)
  after.edges[2] = { ...edge('review','save'), label:'Timeout' }
  const findings = [
    'Unmatched earlier exit · Rejected → stop',
    'Unmatched later exit · Timeout → save, finish',
  ]
  expect(draftApprovalChecks(before,after)?.findings[0].review).toEqual(expect.arrayContaining(findings))
  expect(inspectLinks(before,after,initialLinks(before,after)).forward[1].concerns).toEqual(expect.arrayContaining(findings))
  after.edges[2] = { ...edge('review','review'), label:'Timeout' }
  expect(checkApprovals(before,after)?.[0].review).toContain('Unmatched later exit · Timeout → no action or outcome found on this pass')
  after.edges.splice(2,1)
  expect(checkApprovals(before,after)?.[0].review).toContain(findings[0])
})

it('counts extra reachable outcomes once, stops at a new decision and excludes private details', () => {
  const after = structuredClone(shared)
  after.nodes.push(node('retry','rule'), node('one','end'), node('two','end'), node('three','end'), node('four','end'))
  after.nodes.at(-1)!.description = 'Private rationale'
  after.edges.push({ ...edge('review','retry'), label:'Retry' },
    ...['one','two','three','four','review','one'].map(id => edge('retry',id)))
  const findings = checkApprovals(shared,after)![0].review
  expect(findings).toContain('Unmatched later exit · Retry → one, two, three and 1 more')
  expect(findings.join(' ')).not.toContain('Private rationale')
})

it('traces a new shortcut around a specific approval even when a different reviewer remains', () => {
  const next = structuredClone(shared)
  next.nodes.push(node('audit','approval'))
  next.edges.push(edge('start','audit'), {...edge('audit','save'),label:'Override'}, edge('audit','review'))
  next.nodes.find(n=>n.id==='save')!.id='record'
  next.edges.forEach(e=>{
    if(e.from==='save') e.from='record'
    if(e.to==='save') e.to='record'
  })
  const links = [...initialLinks(shared,next), {from:'save',to:'record'}]
  const review = () => inspectLinks(shared,next,links).forward.find(row=>row.step.id==='review')!
  // Override → record → review now visits the action before the original reviewer.
  expect(review().concerns).toEqual(['Verify independent review · Manager now covers approval and upstream action · save',
    'Verify independent sign-offs · Manager now covers both approvals · audit','Route skips this control'])
  expect(review().bypass).toMatchObject({count:2,steps:[{id:'start'},{id:'audit'},{id:'record',branch:'Override'}]})
  links.push({from:'review',to:'audit'})
  expect(review().bypass).toBeUndefined()
  expect(review().concerns).toContain('Split or combined control')
  next.nodes.push(node('second','trigger'))
  expect(review().concerns.join(' ')).toContain('Cannot compare routes')
})

it('checks each split reviewer before the next approval and clears the exposure on repair',()=>{
  const before=structuredClone(shared)
  before.edges[1].label='Approve'
  before.edges[2].label='Reject'
  const next=structuredClone(before)
  next.nodes.push(node('delegate','approval'))
  next.nodes[2].id='record'
  next.nodes[2].label='record'
  next.edges.forEach(e=>{
    if(e.from==='save') e.from='record'
    if(e.to==='save') e.to='record'
  })
  next.edges.push(edge('start','delegate'),{...edge('delegate','record'),label:'Reject'},
    {...edge('delegate','stop'),label:'Timeout'})
  const links=[...initialLinks(before,next),{from:'review',to:'delegate'},{from:'save',to:'record'}]
  const review=()=>inspectLinks(before,next,links).forward[1].concerns
  expect(review()).toContain('delegate · Reject can now reach record before another approval')
  expect(review()).toContain('delegate · Unmatched later exit · Timeout → stop')
  expect(review().join(' ')).not.toContain('Unmatched earlier exit')
  links.pop()
  expect(review()).toContain('delegate · New or unmapped action on Reject · record')
  links.push({from:'save',to:'record'})
  next.edges[6].to='review'
  expect(review().join(' ')).not.toContain('can now reach')
  next.edges[2].label='Return'
  expect(review().join(' ')).not.toContain('Unmatched earlier exit')
  next.edges[6].label='Return'
  expect(review().filter(s=>s==='Unmatched earlier exit · Reject → stop')).toHaveLength(1)
  next.edges[6].label='Reject'
  next.edges[7].label='Reject'
  expect(review()).toContain('delegate · Multiple exits named Reject. Review each path.')
  next.edges.splice(5,1)
  expect(review()).toContain('Later control unreachable')
  expect(review()).toContain('Unmatched earlier exit · Reject → stop')
})

it('distinguishes a missing duty on one approval from a loss across all matching reviewers',()=>{
  const before=structuredClone(shared)
  before.edges[1].label='Approve'
  before.edges[2].label='Reject'
  const after=structuredClone(before)
  after.nodes.push(node('delegate','approval'))
  after.edges.push(edge('start','delegate'),{...edge('delegate','finish'),label:'Approve'})
  const links=[...initialLinks(before,after),{from:'review',to:'delegate'}]
  const review=()=>inspectLinks(before,after,links).forward[1].concerns
  expect(review()).toContain('delegate · Approve cannot reach action · save before the next approval')
  expect(review().join(' ')).not.toContain('No matching reviewer')
  after.edges[1].to='finish'
  expect(review().filter(s=>s==='No matching reviewer reaches action · save on Approve before the next approval')).toHaveLength(1)
  expect(review().join(' ')).not.toContain('cannot reach action')
  after.edges[6].to='save'
  after.edges[1].to='save'
  expect(review().join(' ')).not.toMatch(/cannot reach action|No matching reviewer/)
  after.edges.push({...edge('delegate','stop'),label:'Approve'})
  after.edges[1].to='finish'
  expect(review().join(' ')).not.toMatch(/cannot reach action|No matching reviewer/)
  expect(review()).toContain('delegate · Multiple exits named Approve. Review each path.')
})

it('calls out missing mappings separately from a lost path on both single and split reviews',()=>{
  const before=structuredClone(shared)
  before.edges[1].label='Approve'
  const after=structuredClone(before)
  after.nodes[2].kind='rule'
  const links=initialLinks(before,after).filter(l=>l.from!=='finish')
  const review=()=>inspectLinks(before,after,links).forward[1].concerns
  for(const split of [false,true]){
    if(split){
      after.nodes.push(node('delegate','approval'))
      after.edges.push(edge('start','delegate'),{...edge('delegate','finish'),label:'Approve'})
      links.push({from:'review',to:'delegate'})
    }
    expect(review().filter(s=>s==='Approve · Earlier action has no matching link · save')).toHaveLength(1)
    expect(review().filter(s=>s==='Approve · Earlier outcome has no matching link · finish')).toHaveLength(1)
    expect(review().join(' ')).not.toMatch(/no longer reaches|No matching reviewer/)
  }
})

it('ignores an outcome that already had a route around the original check', () => {
  const before = {...shared, edges:[...shared.edges,edge('start','stop')]}
  const after = {...before, edges:[...before.edges,edge('stop','stop')]}
  const result = inspectLinks(before,after,initialLinks(before,after))
  expect(result.forward.every(row=>!row.bypass)).toBe(true)
})

it('compares shared and local controls independently without exporting instruction text',()=>{
  const latest = structuredClone(shared)
  latest.version++
  latest.nodes[1].lane='Regional controller'
  latest.nodes[1].instructions='Private review instructions'
  const local = structuredClone(shared)
  local.id='local'
  local.nodes[1].lane='Site manager'
  const review=sharedRevisionReview(shared,latest,local,shared)!
  expect(review.changes).toMatchObject([{status:'Both designs changed',fields:['Owner','Instructions']}])
  expect(JSON.stringify(review)).not.toContain('Private review instructions')
  expect(review.local?.[0].review).toContain('Role changed to Site manager.')
  expect(sharedRevisionReview(shared,latest,shared,shared)?.changes[0].status).toBe('Shared change only')
  expect(sharedRevisionReview(shared,latest,latest,shared)?.changes[0].status).toBe('Shared changes matched')
  expect(sharedRevisionReview(shared,shared,local,shared)).toBeUndefined()
  expect(sharedRevisionReview(shared,{...latest,id:'other'},local,shared)).toBeUndefined()
})

it('checks both removal and introduction of a required approval',()=>{
  const latest = structuredClone(shared)
  latest.version++
  latest.nodes[1].kind='rule'
  const review=sharedRevisionReview(shared,latest,shared,shared)!
  expect(review.shared?.[0].issues).toContain('No approval at this step.')
  expect(review.local).toEqual([])
  expect(sharedRevisionReview({...latest,version:1},{...shared,version:2},latest,latest)?.local?.[0].issues).toContain('No approval at this step.')
  expect(sharedRevisionReview(shared,{...latest,edges:[]},shared,shared)?.shared).toBeUndefined()
})

it('detects a rejected branch reaching the protected action without a fresh review',()=>{
  const original = structuredClone(shared)
  original.nodes.push(node('revise','rule'))
  original.edges[1].label='Approved'
  original.edges[2]={...edge('review','revise'),label:'Rejected'}
  original.edges.push(edge('revise','stop'),edge('revise','review'))
  const draft=structuredClone(original)
  draft.version++
  draft.edges.reverse()
  expect(checkApprovals(original,draft)?.[0]).toMatchObject({issues:[],review:[]})
  draft.edges.push(edge('revise','save'))
  const finding='Rejected can now reach save without another approval here.'
  expect(checkApprovals(original,draft)?.[0].issues).toContain(finding)
  expect(sharedRevisionReview(original,draft,original,original)?.shared?.[0].issues).toContain(finding)
  const renamed=structuredClone(draft)
  for (const n of renamed.nodes) n.id='new-'+n.id
  for (const e of renamed.edges) {
    e.from='new-'+e.from
    e.to='new-'+e.to
  }
  const mapping=original.nodes.map(n=>({from:n.id,to:'new-'+n.id}))
  const trace=()=>inspectLinks(original,renamed,mapping).forward.find(row=>row.step.id==='review')!
  expect(trace().concerns).toEqual(expect.arrayContaining([finding.slice(0,-1),'Rejected can now reach finish without another approval here']))
  renamed.edges.pop()
  expect(trace().concerns).toEqual([])
  draft.edges.pop()
  draft.nodes.find(n=>n.id==='revise')!.kind='action'
  expect(checkApprovals(original,draft)?.[0].review).toContain('New action on Rejected · revise')
})

it('finds a wrong final outcome even when approval exits and all reachable actions stay unchanged',()=>{
  const original=structuredClone(shared)
  original.nodes.push(node('investigate','rule'),node('archive','rule'))
  original.edges=[edge('start','review'),{...edge('review','investigate'),label:'Rejected'},
    {...edge('review','archive'),label:'Approved'},edge('investigate','stop'),edge('investigate','review'),
    edge('archive','save'),edge('save','finish')]
  const next=structuredClone(original)
  next.version++
  next.edges[3]=edge('investigate','finish')
  next.edges.push(edge('archive','stop'))
  const result=draftApprovalChecks(original,next)!.findings[0]
  expect(result.issues).toContain('Rejected can now reach finish without another approval here.')
  expect(result.review).toContain('Rejected no longer reaches outcome · stop')
  expect(sharedRevisionReview(original,next,original,original)?.shared?.[0].issues).toEqual(result.issues)
  const trace=inspectLinks(original,next,original.nodes.map(n=>({from:n.id,to:n.id})))
  expect(trace.forward.find(r=>r.step.id==='review')?.concerns).toEqual(expect.arrayContaining([
    'Rejected can now reach finish without another approval here','Rejected no longer reaches outcome · stop']))
  next.nodes.push(node('manual','end'))
  next.edges.push(edge('investigate','manual'))
  expect(checkApprovals(original,next)?.[0].review).toContain('New outcome on Rejected · manual')
})

it('flags an action lost from a decision and ambiguous outcome names',()=>{
  const before = structuredClone(shared)
  before.edges[1].label='Approve'
  before.edges[2].label='Reject'
  const after = structuredClone(before)
  after.edges[1].label='Reject'
  after.edges[2].label='Approve'
  expect(checkApprovals(before,after)?.[0].review).toContain('Approve no longer reaches action · save')
  after.edges[2].label='Reject'
  expect(checkApprovals(before,after)?.[0].review).toContain('Multiple exits named Reject. Review each path.')
})

it('selects offline approval checks on structure changes, clears on undo and discloses missing coverage',()=>{
  const draft=structuredClone(shared)
  draft.nodes[2].label='Changed wording'
  expect(draftApprovalChecks(shared,draft)).toBeUndefined()
  draft.edges.push(edge('start','save'))
  expect(draftApprovalChecks(shared,draft)?.findings[0].issues).toContain('Can bypass approval to reach save.')
  draft.edges.pop()
  expect(draftApprovalChecks(shared,draft)).toBeUndefined()
  draft.edges.push(edge('start','missing'))
  expect(draftApprovalChecks(shared,draft)?.blocked).toContain('connections')
  draft.edges=Array(601).fill(edge('start','save'))
  expect(draftApprovalChecks(shared,draft)?.blocked).toContain('limit')
})

it('retains a reviewed retry cycle and refuses ambiguous graphs',()=>{
  expect(checkApprovals(shared,structuredClone(shared))).toMatchObject([{issues:[],review:[]}])
  expect(checkApprovals(shared,{...shared,nodes:[...shared.nodes,node('second','trigger')]})).toBeUndefined()
  expect(checkApprovals(shared,{...shared,edges:[...shared.edges,edge('start','other')]})).toBeUndefined()
})

it('catches both deleted approvals and indirect paths around an existing decision',()=>{
  const local = structuredClone(shared)
  local.nodes.push(node('shortcut','rule'))
  local.edges.push(edge('start','shortcut'),edge('shortcut','save'))
  expect(checkApprovals(shared,local)?.[0].issues).toContain('Can bypass approval to reach save.')
  local.nodes = local.nodes.filter(n=>n.id!=='review')
  local.edges = local.edges.filter(e=>e.from!=='review' && e.to!=='review')
  expect(checkApprovals(shared,local)?.[0].issues).toContain('No approval at this step.')
  expect(checkApprovals(shared,shared)?.[0].issues).toEqual([])
})

it('calls out new unreviewed outcomes and changed responsibilities without treating them as proof of bypass',()=>{
  const local = structuredClone(shared)
  local.nodes[1].lane='Controller'
  local.nodes.push(node('alternate','end'))
  local.edges.push(edge('start','alternate'))
  expect(checkApprovals(shared,local)).toMatchObject([{issues:[],review:['Role changed to Controller.','New path without this approval · alternate']}])
  local.nodes[1].lane=' '
  expect(checkApprovals(shared,local)?.[0].issues).toContain('No role assigned.')
})

it('traces a shortcut past alternative reviewers without blaming an unrelated decision',()=>{
  const original=structuredClone(shared)
  original.nodes.push(node('delegate','approval'),node('other','approval'))
  original.edges.push(edge('start','delegate'),edge('delegate','save'),edge('start','other'),edge('other','stop'))
  const draft=structuredClone(original)
  draft.version++
  draft.edges.push(edge('start','save'))
  const warning='Can reach save without any approval.'
  const checks=draftApprovalChecks(original,draft)!
  expect(checks.findings.filter(c=>c.issues.includes(warning)).map(c=>c.id)).toEqual(['review','delegate'])
  expect(checks.findings.some(c=>c.id==='other')).toBe(false)
  const links=initialLinks(original,draft)
  const trace=inspectLinks(original,draft,links).forward.find(r=>r.step.id==='delegate')!
  expect(trace.bypass?.steps.map(s=>s.id)).toEqual(['start','save'])
  expect(trace.concerns).toContain('Route skips all alternative approvals')
  expect(checkApprovals(draft,draft)?.every(c=>!c.issues.length)).toBe(true)
  draft.nodes.push(node('third','approval'))
  draft.edges.pop()
  draft.edges.push(edge('start','third'),edge('third','save'))
  expect(checkApprovals(original,draft)?.every(c=>!c.issues.length)).toBe(true)
})

it('does not require a shared approval on an existing alternate branch',()=>{
  const original = {...shared,edges:[...shared.edges,edge('start','stop')]}
  expect(checkApprovals(original,original)).toMatchObject([{issues:[],review:[]}])
})

it('traces a bypass of the final review pair even when intake approval remains',()=>{
  const original=structuredClone(shared)
  original.nodes.push(node('intake','approval'),node('delegate','approval'),node('split','rule'))
  original.edges=original.edges.filter(e=>e.from!=='start')
  original.edges.push(edge('start','intake'),edge('intake','split'),edge('split','review'),edge('split','delegate'),edge('delegate','save'))
  const draft=structuredClone(original)
  draft.version++
  draft.edges.push(edge('split','save'))
  const findings=draftApprovalChecks(original,draft)!.findings
  const warning='Can reach save without the previous final reviewers.'
  expect(findings.filter(c=>c.issues.includes(warning)).map(c=>c.id)).toEqual(['review','delegate'])
  expect(findings.some(c=>c.id==='intake')).toBe(false)
  expect(checkApprovals(original,original)?.every(c=>!c.issues.length)).toBe(true)
  expect(checkApprovals(draft,draft)?.every(c=>!c.issues.length)).toBe(true)
  const links=original.nodes.map(n=>({from:n.id,to:'next-'+n.id}))
  draft.nodes.forEach(n=>n.id='next-'+n.id)
  draft.edges.forEach(e=>{e.from='next-'+e.from;e.to='next-'+e.to})
  const trace=inspectLinks(original,draft,links).forward.find(r=>r.step.id==='delegate')!
  expect(trace.concerns).toContain('Route skips the previous final reviewers')
  expect(trace.bypass?.steps.map(s=>s.id)).toEqual(['next-start','next-intake','next-split','next-save'])
  draft.nodes.push(node('replacement','approval'))
  draft.edges.pop()
  draft.edges.push(edge('next-split','replacement'),edge('replacement','next-save'))
  expect(inspectLinks(original,draft,links).forward.some(r=>r.bypass)).toBe(false)
})

it('traces unlabeled decisions across explicit ID mappings and catches lost actions even when outcomes stay the same', () => {
  const before = structuredClone(shared)
  before.nodes.push(node('accept','rule'),node('revise','rule'))
  before.edges = [edge('start','review'), edge('review','accept'), edge('review','revise'),
    edge('revise','stop'), edge('revise','review'), edge('accept','save'), edge('save','finish')]
  const after = structuredClone(before)
  after.version++
  const links = before.nodes.map(n => ({from:n.id,to:'next-'+n.id}))
  after.nodes.forEach(n => n.id = 'next-'+n.id)
  after.edges.forEach(e => {e.from = 'next-'+e.from; e.to = 'next-'+e.to})
  const review = () => inspectLinks(before,after,links).forward.find(r => r.step.id === 'review')!.concerns
  expect(review()).toEqual([])
  after.edges.push(edge('next-revise','next-save'))
  expect(review()).toContain('revise can now reach save without another approval here')
  after.edges[5] = edge('next-accept','next-finish')
  expect(review()).toContain('accept no longer reaches action · save')
  after.edges[1].label = 'Decision'
  after.edges[2].label = 'Decision'
  expect(review()).toContain('Multiple exits named Decision. Review each path.')
})

it('requests a review for a replacement route even when neither original alternative is mandatory', () => {
  const before = structuredClone(shared)
  before.nodes.push(node('delegate','approval'))
  before.edges.push(edge('start','delegate'),edge('delegate','save'))
  const after = structuredClone(before)
  after.version++
  after.nodes.push(node('backup','approval'))
  after.edges.push(edge('start','backup'),edge('backup','save'))
  const checks = draftApprovalChecks(before,after)!.findings
  expect(checks.map(row => row.id)).toEqual(['review','delegate'])
  expect(checks.every(row => !row.issues.length && row.review.includes('Verify new reviewer backup for save.'))).toBe(true)
  const review = inspectLinks(before,after,initialLinks(before,after)).forward.find(r=>r.step.id==='delegate')!
  expect(review.bypass).toBeUndefined()
  expect(review.concerns).toContain('Verify new reviewer backup for save.')
  after.edges.pop()
  after.edges.push(edge('backup','delegate'))
  const sequential=draftApprovalChecks(before,after)!.findings
  expect(sequential.map(row=>row.id)).toEqual(['review','delegate'])
  expect(sequential.every(row=>!row.issues.length && row.review.length===1 &&
    row.review[0]==='Verify independent sign-offs · Manager now covers both approvals · backup')).toBe(true)
  after.nodes.find(n=>n.id==='backup')!.lane='Backup reviewer'
  expect(draftApprovalChecks(before,after)!.findings).toEqual([])
})

it.each(['action','agent'] as const)('marks a role preparing and reviewing the same work · %s', kind=>{
  const draft:Blueprint={...shared,
    nodes:[...shared.nodes,{...node('prepare',kind),lane:'  MANAGER  '}],
    edges:[...shared.edges,edge('start','prepare'),edge('prepare','review')]}
  expect(approvalRoles(draft).conflicts).toMatchObject([{
    approval:{id:'review'},preparers:[{id:'prepare'}],
  }])
  expect(changeReviewer(draft,'review',' manager ')).toBeUndefined()
  expect(changeReviewer(draft,'review','TBD')).toBeUndefined()
  const revised=changeReviewer(draft,'review','Controller')!
  expect(approvalRoles(revised)).toEqual({conflicts:[]})
  expect(revised.edges).toEqual(draft.edges)
  expect(draft.nodes[1].lane).toBe('Manager')
})

it('ignores downstream retry work and preparers on a separate branch',()=>{
  const separate={...shared,nodes:[...shared.nodes,node('other','agent')],
    edges:[...shared.edges,edge('start','other'),edge('other','stop')]}
  expect(approvalRoles(separate)).toEqual({conflicts:[]})
  const unassigned=structuredClone(separate)
  unassigned.nodes[1].lane='Unassigned'
  expect(approvalRoles(unassigned).conflicts[0].title).toContain('no assigned role')
  expect(changeReviewer(unassigned,'review','Manager')).toBeUndefined()
  expect(approvalRoles(changeReviewer(unassigned,'review','Controller')!).conflicts).toEqual([])
  expect(approvalRoles({...shared,edges:[]}).unknown).toContain('paths')
  const unknown={...separate,nodes:separate.nodes.map(n=>n.id==='other'?{...n,lane:'Unknown'}:n),
    edges:[...separate.edges,edge('other','review')]}
  expect(approvalRoles(unknown).unknown).toContain('assigned role')
})
