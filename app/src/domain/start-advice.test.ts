import { expect, it } from 'vitest'
import { parseRequirementDocument } from './blueprint'
import { getSeedBlueprints } from './seeds'
import { suggestStart } from './start-advice'

const invoice = getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!
const from = (text: string) => parseRequirementDocument('Warehouse intake', text)

it.each([
  ['Every weekday at 8, find missed cases.', 'schedule'],
  ['Trigger: Weekly at 09:00.', 'schedule'],
  ['When the AP agent calls this workflow, return status.', 'agent'],
  ['When a new file is uploaded, review it.', 'event'],
  ['When an F&O business event occurs, read the invoice.', 'finance'],
  ['A user manually starts review.', 'manual'],
])('supports a documented start without changing the blueprint · %s', (opening, kind) => {
  const b = from('# Warehouse\n1. ' + opening + '\n2. Send a reminder every day.')
  const before = structuredClone(b)
  const suggestion = suggestStart(b)
  expect(suggestion.kind).toBe(kind)
  expect(suggestion.references.join(' ')).toContain('line 2')
  expect(b).toEqual(before)
})

it('shows a catalog option only as an investigation with a fallback', () => {
  const result = suggestStart(invoice)
  expect(result.kind).toBe('finance')
  expect(result.reason).toContain('scheduled check')
  expect(suggestStart({...invoice, bpc:undefined}).kind).toBe('manual')
  expect(suggestStart({...invoice, name:'Review purchase terms'}).kind).toBe('manual')
  expect(suggestStart({...invoice, name:'Period-end reconciliation'}).kind).toBe('schedule')
})

it('defers conflicts, prohibitions and ambiguous starts to a person', () => {
  for (const text of ['Trigger: Do not run every night.', 'When a file arrives, or every Monday.', 'Trigger: Every day\nTrigger: Agent call', 'Review the weekly report.', 'The agent requests approval.', 'Review the request.\n2. Run every day.']) {
    expect(suggestStart(from(text)).kind, text).toBe('manual')
  }
  const restricted = from('Do not automate invoice intake.')
  expect(suggestStart({...restricted, name:invoice.name, bpc:invoice.bpc}).kind).toBe('manual')
  const manual = from('Trigger: Manual only.')
  expect(suggestStart({...manual, name:invoice.name, bpc:invoice.bpc}).kind).toBe('manual')
})

it.each([
  'Do not automate invoice intake.',
  'Do not automate.',
  'This workflow must be started manually.',
  'Never automatically trigger this process.',
  'Automatic starts are prohibited.',
  'Don’t schedule this workflow.',
  '## Start condition: Manual only',
  '**Trigger:** Only after controller sign-off',
  'Trigger: TBD',
])('defers to late owner instructions over schedule and catalog hints · %s', instruction=>{
  const source=from('Every morning check invoice holds.\n'+'Background information.\n'.repeat(400)+instruction)
  const result=suggestStart({...source,bpc:invoice.bpc})
  expect(result.kind).toBe('manual')
  expect(result.references).toContain('Warehouse intake · line 402')
})

it('shows conflicting evidence even after several matching references',()=>{
  const result=suggestStart(from('Schedule: Daily\n'.repeat(5)+'Trigger: Agent call'))
  expect(result.kind).toBe('manual')
  expect(result.references).toHaveLength(3)
  expect(result.references).toContain('Warehouse intake · line 6')
})

it('does not infer an automatic start from an unknown explicit trigger or a negated instruction',()=>{
  for(const text of ['Trigger: Ask the owner', 'Don’t run every Monday.', 'Never start automatically.']){
    expect(suggestStart({...from(text),name:invoice.name,bpc:invoice.bpc}).kind).toBe('manual')
  }
})

it('ignores unrelated prohibitions on follow-up actions',()=>{
  const result=suggestStart(from('Trigger: Daily\n2. Do not schedule reminders.\n3. Never send emails.'))
  expect(result.kind).toBe('schedule')
})

it('ignores unlinked material, generated policies and instructions beyond the opening', () => {
  const b = from('1. Verify the invoice.\n2. When an email arrives, attach it.')
  b.sources.push({ ...b.sources[0], id:'other', text:'Trigger: When a file arrives.' })
  b.sources.find(s=>s.kind==='policy')!.text = 'Every day run a workflow.'
  expect(suggestStart(b)).toEqual(expect.objectContaining({kind:'manual', references:[]}))
})
