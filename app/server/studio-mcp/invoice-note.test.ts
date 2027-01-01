import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { REPO_ROOT } from '../paths.js'
import { invoicePilot } from './invoice-pilot.js'
import { compileInvoiceNote, compileInvoiceCheck } from './invoice-note.js'
import { compileStudioWorkflowDefinition, EMBEDDED_AGENT_NODE_BINDING } from './workflow-compiler.js'

const { plan } = invoicePilot(readFileSync(join(REPO_ROOT, 'samples/process-documents/source-to-pay/invoice-exception-triage.md'), 'utf8'))
const base = compileStudioWorkflowDefinition(plan, EMBEDDED_AGENT_NODE_BINDING)
const bindings = ['shared_dynamicsax', 'shared_teams'].map(connectorId => ({
  connectorId, connectionId: 'fixture', connectionReferenceLogicalName: 'fixture', status: 'Connected', isOwner: true,
}))
const target = { dataset: 'demo.operations.dynamics.com', invoice: 'DEMO-1', company: 'DEMO', order: 'PO-2', reviewer: 'reviewer@example.org' }

it.each(['', 'Fresh_'])('checks returned company and record keys at %sCheck_identity', prefix => {
  const { actions } = compileInvoiceNote(base, bindings, target, true).definition
  const key = prefix + 'Check_identity'
  const gate = actions[key] as { expression: { and: { equals: [string, boolean] }[] } }
  const tests = gate.expression.and
  for (const row of ['Invoice', 'Status', 'Order']) {
    const field = `body('${prefix}${row}')?['value']?[0]?['dataAreaId']`
    expect(tests).toContainEqual({ equals: [`@equals(toLower(coalesce(${field},'')),'demo')`, true] })
  }
  for (const [row, field, value] of [
    ['Invoice', 'InvoiceNumber', target.invoice], ['Status', 'Num', target.invoice],
    ['Status', 'PurchId', target.order], ['Order', 'PurchaseOrderNumber', target.order],
  ]) {
    expect(tests).toContainEqual({ equals: [`@equals(body('${prefix}${row}')?['value']?[0]?['${field}'],'${value}')`, true] })
  }
  expect(actions[key]).toMatchObject({ else: { actions: { [key + '_stop']: { type: 'Terminate', inputs: { runStatus: 'Cancelled' } } } } })
  expect(actions[prefix + 'Lines']).toMatchObject({ runAfter: { [key]: ['Succeeded'] } })
})

it('requires a named human, fresh evidence and a single non-retrying note write', () => {
  const { actions } = compileInvoiceNote(base, bindings, target).definition
  expect(JSON.stringify(actions).match(/"operationId":"PostItem"/g)).toHaveLength(1)
  expect(actions.Create_note).toMatchObject({
    runAfter: { Fresh_Check_exception: ['Succeeded'] },
    inputs: { retryPolicy: { type: 'none' }, parameters: { table: 'VendorInvoiceDocumentAttachments', 'item/Restriction': 'Internal', 'item/Notes': "@outputs('Note')" } },
  })
  expect(actions.Fresh_Invoice).toMatchObject({ runAfter: { Check_approval: ['Succeeded'] } })
  expect(JSON.stringify(actions.Check_approval)).toContain(target.reviewer)
  expect(JSON.stringify(actions.Check_approval)).toContain("['decision'],'approve'")
  expect(JSON.stringify(actions.Approval)).toContain("outputs('Note')")
  const guard = JSON.stringify(actions.Fresh_Check_exception)
  for (const row of ['Invoice', 'Status', 'Order']) {
    for (const prefix of ['', 'Fresh_']) {
      expect(guard).toContain(`removeProperty(first(body('${prefix}${row}')?['value']),'ItemInternalId')`)
    }
  }
  expect(guard).not.toContain(",'@odata.etag'")
  expect(actions.Verify).toMatchObject({ runAfter: { Create_note: ['Succeeded'] } })
  expect(JSON.stringify(actions.Create_note)).not.toContain('Review')
})

it('rejects ambiguous bindings and query text in operator input', () => {
  expect(() => compileInvoiceNote(base, [...bindings, bindings[0]!], target)).toThrow()
  expect(() => compileInvoiceNote(base, bindings, { ...target, invoice: "x' or true" })).toThrow()
})
it('opts into a bounded order and receipt check without any write or communication paths',()=>{
  const flow=compileInvoiceCheck(bindings,target,true)
  const {actions}=flow.definition
  const json=JSON.stringify(flow)
  expect(json.match(/"operationId":"GetItems"/g)).toHaveLength(5)
  expect(json.match(/"operationId":/g)).toHaveLength(5)
  expect(json).not.toMatch(/PostItem|Create_note|Approval|shared_teams|agentnode|reviewer@|Webhook|,Notes,/i)
  expect(actions.Receipts).toMatchObject({runAfter:{Check_sample:['Succeeded']},inputs:{parameters:{
    table:'VendPackingSlipTransBiEntities',$top:2,$select:'dataAreaId,OrigPurchid',
    $filter:"dataAreaId eq 'demo' and OrigPurchid eq '"+target.order+"'",
  }}})
  for(const part of ["OrderedPurchaseQuantity'],10)","PurchasePrice'],25)"])expect(JSON.stringify(actions.Check_sample)).toContain(part)
  for(const part of ['@odata.nextLink','dataAreaId','OrigPurchid',target.order,'null','length('])expect(JSON.stringify(actions.Check_receipts)).toContain(part)
  expect(actions.Existing).toMatchObject({runAfter:{Check_receipts:['Succeeded']}})
  expect(actions.Route_review).toMatchObject({runAfter:{Check_duplicate:['Succeeded']},
    actions:{Confirm_delivery:{type:'Compose'}},else:{actions:{Review_receipt:{type:'Compose'}}}})
})
it('emits only read operations for the guide, even with Teams available', () => {
  const flow = compileInvoiceCheck(bindings,target)
  expect(flow).toEqual(compileInvoiceCheck(bindings.slice(0,1),target))
  expect(Object.keys(flow.connections)).toEqual(['shared_dynamicsax'])
  const {actions}=flow.definition
  expect(actions.Check_request).toMatchObject({
    expression:{and:[{equals:["@equals(triggerBody()?['caseDetails'],'CHECK/DEMO-1')",true]}]},
  })
  const text=JSON.stringify(flow)
  expect(text.match(/"operationId":"GetItems"/g)).toHaveLength(4)
  expect(text.match(/"operationId":/g)).toHaveLength(4)
  expect(text).not.toMatch(/PostItem|Create_note|Approval|shared_teams|agentnode|reviewer@|Webhook/i)
  for(const id of ['Invoice','Status','Order','Existing']){
    expect(actions[id]).toMatchObject({inputs:{parameters:{
      dataset:target.dataset,$top:2,$filter:expect.stringContaining("dataAreaId eq 'demo'"),
    }}})
    const gate=actions[id==='Existing'?'Check_marker':'Check_identity']
    expect(JSON.stringify(gate)).toContain("body('"+id+"')?['value']?[0]?['dataAreaId']")
    expect(gate).toMatchObject({expression:{and:expect.arrayContaining([
      {equals:["@empty(coalesce(body('"+id+"')?['@odata.nextLink'],''))",true]},
    ])}})
  }
  expect(actions.Existing).toMatchObject({inputs:{parameters:{
    $select:'dataAreaId,HeaderReference,Name,TypeId,Restriction',
  }}})
  for(const field of ['Name','HeaderReference','Restriction','TypeId','PBC TEST DEMO-1','Internal'])
    expect(JSON.stringify(actions.Check_marker)).toContain(field)
  expect(actions.Check_duplicate).toMatchObject({runAfter:{Check_marker:['Succeeded']},
    actions:{Already_recorded:{type:'Compose'}},else:{actions:{No_prior_note:{type:'Compose'}}}})
  expect(()=>compileInvoiceCheck([],target)).toThrow()
  expect(()=>compileInvoiceCheck(bindings,{...target,company:"X'"})).toThrow()
})
it('isolates a check-only request from both approval and writing, including when the marker is absent', () => {
  const { actions } = compileInvoiceNote(base, bindings, target, true).definition
  expect(JSON.stringify(actions.Check_request)).toContain('CHECK/DEMO-1')
  for (const key of ['Existing', 'Fresh_Existing', 'Verify']) {
    expect(actions[key]).toMatchObject({ inputs: { parameters: { $select: 'dataAreaId,HeaderReference,Name,Notes,TypeId,Restriction' } } })
  }
  expect(actions.Check_duplicate).toMatchObject({
    runAfter: { Check_marker: ['Succeeded'] },
    actions: { Already_recorded: { type: 'Terminate', inputs: { runStatus: 'Succeeded' } } },
  })
  expect(actions.Live_request).toMatchObject({
    runAfter: { Check_duplicate: ['Succeeded'] },
    expression: { and: [{ equals: ["@equals(triggerBody()?['caseDetails'],'DEMO-1')", true] }] },
    else: { actions: { Live_request_stop: { type: 'Terminate', inputs: { runStatus: 'Cancelled' } } } },
  })
  expect(actions.Check_exception).toMatchObject({ runAfter: { Live_request: ['Succeeded'] } })
  expect(actions.Review).toMatchObject({ runAfter: { Check_exception: ['Succeeded'] } })
  expect(actions.Check_approval).toMatchObject({ else: { actions: { Check_approval_stop: { type: 'Terminate' } } } })
})

it.each([
  ['approve', 'Reviewer@example.org', true],
  ['reject', 'reviewer@example.org', false],
  ['approve', 'other@example.org', false],
  ['', '', false],
])('evaluates the compiled Teams decision for %s from %s', (decision, responder, allow) => {
  const { actions } = compileInvoiceNote(base, bindings, target, true).definition
  const gate = actions.Check_approval as { expression: { and: { equals: [string, boolean] }[] } }
  const values = new Map([
    ["body('Approval')?['data']?['decision']", decision],
    ["toLower(coalesce(body('Approval')?['responder']?['userPrincipalName'],''))", responder.toLowerCase()],
  ])
  const conditions = gate.expression.and.map(({ equals: [expr, expected] }) => {
    const match = /^@equals\((.*),'([^']+)'\)$/.exec(expr)!
    expect(values.has(match[1]!)).toBe(true)
    return (values.get(match[1]!) === match[2]) === expected
  })
  expect(conditions).toHaveLength(2)
  expect(conditions.every(Boolean)).toBe(allow)
})

it.each([true, false])('requires a complete matching internal marker after creating a note (guided %s)', guided => {
  const { actions } = compileInvoiceNote(base, bindings, target, guided).definition
  for (const prefix of ['', 'Fresh_']) {
    expect(actions[prefix + 'Order']).toMatchObject({ inputs: { parameters: {
      $select: expect.stringContaining('dataAreaId,PurchaseOrderNumber'),
    } } })
    for (const row of ['Invoice', 'Status', 'Order', 'Lines', 'Receipts', 'Existing']) {
      const gate = ['Invoice', 'Status', 'Order'].includes(row) ? 'Check_identity' : 'Check_exception'
      expect(JSON.stringify(actions[prefix + gate])).toContain("body('" + prefix + row + "')?['@odata.nextLink']")
    }
  }
  for (const [key, row] of [['Check_note', 'Verify'], ...(guided ? [['Check_marker', 'Existing']] : [])] as [string, string][]) {
    const gate = JSON.stringify(actions[key])
    for (const field of ['HeaderReference', 'dataAreaId', 'Name', 'TypeId', 'Restriction']) {
      expect(gate).toContain("body('" + row + "')?['value']?[0]?['" + field + "']")
    }
    for (const expected of ['demo', 'PBC TEST DEMO-1', 'Note', 'Internal', "body('Invoice')?['value']?[0]?['HeaderReference']",
      "equals(length(body('" + row + "')?['value']),1)", "body('" + row + "')?['@odata.nextLink']"]) {
      expect(gate).toContain(expected)
    }
    expect(actions[key]).toMatchObject({ else: { actions: { [key + '_stop']: { type: 'Terminate', inputs: { runStatus: 'Cancelled' } } } } })
  }
  expect(JSON.stringify(actions.Check_note)).toContain("equals(body('Verify')?['value']?[0]?['Notes'],outputs('Note'))")
  expect(actions.Check_note).toMatchObject({ runAfter: { Verify: ['Succeeded'] } })
})
