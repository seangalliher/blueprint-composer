import type { adoptionImpact } from './adoption-impact'
import { controlChanges, missingOwner } from './control-changes.js'
import type { Blueprint } from './contracts.js'

type Branch = {name:string; steps:Set<string>; ambiguous:boolean; entry:string; stopAt:Set<string>}

// Follow every possible route, including retries. Conditions aren't evaluated here.
export function controlGraph(b: Blueprint) {
  const nodes = new Map(b.nodes.map(n=>[n.id,n]))
  const edges = new Map<string, Blueprint['edges']>()
  const incoming = new Map<string,string[]>()
  const starts = b.nodes.filter(n=>n.kind==='trigger')
  if (nodes.size!==b.nodes.length || starts.length!==1) return
  for (const edge of b.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) return
    const list = edges.get(edge.from) ?? []
    list.push(edge)
    edges.set(edge.from,list)
    const parents=incoming.get(edge.to) ?? []
    parents.push(edge.from)
    incoming.set(edge.to,parents)
  }
  function pathsAvoiding(blocked: Set<string>, start = starts[0].id) {
    const paths = new Map<string, Blueprint['edges'][number] | undefined>()
    if (blocked.has(start)) return paths
    paths.set(start, undefined)
    for (const id of paths.keys()) {
      for (const edge of edges.get(id) ?? []) {
        if (!blocked.has(edge.to) && !paths.has(edge.to)) paths.set(edge.to, edge)
      }
    }
    return paths
  }
  function reachable(skip?:string) {
    return new Set(pathsAvoiding(new Set(skip === undefined ? [] : [skip])).keys())
  }
  const all = reachable()
  if (!b.nodes.some(n=>n.kind==='end' && all.has(n.id))) return
  const routes = (id:string) => JSON.stringify((edges.get(id) ?? []).map(e=>JSON.stringify([e.to,e.label ?? ''])).sort())
  // A return to this approval starts a new decision. Do not count actions
  // reached after that decision against the original outcome.
  function branches(id:string, stopAt = new Set([id])) {
    const result = new Map<string, Branch>()
    for (const exit of edges.get(id) ?? []) {
      const label=exit.label?.trim()
      const key=label ? 'label:'+label : 'step:'+exit.to
      const branch=result.get(key) ?? {name:label || nodes.get(exit.to)!.label,steps:new Set<string>(),ambiguous:false,entry:exit.to,stopAt}
      if (result.has(key)) branch.ambiguous=true
      for (const next of pathsAvoiding(stopAt,exit.to).keys()) branch.steps.add(next)
      result.set(key,branch)
    }
    return result
  }
  const approvals=new Set(b.nodes.filter(n=>n.kind==='approval').map(n=>n.id))
  const unreviewed=pathsAvoiding(approvals)
  // Attribute alternatives only to the last possible reviewer on each route.
  const last = new Map<string,Set<string>>()
  for (const reviewer of approvals) {
    if (!all.has(reviewer)) continue
    const blocked = new Set(approvals)
    blocked.delete(reviewer)
    for (const id of pathsAvoiding(blocked,reviewer).keys()) {
      const kind = nodes.get(id)!.kind
      if (kind!=='action' && kind!=='end') continue
      const reviewers = last.get(id) ?? new Set<string>()
      reviewers.add(reviewer)
      last.set(id,reviewers)
    }
  }
  function alternativeTargets(id:string, optional:Set<string>) {
    const targets=new Set<string>()
    if (!approvals.has(id) || !all.has(id) || approvals.size<2) return targets
    for (const [key,reviewers] of last) {
      if (reviewers.has(id) && optional.has(key) && !unreviewed.has(key)) targets.add(key)
    }
    return targets
  }
  // Only consider work that can precede the first visit to this approval.
  // A note written after approval on a retry loop cannot establish overlap.
  const upstream=new Map<string,Set<string>>()
  function upstreamWork(approval:string) {
    const cached=upstream.get(approval)
    if(cached) return cached
    const possible=reachable(approval)
    const seen=new Set([approval])
    const work=new Set<string>()
    for(const id of seen){
      for(const parent of incoming.get(id) ?? []){
        if(seen.has(parent) || !possible.has(parent)) continue
        seen.add(parent)
        const kind=nodes.get(parent)!.kind
        if(kind==='action' || kind==='agent' || kind==='approval') work.add(parent)
      }
    }
    upstream.set(approval,work)
    return work
  }
  return { nodes, reachable, all, routes, pathsAvoiding, branches, unreviewed, alternativeTargets, approvals, last, upstreamWork }
}

type Graph = NonNullable<ReturnType<typeof controlGraph>>

type Exits = ReturnType<Graph['branches']>

const roleKey=(lane:string)=>lane.trim().replace(/\s+/g,' ').toLowerCase()

// Lane labels describe responsibilities, not authenticated individuals.
// Recheck merged work if even one earlier responsibility was separate.
export function reviewerOverlap(
  before:Graph,prior:string,after:Graph,current:string,predecessors:(id:string)=>string[],
) {
  const role=after.nodes.get(current)!.lane
  if(missingOwner(role)) return []
  const original=before.upstreamWork(prior)
  const originalRole=roleKey(before.nodes.get(prior)!.lane)
  const warnings:string[]=[]
  for(const key of predecessors(current)){
    const previous=before.nodes.get(key)
    if(previous?.kind==='approval' && original.has(key) && !missingOwner(previous.lane) &&
       !missingOwner(originalRole) && roleKey(previous.lane)!==originalRole)
      warnings.push('Verify independent sign-offs · Combined with earlier approval · '+previous.label+' · '+previous.lane.trim())
  }
  for(const id of after.upstreamWork(current)){
    const task=after.nodes.get(id)!
    if(roleKey(task.lane)!==roleKey(role)) continue
    const past=predecessors(id)
    if(past.length && past.every(key=>original.has(key) && before.nodes.get(key)?.kind===task.kind &&
      roleKey(before.nodes.get(key)!.lane)===originalRole && !missingOwner(originalRole))) continue
    if(task.kind==='approval')
      warnings.push('Verify independent sign-offs · '+role.trim()+' now covers both approvals · '+task.label)
    else warnings.push('Verify independent review · '+role.trim()+' now covers approval and upstream '+task.kind+' · '+task.label)
  }
  return warnings
}

// Reachability alone misses shortcuts. Remove each earlier action in turn,
// then all its mapped counterparts together. A common destination must have
// required the action on this particular exit, even if another exit bypassed it.
export function actionShortcuts(
  before:Graph, prior:Branch, after:Graph, branch:Branch,
  successors:(id:string)=>string[],
) {
  if(prior.ambiguous || branch.ambiguous)return []
  const warnings:string[]=[]
  for(const id of prior.steps){
    const action=before.nodes.get(id)!
    if(action.kind!=='action')continue
    const mapped=successors(id).filter(key=>branch.steps.has(key) && after.nodes.get(key)?.kind==='action')
    if(!mapped.length || mapped.includes(branch.entry))continue
    const bypass=after.pathsAvoiding(new Set([...branch.stopAt,...mapped]),branch.entry)
    if(!bypass.size)continue
    const original=before.pathsAvoiding(new Set([...prior.stopAt,id]),prior.entry)
    for(const key of prior.steps){
      if(key===id || original.has(key))continue
      const kind=before.nodes.get(key)!.kind
      if(kind!=='action' && kind!=='end')continue
      const target=successors(key).find(next=>bypass.has(next) && after.nodes.get(next)?.kind===kind)
      if(!target)continue
      warnings.push(branch.name+' can now reach '+after.nodes.get(target)!.label+' without action · '+action.label)
      break
    }
  }
  return warnings
}

// A changed label may mean a new route or a rename. Show both footprints
// without inferring equivalence from the destination or the order of exits.
export function exitSummary(graph: Graph, exit: { name: string; steps: Set<string> }) {
  const targets = [...exit.steps].map(id => graph.nodes.get(id)!)
    .filter(n => n.kind === 'action' || n.kind === 'end')
  const labels = targets.slice(0, 3).map(n => n.label).join(', ')
  return exit.name + ' → ' + (targets.length
    ? labels + (targets.length > 3 ? ' and ' + (targets.length - 3) + ' more' : '')
    : 'no action or outcome found on this pass')
}

export function unmatchedExits(
  a: Graph, prior: Exits, b: Graph, next: Exits, priorKey: (key: string) => string | undefined,
) {
  const unmatched = new Set(prior.keys())
  const later: string[] = []
  for (const [key, exit] of next) {
    const earlier = priorKey(key)
    if (earlier && prior.has(earlier)) unmatched.delete(earlier)
    else later.push('Unmatched later exit · ' + exitSummary(b, exit))
  }
  return [...Array.from(unmatched, key => 'Unmatched earlier exit · ' + exitSummary(a, prior.get(key)!)), ...later]
}

// An earlier sign-off can survive a shortcut around a later pair of reviewers.
// For each action, block the last possible reviewers on the original routes.
// A new or unmapped approval requires separate review and is never assumed bypassed.
export function finalReviewPaths(a:Graph,b:Graph,links:{from:string,to:string}[]) {
  const mapped = links.filter(l=>a.approvals.has(l.from) && a.all.has(l.from) && b.approvals.has(l.to))
  const retained = new Set(mapped.map(l=>l.to))
  const added = [...b.approvals].filter(id=>!retained.has(id))
  const cache = new Map<string,ReturnType<Graph['pathsAvoiding']>>()
  const replacementCache = new Map<string,Set<string>>()
  function replacements(target:string, later:string) {
    const reviewers = a.last.get(target)
    if (!added.length || !reviewers || reviewers.size < 2) return []
    if (!replacementCache.has(target)) {
      const blocked = new Set(mapped.filter(l => reviewers.has(l.from)).map(l => l.to))
      replacementCache.set(target, new Set(b.pathsAvoiding(blocked).keys()))
    }
    const paths = replacementCache.get(target)!
    return added.filter(id => paths.has(id) && b.last.get(later)?.has(id))
      .map(id => 'Verify new reviewer ' + b.nodes.get(id)!.label + ' for ' + b.nodes.get(later)!.label + '.')
  }
  function bypass(target:string) {
    const reviewers = a.last.get(target)
    if (!reviewers || reviewers.size<2 || reviewers.size===a.approvals.size) return
    if (!cache.has(target)) {
      const blocked = new Set(added)
      for (const link of mapped) if (reviewers.has(link.from)) blocked.add(link.to)
      cache.set(target,b.pathsAvoiding(blocked))
    }
    return cache.get(target)
  }
  return { bypass, replacements }
}

export function checkApprovals(source: Blueprint, local: Blueprint) {
  const a = controlGraph(source)
  const b = controlGraph(local)
  if (!a || !b) return
  const finalPaths = finalReviewPaths(a,b,source.nodes.map(n=>({from:n.id,to:n.id})))
  return source.nodes.filter(n=>n.kind==='approval').map(step=>{
    const id = step.id
    const label = step.label
    const match = b.nodes.get(id)
    const issues:string[] = []
    const review:string[] = []
    if (!a.all.has(id)) review.push('Shared approval is unreachable.')
    if (match?.kind!=='approval') issues.push('No approval at this step.')
    else {
      if (!b.all.has(id)) issues.push('Approval is unreachable.')
      if (missingOwner(match.lane)) issues.push('No role assigned.')
      else if (match.lane!==step.lane) review.push('Role changed to '+match.lane+'.')
      if (match.label!==label || match.description!==step.description) review.push('Decision wording changed.')
      if (a.routes(id)!==b.routes(id)) review.push('Decision exits changed.')
      if (a.all.has(id) && b.all.has(id)) {
        review.push(...reviewerOverlap(a,id,b,id,key=>[key]))
        const original=a.branches(id)
        const currentExits=b.branches(id)
        review.push(...unmatchedExits(a,original,b,currentExits,key => key))
        for (const [key,branch] of currentExits) {
          const prior=original.get(key)
          if (!prior) continue
          if (branch.ambiguous || prior.ambiguous)
            review.push('Multiple exits named '+branch.name+'. Review each path.')
          issues.push(...actionShortcuts(a,prior,b,branch,id=>[id]))
          for (const target of prior.steps) {
            const previous=a.nodes.get(target)!
            if ((previous.kind==='action' || previous.kind==='end') &&
                (!branch.steps.has(target) || b.nodes.get(target)?.kind!==previous.kind))
              review.push(branch.name+' no longer reaches '+(previous.kind==='end'?'outcome':'action')+' · '+previous.label)
          }
          for (const target of branch.steps) {
            const current=b.nodes.get(target)!
            if (current.kind!=='action' && current.kind!=='end') continue
            if (a.nodes.get(target)?.kind!==current.kind || !a.all.has(target))
              review.push('New '+(current.kind==='end'?'outcome':'action')+' on '+branch.name+' · '+current.label)
            else if (!prior.steps.has(target))
              issues.push(branch.name+' can now reach '+current.label+' without another approval here.')
          }
        }
      }
    }
    const before = a.reachable(id)
    const after = b.reachable(id)
    for (const key of a.alternativeTargets(id,before)) {
      const target=b.nodes.get(key)
      if (!target || target.kind!==a.nodes.get(key)?.kind) continue
      if (b.unreviewed.has(key)) issues.push('Can reach '+target.label+' without any approval.')
      else if (finalPaths.bypass(key)?.has(key)) issues.push('Can reach '+target.label+' without the previous final reviewers.')
      review.push(...finalPaths.replacements(key, key))
    }
    for (const n of source.nodes) {
      if (n.id===id || !a.all.has(n.id) || before.has(n.id)) continue
      if (after.has(n.id)) issues.push('Can bypass approval to reach '+n.label+'.')
      else if (!b.all.has(n.id)) review.push('Downstream step missing or unreachable · '+n.label)
    }
    for (const node of local.nodes) {
      if (after.has(node.id) && a.nodes.get(node.id)?.kind!==node.kind && (node.kind==='action' || node.kind==='end'))
        review.push('New path without this approval · '+node.label)
    }
    if (a.all.size!==source.nodes.length || b.all.size!==local.nodes.length)
      review.push('Design contains unreachable steps.')
    return { id,label,role:step.lane,issues,review }
  })
}

// Route edits need the entire suite. For role-only edits the inspector
// already shows the field changes. Surface only new independence concerns.
export function draftApprovalChecks(saved:Blueprint, draft:Blueprint) {
  const count = saved.nodes.filter(n=>n.kind==='approval').length
  if (!count) return
  function shape(b:Blueprint) {
    return JSON.stringify([
      b.nodes.map(n=>[n.id,n.kind]),
      b.edges.map(e=>[e.from,e.to,e.label ?? '']),
    ])
  }
  const sameRoutes=shape(saved)===shape(draft)
  if (sameRoutes && !saved.nodes.some((n,i)=>['approval','action','agent'].includes(n.kind) &&
    roleKey(n.lane)!==roleKey(draft.nodes[i].lane))) return
  // Keep comparison bounded on every edit. Never silently truncate a graph.
  if ([saved,draft].some(b=>b.nodes.length>200 || b.edges.length>600))
    return {count, blocked:'Design exceeds the local path check limit. Review approvals manually.', findings:[]}
  if (sameRoutes) {
    const prior=controlGraph(saved)
    const next=controlGraph(draft)
    if (prior && next) {
      const findings=saved.nodes.flatMap(({id,label,lane:role,kind})=>{
        if(kind!=='approval' || !prior.all.has(id)) return []
        const review=reviewerOverlap(prior,id,next,id,key=>[key])
        return review.length ? [{id,label,role,issues:[] as string[],review}] : []
      })
      return findings.length ? {count,blocked:'',findings} : undefined
    }
  }
  const checks=checkApprovals(saved,draft)
  if (!checks) return {count,blocked:'Check the start, end and route connections before comparing approvals.',findings:[]}
  return {count,blocked:'',findings:checks.filter(c=>c.issues.length || c.review.length)}
}

// Keep the adopted baseline intact. An alternate comparison against the
// latest shared revision is advisory and never changes a local copy.
export function sharedRevisionReview(adopted:Blueprint, latest:Blueprint, local:Blueprint, originalLocal:Blueprint) {
  if (latest.id!==adopted.id || latest.version<=adopted.version) return
  const proposed = controlChanges(adopted,latest)
  // Adoption exchanges private evidence for a local review placeholder.
  // Count edits from the original local copy, never this automatic replacement.
  const edits = new Map(controlChanges(originalLocal,local).map(row=>[row.id,row]))
  const differences = new Map(controlChanges(latest,local).map(row=>[row.id,row]))
  const changes = proposed.map(row=>{
    const unresolved = differences.get(row.id)
    const localChange = edits.get(row.id)
    const fields = [...new Set(row.changes.map(change=>change.field))]
    const remaining = [...new Set(unresolved?.changes.map(change=>change.field))]
    // A changed reference and changed contents are different descriptions
    // of the same dependency. A local substitute cannot prove alignment.
    const dependency = (field:string) => field === 'Source revised' ? 'Evidence' : field
    const pending = new Set(remaining.map(dependency))
    const aligned = fields.every(field => !pending.has(dependency(field)))
    return {
      id:row.id, label:row.label, warning:row.warning,
      fields, remaining,
      status:aligned ? 'Shared changes matched' : localChange ? 'Both designs changed' : 'Shared change only',
    }
  })
  // A route upstream can bypass a required approval without changing its
  // immediate entry or exit. Recheck reachability independently of field diffs.
  function findings(source:Blueprint, target:Blueprint) {
    return checkApprovals(source,target)?.filter(row=>row.issues.length || row.review.length)
  }
  return {changes,shared:findings(adopted,latest),local:findings(latest,local)}
}

export type ImpactReport = {
  source:string
  name:string
  latest?:number
  percent?:number
  excluded:number
  rows:{
    company:string
    label:string
    process:string
    adopted:number
    local?:number
    replay?:{
      result:'Matched'|'Route mismatch'|'Check incomplete'|'Unavailable'
      cases?:number
      example?:string
      expected?:string
    }
    price?:{
      design?:number
      percent?:number
      linked?:number
      message:string
      blocked:boolean
    }
    impact?:ReturnType<typeof adoptionImpact>
    sharedImpact?:ReturnType<typeof adoptionImpact>
    checks?:ReturnType<typeof checkApprovals>
    update?:ReturnType<typeof sharedRevisionReview>
    review:string[]
  }[]
}
