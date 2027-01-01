import { z } from 'zod'
import { registration, type Registration } from '../src/domain/erp-mcp.js'
import { ledgerScope, type LedgerScope } from '../src/domain/ledger-check.js'

const tool = 'data_find_entities_sql'
const version = '2025-06-18'
const stringArgument = z.object({ type: z.literal('string') })
const contract = z.object({
  name: z.literal(tool),
  inputSchema: z.object({
    type:z.literal('object'),
    properties:z.object({ companyId:stringArgument, sqlExpression:stringArgument }),
    required:z.array(z.enum(['companyId','sqlExpression'])).optional(),
  }),
  annotations:z.object({ destructiveHint:z.literal(false).optional(), readOnlyHint:z.literal(true).optional() }).optional(),
})

async function decode(response:Response) {
  const type = response.headers.get('content-type')?.split(';')[0]
  const reader = response.body?.getReader()
  if (!reader || !['application/json','text/event-stream'].includes(type ?? '')) throw Error()
  const decoder = new TextDecoder('utf-8',{fatal:true})
  let remaining = 2_000_000
  let text = ''
  try {
    while (true) {
      const {done,value} = await reader.read()
      if (done) break
      remaining -= value.byteLength
      if (remaining < 0) throw Error()
      text += decoder.decode(value,{stream:true})
      if (type === 'text/event-stream' && /\r?\n\r?\n/.test(text)) {
        const blocks = text.split(/\r?\n\r?\n/)
        text = blocks.pop() ?? ''
        for (const block of blocks) {
          const data = block.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5)).join('\n')
          if (data) return JSON.parse(data) as unknown
        }
      }
    }
    if (type !== 'application/json') throw Error()
    return JSON.parse(text+decoder.decode()) as unknown
  } finally { await reader.cancel().catch(()=>undefined) }
}

// Fixed protocol subset. Never follow redirects, invoke advertised alternatives or retry.
async function openReader(target: Registration, token:string, signal:AbortSignal, send:typeof fetch) {
  const {host,companyId} = registration.parse(target)
  let session: string | null = null
  const deadline = AbortSignal.any([signal,AbortSignal.timeout(30000)])
  async function rpc(id:number, method:string, params:object) {
    deadline.throwIfAborted()
    const response = await send('https://'+host+'/mcp',{
      method:'POST', redirect:'error', signal:deadline,
      headers:{
        Authorization:'Bearer '+token, 'Content-Type':'application/json', Accept:'application/json, text/event-stream',
        ...(session ? {'mcp-session-id':session} : {}), ...(id===1 ? {} : {'MCP-Protocol-Version':version}),
      },
      body:JSON.stringify({jsonrpc:'2.0',...(id ? {id} : {}),method,params}),
    })
    const sid = response.headers.get('mcp-session-id')
    if (!response.ok || (sid && id!==1 && sid!==session)) throw Error()
    if (id===1) session=sid
    if (!id) {
      await response.body?.cancel()
      if (response.status!==202 && response.status!==204) throw Error()
      return
    }
    return z.object({jsonrpc:z.literal('2.0'),id:z.literal(id),error:z.never().optional(),result:z.object({}).passthrough()})
      .parse(await decode(response)).result
  }
  const init = await rpc(1,'initialize',{protocolVersion:version,capabilities:{},clientInfo:{name:'blueprint-composer',version:'1.0'}})
  z.object({protocolVersion:z.literal(version),capabilities:z.object({tools:z.object({})})}).parse(init)
  await rpc(0,'notifications/initialized',{})
  const list = z.object({tools:z.array(z.object({name:z.string()}).passthrough()), nextCursor:z.never().optional()}).parse(await rpc(2,'tools/list',{}))
  z.tuple([contract]).parse(list.tools.filter(t=>t.name===tool))
  let next=3
  return async (sqlExpression:string):Promise<unknown>=>{
    const result=await rpc(next++,'tools/call',{name:tool,arguments:{companyId,sqlExpression}})
    const reply=z.object({isError:z.literal(false).optional(),content:z.tuple([z.object({type:z.literal('text'),text:z.string()})])}).parse(result)
    const data=z.strictObject({
      Result:z.strictObject({Value:z.array(z.unknown()).max(1)}),
      Success:z.literal(true).optional(),
    }).parse(JSON.parse(reply.content[0].text))
    deadline.throwIfAborted()
    return data.Result.Value
  }
}

export async function readVisibility(target:Registration, proposed:string, token:string, signal:AbortSignal, send=fetch) {
  const entity=ledgerScope.shape.entity.parse(proposed)
  const read=await openReader(target,token,signal,send)
  const rows=await read("SELECT TOP 2 LegalEntityId FROM LegalEntities WHERE LegalEntityId = '"+entity+"'")
  return z.array(z.strictObject({LegalEntityId:z.literal(entity)})).max(1).parse(rows).length===1
}

export async function compareFinance(target:Registration, selected:LedgerScope, token:string, signal:AbortSignal,
  valid:()=>boolean, send=fetch) {
  const scope=ledgerScope.safeExtend({afterSetup:z.literal(true)}).parse(selected)
  if(scope.environment.toLowerCase()!==target.environment.toLowerCase() || !valid()) throw Error()
  const read=await openReader(target,token,signal,send)
  const code=z.literal(scope.entity)
  const where=" WHERE LegalEntityId = '"+scope.entity+"'"
  if(!valid()) throw Error()
  const [company]=z.tuple([z.strictObject({
    LegalEntityId:code, AddressCountryRegionISOCode:z.string().regex(/^[A-Z]{2}$/),
  })]).parse(await read('SELECT TOP 2 LegalEntityId, AddressCountryRegionISOCode FROM LegalEntities'+where))
  if(!valid()) throw Error()
  const [ledger]=z.tuple([z.strictObject({
    LegalEntityId:code, AccountingCurrency:z.string().regex(/^[A-Z]{3}$/),
    FiscalCalendar:z.string().trim().min(1).max(160), ChartOfAccounts:z.string().trim().min(1).max(160),
  })]).parse(await read('SELECT TOP 2 LegalEntityId, AccountingCurrency, FiscalCalendar, ChartOfAccounts FROM Ledgers'+where))
  if(!valid()) throw Error()
  return {
    country:company.AddressCountryRegionISOCode===scope.country, currency:ledger.AccountingCurrency===scope.currency,
    calendar:ledger.FiscalCalendar===scope.calendar, ledger:ledger.ChartOfAccounts===scope.ledger,
  }
}
