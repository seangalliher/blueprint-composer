import { z } from 'zod'
import { ledgerRecord, type CreationScope } from '../src/domain/finance-creation.js'

const string=z.object({type:z.literal('string')})
const rowIndex=z.object({type:z.enum(['integer','number','string'])})
const grid={gridName:string}
const contracts={
  form_open_menu_item:{name:string,type:string,companyId:string},
  form_open_lookup:{lookupName:string},
  form_filter_grid:{...grid,gridColumnName:string,gridColumnValue:string},
  form_select_grid_row:{...grid,rowNumber:rowIndex,marking:string,expectedRowId:string.optional()},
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
  const {properties}=z.object({inputSchema:z.object({properties:z.object(contracts.form_select_grid_row)})}).parse(select).inputSchema
  return {rowType:properties.rowNumber.type,bindRow:!!properties.expectedRowId}
}
const message=z.strictObject({Success:z.literal(true).optional(),Result:z.unknown(),
  Messages:z.array(z.object({Type:z.enum(['Info','Information'])})).optional(),
})
const control=z.object({IsEditable:z.literal(true),HasLookup:z.literal(true),
  IsEnabled:z.literal(true).optional(),IsReadOnly:z.literal(false).optional(),Value:z.union([z.literal(''),z.null()]).optional()})
const ledgerForm=z.object({
  ReferenceGroup:z.object({Ledger_ChartOfAccounts:control,Ledger_FiscalCalendar:control}),
  Tab:z.object({Currency:z.object({Children:z.object({Input:z.object({
    Ledger_AccountingCurrency:control,Ledger_ReportingCurrency:control,
  })})})}),
})
// Reference groups can be lookup-only. Accept this specific empty form only
// when Finance supports identity-checked selection, never for direct inputs.
const emptyLookup=z.object({HasLookup:z.literal(true),Value:z.union([z.literal(''),z.null()]),
  IsEnabled:z.literal(true).optional(),IsReadOnly:z.literal(false).optional()})
const reference=emptyLookup.extend({IsEditable:z.literal(false)})
const currency=emptyLookup.extend({IsEditable:z.literal(true).optional()})
const initialForm=z.object({
  ReferenceGroup:z.object({Ledger_ChartOfAccounts:reference,Ledger_FiscalCalendar:reference}),
  Tab:z.object({Currency:z.object({Children:z.object({Input:z.object({
    Ledger_AccountingCurrency:currency,Ledger_ReportingCurrency:currency,
  })})})}),
})
const lookupForm=z.object({Grid:z.object({Grid:z.looseObject({Rows:z.array(z.unknown())})})})
const state=z.strictObject({Company:z.string(),Name:z.string(),Caption:z.string().optional(),
  Form:z.record(z.string(),z.unknown()),Guidance:z.array(z.string()).optional()})
const lookupState=state.extend({LookupState:z.literal('Open'),ParentFormName:z.literal('Ledger'),
  ParentControlName:z.string(),Summary:z.string().optional()})
const withState=message.extend({
  SessionId:z.guid(),
  FormState:z.union([state,lookupState]),
  Context:z.strictObject({controlValueFormatSettings:z.object({}),Guidance:z.string()}).optional(),
  DeepLinks:z.array(z.strictObject({Url:z.string().min(1).max(16384),Label:z.string().min(1).max(1024)})).max(1).optional(),
})

// Bind every form reply to the same company and session. Never look for
// candidate rows in the ledger's unrelated account structure or currency grids.
export function ledgerReplies(company:string,bindRow:boolean){
  let session:string|undefined
  let opened=false
  let parent:string|undefined
  return function formResult(name:FormTool,input:unknown,lookupName?:string|number):unknown {
    const reply=z.object({isError:z.literal(false).optional(),content:z.tuple([z.object({
      type:z.literal('text'),text:z.string(),
    })])}).parse(input)
    const data=z.union([message,withState]).parse(JSON.parse(reply.content[0].text))
    if(!data.Result || (typeof data.Result==='string' && /error|failed|could not|not found|unsuccessful|cannot|unable|denied/i.test(data.Result)))throw Error()
    const current='SessionId' in data?data.SessionId:undefined
    if(opened && current!==session)throw Error()
    session=current
    opened=true
    if(!('FormState' in data)){
      if(bindRow)throw Error()
      return data.Result
    }
    const {Company,Name,Form}=data.FormState
    if(Company.toUpperCase()!==company.toUpperCase() || typeof data.Result!=='string')throw Error()
    if(name==='form_open_lookup'||name==='form_filter_grid'){
      if(name==='form_open_lookup')parent=z.string().parse(lookupName)
      const bound='LookupState' in data.FormState
      if(bound!==bindRow || ('ParentControlName' in data.FormState && data.FormState.ParentControlName!==parent))throw Error()
      return lookupForm.parse(Form).Grid.Grid
    }
    if('LookupState' in data.FormState)throw Error()
    if(Name!=='Ledger' && Name!=='Ledger_form')throw Error()
    if(name==='form_open_menu_item'){
      if(bindRow && !ledgerForm.safeParse(Form).success)initialForm.parse(Form)
      else ledgerForm.parse(Form)
    }
    return data.Result
  }
}

const identifier=z.string().min(1).max(1024)
const pageFlag=z.union([z.boolean(),z.enum(['True','False'])]).transform(value=>value===true || value==='True')
const columns=z.object({Name:z.literal('Grid'),Columns:z.array(z.object({
  Name:identifier,Label:identifier,IsFilterable:z.boolean().optional(),
})),Pagination:z.object({HasNextPage:pageFlag,HasPrevPage:pageFlag})})

function matchingRow(data:unknown,column:string,want:string,bindRow:boolean){
  let label=column
  let paged=false
  if(bindRow){
    const grid=columns.parse(data)
    const [key,duplicate]=grid.Columns.filter(c=>c.Name===column)
    if(!key?.IsFilterable || duplicate || grid.Columns.some(c=>c!==key && c.Label===key.Label))throw Error()
    label=key.Label
    paged=grid.Pagination.HasNextPage || grid.Pagination.HasPrevPage
  }
  const matches:{index:number,rowId?:string}[]=[]
  const ids=new Set<string>()
  const seen=new Set<number>()
  const {Rows}=z.object({Rows:z.array(z.object({
    RowNumber:z.union([z.string().regex(/^\d+$/),z.int().nonnegative()]),
    RowId:identifier.optional(),Values:z.record(z.string(),z.unknown()),
  }))}).parse(data)
  for(const row of Rows){
    const index=Number(row.RowNumber)
    if(!Number.isSafeInteger(index) || seen.has(index))throw Error()
    seen.add(index)
    if(bindRow){
      if(!row.RowId || ids.has(row.RowId) || !Object.hasOwn(row.Values,label) || typeof row.Values[label]!=='string')throw Error()
      ids.add(row.RowId)
    }
    if(row.Values[label]===want)matches.push({index,rowId:row.RowId})
  }
  if(matches.length>1)throw Error()
  return paged?undefined:matches[0]
}

export async function resolveLedgerLookup(field:string,want:string,call:Call,bindRow:boolean){
  const column=field.endsWith('Currency')?'Sel':bindRow && field==='FiscalCalendar'?'SysGen_CalendarId':'SysGen_Name'
  const lookup=await call('form_open_lookup',{lookupName:'Ledger_'+field})
  let match=matchingRow(lookup,column,want,bindRow)
  if(!match){
    const filtered=await call('form_filter_grid',{gridName:'Grid',gridColumnName:column,gridColumnValue:want})
    match=matchingRow(filtered,column,want,bindRow)
  }
  if(!match)throw Error()
  return match
}

export async function fillLedger(scope:CreationScope,call:Call,verifyInitialState:()=>Promise<void>,{rowType,bindRow}:NonNullable<ReturnType<typeof ledgerTools>>){
  await call('form_open_menu_item',{name:'Ledger',type:'Display',companyId:scope.entity})
  // Opening the form can coincide with an empty ledger becoming visible.
  // Check again before any selection, and keep the independent pre-save check.
  await verifyInitialState()
  for(const [field,want] of Object.entries(ledgerRecord(scope))){
    const match=await resolveLedgerLookup(field,want,call,bindRow)
    // The lookup still matches exactly one validated, safe integer index.
    const rowNumber=rowType==='string'?String(match.index):match.index
    const args:Record<string,string|number>={gridName:'Grid',rowNumber,marking:'Marked'}
    if(bindRow)args.expectedRowId=identifier.parse(match.rowId)
    await call('form_select_grid_row',args)
  }
  await verifyInitialState()
  const result=await call('form_save_form',{})
  if(typeof result!=='string' || !/^Form Ledger_form (?:was )?saved successfully\.?$/i.test(result.trim()))throw Error()
}
