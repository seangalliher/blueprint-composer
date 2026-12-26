import { describe, expect, it } from 'vitest'
import { listDescriptor, payablesEvents } from './payables-events.js'
import { requireCompletePage } from './guided.js'

const env = {name:'Test',id:'sandbox'}
const connectorId = 'shared_dynamicsax'
const operationId = 'SubscribeOnABusinessEvent'
const connectionId = 'owned'
const identity = {environmentId:env.id,connectorId,operationId}
const fields = ['dataset','businesseventcategory','businessevent','legalEntity']
const values = ['test.operations.dynamics.com','Accounts payable','InvoiceMatched','TEST']
function fixture() {
  const row = {connectorId,connectionId,status:'Connected',isOwner:true}
  const properties = Object.fromEntries(fields.map((field,index)=>[field,{'x-ms-dynamic-list':listDescriptor(index)}]))
  const replies = [
    {connections:[row]},
    {...identity,result:{Properties:{InputsDefinition:{required:fields.slice(0,3),properties}}}},
    ...values.map(value=>({...identity,connectionId,result:{value:[{value,displayName:value}]}})),
  ]
  let count = 0
  const run = (event?:string)=>payablesEvents(env,event,async (action,parameters)=>{
    const i = count++
    expect(action).toBe(i===0?'list_connections':i===1?'get_operation_schema':'resolve_parameter_values')
    if (i>=2) expect(parameters).toMatchObject({connectorId,connectionId,operationId,
      parameterValues:Object.fromEntries(fields.slice(0,i-2).map((field,n)=>[field,values[n]]))})
    return replies[i]
  },requireCompletePage)
  return {run,replies,row,properties,count:()=>count}
}
describe('payables sandbox event lookup',()=>{
  it('requires a separate selection to inspect legal entity codes',async()=>{
    const f = fixture()
    expect(await f.run()).toEqual({instance:values[0],category:values[1],events:[{value:values[2],displayName:values[2]}]})
    expect(f.count()).toBe(5)
    expect(await fixture().run(values[2])).toMatchObject({companies:['TEST']})
  })
  it('never forwards an unlisted event or follows a changed descriptor',async()=>{
    const f = fixture()
    await expect(f.run('From a document')).rejects.toThrow()
    expect(f.count()).toBe(5)
    const changed = fixture()
    changed.properties.dataset['x-ms-dynamic-list'].operationId='Other'
    await expect(changed.run()).rejects.toThrow()
    expect(changed.count()).toBe(2)
  })
  it.each([{environmentId:'other'},{connectionId:'other'},{connectorId:'other'},{operationId:'other'},
    {truncated:true},{result:{nextLink:'more',value:[]}},{result:{value:[]}}])('rejects missing or ambiguous evidence %j',async patch=>{
    const f=fixture()
    Object.assign(f.replies[2],patch)
    await expect(f.run()).rejects.toThrow()
  })
  it('rejects ambiguous ownership and missing categories',async()=>{
    const f=fixture()
    Object.assign(f.replies[0],{connections:[f.row,f.row]})
    await expect(f.run()).rejects.toThrow()
    const missing=fixture()
    Object.assign(missing.replies[3],{result:{value:[]}})
    await expect(missing.run()).rejects.toThrow()
  })
})
