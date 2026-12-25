import { z } from 'zod'
import { assertUsedToolsUnchanged, unwrapMcpEnvelope, type ContractSnapshot } from './contract.js'
import type { StudioConnection } from './connection.js'
import { financeTables, type FinanceResult, type FinanceTarget } from '../../src/domain/finance-discovery.js'

const connectorId = 'shared_dynamicsax'
const operationId = 'GetItems'
const operation = { connectorId, operationId }
const list = { itemsPath: 'value', itemValuePath: 'Name', itemTitlePath: 'DisplayName' }
const datasets = { ...list, operationId: 'GetDataSets', parameters: {} }
const tables = { ...list, operationId: 'GetTables',
  parameters: { dataset: { parameterReference: 'dataset', required: true } } }
const items = z.object({ value: z.array(z.object({ value: z.string().min(1) })).min(1) })
const connectionList = z.object({
  connectionsComplete: z.boolean(),
  count: z.int().nonnegative(),
  connections: z.array(z.object({
    connectorId: z.string(), connectionId: z.string().min(1), isOwner: z.boolean(), status: z.string(),
  })),
})

function ensure(ok: unknown): asserts ok {
  if (!ok) throw Error('Unverified Finance metadata')
}

export async function inspectFinance(
  c: StudioConnection, baseline: () => Promise<ContractSnapshot | undefined>,
  target: FinanceTarget, complete: (page: unknown) => void,
  progress: (message: string) => void,
): Promise<FinanceResult> {
  return c.runExclusive(async () => {
    const checkSession = async () => {
      const s = await c.status()
      ensure(s.ready && s.signedIn && !s.signingIn && s.environmentAllowed &&
        s.environment?.id.toLowerCase() === target.environment.toLowerCase() &&
        s.environment.type?.toLowerCase() === 'sandbox' && s.signInKey === target.signInKey &&
        s.account === target.account)
    }
    await checkSession()
    const contract = await baseline()
    ensure(contract)
    assertUsedToolsUnchanged(contract.onlineTools, await c.onlineToolDescriptors(), ['discover_resources'])
    const read = async (action: string, parameters: Record<string, unknown> = {}) => {
      await checkSession()
      await c.clearReadCache()
      const reply = await c.callOnlineTool('discover_resources',
        { action, parameters, responseMode: 'inline' }, { timeoutMs: 90000 })
      const body = unwrapMcpEnvelope(reply.json)
      ensure(!reply.isError && !body.failed)
      const data = z.object({ environmentId: z.string(), result: z.unknown().optional() }).passthrough().parse(body.payload)
      ensure(data.environmentId.toLowerCase() === target.environment.toLowerCase())
      for (const key of ['connectorId','connectionId','operationId'])
        if (key in parameters) ensure(data[key] === parameters[key])
      for (const page of [reply.json, data, data.result]) complete(page)
      return data
    }
    progress('Check for one connected Finance connection owned by this account. The connection list may be incomplete.')
    const connections = connectionList.parse(await read('list_connections'))
    const matches = connections.connections.filter(x => x.connectorId === connectorId && x.status === 'Connected' && x.isOwner)
    ensure(connections.connectionsComplete && connections.count === connections.connections.length && matches.length === 1)
    const connectionId = matches[0]!.connectionId
    progress('Finance table discovery is unavailable for this connector version or session.')
    const schema = await read('get_operation_schema', operation)
    const props = z.object({ Properties: z.object({ InputsDefinition: z.object({
      properties: z.record(z.string(), z.record(z.string(), z.unknown())),
    }) }) }).parse(schema.result).Properties.InputsDefinition.properties
    ensure((props.dataset?.['x-ms-dynamic-list'] as {operationId?:string})?.operationId === datasets.operationId &&
      (props.table?.['x-ms-dynamic-list'] as {operationId?:string})?.operationId === tables.operationId)
    const values = async (descriptor: typeof datasets | typeof tables, parameterValues: object) => {
      const data = await read('resolve_parameter_values', { ...operation, connectionId, descriptor, parameterValues })
      return items.parse(data.result).value.map(x => x.value)
    }
    progress('Could not confirm the Finance URL. Check the address, connection and sandbox selection.')
    const hosts = await values(datasets, {})
    ensure(hosts.filter(x => x.toLowerCase() === target.host).length === 1)
    progress('The table check did not finish. Check the selected sandbox and try again. Table availability is unknown.')
    const names = new Set(await values(tables, { dataset: target.host }))
    await checkSession()
    return { host: target.host, environment: target.environment, checkedAt: new Date().toISOString(),
      listed: financeTables.map(([name]) => name).filter(name => names.has(name)) }
  })
}
