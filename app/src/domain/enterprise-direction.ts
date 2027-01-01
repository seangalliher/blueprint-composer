import {z} from 'zod'
import type { BusinessModel } from './business-model'

const text=z.string().trim().min(1).max(500)
const unique=(items:{id:string}[])=>new Set(items.map(i=>i.id)).size===items.length
const result=z.strictObject({id:z.uuid(),metric:text,baseline:z.number().finite(),target:z.number().finite(),period:text})
const objective=z.strictObject({id:z.uuid(),name:text,owner:text,results:z.array(result).min(1).max(100).refine(unique)})

export const enterpriseDirection=z.strictObject({
  version:z.number().int().nonnegative(),
  strategy:text,
  objectives:z.array(objective).max(100).refine(unique),
})
export type EnterpriseDirection=z.infer<typeof enterpriseDirection>
export type EnterpriseIndex={
  direction:EnterpriseDirection|null
  companies:{id:string;model:BusinessModel|null;financeAreas:string[]}[]
}
