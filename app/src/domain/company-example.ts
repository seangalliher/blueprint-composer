import {z} from 'zod'
import {canonicalJson,parseBoundedJson,portableHash,assertPortableContent} from './process-packs.js'
import {modelInputs,openManifest} from './company-manifest.js'
import {readScenario} from './summit-scenario.js'

export const exampleFormat='composer.summit-example/v1'
export const layoutFormat='composer.summit-example/v2'
const layout=z.strictObject({firstArea:z.string().max(80)})
const sourcePin='sha256:addfc9a63e5b7af0c428a653e12a34385226f4285c0266a743350a8f3ada5e67'
const limits=z.int().positive().max(100000)
const variant=z.strictObject({
  company:z.string().min(1).max(80).regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} &()'-]*$/u).refine(name=>name.trim()===name),
  current:limits,earlierCheck:limits,manual:limits,assisted:limits,
})
export type Variant=z.infer<typeof variant>
const original=z.strictObject({manifest:z.unknown(),scenario:z.unknown(),collection:z.unknown()})
const schema=z.strictObject({
  format:z.enum([exampleFormat,layoutFormat]),digest:z.string(),
  payload:z.strictObject({original,layout:layout.optional(),variant:variant.nullable(),selected:z.string().max(80)}),
})

export function checkVariant(input:unknown){
  const values=variant.parse(input)
  assertPortableContent(values)
  return values
}
export async function encodeExample(input:z.infer<typeof original>,changes:Variant|null,selected:string,firstArea?:string){
  const payload={...(firstArea===undefined?{}:{layout:{firstArea}}),original:original.parse(input),variant:changes?checkVariant(changes):null,selected}
  const digest=await portableHash(canonicalJson(payload))
  const text=canonicalJson({format:firstArea===undefined?exampleFormat:layoutFormat,digest,payload})
  await readExample(text)
  return text
}
export async function readExample(text:string){
  const {format,digest,payload}=schema.parse(parseBoundedJson(text))
  if((format===layoutFormat)!==!!payload.layout)throw Error('Layout version mismatch')
  if(await portableHash(canonicalJson(payload))!==digest||
     await portableHash(canonicalJson(payload.original))!==sourcePin)throw Error('Unknown or modified reference company')
  const {manifest,collection,scenario}=payload.original
  const source=await openManifest(canonicalJson(manifest),modelInputs(canonicalJson(collection)))
  const data=readScenario(source,canonicalJson(scenario))
  if(!source.model.objects.some(o=>o.id===payload.selected))throw Error('Unknown object')
  const {current,earlierCheck,manual,assisted}=data.monthly
  const defaults={company:source.model.objects.find(o=>o.id==='summit')!.name,current,earlierCheck,manual,assisted}
  const values=payload.variant?checkVariant(payload.variant):defaults
  const firstArea=payload.layout?.firstArea
  if(firstArea!==undefined&&!source.model.objects.some(o=>o.kind==='area'&&o.id===firstArea))
    throw Error('Unknown business area')
  return {firstArea,digest,source,data,defaults,values,original:payload.original,selected:payload.selected}
}
export type CompanyExample=Awaited<ReturnType<typeof readExample>>
