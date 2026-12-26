import { currentStep, entityConflicts, type CompanyView, type Design } from './company-design'
import {
  compareSetup,
  setup,
  coreFoundation,
  emptyFoundation,
  type CoreFoundation,
  type Setting,
} from './core-foundation'

const checklist: { key: Setting; requires: Setting[]; shared?: boolean }[] = [
  { key: 'entity', requires: [] },
  { key: 'country', requires: [] },
  { key: 'organization', requires: ['entity', 'country'] },
  { key: 'currency', requires: ['country'] },
  { key: 'calendar', requires: [], shared: true },
  { key: 'ledger', requires: [], shared: true },
  { key: 'dimensions', requires: ['ledger'], shared: true },
  { key: 'structures', requires: ['dimensions', 'ledger'], shared: true },
  { key: 'companyLedger', requires: ['entity', 'currency', 'calendar', 'ledger', 'structures'] },
  { key: 'procurement', requires: ['organization', 'structures'] },
  { key: 'payables', requires: ['companyLedger'] },
  { key: 'matching', requires: ['payables', 'procurement'] },
  { key: 'tolerance', requires: ['matching'] },
]
export function settingGraph() {
  const byKey=new Map(setup.map(([key,label])=>[key,{label}]))
  // The checklist is in prerequisite order. Keep one shortest explanation
  // per ancestor, including shared dependencies reached down two branches.
  const paths = new Map<Setting, Map<Setting, string[]>>()
  return checklist.map(({ key, requires, shared }) => {
    const row = byKey.get(key)!
    const ancestors = new Map<Setting, string[]>()
    for (const parent of requires) {
      ancestors.set(parent, [byKey.get(parent)!.label, row.label])
      for (const [ancestor, chain] of paths.get(parent)!) {
        if ((ancestors.get(ancestor)?.length ?? Infinity) > chain.length + 1)
          ancestors.set(ancestor, [...chain, row.label])
      }
    }
    paths.set(key, ancestors)
    return {key,requires,shared,ancestors,label:row.label}
  })
}

// The checklist is a projection of the current company. Never attach an
// earlier revision's link to a similar-looking step by name.
type FocusProcess = Pick<CompanyView['current']['processes'][number],
  'id' | 'steps' | 'foundation' | 'blueprint' | 'revision'>

function stepReasons(process:FocusProcess,
  links:NonNullable<Design['requirements']>, stepId:string,
  bundled?:NonNullable<CompanyView['linkedRequirements']>[number]) {
  const local = links.filter(link=>link.process===process.id)
  const current = local.filter(link=>currentStep([process],link))
  const pending: {step:string;setting:Setting;reason:string}[]=[]
  const unresolved:string[]=[]
  if (bundled?.process===process.id) {
    for (const row of bundled.file.rows) {
      const matches=process.steps.filter(s=>s.kind===row.kind && s.label===row.label)
      const reviewed=current.some(link=>link.setting===row.setting && link.source?.name===bundled.file.name &&
        link.source.version===bundled.file.version && link.source.label===row.label &&
        process.steps.some(s=>s.id===link.step && s.kind===row.kind))
      if (reviewed) continue
      if (matches.length!==1) {
        unresolved.push(row.label)
        continue
      }
      const step=matches[0].id
      if (stepId && stepId!==step) continue
      if (!current.some(link=>link.step===step && link.setting===row.setting))
        pending.push({step,setting:row.setting,reason:row.reason})
    }
  }
  const reasons = new Map<Setting,string[]>()
  const selected = process.steps.filter(step=>!stepId || step.id===stepId)
  const unmapped:string[] = []
  for (const step of selected) {
    const assigned = current.filter(link=>link.step===step.id)
    const suggestions = process.foundation.filter(item=>item.stepId===step.id)
    if (!assigned.length) unmapped.push(step.label)
    for (const {key} of checklist) {
      const linked = assigned.find(link=>link.setting===key)
      const suggestion = suggestions.find(item=>item.requires.includes(key))
      const proposed=pending.find(item=>item.step===step.id && item.setting===key)
      if (!linked && !suggestion && !proposed) continue
      const rows = reasons.get(key) ?? []
      if (proposed) rows.push('Template suggestion · '+step.label+' · '+proposed.reason)
      if (linked || suggestion) rows.push((linked ? 'Linked' : 'Suggested')+' · '+step.label+' · '+(linked?.reason || suggestion?.purpose || 'Review this link'))
      reasons.set(key,rows)
    }
  }
  return {reasons,unmapped,stale:local.length-current.length,pending:pending.length,unresolved}
}

export function processSetup(plan:NonNullable<ReturnType<typeof setupPlan>>, process:FocusProcess,
  links:NonNullable<Design['requirements']>, stepId:string,
  bundled?:NonNullable<CompanyView['linkedRequirements']>[number]) {
  const result=stepReasons(process,links,stepId,bundled)
  const {reasons}=result
  const included = new Set(reasons.keys())
  for (const row of plan.steps) {
    if (reasons.has(row.key)) for (const ancestor of row.ancestors.keys()) included.add(ancestor)
  }
  const steps = plan.steps.filter(row=>included.has(row.key))
  const first = plan.blocked ? [] : steps.filter(row=>!row.reusable && !row.waiting.length)
  return {steps,first,...result}
}

export function settingUsage(processes:(FocusProcess & {name:string; owner:string})[],
  links:NonNullable<Design['requirements']>=[], bundled:CompanyView['linkedRequirements']=[]) {
  const graph=settingGraph()
  const distinct=new Map(processes.map(p=>[p.id,p]))
  const plans=[...distinct.values()].map(p=>({
    id:p.id,name:p.name,owner:p.owner,
    ...stepReasons(p,links,'',bundled.find(item=>item.process===p.id)),
  }))
  const rows=graph.flatMap(row=>{
    const uses=plans.flatMap(p=>{
      const reasons=p.reasons.get(row.key) ?? []
      const paths=graph.flatMap(child=>{
        const path=child.ancestors.get(row.key)
        const via=p.reasons.get(child.key)
        return path && via ? [{path,via}] : []
      })
      return reasons.length || paths.length ? [{id:p.id,name:p.name,owner:p.owner,reasons,paths}] : []
    })
    return uses.length ? [{key:row.key,label:row.label,uses}] : []
  })
  return {
    rows,shared:rows.filter(r=>r.uses.length>1).length,
    absent:plans.filter(p=>!p.reasons.size).map(p=>p.name),
    stale:plans.reduce((n,p)=>n+p.stale,links.filter(l=>!distinct.has(l.process)).length),
    unresolved:plans.flatMap(p=>p.unresolved.map(label=>p.name+' · '+label)),
  }
}

export function setupPlan(
  entity: string,
  draft: Design,
  scope?: Pick<CompanyView, 'duplicate' | 'peers'>,
) {
  if (draft.environment !== 'Dynamics 365') return null
  const core = draft.core ?? emptyFoundation(entity)
  const conflicts = entity && scope?.duplicate ? entityConflicts(draft, scope.peers) : []
  const blocked =
    conflicts.length > 0 ||
    !entity ||
    entity !== core.entity ||
    !core.environmentId ||
    !coreFoundation.safeParse(core).success
  const rows = compareSetup(entity, draft, core)
  const byKey = new Map(rows.map((row) => [row.key, row]))
  const satisfied = new Set<Setting>()
  const steps = settingGraph().map(({ key, requires, shared, ancestors }) => {
    const row = byKey.get(key)!
    const waiting = requires
      .filter((k) => !satisfied.has(k))
      .map((k) => byKey.get(k)!.label)
    const reusable =
      !blocked && !waiting.length && row.status === 'Matches entry'
    if (reusable) satisfied.add(key)
    const action = blocked
      ? 'Confirm target and evidence'
      : row.status === 'Conflicting sources'
        ? 'Resolve conflicting sources'
        : row.status === 'Matches import'
          ? 'Confirm in Finance'
      : !row.target
        ? 'Define target'
        : row.status === 'Different'
          ? 'Resolve difference'
          : row.status === 'Reported absent'
            ? 'Plan missing setup'
            : waiting.length
              ? 'Review prerequisites'
              : reusable
                ? 'Review for reuse'
                : core.mode === 'New company'
                  ? 'Plan manual setup'
                  : 'Collect evidence'
    return {
      id: 'foundation.' + key,
      key,
      ancestors,
      reusable,
      definitionVersion: ['organization', 'structures', 'payables'].includes(key) ? 2 : 1,
      label: row.label,
      shared: !!shared,
      waiting,
      action,
      status: blocked ? 'Unverified' : row.status,
    }
  })
  const traced = steps.map(step => ({
    ...step,
    firstChecks: blocked ? [] : steps.flatMap(source => {
      const chain = step.ancestors.get(source.key)
      if (!chain || source.reusable || source.waiting.length) return []
      const { target, actual } = byKey.get(source.key)!
      return [{ chain, action: source.action, status: source.status, target, actual }]
    }),
  }))
  return { blocked, conflicts, steps: traced, canDeploy: false as const }
}

// Only recommend a check whose own prerequisites have matching entries.
// A process with two paths to the same setting still counts once.
export function setupPriorities(report: ReturnType<typeof settingUsage>, plan: ReturnType<typeof setupPlan>) {
  if (!plan || plan.blocked) return []
  const uses = new Map(report.rows.map(row => [row.key, row.uses]))
  return plan.steps.flatMap(step => {
    const consumers = uses.get(step.key)
    if (!consumers || step.reusable || step.waiting.length) return []
    return [{ key: step.key, label: step.label, count: consumers.length, action: step.action }]
  }).sort((a, b) => b.count - a.count)
}

// Compare like-for-like recorded values. Blank, absent and unavailable are
// distinct. Never carry private observations across entities or environments.
export function setupChanges(
  entity:string, baseline:Design, draft:Design,
  processes:Parameters<typeof currentStep>[0],
) {
  const before=baseline.core, after=draft.core
  if(!entity || !before || !after || baseline.environment!=='Dynamics 365' ||
      draft.environment!=='Dynamics 365' || before.entity!==entity || after.entity!==entity ||
      before.mode!==after.mode || !before.environmentId ||
      before.environmentId.toLowerCase()!==after.environmentId.toLowerCase() ||
      !coreFoundation.safeParse(before).success || !coreFoundation.safeParse(after).success) return []
  const plan=setupPlan(entity,draft)!
  const original=compareSetup(entity,baseline,before)
  const links=[...(draft.requirements ?? [])]
  const prior=(baseline.requirements ?? []).filter(old=>!links.some(r=>
    r.process===old.process && r.blueprint===old.blueprint && r.revision===old.revision &&
    r.step===old.step && r.setting===old.setting))
  function entry(core:CoreFoundation,key:Setting) {
    const value=core.observation?.values[key]
    return value===null ? null : value?.trim() || undefined
  }
  return compareSetup(entity,draft,after).flatMap((row,i)=>{
    const old=original[i]
    const planned=old.target!==row.target
    const was=entry(before,row.key), now=entry(after,row.key)
    const manual=was!==now
    const imported=old.supplied!==row.supplied ||
      (!!row.supplied && before.ledgerImport?.host!==after.ledgerImport?.host)
    if(!planned && !manual && !imported) return []
    const affected=[...links,...prior].flatMap(link=>{
      const source=plan.steps.find(s=>s.key===link.setting)
      const path=link.setting===row.key ? [row.label] : source?.ancestors.get(row.key)
      if(!path) return []
      return [{link,path,removed:prior.includes(link),stale:!currentStep(processes,link)}]
    })
    return [{row,old,was,now,planned,manual,imported,affected}]
  })
}
