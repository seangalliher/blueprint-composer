import {z} from 'zod'
import {readExample,type CompanyExample} from './company-example.js'

const text=z.string().trim().min(1).max(160)
const target=z.union([z.strictObject({name:text}),z.strictObject({id:z.uuid(),version:z.int().positive()})])
export const selection=z.strictObject({
  content:z.string().max(100000),target,root:text,connector:z.boolean(),owner:text,reviewer:text,
}).refine(v=>v.owner.toLowerCase()!==v.reviewer.toLowerCase())
export const confirmation=z.strictObject({selection,token:z.string().regex(/^[a-f0-9]{64}$/),confirmed:z.literal(true)})
export type Selection=z.infer<typeof selection>
export type Binding={object:string;local:string;name:string;kind:string;revision:number}
export type Receipt={
  id:string;company:string;source:string;revision:number;digest:string;example:string;root:string
  bindings:Binding[];owner:string;reviewer:string;connector:boolean;process?:string
}
export type Plan={
  token:string;target:string;blocked:string[];reused:string[];items:CompanyExample['source']['model']['objects']
  process:boolean;optional:boolean;inputs:string[];selected:string;matches:string[]
}

export function scopeFor(example:CompanyExample,root:string,connector:boolean){
  const {objects,relations,collections}=example.source.model
  const start=objects.find(o=>o.id===root)
  if(!start||['step','connector'].includes(start.kind))throw Error('Choose an area, process or asset')
  const chosen=new Set<string>()
  function include(id:string){
    if(chosen.has(id))return
    chosen.add(id)
    for(const edge of relations){
      if(edge.from===id && (edge.type==='requires'||edge.type==='uses'))include(edge.to)
      if(edge.to===id && ['approves','guards','measures'].includes(edge.type))include(edge.from)
    }
  }
  function descend(id:string){
    include(id)
    for(const child of objects)if(child.parent===id && child.kind!=='connector')descend(child.id)
  }
  // This workflow is defined by the process graph and cannot be installed without it.
  descend(root===collections[0].slots.workflow?collections[0].slots.process:root)
  const optional=relations.filter(r=>r.type==='optional' && chosen.has(r.from))
  if(connector && !optional.length)throw Error('No optional reference')
  if(connector)for(const link of optional)include(link.to)
  for(const key of chosen){
    const parent=objects.find(o=>o.id===key)?.parent
    if(parent)chosen.add(parent)
  }
  return {items:objects.filter(o=>chosen.has(o.id)),process:chosen.has(collections[0].slots.process),
    optional:optional.length>0,selected:start.name}
}

export async function resolveSelection(value:unknown){
  const input=selection.parse(value)
  const example=await readExample(input.content)
  return {input,example,scope:scopeFor(example,input.root,input.connector)}
}
