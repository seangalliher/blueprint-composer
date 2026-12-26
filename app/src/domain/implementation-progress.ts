import { compareLink, knownRevision } from './studio-evidence.js'
import { checkPriceRule, currentStep, entityConflicts, type CompanyView, type Design } from './company-design'
import { compareSetup } from './core-foundation'
import { ledgerSelection, companyNextStep, comparisons, prerequisites, type FinanceReceipt } from './ledger-check'

type Process = CompanyView['current']['processes'][number]
export function linkState(process:Process, environment?:string, checks:CompanyView['studioChecks']=[]) {
  return process.workflows.map(w=>{
    const {check, discrepancy} = compareLink(checks,process.id,w.environment,w.workflowId,w.stage)
    const status = !w.current ? 'Earlier blueprint'
      : !w.environment ? 'Unknown target'
      : environment && environment.toLowerCase() !== w.environment.toLowerCase() ? 'Other environment'
      : w.verification !== 'service-verified' || !knownRevision(w.serviceRevision) ? 'Unverified link'
      : discrepancy ? discrepancy
      : w.stage === 'published' ? 'Published at last check'
      : w.stage === 'draft' ? 'Studio draft' : 'Unknown status'
    return { ...w, status, check, discrepancy }
  })
}

export function workflowTargets(links:ReturnType<typeof linkState>, target?:string) {
  const selected=target?.trim().toLowerCase()
  const groups=new Map<string,typeof links>()
  for (const link of links) {
    const id=link.environment?.trim().toLowerCase() ?? ''
    if (!groups.has(id)) groups.set(id,[])
    groups.get(id)!.push(link)
  }
  if (selected && !groups.has(selected)) groups.set(selected,[])
  return Array.from(groups,([id,items])=>({
    id,items,selected:id===selected && !!id,
    label:!id ? 'Unknown environment' : !selected ? 'Studio environment' :
      id===selected ? 'Company target' : 'Other environment',
  })).sort((a,b)=>Number(b.selected)-Number(a.selected))
}

// Descriptions are local design evidence, never proof that Studio ran a task.
export function platformDependencies(process: Process, target?:string) {
  const steps = new Map(process.steps.map(s=>[s.id,s.label]))
  const descriptions = process.workflows.flatMap(w=>{
    const t=w.tasks
    if (!t || !(t.trigger || t.cowork || t.agent || t.skill || t.app || t.caller)) return []
    const step=t.step ? steps.get(t.step) : 'Whole process'
    const current=w.current && w.version===process.revision && !!step &&
      (!target || w.environment?.toLowerCase()===target.toLowerCase())
    return [{current,step,workflow:w.name,environment:w.environment,workflowId:w.workflowId,trigger:t.trigger,cowork:t.cowork,agent:t.agent,skill:t.skill,app:t.app,caller:t.caller}]
  })
  const assets=process.plan?.assets ?? []
  const invalid=!!process.invalidPlan || assets.some(item=>!steps.has(item.step))
  return {
    invalid,collection:invalid ? undefined : process.plan,
    assets:invalid ? [] : assets.map(item=>({...item,label:steps.get(item.step)})),
    agents:process.steps.filter(s=>s.kind==='agent'),
    tasks:descriptions.filter(d=>d.current),
    excluded:descriptions.filter(d=>!d.current).length,
  }
}

export function implementation(view:CompanyView, draft:Design, dirty:boolean, saved?:FinanceReceipt) {
  const latest = view.history[0]
  const changed = !!latest && latest.fingerprint !== view.fingerprint
  const selection = !dirty && ledgerSelection(view)
  const erp = draft.environment === 'Dynamics 365'
  const target = erp ? draft.core?.environmentId : undefined
  const conflicts = erp && view.duplicate ? entityConflicts(draft,view.peers) : []
  const receipt = erp && saved && selection && Object.entries(selection).every(([key,value])=>
    saved.selection[key as keyof typeof selection]===value) && selection.preflight===saved.selection.preflight
    ? saved : undefined
  const preflight = draft.core?.mode === 'New company'
  const flags = receipt?.comparison
  const references = (preflight ? prerequisites.filter(row=>row[5]!=='entity') : comparisons)
    .filter(([,key])=>flags?.[key]===true).length
  const collision = preflight && (flags?.companyVisible || flags?.ledgerVisible)
  const rows = erp && draft.core ? compareSetup(view.current.company.entity,draft,draft.core) : []
  const differences = rows.filter(r=>['Different','Conflicting sources','Reported absent'].includes(r.status))
  const processes = view.current.processes.map(p=>{
    const links = linkState(p,target,view.studioChecks)
    const required = draft.requirements?.filter(r=>currentStep([p],r)) ?? []
    const price = checkPriceRule(p,draft)
    const published = !price?.blocked && links.some(link=>link.status==='Published at last check') && !p.drift && !changed && !dirty && (!erp || !!target && draft.core?.entity===view.current.company.entity && !conflicts.length)
    return {...p,links,targets:workflowTargets(links,target),required,published,price,platforms:platformDependencies(p,target)}
  })
  const outdated = draft.requirements?.some(link=>!currentStep(processes,link))
  const focus = (text:string,page:string,action:string)=>({text,page,action})
  function next() {
    if (dirty || !latest) return !draft.owner.trim() || !draft.calendar.trim() || !draft.ledger.trim()
      ? focus('Set the design owner and company settings.','Configuration','Finish configuration')
      : focus('Save this version before checking its implementation.','Review','Review draft')
    if (changed || outdated || processes.some(p=>p.drift))
      return focus('Review changed process dependencies before relying on earlier evidence.','Business Core','Review dependencies')
    const scope = erp && processes.find(p=>p.start?.review)
    if (scope && scope.start) return focus(scope.name+' · '+scope.start.message,'Business Core','Review process scope')
    const conflict = processes.find(p=>p.price?.blocked)
    if (conflict?.price) return focus(conflict.price.message,'Business Core','Review invoice rule')
    const affected = processes.find(p=>p.links.some(w=>w.discrepancy && w.status===w.discrepancy))
    if (affected) return focus('Check the Studio differences for '+affected.name+' before relying on its saved workflow.','Business Core','Inspect workflows')
    if (erp) {
      if (!view.current.company.entity) return focus('Add a legal entity code in Manage companies.','Configuration','Review company')
      if (conflicts.length || !target || draft.core?.entity!==view.current.company.entity)
        return focus(conflicts[0] ?? 'Confirm the intended entity and Finance environment.','Core setup','Check target')
      if (differences.length) return focus('Resolve the recorded differences before continuing.','Core setup','Compare settings')
      if (!selection) return focus('Check the saved entity code, calendar and chart keys.','Configuration','Review settings')
      if (!flags) return focus(preflight ? 'Check whether this company code is visible and find its shared settings.' :
        'Compare the saved design against its Finance ledger.','Review',preflight?'Review preflight':'Review ledger')
      if (preflight) return focus(companyNextStep(flags,!!draft.core?.profile),
        collision || references<3 ? 'Review' : 'Core setup',collision || references<3 ? 'Inspect findings' : 'Review legal entity')
      if (references<4) return focus('Review the differences from the last Finance check.','Review','Inspect findings')
    }
    if (!processes.length) return focus('Use a shared process from the portfolio to start this company’s process map.','Business Core','Review process scope')
    if (!latest.reviewed) return focus('Check the remaining dependencies and record the owner review.','Review','Review design')
    return focus('Confirm each workflow version and its operating controls.','Business Core','Inspect workflows')
  }
  const previous = view.history[1]?.draft
  const delta = previous && latest ? ([
    ['Target system',previous.environment,latest.draft.environment],
    ['Company code',previous.core?.entity,latest.draft.core?.entity],
    ['Environment',previous.core?.environmentId,latest.draft.core?.environmentId],
    ['Country',previous.country,latest.draft.country],
    ['Currency',previous.currency,latest.draft.currency],
    ['Calendar',previous.calendar,latest.draft.calendar],
    ['Chart',previous.ledger,latest.draft.ledger],
  ] as const).filter(([,a,b])=>a!==b) : []
  const events = [
    ...view.history.map(r=>({date:r.date,text:'Design v'+r.version+(r.reviewed?' · Owner review recorded':' · Draft saved')})),
    ...processes.flatMap(p=>p.links.map(l=>({date:l.linkedAt,text:p.name+' · Linked '+l.name}))),
    ...(receipt?[{date:receipt.checkedAt,text:preflight?'Company preflight completed':'Ledger comparison completed'}]:[]),
  ].filter(e=>e.date && Number.isFinite(Date.parse(e.date))).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,6)
  return {latest,changed,erp,target,conflicts,receipt,preflight,flags,references,collision,differences,processes,
    next:next(),delta,events,rows,outdated}
}

export function companyProgress(view:CompanyView, saved?:FinanceReceipt) {
  const latest = view.history[0]
  if (!latest) return {
    state:'Not started', owner:'', target:'No design', evidence:'No saved version',
    next:'Start a company design', processes:view.current.processes.length, published:0,
  }
  const p = implementation(view,latest.draft,false,saved)
  const stale = p.changed || p.outdated || p.processes.some(process=>process.drift)
  const mismatch = p.erp && (!p.target || !view.current.company.entity ||
    latest.draft.core?.entity !== view.current.company.entity || p.conflicts.length>0)
  const missing = p.erp && p.flags && p.references < (p.preflight ? 3 : 4)
  const scopeReview = p.erp && p.processes.some(process=>process.start?.review)
  const state = scopeReview || p.processes.some(process=>process.price?.blocked) || stale || mismatch || p.differences.length || p.collision || missing ? 'Needs review'
    : p.erp && !p.flags ? 'Check needed' : p.erp && p.preflight ? 'Creation pending'
    : latest.reviewed ? 'Owner reviewed' : 'Draft'
  const evidence = stale ? 'Dependencies changed' : !p.erp ? 'Independent design'
    : mismatch ? 'Review target' : scopeReview ? 'Review workflow scope' : p.collision ? 'Company or ledger visible'
    : !p.flags ? 'No current check' : p.preflight ? p.references+'/3 shared settings found'
    : p.references+'/4 ledger values matched'
  return {
    state, owner:latest.draft.owner, target:p.erp ? p.target || 'No environment' : 'Independent',
    evidence, next:p.next.text, processes:p.processes.length,
    published:stale || mismatch ? 0 : p.processes.filter(process=>process.published).length,
    checked:!stale && !mismatch ? p.receipt?.checkedAt : undefined,
    version:latest.version, pack:latest.draft.pack,
  }
}
