import { z } from 'zod'
import type { CompanyView } from './company-design.js'

const id=z.string().min(1).max(200)
const version=z.int().positive()
export const clashTarget=z.strictObject({
  company:z.uuid(),process:id,processVersion:version,blueprint:id,revision:version,
  step:id,policy:z.int().nonnegative(),absence:version.optional(),
})
export type ClashTarget=z.infer<typeof clashTarget>
export const ownerFlag=clashTarget.extend({owner:z.string().trim().min(1).max(500),recorded:z.iso.datetime()})
export type OwnerFlag=z.infer<typeof ownerFlag>

// A local follow-up is scoped to the exact role assignment or policy link.
// It is never a decision, a notification, or part of the deployment fingerprint.
export function applies(flag:OwnerFlag,view:CompanyView) {
  const p=view.current.processes.find(p=>p.id===flag.process)
  if(flag.absence && !view.coverReports?.some(r=>r.sequence===flag.absence && r.away && r.process===flag.process))return false
  return flag.company===view.current.company.id && p?.version===flag.processVersion &&
    p.blueprint===flag.blueprint && p.revision===flag.revision &&
    (!flag.policy || flag.policy===view.history[0]?.version)
}
