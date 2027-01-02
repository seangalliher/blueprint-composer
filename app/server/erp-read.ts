import { invoiceFixture } from '../src/domain/invoice-fixture.js'
import { z } from 'zod'
import { ledgerTools,ledgerReplies,fillLedger } from './ledger-form.js'
import { invoiceKeys, type RecordReview, type InvoiceKeys, registration, type Registration } from '../src/domain/erp-mcp.js'
import { creationScope, ledgerRecord, recordFields, companyRecord, type CreationScope, type CreationFailure, type LedgerInspection } from '../src/domain/finance-creation.js'
import { ledgerScope, prerequisites, type LedgerScope } from '../src/domain/ledger-check.js'

export class FinanceReadTimeout extends Error {}
export class FinanceUnavailable extends Error {}

// Only local labels and a small set of HTTP statuses can cross the API boundary.
// Never include an exception, a protocol response, a query or an observed value.
type ReadPhase = 'starting the connection' | 'confirming initialization' | 'listing tools' |
  'checking the read tool definition' | 'sending the lookup' | 'checking the tool response' |
  'checking the result format' | 'validating the returned key' | 'checking the saved design'
class HttpFailure extends Error {
  constructor(readonly status:number){super()}
}
// Report structural failures using fixed labels only. Zod paths, issue messages,
// unknown property names and input values can contain business data.
function formatProblem(error:unknown){
  if(error instanceof SyntaxError)return 'The tool text was not valid JSON.'
  if(!(error instanceof z.ZodError))return 'The result could not be decoded.'
  const reasons=new Set<string>()
  for(const {code,path} of error.issues){
    const [outer,inner]=path
    if(outer==='Success')reasons.add('Unconfirmed success flag')
    else if(outer==='Result'){
      if(inner==='Value')reasons.add(code==='too_big'?'Multiple rows':'Missing or invalid row list')
      else if(inner==='DeepLinks')reasons.add('Unsupported citation format')
      else reasons.add(code==='unrecognized_keys'?'Unexpected result fields':'Missing or invalid result object')
    }else reasons.add(code==='unrecognized_keys'?'Unexpected response fields':'Unexpected response type')
  }
  return Array.from(reasons).join('. ')+'.'
}
export class PrerequisiteFailure extends Error {
  constructor(phase:ReadPhase, label:typeof prerequisites[number][2]|undefined, error:unknown){
    const status=error instanceof HttpFailure && [400,401,403,404,408,429,500,502,504].includes(error.status)
      ? ' (HTTP '+error.status+')' : ''
    const detail=phase==='checking the result format'?' '+formatProblem(error):''
    super('Finance stopped while '+phase+(label?' for '+label:'')+status+'.'+detail+' No prerequisites were verified. No changes were submitted.')
  }
}

// Data tools can return Result.DeepLinks even for an empty filtered list.
// Validate only the documented metadata and discard it at this boundary.
// A link is never evidence of a matching record and is never opened.
const citation=z.strictObject({Url:z.string().min(1).max(16384),Label:z.string().min(1).max(1024)})
const rowSet=z.strictObject({Value:z.array(z.unknown()).max(1)})
const reviewRows=rowSet.extend({DeepLinks:z.array(citation).max(1).optional()})
// A query can report an empty set with advice to recheck the context.
// Never treat this as proof of absence. Discard the text and session metadata.
const queryReply=z.strictObject({
  Result:reviewRows,
  Success:z.literal(true).optional(),
  SessionId:z.guid().optional(),
  Guidance:z.string().max(1024).startsWith('An empty result does not prove that the requested record is absent.').optional(),
}).refine(reply=>!reply.Guidance || (!!reply.SessionId && reply.Result.Value.length===0))
function queryRows(raw:unknown,review:boolean){
  const reply=queryReply.parse(raw)
  if(!review && !reply.SessionId && reply.Result.DeepLinks!==undefined)throw Error()
  // Finance appends a record identifier to projected fields in a session.
  // Only discard that one known metadata field. Callers still check every key.
  return reply.Result.Value.map(row=>{
    if(!reply.SessionId || !row || typeof row!=='object' || Array.isArray(row) || !Object.hasOwn(row,'RecId'))return row
    const {RecId,...fields}=row as Record<string,unknown>
    z.int().positive().parse(RecId)
    return fields
  })
}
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
async function openConnection(target: Registration, token:string, signal:AbortSignal, send:typeof fetch, budget=30000, mark?:(phase:ReadPhase)=>void) {
  const {host,companyId} = registration.parse(target)
  let session: string | null = null
  const deadline = AbortSignal.any([signal,AbortSignal.timeout(budget)])
  async function rpc(id:number, method:string, params:object, requestSignal=deadline) {
    requestSignal.throwIfAborted()
    const response = await send('https://'+host+'/mcp',{
      method:'POST', redirect:'error', signal:requestSignal,
      headers:{
        Authorization:'Bearer '+token, 'Content-Type':'application/json', Accept:'application/json, text/event-stream',
        ...(session ? {'mcp-session-id':session} : {}), ...(id===1 ? {} : {'MCP-Protocol-Version':version}),
      },
      body:JSON.stringify({jsonrpc:'2.0',...(id ? {id} : {}),method,params}),
    })
    if (response.status===503) {
      await response.body?.cancel().catch(()=>undefined)
      throw new FinanceUnavailable()
    }
    const sid = response.headers.get('mcp-session-id')
    if (!response.ok) {
      await response.body?.cancel().catch(()=>undefined)
      throw new HttpFailure(response.status)
    }
    if (sid && id!==1 && sid!==session) throw Error()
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
  mark?.('confirming initialization')
  await rpc(0,'notifications/initialized',{})
  mark?.('listing tools')
  const list = z.object({tools:z.array(z.object({name:z.string()}).passthrough()), nextCursor:z.never().optional()}).parse(await rpc(2,'tools/list',{}))
  mark?.('checking the read tool definition')
  z.tuple([contract]).parse(list.tools.filter(t=>t.name===tool))
  let next=3
  const read=async (sqlExpression:string,purpose?:'review'):Promise<unknown>=>{
    mark?.('sending the lookup')
    const result=await rpc(next++,'tools/call',{name:tool,arguments:{companyId,sqlExpression}})
    mark?.('checking the tool response')
    // Finance can append this exact note when both scopes agree. Never drop
    // an arbitrary second message, or use this to relax the returned row checks.
    const text=z.object({type:z.literal('text'),text:z.string()})
    const note=z.strictObject({type:z.literal('text'),text:z.literal(
      'Note: dataAreaId filter in WHERE was stripped; the companyId parameter takes precedence.')})
    const scoped=purpose==='review' && sqlExpression.startsWith('SELECT TOP 2 dataAreaId, ') &&
      sqlExpression.includes(" WHERE dataAreaId = '"+companyId+"' AND ")
    const content=scoped?z.union([z.tuple([text]),z.tuple([text,note])]):z.tuple([text])
    const reply=z.object({isError:z.literal(false).optional(),content}).parse(result)
    mark?.('checking the result format')
    const rows=queryRows(JSON.parse(reply.content[0].text),purpose==='review')
    deadline.throwIfAborted()
    mark?.('validating the returned key')
    return rows
  }
  return {read,list,rpc,deadline,next:()=>next++}
}
async function openReader(target:Registration, token:string, signal:AbortSignal, send:typeof fetch){
  return (await openConnection(target,token,signal,send)).read
}

// The optional prerequisite and invoice reviews also accept citations
// without a session ID. All projected fields still undergo exact checks.
async function openReviewReader(target:Registration, token:string, signal:AbortSignal, send:typeof fetch,
  mark?:(phase:ReadPhase)=>void){
  const {read}=await openConnection(target,token,signal,send,90000,mark)
  return (sql:string)=>read(sql,'review')
}

export async function readVisibility(target:Registration, proposed:string, token:string, signal:AbortSignal, send=fetch) {
  const entity=ledgerScope.shape.entity.parse(proposed)
  const read=await openReader(target,token,signal,send)
  const rows=await read("SELECT TOP 2 LegalEntityId FROM LegalEntities WHERE LegalEntityId = '"+entity+"'")
  return z.array(z.strictObject({LegalEntityId:z.literal(entity)})).max(1).parse(rows).length===1
}

// Read only reference keys. Absence can also mean the user cannot see a record.
export async function readPrerequisites(target:Registration, selection:LedgerScope, token:string,
  signal:AbortSignal, valid:()=>boolean, send=fetch) {
  const scope=ledgerScope.refine(s=>s.preflight || s.afterSetup).parse(selection)
  function guard(){
    signal.throwIfAborted()
    if(!valid() || scope.environment.toLowerCase()!==target.environment.toLowerCase())throw Error()
  }
  guard()
  // One bounded session for all five reads, below the desktop request limit.
  let phase:ReadPhase='starting the connection'
  let label:typeof prerequisites[number][2]|undefined
  try {
    const read=await openReviewReader(target,token,signal,send,value=>{phase=value})
    const results={companyVisible:false,ledgerVisible:false,currency:false,calendar:false,ledger:false}
    for(const [,key,name,table,column,field] of prerequisites){
      phase='checking the saved design'
      label=name
      guard()
      const value=scope[field]
      const rows=z.array(z.strictObject({[column]:z.literal(value)})).max(1).parse(
        await read("SELECT TOP 2 "+column+" FROM "+table+" WHERE "+column+" = '"+value+"'"))
      results[key]=rows.length===1
    }
    phase='checking the saved design'
    label=undefined
    guard()
    return results
  } catch(error) {
    if(!signal.aborted && error instanceof DOMException && error.name==='TimeoutError')throw new FinanceReadTimeout()
    if(signal.aborted || error instanceof FinanceUnavailable)throw error
    throw new PrerequisiteFailure(phase,label,error)
  }
}

// The client supplies no names, keys, tables or filters for this synthetic case.
export async function checkInvoiceCollisions(target:Registration, selection:LedgerScope, token:string,
  signal:AbortSignal, valid:()=>boolean, send=fetch){
  const scope=ledgerScope.safeExtend({afterSetup:z.literal(true)}).parse(selection)
  const sample=invoiceFixture()
  const keys=[
    ['vendor','VendorsV2','VendorAccountNumber'],
    ['order','PurchaseOrderHeadersV2','PurchaseOrderNumber'],
    ['invoice','VendorInvoiceHeaders','InvoiceNumber'],
  ] as const
  function guard(){
    signal.throwIfAborted()
    if(!valid() || scope.environment.toLowerCase()!==target.environment.toLowerCase())throw Error()
  }
  guard()
  const read=await openReviewReader({...target,companyId:scope.entity},token,signal,send)
  const visible={vendor:false,order:false,invoice:false}
  for(const [key,table,field] of keys){
    guard()
    const value=z.string().regex(/^[A-Z0-9_-]{1,30}$/).parse(sample[key])
    const data=await read("SELECT TOP 2 dataAreaId, "+field+" FROM "+table+
      " WHERE dataAreaId = '"+scope.entity+"' AND "+field+" = '"+value+"'")
    const rows=z.array(z.strictObject({dataAreaId:z.string().refine(v=>v.toUpperCase()===scope.entity),
      [field]:z.literal(value)})).max(1).parse(data)
    visible[key]=rows.length===1
  }
  guard()
  return visible
}

// Use the saved company for both the session's query context and every returned row.
export async function reviewInvoiceRecords(target:Registration, selection:LedgerScope, input:InvoiceKeys,
  token:string, signal:AbortSignal, valid:()=>boolean, send=fetch, identity:boolean|'withMarker'|'withReceipt'=false):Promise<RecordReview>{
  const scope=ledgerScope.safeExtend({afterSetup:z.literal(true)}).parse(selection)
  const {invoice,order}=invoiceKeys.parse(input)
  function guard(){
    signal.throwIfAborted()
    if(!valid() || scope.environment.toLowerCase()!==target.environment.toLowerCase())throw Error()
  }
  guard()
  const read=await openReviewReader({...target,companyId:scope.entity},token,signal,send)
  const code=z.string().refine(v=>v.toUpperCase()===scope.entity)
  const where=" WHERE dataAreaId = '"+scope.entity+"' AND "
  async function one<T extends z.ZodType>(sql:string,row:T){
    guard()
    const data=await read(sql)
    guard()
    return z.tuple([row]).safeParse(data).data?.[0]
  }
  // Keep the limited query free of account fields. Only compare private values
  // in memory, never interpolate the returned account into a second query.
  const header=z.strictObject({dataAreaId:code,InvoiceNumber:z.literal(invoice),
    PurchaseOrderNumber:z.literal(order),Currency:z.literal('USD'),VendorInvoiceReviewStatus:z.literal('Draft')})
  const status=z.strictObject({dataAreaId:code,Num:z.literal(invoice),PurchId:z.literal(order),
    VendInvoiceSaveStatus:z.literal('Pending'),ParmJobStatus:z.literal('ContainErrors')})
  const invoiceRow=await one("SELECT TOP 2 dataAreaId, InvoiceNumber, PurchaseOrderNumber, Currency, VendorInvoiceReviewStatus"+
    (identity?", HeaderReference, InvoiceAccount":"")+" FROM VendorInvoiceHeaders"+where+"InvoiceNumber = '"+invoice+"'",
    identity?header.extend({HeaderReference:z.unknown().optional(),InvoiceAccount:z.unknown().optional()}):header)
  if(!invoiceRow)return 'header'
  const present=z.string().refine(value=>value.trim().length>0)
  if(identity && (!('HeaderReference' in invoiceRow) || !present.safeParse(invoiceRow.HeaderReference).success))return 'reference'
  const account='InvoiceAccount' in invoiceRow?invoiceRow.InvoiceAccount:undefined
  if(identity && !present.safeParse(account).success)return 'account'
  const statusRow=await one("SELECT TOP 2 dataAreaId, Num, PurchId, VendInvoiceSaveStatus, ParmJobStatus"+
    (identity?", InvoiceAccount":"")+" FROM VendInvoiceInfoTableBiEntities"+where+"Num = '"+invoice+"' AND PurchId = '"+order+"'",
    identity?status.extend({InvoiceAccount:z.unknown().optional()}):status)
  if(!statusRow)return 'status'
  if(identity && (!('InvoiceAccount' in statusRow) || statusRow.InvoiceAccount!==account))return 'account'
  if(identity==='withReceipt'){
    const sample=invoiceFixture()
    const line=await one("SELECT TOP 2 dataAreaId, PurchaseOrderNumber, OrderedPurchaseQuantity, PurchasePrice FROM PurchaseOrderLinesV2"+
      where+"PurchaseOrderNumber = '"+order+"'",z.strictObject({dataAreaId:code,PurchaseOrderNumber:z.literal(order),
        OrderedPurchaseQuantity:z.literal(sample.quantity),PurchasePrice:z.literal(sample.unitMinor/100)}))
    if(!line)return 'sampleMismatch'
    guard()
    const rows=await read("SELECT TOP 2 dataAreaId, OrigPurchid FROM VendPackingSlipTransBiEntities"+where+"OrigPurchid = '"+order+"'")
    guard()
    const receipts=z.array(z.strictObject({dataAreaId:code,OrigPurchid:z.literal(order)})).max(1).safeParse(rows)
    if(!receipts.success)return 'receiptConflict'
    return receipts.data.length?'receiptVisible':'receiptUnseen'
  }
  if(!await one("SELECT TOP 2 dataAreaId, PurchaseOrderNumber FROM PurchaseOrderLinesV2"+
    where+"PurchaseOrderNumber = '"+order+"'",z.strictObject({dataAreaId:code,PurchaseOrderNumber:z.literal(order)})))return 'order'
  if(identity==='withMarker'){
    // Only the validated input ID enters the filter. Compare the private header
    // in memory. A same-name attachment on another header is inconclusive.
    const name='PBC TEST '+invoice
    guard()
    const rows=await read("SELECT TOP 2 dataAreaId, HeaderReference, Name, TypeId, Restriction FROM VendorInvoiceDocumentAttachments"+
      where+"Name = '"+name+"'")
    guard()
    if(z.tuple([]).safeParse(rows).success)return 'markerUnseen'
    const note=z.strictObject({dataAreaId:code,HeaderReference:present,Name:z.literal(name),
      TypeId:z.literal('Note'),Restriction:z.literal('Internal')})
    const found=z.tuple([note]).safeParse(rows).data?.[0]
    return found && 'HeaderReference' in invoiceRow && found.HeaderReference===invoiceRow.HeaderReference
      ?'markerVisible':'markerConflict'
  }
  return identity?'identityMatched':'matched'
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

const metadataTool='data_get_entity_metadata'
const flagArgument=z.object({type:z.literal('boolean')})
const metadataContract=z.object({
  name:z.literal(metadataTool),
  inputSchema:z.object({
    type:z.literal('object'),
    properties:z.object({entitySetName:stringArgument,includeKeys:flagArgument,includeFieldConstraints:flagArgument}),
    required:z.array(z.enum(['entitySetName','includeKeys','includeFieldConstraints'])).optional(),
  }),
  annotations:z.object({readOnlyHint:z.literal(true).optional(),destructiveHint:z.literal(false).optional()}).optional(),
})
const fieldConstraint=z.object({
  Type:z.literal('String'),MaxLength:z.int().positive(),IsReadOnly:z.boolean().optional(),
  IsEditableOnCreate:z.boolean().optional(),
})
function toolText(result:unknown):unknown{
  const reply=z.object({isError:z.literal(false).optional(),content:z.tuple([z.object({
    type:z.literal('text'),text:z.string(),
  })])}).parse(result)
  return JSON.parse(reply.content[0].text)
}
function acceptsCompany(result:unknown,record:Record<string,string>){
  const metadata=z.strictObject({
    SessionId:z.guid().optional(),Success:z.literal(true).optional(),
    Result:z.object({Name:z.literal('LegalEntity'),RootTableIsGlobal:z.literal(true),
      Keys:z.object({Primary:z.tuple([z.literal('LegalEntityId')])}),
      Fields:z.record(z.string(),z.unknown())}),
  }).safeParse(toolText(result))
  if(!metadata.success)return false
  const {Result}=metadata.data
  return Object.entries(record).every(([key,value])=>{
    const field=fieldConstraint.safeParse(Result.Fields[key])
    if(!field.success)return false
    const {IsReadOnly,IsEditableOnCreate,MaxLength}=field.data
    // A primary key can be editable on creation only.
    return value.length<=MaxLength && IsEditableOnCreate!==false && (!IsReadOnly || IsEditableOnCreate===true)
  })
}

const createTool='data_create_entities'
const createContract=z.object({
  name:z.literal(createTool),
  inputSchema:z.object({
    type:z.literal('object'),
    properties:z.object({odataPath:stringArgument,entityDefinitionsJson:stringArgument}),
    required:z.array(z.enum(['odataPath','entityDefinitionsJson'])).optional(),
  }),
  annotations:z.object({readOnlyHint:z.literal(false).optional()}).optional(),
})

export class UnconfirmedCreation extends Error {
  constructor(readonly failure:CreationFailure){super()}
}
// Finance can return a batch summary even when we submit exactly one entity.
// Accept either the compact result or all three matching batch fields.
const creationResult=z.strictObject({
  OperationType:z.literal('Create').optional(),
  TotalRequests:z.literal(1).optional(),
  SuccessCount:z.literal(1),
  FailureCount:z.literal(0).optional(),
  CreatedEntities:z.tuple([z.string().min(1).max(1024)]).optional(),
  Errors:z.array(z.unknown()).max(0).optional(),
  DeepLinks:z.array(citation).max(1).optional(),
}).refine(({OperationType,TotalRequests,FailureCount,CreatedEntities})=>
  (CreatedEntities===undefined && OperationType===undefined && TotalRequests===undefined && FailureCount===undefined) ||
  (OperationType==='Create' && TotalRequests===1 && FailureCount===0))
const acknowledgement=z.strictObject({
  SessionId:z.guid().optional(),Success:z.literal(true).optional(),Result:creationResult,
})
function verifyCreationReply(result:unknown,host:string,entity:string){
  if(z.object({isError:z.literal(true)}).safeParse(result).success)throw new UnconfirmedCreation('tool')
  let raw:unknown
  try{raw=toolText(result)}catch{throw new UnconfirmedCreation('response')}
  const parsed=acknowledgement.safeParse(raw)
  if(parsed.success){
    const reference=parsed.data.Result.CreatedEntities?.[0]
    if(reference!==undefined){
      // Compare the literal OData key. Never navigate, normalize or retain it.
      const base='https://'+host+'/data/LegalEntities('
      if(reference!==base+"LegalEntityId='"+entity+"')" && reference!==base+"'"+entity+"')")
        throw new UnconfirmedCreation('metadata')
    }
    return
  }
  const {path:[outer,inner],code}=parsed.error.issues[0]
  if(outer==='Success')throw new UnconfirmedCreation('success')
  if(outer==='SessionId')throw new UnconfirmedCreation('session')
  if(outer==='Result'){
    if(inner==='SuccessCount'||inner==='TotalRequests'||inner==='FailureCount')throw new UnconfirmedCreation('count')
    if(inner==='OperationType'||inner==='CreatedEntities'||code==='custom')throw new UnconfirmedCreation('metadata')
    if(inner==='Errors')throw new UnconfirmedCreation('errors')
    if(inner==='DeepLinks')throw new UnconfirmedCreation('citations')
  }
  throw new UnconfirmedCreation(code==='unrecognized_keys'?'metadata':'response')
}

export async function inspectCreation(target:Registration,selected:CreationScope,profile:unknown,token:string,
  signal:AbortSignal,valid:()=>boolean,send=fetch){
  const scope=creationScope.parse(selected)
  const record=companyRecord(scope,profile)
  function guard(){
    if(!valid() || scope.environment.toLowerCase()!==target.environment.toLowerCase())throw Error()
    signal.throwIfAborted()
  }
  guard()
  const {read,list,rpc,deadline,next}=await openConnection(target,token,signal,send)
  const blockers:string[]=[]
  const supported=z.tuple([createContract]).safeParse(list.tools.filter(t=>t.name===createTool)).success
  const keys=['LegalEntityId',...recordFields.map(([key])=>key),'AddressCountryRegionISOCode']
  const projection=keys.join(', ')
  async function observe(fresh=false){
    guard()
    const lookup=used || fresh?await openReader(target,token,signal,send):read
    guard()
    const rows=z.array(z.record(z.string(),z.string().nullable())).max(1).parse(
      await lookup("SELECT TOP 2 "+projection+" FROM LegalEntities WHERE LegalEntityId = '"+scope.entity+"'"))
    guard()
    const row=rows[0]
    if(!row)return 'unseen'
    if(row.LegalEntityId!==scope.entity || Object.keys(row).some(k=>!keys.includes(k)))throw Error()
    return keys.every(key=>row[key]===(key==='AddressCountryRegionISOCode'?scope.country:record[key]))?'same':'different'
  }
  let used=false
  const found=await observe()
  if(found==='different')blockers.push('An entity exists with different or incomplete details. Review it before continuing.')
  if(found==='unseen'){
    for(const [,key,label,table,column,value] of prerequisites.slice(1)){
      guard()
      const expected=scope[value]
      const rows=z.array(z.strictObject({[column]:z.literal(expected)})).max(1).parse(
        await read("SELECT TOP 2 "+column+" FROM "+table+" WHERE "+column+" = '"+expected+"'"))
      if(key==='ledgerVisible' && rows.length)blockers.push('A ledger already uses this company code.')
      if(key!=='ledgerVisible' && !rows.length)blockers.push(label+' not visible. Verify the reference and access.')
    }
    if(!supported)blockers.push('Finance did not advertise the expected create operation.')
    if(!blockers.length){
      guard()
      const metadata=z.tuple([metadataContract]).safeParse(list.tools.filter(t=>t.name===metadataTool))
      if(!metadata.success)blockers.push('Finance did not advertise the required legal entity metadata.')
      else if(!acceptsCompany(await rpc(next(),'tools/call',{name:metadataTool,arguments:{
        entitySetName:'LegalEntities',includeKeys:true,includeFieldConstraints:true,
      }}),record))blockers.push('The legal entity fields do not meet the Finance creation requirements.')
    }
  }
  guard()
  const allowed=found==='unseen' && !blockers.length
  async function submit(reserve:()=>void){
    guard()
    deadline.throwIfAborted()
    if(used || !allowed)throw Error()
    used=true
    reserve()
    // Keep preflight short. Its remaining time must not cut off the one write.
    const limit=AbortSignal.any([signal,AbortSignal.timeout(90000)])
    let result:unknown
    try{
      result=await rpc(next(),'tools/call',{name:createTool,arguments:{
        odataPath:'LegalEntities',entityDefinitionsJson:JSON.stringify([record]),
      }},limit)
      limit.throwIfAborted()
    }catch(error){
      if(signal.aborted)throw new UnconfirmedCreation('scope')
      if(limit.aborted)throw new UnconfirmedCreation('timeout')
      throw new UnconfirmedCreation(error instanceof z.ZodError || error instanceof SyntaxError?'protocol':'transport')
    }
    verifyCreationReply(result,target.host,scope.entity)
    try{guard()}catch{throw new UnconfirmedCreation('scope')}
  }
  return {record:{...record},blockers,matches:found==='same',submit,observe}
}

export async function inspectLedger(target:Registration,selected:CreationScope,profile:unknown,token:string,
  signal:AbortSignal,valid:()=>boolean,send=fetch){
  const scope=creationScope.parse(selected)
  const identity=await inspectCreation(target,scope,profile,token,signal,valid,send)
  if(!identity.matches)throw Error()
  const record=ledgerRecord(scope)
  const context={...target,companyId:scope.entity}
  function guard(){
    if(!valid())throw Error()
    signal.throwIfAborted()
  }
  async function observe():Promise<LedgerInspection['finding']>{
    guard()
    const read=await openReader(context,token,signal,send)
    guard()
    const rows=z.array(z.strictObject({
      LegalEntityId:z.literal(scope.entity),ChartOfAccounts:z.string().nullable(),
      FiscalCalendar:z.string().nullable(),AccountingCurrency:z.string().nullable(),ReportingCurrency:z.string().nullable(),
    })).max(1).parse(await read("SELECT TOP 2 LegalEntityId, ChartOfAccounts, FiscalCalendar, AccountingCurrency, ReportingCurrency FROM Ledgers WHERE LegalEntityId = '"+scope.entity+"'"))
    guard()
    const row=rows[0]
    if(!row)return 'unseen'
    const fields=Object.keys(record) as (keyof typeof record)[]
    if(fields.every(k=>row[k]==='' || row[k]===null))return 'blank'
    return fields.every(k=>row[k]===record[k])?'same':'different'
  }
  const found=await observe()
  const blockers:string[]=[]
  if(found==='different')blockers.push('A ledger already exists with different or incomplete settings. No changes allowed.')
  // Budget for four lookups, selections and independent checks within
  // the two-minute confirmation. Each individual read stays bounded.
  const session=await openConnection(context,token,signal,send,90000)
  const tools=ledgerTools(session.list.tools)
  if(found==='unseen' || found==='blank'){
    if(!tools)blockers.push('Required Finance form tools unavailable.')
    for(const [,,label,table,column,key] of prerequisites.slice(2)){
      guard()
      const expected=scope[key]
      const rows=z.array(z.strictObject({[column]:z.literal(expected)})).max(1).parse(
        await session.read("SELECT TOP 2 "+column+" FROM "+table+" WHERE "+column+" = '"+expected+"'"))
      if(!rows.length)blockers.push(label+' not visible. Confirm the reference in the target company.')
    }
  }
  guard()
  let used=false
  async function submit(reserve:()=>void){
    guard()
    session.deadline.throwIfAborted()
    if(!tools || used || (found!=='unseen' && found!=='blank') || blockers.length)throw Error()
    used=true
    reserve()
    // The form can materialize an empty row on open. Pin the state at
    // that point so a second change before save is never silently accepted.
    let openedState:'blank'|'unseen'|undefined
    const formResult=ledgerReplies(scope.entity,tools.bindRow)
    let phase:CreationFailure='ledgerOpen'
    try{
      await fillLedger(scope,async(name,args)=>{
        phase=({
          form_open_menu_item:'ledgerOpen',form_open_lookup:'ledgerLookup',form_filter_grid:'ledgerLookup',
          form_select_grid_row:'ledgerSelect',form_save_form:'ledgerSave',
        } as const)[name]
        guard()
        const result=await session.rpc(session.next(),'tools/call',{name,arguments:args})
        guard()
        return formResult(name,result,args.lookupName)
      },async()=>{
        phase='ledgerCheck'
        if(await identity.observe(true)!=='same')throw Error()
        const state=await observe()
        if(state!=='unseen' && state!=='blank')throw Error()
        if(openedState ? state!==openedState : found==='blank' && state!=='blank')throw Error()
        openedState=state
      },tools)
    }catch{
      // A category helps reconcile the attempt. It never authorizes another save.
      throw new UnconfirmedCreation(phase)
    }
  }
  return {record,blockers,matches:found==='same',ledgerFinding:found,submit,observe}
}
