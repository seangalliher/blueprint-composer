import { z } from 'zod'

const version=z.int().positive()
const id=z.string().min(1).max(200)

export const coverChange=z.strictObject({
  company:z.uuid(),companyVersion:version,process:id,processVersion:version,
  blueprint:id,revision:version,step:id,previous:z.int().nonnegative(),away:z.boolean(),
})
export const coverReport=coverChange.extend({
  role:z.string().trim().min(1).max(500),recorded:z.iso.datetime(),
})
export type CoverReport=z.infer<typeof coverReport> & {sequence:number}

export const roleKey=(lane:string)=>lane.trim().replace(/\s+/g,' ').toLowerCase()

// Availability is reported for a role on one adopted process. It follows the
// role across local edits, never a different role, process or company.
export function coverage(reports:CoverReport[]|undefined,company:string,process:string,blueprint:string) {
  const roles=new Map<string,CoverReport>()
  for(const r of reports ?? []) {
    if(r.company!==company || r.process!==process || r.blueprint!==blueprint)continue
    const key=roleKey(r.role)
    if((roles.get(key)?.sequence ?? 0)<r.sequence)roles.set(key,r)
  }
  return roles
}
