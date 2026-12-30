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

it.each([
  ['pdf', 'Page 1', 'Every morning review invoice holds.', 'schedule'],
  ['docx', 'Paragraph 1', 'When a vendor invoice is received, verify the order.', 'event'],
  ['docx', 'Paragraphs 1-3', 'When an F&O business event occurs, check the order.', 'finance'],
] as const)('finds the opening instruction after a verified %s marker', (format, position, text, kind) => {
  const b = parseRequirementDocument('Invoice intake', '[' + position + ']\n' + text, {
    format, records: [{ position, text }],
  })
  const result = suggestStart(b)
  expect(result.kind).toBe(kind)
  expect(result.references).toEqual(['Invoice intake · ' + position + ' · line 2'])
})

it('does not skip an unverified marker or promote a subsequent page to intake', () => {
  expect(suggestStart(from('[Page 1]\nEvery morning check invoices.')).kind).toBe('manual')
  const b = parseRequirementDocument('Invoice intake', '[Page 1]\nReview invoices.\n\n[Page 2]\nEvery morning send reminders.', {
    format: 'pdf', records: [{ position: 'Page 1', text: 'Review invoices.' }, { position: 'Page 2', text: 'Every morning send reminders.' }],
  })
  expect(suggestStart(b).references).toEqual([])
})

it.each([
  'Only the AP manager may start this workflow.',
  'This process can only be launched by an AP clerk.',
  'Automatic execution is not permitted.',
  'The workflow must not run automatically.',
  'Start this workflow only after controller approval.',
  'An automated trigger requires prior approval.',
])('honours later restrictions even with a catalog or recurring start · %s', control => {
  const b = from('Every morning check holds.\n2. ' + control)
  expect(suggestStart({ ...b, bpc: invoice.bpc })).toMatchObject({
    kind: 'manual', references: ['Warehouse intake · line 2', 'Warehouse intake · line 1'],
  })
})

it('keeps illustrative starts out of real intake advice', () => {
  const sample = 'Trigger: Agent call'
  for (const block of ['~~~\n' + sample + '\n~~~', '<!--\n' + sample + '\n-->', '---\n' + sample + '\n---']) {
    const advice = suggestStart(from(block + '\nEvery morning check invoice holds.'))
    expect(advice).toMatchObject({ kind: 'schedule', references: ['Warehouse intake · line 4'] })
  }
  expect(suggestStart(from('Check the invoice received date.')).kind).toBe('manual')
  expect(suggestStart(from('Every morning check holds.\nOnly auditors may run reports.')).kind).toBe('schedule')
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

it.each([
  ['| Field | Value |','| :--- | ---: |','| **Trigger:** | Agent call |','agent'],
  ['Property | Value','--- | ---','Schedule | Every weekday at 8','schedule'],
  ['Setting | Value','--- | ---','Workflow start | F&O business event','finance'],
  ['Parameter | Value','--- | ---','Start condition | When an invoice is received','event'],
])('recognizes explicit SOP fields in Markdown · %s',(header,divider,row,kind)=>{
  const b=from(['# Invoice exceptions',header,divider,row,'','1. Review the matching result.'].join('\n'))
  const advice=suggestStart(b)
  expect(advice).toMatchObject({kind,references:['Warehouse intake · line 4']})
  expect(advice.excerpts?.[0]).toContain(row.split('|').map(cell=>cell.trim()).filter(Boolean)[1])
})

it.each([
  'Field | Example\n--- | ---\nTrigger | Every morning',
  'Field | Value | Example\n--- | --- | ---\nTrigger | Agent call | Daily',
  'Field | Value\nTrigger | Agent call',
  'Field | Value\n--- | ---\nTrigger | TBD',
  'Field | Value\n--- | ---\nSchedule | Daily\nTrigger | Manual only',
  'Field | Value\n--- | ---\nTrigger | Agent call | Extra',
  'Field | Value\n--- | ---\n\nTrigger | Agent call',
])('requires review instead of catalog fallback for unclear start rows · %s',text=>{
  const advice=suggestStart({...from(text),name:invoice.name,bpc:invoice.bpc})
  expect(advice.kind).toBe('manual')
  expect(advice.reason).toContain('process owner')
})

it('ignores sample tables and reports bounded excerpts only for linked intake evidence',()=>{
  const example='Field | Value\n--- | ---\nSchedule | Every morning'
  const source=from('~~~\n'+example+'\n~~~\nTrigger: Agent call '+'a'.repeat(250)+'\nPrivate follow-up.')
  const advice=suggestStart(source)
  expect(advice.kind).toBe('agent')
  expect(advice.excerpts?.[0]).toHaveLength(218)
  expect(JSON.stringify(advice)).not.toContain('Private')
})

it('ignores unlinked material, generated policies and instructions beyond the opening', () => {
  const b = from('1. Verify the invoice.\n2. When an email arrives, attach it.')
  b.sources.push({ ...b.sources[0], id:'other', text:'Trigger: When a file arrives.' })
  b.sources.find(s=>s.kind==='policy')!.text = 'Every day run a workflow.'
  expect(suggestStart(b)).toEqual(expect.objectContaining({kind:'manual', references:[]}))
})
