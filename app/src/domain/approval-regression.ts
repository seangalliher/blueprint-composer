import type { Blueprint } from './contracts.js'

// Follow every possible route, including retries. Conditions aren't evaluated here.
function graph(b: Blueprint) {
  const nodes = new Map(b.nodes.map(n=>[n.id,n]))
  const edges = new Map<string, Blueprint['edges']>()
  const starts = b.nodes.filter(n=>n.kind==='trigger')
  if (nodes.size!==b.nodes.length || starts.length!==1) return
  for (const edge of b.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to)) return
    const list = edges.get(edge.from) ?? []
    list.push(edge)
    edges.set(edge.from,list)
  }
  function reachable(skip?:string) {
    const seen = new Set<string>()
    const queue = [starts[0].id]
    for (const id of queue) {
      if (id===skip || seen.has(id)) continue
      seen.add(id)
      for (const e of edges.get(id) ?? []) queue.push(e.to)
    }
    return seen
  }
  const all = reachable()
  if (!b.nodes.some(n=>n.kind==='end' && all.has(n.id))) return
  const routes = (id:string) => JSON.stringify((edges.get(id) ?? []).map(e=>JSON.stringify([e.to,e.label ?? ''])).sort())
  return { nodes, reachable, all, routes }
}

export function checkApprovals(source: Blueprint, local: Blueprint) {
  const a = graph(source)
  const b = graph(local)
  if (!a || !b) return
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
      if (!match.lane.trim()) issues.push('No role assigned.')
      else if (match.lane!==step.lane) review.push('Role changed to '+match.lane+'.')
      if (match.label!==label || match.description!==step.description) review.push('Decision wording changed.')
      if (a.routes(id)!==b.routes(id)) review.push('Decision exits changed.')
    }
    const before = a.reachable(id)
    const after = b.reachable(id)
    for (const n of source.nodes) {
      if (n.id===id || !a.all.has(n.id) || before.has(n.id)) continue
      if (after.has(n.id)) issues.push('Can bypass approval to reach '+n.label+'.')
      else if (!b.all.has(n.id)) review.push('Downstream step missing or unreachable · '+n.label)
    }
    for (const node of local.nodes) {
      if (after.has(node.id) && !a.nodes.has(node.id) && (node.kind==='action' || node.kind==='end'))
        review.push('New path without this approval · '+node.label)
    }
    if (a.all.size!==source.nodes.length || b.all.size!==local.nodes.length)
      review.push('Design contains unreachable steps.')
    return { id,label,role:step.lane,issues,review }
  })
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
    checks?:ReturnType<typeof checkApprovals>
    review:string[]
  }[]
}
