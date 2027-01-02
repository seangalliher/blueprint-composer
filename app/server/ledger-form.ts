import { z } from 'zod'
import type { CreationScope } from '../src/domain/finance-creation.js'

const string=z.object({type:z.literal('string')})
const rowIndex=z.object({type:z.enum(['integer','number','string'])})
const grid={gridName:string}
const contracts={
  form_open_menu_item:{name:string,type:string,companyId:string},
  form_open_lookup:{lookupName:string},
  form_filter_grid:{...grid,gridColumnName:string,gridColumnValue:string},
  form_select_grid_row:{...grid,rowNumber:rowIndex,marking:string},
  form_save_form:{},
}
type FormTool=keyof typeof contracts
type Call=(tool:FormTool,args:Record<string,string|number>)=>Promise<unknown>

export function ledgerTools(tools:{name:string}[]){
  const valid=Object.entries(contracts).every(([name,shape])=>{
    const [tool,...duplicates]=tools.filter(t=>t.name===name)
    if(!tool || duplicates.length)return false
    const schema=z.object({inputSchema:z.object({type:z.literal('object'),properties:z.object(shape),
      required:z.array(z.string()).optional()})}).safeParse(tool)
    return schema.success && !schema.data.inputSchema.required?.some(k=>!Object.hasOwn(shape,k))
  })
  if(!valid)return
  const select=tools.find(tool=>tool.name==='form_select_grid_row')
  const schema=z.object({inputSchema:z.object({properties:z.object({rowNumber:rowIndex})})}).parse(select)
  return schema.inputSchema.properties.rowNumber.type
}
const message=z.strictObject({Success:z.literal(true).optional(),Result:z.unknown(),
  Messages:z.array(z.object({Type:z.enum(['Info','Information'])})).optional(),
})
const control=z.object({IsEditable:z.literal(true),HasLookup:z.literal(true)})
const ledgerForm=z.object({
  ReferenceGroup:z.object({Ledger_ChartOfAccounts:control,Ledger_FiscalCalendar:control}),
  Tab:z.object({Currency:z.object({Children:z.object({Input:z.object({
    Ledger_AccountingCurrency:control,Ledger_ReportingCurrency:control,
  })})})}),
})
const lookupForm=z.object({Grid:z.object({Grid:z.object({Rows:z.array(z.unknown())})})})
const withState=message.extend({
  SessionId:z.guid(),
  FormState:z.strictObject({Company:z.string(),Name:z.string(),Caption:z.string().optional(),
    Form:z.record(z.string(),z.unknown()),Guidance:z.array(z.string()).optional()}),
  Context:z.strictObject({controlValueFormatSettings:z.object({}),Guidance:z.string()}).optional(),
  DeepLinks:z.array(z.strictObject({Url:z.string().min(1).max(16384),Label:z.string().min(1).max(1024)})).max(1).optional(),
})

// Bind every form reply to the same company and session. Never look for
// candidate rows in the ledger's unrelated account structure or currency grids.
export function ledgerReplies(company:string){
  let session:string|undefined
  let opened=false
  return function formResult(name:FormTool,input:unknown):unknown {
    const reply=z.object({isError:z.literal(false).optional(),content:z.tuple([z.object({
      type:z.literal('text'),text:z.string(),
    })])}).parse(input)
    const data=z.union([message,withState]).parse(JSON.parse(reply.content[0].text))
    if(!data.Result || (typeof data.Result==='string' && /error|failed|could not|not found|unsuccessful|cannot|unable|denied/i.test(data.Result)))throw Error()
    const current='SessionId' in data?data.SessionId:undefined
    if(opened && current!==session)throw Error()
    session=current
    opened=true
    if(!('FormState' in data))return data.Result
    const {Company,Name,Form}=data.FormState
    if(Company.toUpperCase()!==company.toUpperCase() || typeof data.Result!=='string')throw Error()
    if(name==='form_open_lookup'||name==='form_filter_grid')return lookupForm.parse(Form).Grid.Grid
    if(Name!=='Ledger' && Name!=='Ledger_form')throw Error()
    if(name==='form_open_menu_item')ledgerForm.parse(Form)
    return data.Result
  }
}

function matchingRow(data:unknown,column:string,want:string){
  const matches:number[]=[]
  const seen=new Set<number>()
  const {Rows}=z.object({Rows:z.array(z.object({
    RowNumber:z.union([z.string().regex(/^\d+$/),z.int().nonnegative()]),
    Values:z.record(z.string(),z.unknown()),
  }))}).parse(data)
  for(const row of Rows){
    const index=Number(row.RowNumber)
    if(!Number.isSafeInteger(index) || seen.has(index))throw Error()
    seen.add(index)
    if(row.Values[column]===want)matches.push(index)
  }
  if(matches.length>1)throw Error()
  return matches[0]
}

export function ledgerRecord(scope:CreationScope){
  return {ChartOfAccounts:scope.ledger,FiscalCalendar:scope.calendar,
    AccountingCurrency:scope.currency,ReportingCurrency:scope.currency}
}

export async function fillLedger(scope:CreationScope,call:Call,checkEmpty:()=>Promise<void>,rowType:NonNullable<ReturnType<typeof ledgerTools>>){
  await call('form_open_menu_item',{name:'Ledger',type:'Display',companyId:scope.entity})
  // Opening the form can coincide with an empty ledger becoming visible.
  // Check again before any selection, and keep the independent pre-save check.
  await checkEmpty()
  for(const [field,want] of Object.entries(ledgerRecord(scope))){
    const column=field.endsWith('Currency')?'Sel':'SysGen_Name'
    const lookup=await call('form_open_lookup',{lookupName:'Ledger_'+field})
    let index=matchingRow(lookup,column,want)
    if(index===undefined){
      const filtered=await call('form_filter_grid',{gridName:'Grid',gridColumnName:column,gridColumnValue:want})
      index=matchingRow(filtered,column,want)
    }
    if(index===undefined)throw Error()
    // The lookup still matches exactly one validated, safe integer index.
    const rowNumber=rowType==='string'?String(index):index
    await call('form_select_grid_row',{gridName:'Grid',rowNumber,marking:'Marked'})
  }
  await checkEmpty()
  const result=await call('form_save_form',{})
  if(typeof result!=='string' || !/^Form Ledger_form (?:was )?saved successfully\.?$/i.test(result.trim()))throw Error()
}
