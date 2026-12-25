import { checkPriceRule, type CompanyView } from './company-design'
import { processSetup, setupPlan } from './setup-plan'

export type SetupSelection = {
  company:string
  version:number
  entity:string
  process:string
  processVersion:number
  blueprint:string
  revision:number
  environment?:string
}

// Read-only snapshot for the deployment planner. Never use this projection
// as a permission check or a receipt for a deployed company.
export function deploymentSetup(view:CompanyView, selection:SetupSelection) {
  const company=view.current.company
  const process=view.current.processes.find(p=>p.id===selection.process)
  const latest=view.history[0]
  if (company.id!==selection.company || company.version!==selection.version ||
      company.entity!==selection.entity || !process || process.version!==selection.processVersion ||
      process.blueprint!==selection.blueprint || process.revision!==selection.revision)
    return {message:'The company or process changed. Refresh the portfolio and select the current revision.'}
  if (!latest) return {message:'No company design saved. Choose Independent or Dynamics 365 in Company model.'}
  if (latest.company!==company.id || latest.fingerprint!==view.fingerprint || process.drift)
    return {message:'Review changed dependencies in Company model before relying on this design.'}
  const {draft}=latest
  const plan=setupPlan(company.entity,draft,view)
  if (!plan) return {message:'Independent company design. No Dynamics 365 setup is planned.'}
  if (plan.blocked) return {message:plan.conflicts[0] || 'Resolve the environment, legal entity or evidence in Business Core.'}
  if (!selection.environment)
    return {message:'Connect to the intended Studio environment to compare this company’s setup.'}
  if (selection.environment.toLowerCase()!==draft.core?.environmentId.toLowerCase())
    return {message:'The saved company design targets a different environment. Check the connected ID against Business Core.'}
  const subset=processSetup(plan,process,draft.requirements ?? [],'')
  const price=checkPriceRule(process,draft)
  return {
    message:'Company design v'+latest.version+' · '+draft.core.mode+' · '+(latest.reviewed?'Owner reviewed':'Draft'),
    subset, price, date:latest.date,
  }
}
