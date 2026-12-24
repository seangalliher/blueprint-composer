import { invoiceCard, invoiceChecks } from './catalog-invoice.js'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { CompiledWorkflowPayload } from './workflow-compiler.js'
import type { StudioConnection } from './connection.js'
import { assertUsedToolsUnchanged, unwrapMcpEnvelope, type ContractSnapshot } from './contract.js'
import { requireCompletePage } from './guided.js'

const id = 'shared_teams'
const bindingSchema = z.object({
  connectorId: z.string(),
  connectionId: z.string().min(1),
  status: z.string(),
  isOwner: z.boolean(),
  connectionReferenceLogicalName: z.string().nullish(),
})

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Teams approval preview unavailable')
}

export function approvalPreview(
  base: CompiledWorkflowPayload,
  page: unknown,
  account: string,
  invoice = false,
) {
  requireCompletePage(page)
  const matches = z
    .object({ connections: z.array(bindingSchema) })
    .parse(page)
    .connections.filter((x) => x.connectorId === id && x.isOwner && x.status === 'Connected')
  const binding = matches[0]
  check(matches.length === 1 && binding.connectionReferenceLogicalName?.trim())
  const reviewer = account.toLowerCase()
  check(/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(reviewer))
  const keys = Object.keys(base.definition.actions)
  const agent = base.definition.actions[keys[0]]
  check(
    keys.length === 1 &&
      agent?.type === 'OpenApiConnection' &&
      agent.inputs.host.apiId === '/providers/Microsoft.PowerApps/apis/shared_agentnode',
  )
  const card = JSON.stringify({
    type: 'AdaptiveCard',
    version: '1.4',
    body: invoice
      ? invoiceCard.map((text) => ({ type: 'TextBlock', text, wrap: true }))
      : [
          { type: 'TextBlock', text: 'Composer sandbox • Simulated manager review', wrap: true },
          {
            type: 'TextBlock',
            text: 'Test the route only. No business transaction will take place.',
            wrap: true,
          },
        ],
    actions: ['approve', 'reject'].map((decision) => ({
      type: 'Action.Submit',
      id: decision,
      title: decision === 'approve' ? 'Approve test' : 'Reject test',
      data: { decision },
    })),
  })
  const outcome = (key: string) => ({
    [key]: { type: 'Compose', inputs: key, metadata: { nodeId: key }, runAfter: {} },
  })
  const actions = {
    ...base.definition.actions,
    ...(invoice ? invoiceChecks(keys[0]) : {}),
    Manager_review: {
      type: 'OpenApiConnectionWebhook',
      metadata: { nodeId: 'Manager_review' },
      runAfter: { [invoice ? 'Compare_invoice_price' : keys[0]]: ['Succeeded'] },
      inputs: {
        host: {
          apiId: '/providers/Microsoft.PowerApps/apis/' + id,
          connectionName: id,
          operationId: 'PostCardAndWaitForResponse',
        },
        parameters: {
          poster: 'Flow bot',
          location: 'Chat with Flow bot',
          'body/body/recipient/to': reviewer,
          'body/body/messageBody': card,
          'body/body/updateMessage': 'Test response received.',
        },
      },
    },
    Approval_result: {
      type: 'If',
      metadata: { nodeId: 'Approval_result' },
      runAfter: { Manager_review: ['Succeeded'] },
      expression: {
        and: [
          { equals: ["@body('Manager_review')?['data']?['decision']", 'approve'] },
          {
            equals: [
              "@toLower(coalesce(body('Manager_review')?['responder']?['userPrincipalName'],''))",
              reviewer,
            ],
          },
        ],
      },
      actions: outcome(invoice ? 'Brief_reviewed' : 'Pending_owner_review'),
      else: { actions: outcome('Revision_required') },
    },
  }
  return {
    displayName: invoice
      ? 'Composer supplier invoice review 75.50.020.000'
      : 'Composer sandbox approval rehearsal',
    connections: {
      ...base.connectionReferences,
      [id]: {
        api: { name: id },
        connectionName: binding.connectionId,
        connection: { connectionReferenceLogicalName: binding.connectionReferenceLogicalName },
        runtimeSource: 'embedded',
      },
    },
    definition: { ...base.definition, actions },
  }
}

export async function checkApprovalPreview(
  c: StudioConnection,
  baseline: ContractSnapshot | undefined,
  base: CompiledWorkflowPayload,
  target: { environment: string; signInKey: string },
  invoice = false,
) {
  return c.runExclusive(async () => {
    async function guard() {
      const s = await c.status()
      check(
        s.ready &&
          s.account &&
          s.signInKey === target.signInKey &&
          s.environment?.id === target.environment &&
          s.environment.type?.toLowerCase() === 'sandbox',
      )
      return s.account
    }
    const account = await guard()
    check(baseline)
    assertUsedToolsUnchanged(baseline.onlineTools, await c.onlineToolDescriptors(), [
      'manage_workflows',
      'discover_resources',
    ])
    await c.clearReadCache()
    const listing = await c.callOnlineTool(
      'discover_resources',
      {
        action: 'list_connections',
        parameters: {},
        responseMode: 'inline',
      },
      { timeoutMs: 60000 },
    )
    const page = unwrapMcpEnvelope(listing.json)
    check(!listing.isError && !page.failed)
    requireCompletePage(listing.json)
    const proposed = approvalPreview(base, page.payload, account, invoice)
    check((await guard()) === account)
    const result = await c.callOnlineTool(
      'manage_workflows',
      {
        action: 'validate',
        parameters: proposed,
        responseMode: 'inline',
      },
      { timeoutMs: 60000 },
    )
    const response = unwrapMcpEnvelope(result.json)
    check(!result.isError && !response.failed)
    const data = z
      .object({
        valid: z.literal(true),
        findings: z.array(z.unknown()).max(0),
        connections: z.unknown(),
        definition: z.record(z.string(), z.unknown()),
      })
      .parse(response.payload)
    const strip = (value: object) => ({ ...value, metadata: undefined })
    check(
      isDeepStrictEqual(data.connections, proposed.connections) &&
        isDeepStrictEqual(strip(data.definition), strip(proposed.definition)),
    )
    check((await guard()) === account)
    return proposed
  })
}
