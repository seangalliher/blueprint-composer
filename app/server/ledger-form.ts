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
export function formResult(input:unknown):unknown {
  const reply=z.object({isError:z.literal(false).optional(),content:z.tuple([z.object({
    type:z.literal('text'),text:z.string(),
  })])}).parse(input)
  const data=z.strictObject({Success:z.literal(true).optional(),Result:z.unknown(),
    Messages:z.array(z.object({Type:z.enum(['Info','Information'])})).optional(),
  }).parse(JSON.parse(reply.content[0].text))
  if(!data.Result || (typeof data.Result==='string' && /error|failed|could not|not found|unsuccessful/i.test(data.Result)))throw Error()
  return data.Result
}

function matchingRow(data:unknown,column:string,want:string){
  const matches:number[]=[]
  const seen=new Set<number>()
  function visit(value:unknown,depth:number){
    if(depth>16)throw Error()
    if(!value || typeof value!=='object')return
    if(Object.hasOwn(value,'RowNumber')){
      const row=z.object({RowNumber:z.union([z.string().regex(/^\d+$/),z.int().nonnegative()]),
        Values:z.record(z.string(),z.unknown())}).parse(value)
      const index=Number(row.RowNumber)
      if(!Number.isSafeInteger(index) || seen.has(index))throw Error()
      seen.add(index)
      if(row.Values[column]===want)matches.push(index)
      return
    }
    for(const child of Object.values(value))visit(child,depth+1)
  }
  visit(data,0)
  if(matches.length>1)throw Error()
  return matches[0]
}

export function ledgerRecord(scope:CreationScope){
  return {ChartOfAccounts:scope.ledger,FiscalCalendar:scope.calendar,
    AccountingCurrency:scope.currency,ReportingCurrency:scope.currency}
}

export async function fillLedger(scope:CreationScope,call:Call,checkEmpty:()=>Promise<void>,rowType:NonNullable<ReturnType<typeof ledgerTools>>){
  await call('form_open_menu_item',{name:'Ledger',type:'Display',companyId:scope.entity})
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
