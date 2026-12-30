import { sameEvidence, missingOwner } from './control-changes.js'
import { actionShortcuts, controlGraph, exitSummary, finalReviewPaths, reviewerOverlap } from './approval-regression.js'
import { z } from 'zod'
import type { Blueprint } from './contracts.js'

const id = z.string().min(1).max(500)
const version = z.int().positive()
export const stepMapInput = z
  .strictObject({
    processVersion: version,
    blueprint: id,
    company: z.string().max(500),
    from: version,
    to: version,
    previous: z.int().nonnegative(),
    links: z.array(z.strictObject({ from: id, to: id })).max(4096),
    reason: z.string().trim().min(1).max(600),
  })
  .refine((v) => v.from < v.to)
export type Mapping = z.infer<typeof stepMapInput>
export type Links = Mapping['links']
export type MapView = {
  processVersion: number
  company: string
  versions: number[]
  before: Blueprint
  after: Blueprint
  history: (Mapping & { recorded: string })[]
}

export function initialLinks(before: Blueprint, after: Blueprint): Links {
  const retained = new Set(after.nodes.map((n) => n.id))
  return before.nodes.filter((n) => retained.has(n.id)).map((n) => ({ from: n.id, to: n.id }))
}

export function validLinks(before: Blueprint, after: Blueprint, links: Links) {
  const source = new Set(before.nodes.map((n) => n.id))
  const target = new Set(after.nodes.map((n) => n.id))
  return (
    before.id === after.id &&
    before.version < after.version &&
    links.every((l) => source.has(l.from) && target.has(l.to)) &&
    new Set(links.map((l) => JSON.stringify([l.from, l.to]))).size === links.length
  )
}

// Compare mandatory checkpoints by the designer's links, even after step IDs change.
// One shortest example per checkpoint keeps a large set of downstream effects readable.
function routeReview(before: Blueprint, after: Blueprint, links: Links) {
  const earlier = controlGraph(before)
  const later = controlGraph(after)
  const finalPaths = earlier && later && finalReviewPaths(earlier,later,links)
  const sources = new Map<string, string[]>()
  const destinations = new Map<string, string[]>()
  for (const { from, to } of links) {
    if (!sources.has(to)) sources.set(to, [])
    if (!destinations.has(from)) destinations.set(from, [])
    sources.get(to)!.push(from)
    destinations.get(from)!.push(to)
  }
  // IDs are revision-specific. An unlabeled exit has a counterpart only
  // when its destination is linked in both directions without a split.
  function priorExit(key: string) {
    if (key.startsWith('label:')) return key
    const ids = sources.get(key.slice('step:'.length))
    if (ids?.length === 1 && destinations.get(ids[0])?.length === 1) return 'step:' + ids[0]
  }
  return (id: string, checks: Blueprint['nodes'], concerns: string[]) => {
    if (!earlier || !later) {
      concerns.push('Cannot compare routes · check triggers, references and outcomes')
      return
    }
    if (!earlier.all.has(id)) {
      concerns.push('Earlier control unreachable')
      return
    }
    if (checks.some(n => !later.all.has(n.id))) concerns.push('Later control unreachable')
    if (earlier.nodes.get(id)?.kind === 'approval' && checks.length) {
      // A split delegates work across decisions. Compare each reviewer's own
      // reach up to the next approval, then reconcile the group by exit.
      const split = checks.length > 1
      const prior = earlier.branches(id, split ? earlier.approvals : undefined)
      const matched = new Map<string, { reviewer:string; steps:Set<string> }[]>()
      const ambiguous = new Set<string>()
      for (const check of checks) {
        if (!later.all.has(check.id)) continue
        const exits = later.branches(check.id, split ? later.approvals : undefined)
        const prefix = split ? check.label + ' · ' : ''
        for(const warning of reviewerOverlap(earlier,id,later,check.id,key=>sources.get(key) ?? []))
          concerns.push(prefix+warning)
        for (const [key, exit] of exits) {
          const previous = priorExit(key)
          const original = previous && prior.get(previous)
          if (!previous || !original) {
            concerns.push(prefix + 'Unmatched later exit · ' + exitSummary(later, exit))
            if (exit.ambiguous) concerns.push(prefix + 'Multiple exits named ' + exit.name + '. Review each path.')
            continue
          }
          if (exit.ambiguous || original.ambiguous) {
            ambiguous.add(previous)
            concerns.push(prefix + 'Multiple exits named ' + exit.name + '. Review each path.')
            continue
          }
          for (const warning of actionShortcuts(earlier,original,later,exit,id=>destinations.get(id) ?? []))
            concerns.push(prefix + warning)
          const group = matched.get(previous) ?? []
          group.push({reviewer:check.label, steps:exit.steps})
          matched.set(previous,group)
          for (const target of exit.steps) {
            const node = later.nodes.get(target)!
            if (node.kind !== 'action' && node.kind !== 'end') continue
            const matches = sources.get(target)?.filter(source =>
              earlier.all.has(source) && earlier.nodes.get(source)?.kind === node.kind)
            if (!matches?.length)
              concerns.push(prefix + 'New or unmapped ' + (node.kind === 'end' ? 'outcome' : 'action') + ' on ' + exit.name + ' · ' + node.label)
            else if (matches.some(source => !original.steps.has(source)))
              concerns.push(prefix + exit.name + ' can now reach ' + node.label +
                (split ? ' before another approval' : ' without another approval here'))
          }
        }
      }
      for (const [key, exit] of prior) {
        if (ambiguous.has(key)) continue
        const group = matched.get(key)
        if (!group) {
          concerns.push('Unmatched earlier exit · ' + exitSummary(earlier, exit))
          continue
        }
        const expected = new Set<string>()
        for (const source of exit.steps) {
          const original = earlier.nodes.get(source)!
          if (original.kind !== 'action' && original.kind !== 'end') continue
          const links = destinations.get(source)?.filter(target => later.nodes.get(target)?.kind === original.kind)
          if (!links?.length) {
            const kind = original.kind === 'end' ? 'outcome' : 'action'
            concerns.push(exit.name + ' · Earlier ' + kind + ' has no matching link · ' + original.label)
          } else for (const target of links) expected.add(target)
        }
        for (const target of expected) {
          const missing = group.filter(r => !r.steps.has(target))
          if (!missing.length) continue
          const node = later.nodes.get(target)!
          const task = (node.kind === 'end' ? 'outcome' : 'action') + ' · ' + node.label
          if (!split) concerns.push(exit.name + ' no longer reaches ' + task)
          else if (missing.length === group.length)
            concerns.push('No matching reviewer reaches ' + task + ' on ' + exit.name + ' before the next approval')
          else for (const {reviewer} of missing)
            concerns.push(reviewer + ' · ' + exit.name + ' cannot reach ' + task + ' before the next approval')
        }
      }
    }
    const optional = earlier.reachable(id)
    const alternatives=earlier.alternativeTargets(id,optional)
    const uncovered=new Set(links.filter(l=>alternatives.has(l.from) &&
      earlier.nodes.get(l.from)?.kind===later.nodes.get(l.to)?.kind && later.unreviewed.has(l.to)).map(l=>l.to))
    const finalBypasses = new Map<string,ReturnType<typeof later.pathsAvoiding>>()
    for (const link of links) {
      if (!alternatives.has(link.from) || uncovered.has(link.to) ||
          earlier.nodes.get(link.from)?.kind!==later.nodes.get(link.to)?.kind) continue
      if (finalPaths) concerns.push(...finalPaths.replacements(link.from,link.to))
      const paths = finalPaths?.bypass(link.from)
      if (paths?.has(link.to)) finalBypasses.set(link.to,paths)
    }
    const protectedTargets = new Set<string>()
    for (const link of links) {
      if (link.from === id || optional.has(link.from) || !earlier.all.has(link.from)) continue
      const source = earlier.nodes.get(link.from)
      const target = later.nodes.get(link.to)
      if (target && source?.kind === target.kind && ['approval','action','end'].includes(target.kind))
        protectedTargets.add(target.id)
    }
    const skipped = later.pathsAvoiding(new Set(checks.map(n => n.id)))
    const individual = [...skipped.keys()].filter(key => protectedTargets.has(key))
    if (individual.length) concerns.push('Route skips this control')
    if (uncovered.size) concerns.push('Route skips all alternative approvals')
    if (finalBypasses.size) concerns.push('Route skips the previous final reviewers')
    if (!individual.length && !uncovered.size && !finalBypasses.size) return
    const example = finalBypasses.entries().next().value
    const paths = uncovered.size ? later.unreviewed : example ? example[1] : skipped
    const exposed = uncovered.size ? [...paths.keys()].filter(key=>uncovered.has(key)) : example ? [example[0]] : individual
    const steps = []
    let key = exposed[0]
    for (;;) {
      const edge = paths.get(key)
      steps.push({ id: key, label: later.nodes.get(key)!.label, branch: edge?.label })
      if (!edge) break
      key = edge.from
    }
    return { steps: steps.reverse(), count: new Set([...individual,...uncovered,...finalBypasses.keys()]).size }
  }
}

export function inspectLinks(before: Blueprint, after: Blueprint, links: Links, historyOnly = false) {
  const review = historyOnly ? undefined : routeReview(before, after, links)
  // Structured source records can be shared across the entire diagram.
  const retained = new Map<string,boolean>()
  function preservedSource(id:string) {
    if (!retained.has(id)) {
      const original = before.sources.find(s => s.id === id)
      const next = after.sources.find(s => s.id === id)
      retained.set(id, !!original && !!next && sameEvidence(original,next))
    }
    return retained.get(id)
  }
  const forward = before.nodes.map((step) => {
    const ids = new Set(links.filter((l) => l.from === step.id).map((l) => l.to))
    const targets = after.nodes.filter((n) => ids.has(n.id))
    const concerns: string[] = []
    const control = ['approval', 'decision', 'rule', 'action'].includes(step.kind)
    if (historyOnly) return { step, targets, concerns, bypass:undefined }
    if (!targets.length) concerns.push(control ? 'Unmapped control' : 'No successor')
    if (targets.some((n) => missingOwner(n.lane)))
      concerns.push('Missing owner')
    const bypass = control && review ? review(step.id, targets.filter(n => n.kind === step.kind), concerns) : undefined
    if (step.kind === 'trigger') {
      const start = (n: typeof step) => JSON.stringify(Object.entries(n.startPlan ?? {}).sort(([a],[b])=>a.localeCompare(b)))
      if (targets.length !== 1 || targets.some(n => n.kind !== 'trigger' || start(n) !== start(step)))
        concerns.push('Workflow start changed')
    }
    if (step.kind === 'agent') {
      const agents = targets.filter(n => n.kind === 'agent')
      if (!agents.length) concerns.push('Agent replaced or removed')
      else {
        if (targets.length !== 1 || agents.some(n => links.filter(l => l.to === n.id).length !== 1))
          concerns.push('Split or combined agent task')
        if (agents.some(n => n.lane !== step.lane)) concerns.push('Agent owner changed')
        if (agents.some(n => n.description !== step.description || n.label !== step.label))
          concerns.push('Agent task changed')
        if (agents.some(n => n.instructions !== step.instructions)) concerns.push('Agent instructions changed')
        const prior = step.agentModel
        if (agents.some(({agentModel: model}) => model?.mode !== prior?.mode ||
          model?.complexity !== prior?.complexity ||
          (model?.mode === 'selected' && prior?.mode === 'selected' && model.modelId !== prior.modelId)))
          concerns.push('Agent model settings changed')
      }
    } else if (targets.some(n => n.kind === 'agent')) concerns.push('Work assigned to an agent')
    if (control) {
      if (targets.length > 1 || targets.some((n) => links.filter((l) => l.to === n.id).length > 1))
        concerns.push('Split or combined control')
      const checks = targets.filter((n) => n.kind === step.kind)
      if (!checks.length) concerns.push('Control type missing')
      else {
        if (checks.some((n) => n.lane !== step.lane)) concerns.push('Control owner changed')
        if (checks.some((n) => n.label !== step.label || n.description !== step.description))
          concerns.push('Control wording changed')
        const routes = before.edges.filter((e) => e.from === step.id)
        const preserved = checks.every((n) => {
          const paths = after.edges.filter((e) => e.from === n.id)
          return (
            paths.length === routes.length &&
            routes.every((e) => {
              const destinations = links.filter((l) => l.from === e.to)
              if (destinations.length !== 1) return false
              const id = destinations[0].to
              return (
                links.filter((l) => l.to === id).length === 1 &&
                paths.filter((p) => p.label === e.label && p.to === id).length === 1
              )
            })
          )
        })
        if (!preserved) concerns.push('Decision routes changed')
      }
    }
    const successors = control || step.kind === 'agent' ? targets.filter(n => n.kind === step.kind) : targets
    if (
      step.evidenceIds.some((id) => {
        return (
          !preservedSource(id) ||
          !successors.length ||
          (control || step.kind === 'agent'
            ? successors.some(n => !n.evidenceIds.includes(id))
            : !successors.some(n => n.evidenceIds.includes(id)))
        )
      })
    )
      concerns.push('Evidence missing or changed')
    return { step, targets, concerns, bypass }
  })
  const added = after.nodes.filter((n) => !links.some((l) => l.to === n.id))
  return { forward, added }
}
