import { invoiceFixture } from '../../src/domain/invoice-fixture.js'
import type { CompiledWorkflowPayload } from './workflow-compiler.js'

export interface Binding {
  connectorId: string
  connectionId: string
  connectionReferenceLogicalName: string
  status: string
  isOwner: boolean
}

export interface InvoiceTarget {
  dataset: string
  company: string
  invoice: string
  order: string
  reviewer: string
}

export function approvalCard(message: string) {
  return JSON.stringify({
    type: 'AdaptiveCard', version: '1.4',
    body: [
      { type: 'TextBlock', text: 'Composer sandbox • Review invoice note', weight: 'Bolder', wrap: true },
      { type: 'TextBlock', text: message, wrap: true },
      { type: 'TextBlock', text: 'Approve only the internal note above. No posting, payment or invoice adjustment.', wrap: true },
    ],
    actions: [
      { type: 'Action.Submit', id: 'approve', title: 'Approve note', data: { decision: 'approve' } },
      { type: 'Action.Submit', id: 'reject', title: 'Reject', data: { decision: 'reject' } },
    ],
  })
}

const finance = 'shared_dynamicsax'
const teams = 'shared_teams'
const values = (key: string) => `body('${key}')?['value']`
const field = (key: string, name: string) => `${values(key)}?[0]?['${name}']`
const host = (id: string, operationId: string) => ({
  apiId: '/providers/Microsoft.PowerApps/apis/' + id, connectionName: id, operationId,
})

/** Manual, single-invoice sandbox specialization. No model output reaches a connector input. */
export function compileInvoiceNote(base: CompiledWorkflowPayload, bindings: Binding[], target: InvoiceTarget, guided = false) {
  return compileInvoice(base, bindings, target, guided)
}

export function compileInvoiceCheck(bindings: Binding[], target: Omit<InvoiceTarget, 'reviewer'>, investigate=false) {
  return compileInvoice(undefined, bindings, { ...target, reviewer: '' }, false, investigate)
}

export function manualCheck(displayName: string, connections: Record<string,unknown>, actions: Record<string,unknown>) {
  return {
    displayName,
    connections,
    definition: {
      $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
      contentVersion: '1.0.0.0',
      parameters: {
        $authentication: { defaultValue: {}, type: 'SecureObject' },
        $connections: { defaultValue: {}, type: 'Object' },
      },
      triggers: { manual: { type: 'Request', kind: 'Button', inputs: { schema: {
        type: 'object', properties: { caseDetails: { type: 'string', title: 'Check request' } }, required: ['caseDetails'],
      } } } },
      actions, outputs: {},
    },
  }
}

function compileInvoice(base: CompiledWorkflowPayload | undefined, bindings: Binding[], target: InvoiceTarget, guided: boolean, investigate=false) {
  const { dataset, company, invoice, order, reviewer } = target
  if (!/^[a-z0-9-]+\.operations\.dynamics\.com$/i.test(dataset)
    || !/^[A-Z0-9]{2,4}$/.test(company) || ![order, invoice].every(x => /^[a-zA-Z0-9_-]{1,30}$/.test(x))
    || base && !/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(reviewer)) throw new Error('Invalid sandbox target.')
  const connections: Record<string, unknown> = { ...base?.connectionReferences }
  for (const id of base ? [finance, teams] : [finance]) {
    const matches = bindings.filter(x => x.connectorId === id && x.status === 'Connected' && x.isOwner)
    const binding = matches[0]
    if (matches.length !== 1 || !binding?.connectionReferenceLogicalName || !binding.connectionId) throw new Error('Missing or ambiguous connection.')
    connections[id] = {
      api: { name: id }, connectionName: binding.connectionId,
      connection: { connectionReferenceLogicalName: binding.connectionReferenceLogicalName }, runtimeSource: 'embedded',
    }
  }
  const actions: Record<string, unknown> = {}
  let prior = ''
  function add(key: string, action: object) {
    actions[key] = { metadata: { nodeId: key }, ...action, runAfter: prior ? { [prior]: ['Succeeded'] } : {} }
    prior = key
  }
  function requireCheck(key: string, checks: string[]) {
    add(key, {
      type: 'If', expression: { and: checks.map(check => ({ equals: ['@' + check, true] })) },
      actions: { [key + '_passed']: { type: 'Compose', inputs: key, metadata: { nodeId: key + '_passed' }, runAfter: {} } },
      else: { actions: { [key + '_stop']: { type: 'Terminate', metadata: { nodeId: key + '_stop' }, inputs: { runStatus: 'Cancelled' }, runAfter: {} } } },
    })
  }
  const companyFilter = `dataAreaId eq '${company.toLowerCase()}' and `
  function read(key: string, table: string, filter: string, select: string) {
    add(key, { type: 'OpenApiConnection', inputs: { host: host(finance, 'GetItems'), parameters: {
      dataset, table, 'cross-company': true, $filter: companyFilter + filter, $select: select, $top: 2,
    } } })
  }
  const noteTable = 'VendorInvoiceDocumentAttachments'
  const marker = 'PBC TEST ' + invoice
  const headerRef = field('Invoice', 'HeaderReference')
  const noteFilter = `HeaderReference eq '@{${headerRef}}' and Name eq '${marker}'`
  const single = (key: string) => `equals(length(${values(key)}),1)`
  const none = (key: string) => `equals(length(${values(key)}),0)`
  const complete = (key: string) => `empty(coalesce(body('${key}')?['@odata.nextLink'],''))`
  const markerIdentityFields = 'dataAreaId,HeaderReference,Name,TypeId,Restriction'
  const markerFields = base ? 'dataAreaId,HeaderReference,Name,Notes,TypeId,Restriction' : markerIdentityFields
  const markerIdentity = (key: string) => [
    single(key),
    `equals(toLower(coalesce(${field(key, 'dataAreaId')},'')),'${company.toLowerCase()}')`,
    `equals(${field(key, 'HeaderReference')},${headerRef})`,
    `equals(${field(key, 'Name')},'${marker}')`,
    `equals(${field(key, 'TypeId')},'Note')`,
    `equals(${field(key, 'Restriction')},'Internal')`,
  ]
  const validOrMissing = (key: string) => `or(${none(key)},and(${markerIdentity(key).join(',')}))`
  const live = `equals(triggerBody()?['caseDetails'],'${invoice}')`
  const rehearsal = `equals(triggerBody()?['caseDetails'],'CHECK/${invoice}')`
  requireCheck('Check_request', [!base ? rehearsal : guided ? `or(${live},${rehearsal})` : live])
  // GetItems generates a new ItemInternalId on every fetch, even for unchanged rows.
  // Compare all returned ERP fields and the OData version, omitting only that transport ID.
  const stableRow = (key: string) => `removeProperty(first(${values(key)}),'ItemInternalId')`
  function evidence(prefix: string) {
    const header = prefix + 'Invoice'
    const status = prefix + 'Status'
    const po = prefix + 'Order'
    const lines = prefix + 'Lines'
    const receipts = prefix + 'Receipts'
    const existing = prefix + 'Existing'
    read(header, 'VendorInvoiceHeaders', `InvoiceNumber eq '${invoice}'`, 'dataAreaId,InvoiceNumber,HeaderReference,PurchaseOrderNumber,VendorInvoiceReviewStatus,Currency,InvoiceAccount')
    read(status, 'VendInvoiceInfoTableBiEntities', `Num eq '${invoice}' and PurchId eq '${order}'`, 'dataAreaId,Num,PurchId,VendInvoiceSaveStatus,ParmJobStatus,InvoiceAccount')
    read(po, 'PurchaseOrderLinesV2', `PurchaseOrderNumber eq '${order}'`, base ? 'dataAreaId,PurchaseOrderNumber,OrderedPurchaseQuantity,PurchasePrice,InventoryLotId' : investigate ? 'dataAreaId,PurchaseOrderNumber,OrderedPurchaseQuantity,PurchasePrice' : 'dataAreaId,PurchaseOrderNumber')
    requireCheck(prefix + 'Check_identity', [
      single(header), single(status), single(po),
      ...[header, status, po].map(complete),
      ...[header, status, po].map(key => `equals(toLower(coalesce(${field(key, 'dataAreaId')},'')),'${company.toLowerCase()}')`),
      `equals(${field(header, 'InvoiceNumber')},'${invoice}')`,
      `equals(${field(status, 'Num')},'${invoice}')`,
      `equals(${field(status, 'PurchId')},'${order}')`,
      `equals(${field(po, 'PurchaseOrderNumber')},'${order}')`,
      `not(empty(${field(header, 'HeaderReference')}))`,
      `not(empty(${field(header, 'InvoiceAccount')}))`,
      `equals(${field(header, 'InvoiceAccount')},${field(status, 'InvoiceAccount')})`,
      `equals(${field(header, 'PurchaseOrderNumber')},'${order}')`,
      `equals(${field(header, 'Currency')},'USD')`,
      `equals(${field(header, 'VendorInvoiceReviewStatus')},'Draft')`,
      `equals(${field(status, 'VendInvoiceSaveStatus')},'Pending')`,
      `equals(${field(status, 'ParmJobStatus')},'ContainErrors')`,
    ])
    if (!base) {
      if(investigate){
        const sample=invoiceFixture()
        requireCheck('Check_sample',[
          `equals(${field(po,'OrderedPurchaseQuantity')},${sample.quantity})`,
          `equals(${field(po,'PurchasePrice')},${sample.unitMinor/100})`,
        ])
        read(receipts,'VendPackingSlipTransBiEntities',`OrigPurchid eq '${order}'`,'dataAreaId,OrigPurchid')
        requireCheck('Check_receipts',[
          complete(receipts),
          `not(equals(${values(receipts)},null))`,
          `or(${none(receipts)},and(${single(receipts)},equals(toLower(coalesce(${field(receipts,'dataAreaId')},'')),'${company.toLowerCase()}'),equals(${field(receipts,'OrigPurchid')},'${order}')))`,
        ])
      }
      read(existing, noteTable, noteFilter, markerFields)
      requireCheck('Check_marker', [complete(existing), validOrMissing(existing)])
      add('Check_duplicate', {
        type: 'If', expression: { and: [{ equals: ['@' + single(existing), true] }] },
        actions: { Already_recorded: { type: 'Compose', metadata: { nodeId: 'Already_recorded' }, runAfter: {}, inputs: 'Existing marker found' } },
        else: { actions: { No_prior_note: { type: 'Compose', metadata: { nodeId: 'No_prior_note' }, runAfter: {}, inputs: 'No matching marker' } } },
      })
      if(investigate){
        add('Route_review',{
          type:'If',expression:{and:[{equals:['@'+none(receipts),true]}]},
          actions:{Confirm_delivery:{type:'Compose',metadata:{nodeId:'Confirm_delivery'},runAfter:{},
            inputs:'No receipt returned. Ask Receiving to confirm delivery and check record visibility before resolving the hold.'}},
          else:{actions:{Review_receipt:{type:'Compose',metadata:{nodeId:'Review_receipt'},runAfter:{},
            inputs:'A receipt record was returned. Accounts payable should check the quantities against the invoice.'}}},
        })
      }
      return
    }
    read(lines, 'VendorInvoiceLines', `HeaderReference eq '@{${headerRef}}'`, 'HeaderReference,InvoiceLineNumber,ReceiveNow')
    read(receipts, 'VendPackingSlipTransBiEntities', `OrigPurchid eq '${order}'`, 'OrigPurchid,Qty')
    // Finance validates required attachment fields only when at least one row is returned.
    read(existing, noteTable, noteFilter, markerFields)
    if (guided && !prefix) {
      requireCheck('Check_marker', [complete(existing), validOrMissing(existing)])
      add('Check_duplicate', {
        type: 'If', expression: { and: [{ greater: [`@length(${values(existing)})`, 0] }] },
        actions: { Already_recorded: { type: 'Terminate', metadata: { nodeId: 'Already_recorded' }, runAfter: {}, inputs: { runStatus: 'Succeeded' } } },
        else: { actions: { No_prior_note: { type: 'Compose', metadata: { nodeId: 'No_prior_note' }, runAfter: {}, inputs: 'No prior note' } } },
      })
      requireCheck('Live_request', [live])
    }
    requireCheck(prefix + 'Check_exception', [
      complete(lines), complete(receipts), complete(existing),
      none(lines), none(receipts), none(existing),
      ...(prefix ? ['Invoice', 'Status', 'Order'].map(k => `equals(${stableRow(k)},${stableRow(prefix + k)})`) : []),
    ])
  }
  evidence('')
  if (!base) return manualCheck('PBC Finance marker check', connections, actions)
  const agent = base.definition.actions.step_1_review_agent
  if (agent?.type !== 'OpenApiConnection' || agent.inputs.host.apiId !== '/providers/Microsoft.PowerApps/apis/shared_agentnode'
    || agent.metadata.pbcProcessId !== 'procure-to-pay-invoice-review') throw new Error('Expected the AP review agent.')
  add('Review', { ...agent, metadata: { ...agent.metadata, nodeId: 'Review' }, inputs: { ...agent.inputs, parameters: {
    ...agent.inputs.parameters,
    'body/message': `AP-SOP-014 step 4. A pending USD invoice has a processing error. No invoice lines or receipt were returned. PO quantity @{${field('Order', 'OrderedPurchaseQuantity')}}. Draft a short AP review question. Never authorize, post, send or pay. Require human review and mark executionState not-executed.`,
  } } })
  const note = `PBC TEST | ${company} invoice ${invoice}, PO ${order}. No invoice lines or product receipt returned during review. AP to verify the invoice lines with the buyer and confirm receipt with Receiving before retrying. No posting or payment authorized.`
  add('Note', { type: 'Compose', inputs: note })
  add('Approval', { type: 'OpenApiConnectionWebhook', inputs: {
    host: host(teams, 'PostCardAndWaitForResponse'),
    parameters: {
      poster: 'Flow bot', location: 'Chat with Flow bot',
      'body/body/recipient/to': reviewer,
      'body/body/messageBody': approvalCard("@{outputs('Note')}"),
      'body/body/updateMessage': 'Response received. Check the run for the final outcome.',
    },
  } })
  requireCheck('Check_approval', [
    "equals(body('Approval')?['data']?['decision'],'approve')",
    `equals(toLower(coalesce(body('Approval')?['responder']?['userPrincipalName'],'')),'${reviewer.toLowerCase()}')`,
  ])
  evidence('Fresh_')
  add('Create_note', { type: 'OpenApiConnection', inputs: {
    host: host(finance, 'PostItem'), retryPolicy: { type: 'none' },
    parameters: {
      dataset, table: noteTable, 'item/dataAreaId': company.toLowerCase(),
      'item/HeaderReference': '@' + headerRef, 'item/Name': marker,
      'item/Notes': "@outputs('Note')", 'item/TypeId': 'Note', 'item/Restriction': 'Internal',
    },
  } })
  read('Verify', noteTable, noteFilter, markerFields)
  requireCheck('Check_note', [complete('Verify'), ...markerIdentity('Verify'),
    `equals(${field('Verify', 'Notes')},outputs('Note'))`])
  return {
    displayName: 'PBC Vendor invoice resolution - supervised note v1',
    connections,
    definition: { ...base.definition, actions },
  }
}
