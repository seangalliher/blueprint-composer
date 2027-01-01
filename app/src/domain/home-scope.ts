import {z} from 'zod'
import type {Company} from './companies'

export const homeGroup = z.strictObject({
  id:z.uuid(),
  version:z.number().int().positive(),
  name:z.string().trim().min(1).max(80),
  members:z.array(z.uuid()).min(1).max(4000).refine(ids=>new Set(ids).size===ids.length),
})
export const groupChange = z.union([
  homeGroup.omit({id:true,version:true}),
  homeGroup,
  homeGroup.pick({id:true,version:true}).extend({remove:z.literal(true)}),
])
export type HomeGroup = z.infer<typeof homeGroup>
export const groupKey = (g:HomeGroup) => 'group/'+g.id+'/'+g.version
export function scopeMembers(scope:string, companies:Company[], groups:HomeGroup[]) {
  if(scope==='enterprise') return companies
  const group=groups.find(g=>groupKey(g)===scope)
  const members=new Set(group?.members??[scope])
  const found=companies.filter(c=>members.has(c.id))
  return found.length===members.size ? found : []
}
