import { checkPriceRule, type CompanyView } from './company-design'
import { comparisons, prerequisites, ledgerSelection, type FinanceReceipt } from './ledger-check'
import type { Setting } from './core-foundation'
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
export function financeCoverage(check:FinanceReceipt, settings:Setting[]) {
  const flags=check.comparison
  const issues:Setting[]=[]
  const results=new Map<Setting,string>()
  if (check.selection.preflight) {
    for (const [,key,,,,setting] of prerequisites) {
      if (setting==='entity') continue
      if (!flags[key]) issues.push(setting)
      results.set(setting,flags[key]?'Reference found':'Reference not confirmed')
    }
    results.set('entity',flags.companyVisible?'Code visible · stop':'No company visible')
    results.set('companyLedger',flags.ledgerVisible?'Ledger visible · stop':'No ledger visible')
  } else {
    for (const [,key] of comparisons) {
      if (!flags[key]) issues.push(key)
      results.set(key,flags[key]?'Matched':'Differed')
    }
  }
  const conflict=check.selection.preflight && (flags.companyVisible || flags.ledgerVisible)
  const differences=check.selection.preflight
    ? prerequisites.filter(([,key,,,,setting])=>setting!=='entity' && !flags[key]).map(([, ,label])=>label)
    : comparisons.filter(([,key])=>!flags[key]).map(([, ,label])=>label)
  const message=conflict ? 'Stop and reconcile the visible company or ledger before creating a company.'
    : differences.length ? (check.selection.preflight?'Unconfirmed references':'Ledger differences')+' · '+differences.join(', ')
    : check.selection.preflight ? 'References found. Visibility cannot establish that a code is free.'
    : 'All four ledger values matched at the time of the check.'
  return {message,results,issues,conflict,uncovered:settings.filter(key=>!results.has(key)).length}
}

// Describe known dependencies only. Missing links never prove independence.
export function receiptImpact(coverage:ReturnType<typeof financeCoverage>, subset:ReturnType<typeof processSetup>) {
  if (coverage.conflict || !coverage.issues.length) return
  const rows=new Map(subset.steps.map(row=>[row.key,row]))
  const mapped=subset.mappings.map(({id,label,settings})=>{
    const paths=settings.flatMap(({key,source})=>{
      const row=rows.get(key)!
      return coverage.issues.flatMap(issue=>{
        const chain=key===issue?[row.label]:row.ancestors.get(issue)
        return chain?[source+' · '+chain.join(' → ')]:[]
      })
    })
    return {id,label,paths}
  })
  return {affected:mapped.filter(step=>step.paths.length),other:mapped.filter(step=>!step.paths.length)}
}

function savedSetup(view:CompanyView, selection:SetupSelection) {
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
  return {plan,process,latest,draft}
}

export function stepSetup(view:CompanyView, selection:SetupSelection, step:string) {
  const saved=savedSetup(view,selection)
  if (!saved.plan) return {message:saved.message}
  const {plan,process,draft,latest}=saved
  if (!step || process.steps.filter(s=>s.id===step).length!==1)
    return {message:'This step is no longer in the saved process. Refresh the portfolio.'}
  const subset=processSetup(plan,process,draft.requirements ?? [],step,view.linkedRequirements?.find(r=>r.process===process.id))
  return {
    message:view.current.company.name+' · Company design v'+latest.version+' · '+(latest.reviewed?'Owner reviewed':'Draft'),
    warning:plan.blocked ? plan.conflicts[0] || 'Confirm target and evidence in Business Core.' : undefined,
    subset,
  }
}

export function deploymentSetup(view:CompanyView, selection:SetupSelection) {
  const saved=savedSetup(view,selection)
  if (!saved.plan) return {message:saved.message}
  const {plan,process,draft,latest}=saved
  if (plan.blocked) return {message:plan.conflicts[0] || 'Resolve the environment, legal entity or evidence in Business Core.'}
  if (!selection.environment)
    return {message:'Connect to the intended Studio environment to compare this company’s setup.'}
  if (selection.environment.toLowerCase()!==draft.core?.environmentId.toLowerCase())
    return {message:'The saved company design targets a different environment. Check the connected ID against Business Core.'}
  const subset=processSetup(plan,process,draft.requirements ?? [],'',view.linkedRequirements?.find(r=>r.process===process.id))
  const price=checkPriceRule(process,draft)
  return {
    message:'Company design v'+latest.version+' · '+draft.core.mode+' · '+(latest.reviewed?'Owner reviewed':'Draft'),
    subset, price, date:latest.date, scope:ledgerSelection(view),
  }
}
