import { approvalCondition, modelApprovals, approvalRoutes } from './procedure-approvals'
import { validateBlueprint } from './blueprint'
import { planRows } from './choices'
import { expect, it } from 'vitest'
import { incompleteStep, initialPassages, reconcileProcedure, type Passage } from './procedure-review'
import { parseRequirementDocument, wrappedActions } from './blueprint'
it('uses the same missing role and action rules in preview and save',()=>{
  const task={action:'Check receipts',role:'Buyer',quote:'Check receipts',kind:'Task' as const}
  expect(incompleteStep(task)).toBeUndefined()
  for(const role of ['',' ',' unASSIGNED ']){
    const row={...task,role}
    expect(incompleteStep(row)).toBe('role')
    expect(incompleteStep({...row,action:' '})).toBe('action')
    expect(()=>reconcileProcedure('Receipts',row.quote,[row])).toThrow('Complete action and role for step 1')
  }
})
it('offers only complete line boundaries within one short list item', () => {
  expect(wrappedActions('Step 2: [x] Review\r\nthe amount\r\nbefore approval.')).toEqual([
    'Review', 'Review the amount', 'Review the amount before approval.',
  ])
  for (const quote of ['1. Single', '1. First\n2. Second', '1. Subject\n\nNote', 'Prose\nonly',
    '1. Item\n| table |', '1. ' + 'x'.repeat(150) + '\nnext', '- A\n' + 'x'.repeat(1200)]) {
    expect(wrappedActions(quote)).toEqual([])
  }
})

const title = 'Returns'
const text = 'The clerk checks evidence. A manager must approve the return.'
const rows: Passage[] = [
  { quote: 'The clerk checks evidence.', action: 'Check evidence', role: 'Clerk', kind: 'Task' },
  { quote: 'A manager must approve the return.', action: 'Review return', role: 'Manager', kind: 'Approval' },
]
it('leaves prose unsequenced until a user supplies a reviewed interpretation', () => {
  expect(initialPassages(parseRequirementDocument(title, text))).toHaveLength(0)
  const table = reconcileProcedure(title, text, rows)
  const b = parseRequirementDocument(title, table)
  expect(initialPassages(b).map((r) => [r.action, r.role])).toEqual(rows.map((r) => [r.action, r.role]))
  expect(
    b.sources.find((s) => s.text.includes('Review return') && s.id.startsWith('requirement-line'))?.text,
  ).toContain('Approval')
  expect(
    planRows(b, 'AP', 'Recurring')
      .find((r) => r.node.id === 'step-2')
      ?.choices.filter((c) => !c.blocked)
      .map((c) => c.method),
  ).toEqual(['Person'])
  expect(b.nodes.some((n) => n.kind === 'action' || n.kind === 'agent')).toBe(false)
})
it('keeps multiline selections and escaped cell boundaries, refusing unsupported edits', () => {
  const raw = 'Account | Order\r\nUse this record.'
  const table = reconcileProcedure(title, raw, [{ ...rows[0], quote: raw.replace('\r', '') }])
  expect(initialPassages(parseRequirementDocument(title, table))).toHaveLength(1)
  for (const patch of [
    { quote: 'Made up' },
    { role: 'Unassigned' },
    { action: 'A\n2. Extra step' },
    { quote: '' },
  ])
    expect(() => reconcileProcedure(title, text, [{ ...rows[0], ...patch }])).toThrow()
})

import { candidatePassages, listSuggestion, suggestedRoles } from './procedure-review'
import { EXTRACTION_SAMPLE_DOCUMENTS } from './extraction-eval-fixtures'

it('suggests named owners in numbered procedures and checklists without changing the parsed routes',()=>{
  for (const shape of ['numbered-sop','bulleted-checklist']) {
    const sample=EXTRACTION_SAMPLE_DOCUMENTS.find(s=>s.shape===shape)!
    const steps=initialPassages(parseRequirementDocument(sample.title,sample.text))
    const original=structuredClone(steps)
    const hints=suggestedRoles(steps)
    expect(hints.length).toBeGreaterThanOrEqual(3)
    for (const {index,role} of hints) expect(role).toBe(sample.expectedSteps[index].role)
    expect(steps.map(listSuggestion).filter(s=>s?.kind==='Approval')).toHaveLength(1)
    expect(steps.map(listSuggestion).filter(s=>s?.kind==='Rule')).toHaveLength(1)
    expect(steps).toEqual(original)
    expect(approvalRoutes(steps)).toEqual([])
    steps[0].role='Local buyer'
    expect(suggestedRoles(steps).some(s=>s.index===0)).toBe(false)
  }
})

it('leaves ambiguous and edited list items to the reviewer',()=>{
  function suggest(action:string,quote='1. '+action){
    return listSuggestion({quote,action,role:'',kind:'Task'})
  }
  for(const s of ['The manager must not approve the invoice.','The manager approves unless blocked.',
    'AP Clerk reviews. Manager approves.','Manager approves without evidence.','Manager approves\nthe invoice.',
    'Only the manager approves invoices.','Manager approves | payment','Do the work.'])
    expect(suggest(s)).toBeUndefined()
  expect(suggest('Manager approves the invoice.','1. Manager checks the invoice.')).toBeUndefined()
  expect(suggest('Manager rejects the invoice.')).toEqual({role:'Manager',kind:'Task'})
  expect(suggest('Decision: Is the price correct?')).toEqual({role:'',kind:'Rule'})
})

it('keeps role descriptions and examples outside a narrative procedure out of suggestions', () => {
  const scope = 'Role | Responsibility\nThe buyer submits a proposal.\n## Procedure\n'
  const approval = 'The Quality Manager and the Finance Manager approve the transfer.'
  const end = '\n## Examples\nThe manager approves a transfer.'
  expect(candidatePassages(scope + approval + end)).toEqual([
    { role:'Quality Manager and the Finance Manager', kind:'Approval', quote:approval, action:approval },
  ])
  for (const ambiguous of [scope + approval, scope + scope + approval + end, scope + '1. ' + approval + end,
    scope + 'Role | Task\n' + approval + end, '~~~\n' + scope + approval + end + '\n~~~']) {
    expect(candidatePassages(ambiguous)).toEqual([])
  }
})

it('offers only a review of explicit roles, preserving conditions and approval evidence', () => {
  const sample = EXTRACTION_SAMPLE_DOCUMENTS.find((s) => s.shape === 'narrative-prose')!
  const proposed = candidatePassages(sample.text)
  expect(proposed.map((r) => [r.role, r.kind])).toEqual([
    ['Receiving Clerk', 'Task'],
    ['Quality Inspector', 'Task'],
    ['Quality Inspector', 'Rule'],
    ['Customer Finance Manager', 'Approval'],
    ['Billing Specialist', 'Task'],
  ])
  expect(proposed[3].quote).toContain('2,500 USD')
  expect(approvalCondition('Approve the credit memo.',proposed[3].quote)).toBe(true)
  expect(approvalCondition('Approve if the rate is ≥ 5%.')).toBe(true)
  expect(approvalCondition('Approve the return.','The manager approves the return.')).toBe(false)
  expect(proposed.every((r) => sample.text.includes(r.quote))).toBe(true)
  expect(candidatePassages('The clerk must not approve payments.')).toEqual([])
  expect(candidatePassages('~~~\nThe manager approves the return.\n~~~')).toEqual([])
  expect(candidatePassages(text)).toHaveLength(2)
})

it('models each confirmed approval and preserves the separate document safeguard', () => {
  const reviewed = [...rows, { ...rows[1], role: 'Director' }]
  const raw = parseRequirementDocument(title, reconcileProcedure(title, text, reviewed))
  const routes = approvalRoutes(reviewed)
  const model = modelApprovals(raw, routes)!
  expect(validateBlueprint(model).errors).toEqual([])
  expect(model.nodes.filter(n => n.kind === 'approval').map(n => n.lane)).toEqual(['Manager', 'Director', 'Process owner'])
  expect(model.edges.filter(e => e.from === 'step-2')).toEqual([
    expect.objectContaining({to:'step-3', label:'Approved'}),
    expect.objectContaining({to:'document-revise', label:'Rejected or timed out'}),
  ])
  expect(model.sources).toEqual(raw.sources)
  expect(raw.nodes.find(n => n.id === 'step-2')?.kind).toBe('rule')
  for (const invalid of [routes.slice(1), routes.toReversed(), routes.concat(routes),
    routes.map(r => ({...r, action:'Other'})), routes.map(r => ({...r, role:'Other'}))]) {
    expect(modelApprovals(raw, invalid)).toBeUndefined()
  }
  expect(modelApprovals(parseRequirementDocument(title, '1. Approve return.'), routes)).toBeUndefined()
})
