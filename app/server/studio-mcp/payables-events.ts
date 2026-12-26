import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'

const connectorId = 'shared_dynamicsax'
const operationId = 'SubscribeOnABusinessEvent'
const category = 'Accounts payable'
const fields = ['dataset','businesseventcategory','businessevent','legalEntity']
const operations = ['GetDataSets','GetBusinessEventCategories','GetBusinessEvents','GetLegalEntities']
const text = z.string().trim().min(1).max(512).regex(/^[^\p{Cc}\p{Cf}]+$/u)
const choices = z.array(z.object({value:text,displayName:text})).max(1000)
const bindings = z.object({
  connections: z.array(z.object({connectorId:text, connectionId:text, status:text, isOwner:z.boolean()})),
  connectionsComplete:z.literal(true).optional(),
})

export function listDescriptor(index:number) {
  return {
    operationId:operations[index],
    parameters:Object.fromEntries(fields.slice(0,index).map(name=>[name,{parameterReference:name,required:true}])),
    itemsPath:'value',itemValuePath:'Name',itemTitlePath:'DisplayName',
  }
}

export async function payablesEvents(env:{id:string;name:string}, event:string | undefined,
  discover:(action:string,parameters?:object)=>Promise<unknown>, complete:(v:unknown)=>void) {
  const raw = await discover('list_connections')
  complete(raw)
  const owned = bindings.parse(raw).connections.filter(item=>item.isOwner && item.status==='Connected' && item.connectorId===connectorId)
  if (owned.length!==1) throw Error()
  const connectionId = owned[0].connectionId
  const identity = {environmentId:z.literal(env.id),connectorId:z.literal(connectorId),operationId:z.literal(operationId)}
  const source = await discover('get_operation_schema',{connectorId,operationId})
  complete(source)
  const schema = z.object({...identity,result:z.object({Properties:z.object({
    InputsDefinition:z.object({required:z.array(text),properties:z.record(z.string(),z.record(z.string(),z.unknown()))}),
  })})}).parse(source).result.Properties.InputsDefinition
  if (!isDeepStrictEqual(schema.required.sort(),fields.slice(0,3).sort())) throw Error()
  for (const [index,field] of fields.entries()) {
    if (!isDeepStrictEqual(schema.properties[field]?.['x-ms-dynamic-list'],listDescriptor(index))) throw Error()
  }
  async function lookup(index:number,parameterValues:Record<string,string>) {
    const reply = await discover('resolve_parameter_values',{
      connectorId,connectionId,operationId,descriptor:listDescriptor(index),parameterValues,
    })
    complete(reply)
    const result = z.object({...identity,connectionId:z.literal(connectionId),result:z.unknown()}).parse(reply).result
    complete(result)
    const {value} = z.object({value:choices}).parse(result)
    if (new Set(value.map(item=>item.value.toLowerCase())).size!==value.length) throw Error()
    return value
  }
  const dataset = env.name.toLowerCase()+'.operations.dynamics.com'
  if (!(await lookup(0,{})).some(row=>row.value===dataset)) throw Error()
  const categories = await lookup(1,{dataset})
  if (!categories.some(row=>row.value===category)) throw Error()
  const params = {dataset,businesseventcategory:category}
  const events = await lookup(2,params)
  if (!event) return {instance:dataset,category,events}
  const selected = events.find(row=>row.value===event)
  if (!selected) throw Error()
  const companies = await lookup(3,{...params,businessevent:selected.value})
  return {instance:dataset,category,events,event:selected.value,companies:companies.map(row=>row.value)}
}
