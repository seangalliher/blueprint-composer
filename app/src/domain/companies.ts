import { z } from 'zod'

const name = z.string().trim().min(1).max(160)
const version = z.number().int().positive()
const company = z.strictObject({
  id:z.uuid(), name, entity:z.string().trim().max(24), version,
})
export const companyChange = z.strictObject({
  id:z.uuid().optional(), name, entity:z.string().trim().max(24), version,
})
export const adoptionChange = z.strictObject({
  processId:name, processVersion:version, blueprintVersion:version, companyId:z.uuid(), companyVersion:version,
  owner:z.string().trim().min(1).max(500), reviewer:z.string().trim().max(160), metric:z.string().trim().min(1).max(500),
  goal:z.string().trim().min(1).max(500), today:z.string().trim().max(700), changes:z.string().trim().max(700),
  direction:z.enum(['reduce','increase','maintain']),
})
export type Company = z.infer<typeof company>
export type Adoption = {
  processId:string; companyId:string; blueprintId:string; sourceId:string; sourceVersion:number
  baseId:string; baseVersion:number; reviewer:string; today:string; changes:string
}
export type Directory = {companies:Company[]; adoptions:Adoption[]}
