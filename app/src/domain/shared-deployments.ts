import { studioWorkflowIdentity, type ManagedProcess } from './process-catalog.js'
import { compareLink, sharedWarning, type SharedState } from './studio-evidence.js'
import type { StudioComparison } from './company-design.js'

export const deploymentKey = (company:string, target:{environmentId:string; workflowId:string}) =>
    JSON.stringify([company,target.environmentId.toLowerCase(),target.workflowId.toLowerCase()])

type Binding = { company:string; process:ManagedProcess; revision:number; checks?:StudioComparison[] }

export function sharedDisputes(bindings:Binding[]) {
  // Include every current adopter before applying report dates or process filters.
  const groups = new Map<string,(SharedState & {process:string})[]>()
  for (const {company,process,revision,checks} of bindings) {
    for (const w of process.workflows) {
      const ref = studioWorkflowIdentity(w.url)
      if (!ref || w.blueprintVersion!==revision) continue
      const key = deploymentKey(company,ref)
      const uses = groups.get(key) ?? []
      const {discrepancy} = compareLink(checks,process.id,ref.environmentId,ref.workflowId,w.lifecycle)
      uses.push({process:process.id,stage:w.lifecycle,verification:w.verification,serviceRevision:w.serviceRevision,discrepancy})
      groups.set(key,uses)
    }
  }
  const disputes = new Map<string,string>()
  for (const [key,uses] of groups) {
    if (new Set(uses.map(u=>u.process)).size<2) continue
    const warning = sharedWarning(uses)
    if (warning) disputes.set(key,'Shared workflow · '+warning)
  }
  return disputes
}
