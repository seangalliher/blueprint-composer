import { deploymentKey } from './shared-deployments.js'
import { compareLink, knownRevision } from './studio-evidence.js'
import type { TreeEntry } from './object-tree'
import type { Journal, Sample } from './improvements'
import { studioWorkflowIdentity } from './process-catalog'
import type { OutcomeReview } from './outcome-review'
import type { Rates } from './invoice-cost'

type EvidenceScope = Pick<TreeEntry,'companyId'|'p'|'b'>

export function reportedCase(entry:EvidenceScope,journal:Journal,selection:{
  reference:string; stage:'baseline'|'later'; caseId:string
}) {
  const rows=goalEvidence(entry,journal,Date.now()).filter(r=>r.reference===selection.reference&&r.stage===selection.stage)
  const row=rows[0]
  if(rows.length!==1||!row.revisionCurrent||row.simulation||!row.identity) return
  const matches=row.sample.trace.records.filter(r=>r.case===selection.caseId)
  if(matches.length!==1) return
  return {...row.identity,events:matches[0].events.map(e=>e.at),revision:row.sample.trace.revision}
}

// A single event gives no elapsed interval. Never average only the
// well-instrumented cases or interpret a repeated step as a failed case.
export function sampleMeasures({trace, summary}: Sample) {
  const records = trace.records
  const spans = records.map(({events}) => events.length < 2 ? null
    : Date.parse(events[events.length - 1].at) - Date.parse(events[0].at))
  const span = spans.some(v => v === null || !Number.isFinite(v) || v < 0)
    ? null : spans.reduce<number>((total, v) => total + (v ?? 0), 0) / records.length / 60000
  const effort = summary.minutes === null ? null : summary.minutes / summary.count
  const repeated = records.filter(({events}) => new Set(events.map(e => e.step)).size < events.length).length
  const incorrect = records.filter(r => r.correct === false).length
  const unknown = records.filter(r => r.correct === null).length
  return {span, effort, repeated, incorrect, unknown}
}

// A case sample can inform a review. Never infer the meaning of a key
// result from its free-text metric or convert workflow success into savings.
function evidence(entry: EvidenceScope, sample: Sample, rates: Rates, now: number, journal: Journal) {
  const { trace: t, summary: s } = sample
  if (
    t.company !== entry.companyId ||
    t.process !== entry.p.id ||
    t.blueprint !== entry.p.blueprintId ||
    s.source !== t.source
  )
    return []
  const simulation = t.source === 'synthetic'
  const identity = simulation ? undefined : studioWorkflowIdentity(t.deployment)
  const link =
    identity &&
    entry.p.workflows.find(
      (w) =>
        w.url === t.deployment &&
        knownRevision(w.serviceRevision) && w.serviceRevision === t.revision &&
        w.blueprintVersion === t.version &&
        w.verification === 'service-verified' &&
        w.lifecycle === 'published',
    )
  const gaps: string[] = []
  if (
    entry.p.version !== t.processVersion ||
    entry.b?.id !== t.blueprint ||
    entry.b.version !== t.version
  )
    gaps.push('Process or blueprint changed')
  if (!simulation && !link) gaps.push('Published workflow link or service revision changed')
  const studio = identity && link
    ? compareLink(journal.studioChecks, t.process, identity.environmentId, identity.workflowId, link.lifecycle)
    : undefined
  if (studio?.discrepancy) gaps.push(studio.discrepancy)
  const conflict = identity && link && entry.b?.version===t.version &&
    journal.sharedDisputes?.[deploymentKey(t.company,identity)]
  if (conflict && !studio?.discrepancy) gaps.push(conflict)
  const revisionCurrent = !gaps.length
  const times = t.records.flatMap((r) => r.events.map((e) => Date.parse(e.at)))
  const first = Math.min(...times)
  const last = Math.max(...times)
  const days = Math.floor((now - last) / 86400000)
  if (days < 0) gaps.push('Future events')
  if (s.count < s.population) gaps.push('Partial coverage')
  if (s.minutes === null) gaps.push('Missing effort')
  if (s.credits === null) gaps.push('Missing credits')
  if (s.correct === null) gaps.push('Missing verdicts')
  const cost =
    s.minutes === null || s.credits === null
      ? null
      : ((s.minutes * rates.hourly) / 60 + s.credits * rates.price) / s.count
  return [
    {
      simulation,
      revisionCurrent,
      sharedConflict: conflict || undefined,
      studio,
      identity,
      gaps,
      first,
      last,
      days,
      cost,
      rates,
      sample,
      suggestion: simulation
        ? 'Collect actual cases before changing a target.'
        : conflict ? 'Open Company Progress and review Shared workflow with the process owners.'
        : gaps.length
          ? 'Resolve evidence gaps before comparing this sample with a target.'
          : s.deviations
            ? 'Review the first differing step in Compare with the process owner.'
            : s.correct !== s.count
              ? 'Review incorrect cases with the process owner.'
              : 'Check the metric, population and period with the objective owner before revising the goal.',
    },
  ]
}

// Keep the original event order, including repeats and parallel checks. The
// reconciliation saved at import owns the first difference from replay.
export function caseDetail(row:ReturnType<typeof goalEvidence>[number], index:number, blueprint:TreeEntry['b']) {
  const {trace,summary}=row.sample
  const record=trace.records[index]
  if (!record) return
  const path=summary.paths?.find(p=>p.caseId===record.case)
  const labels=new Map(blueprint?.id===trace.blueprint && blueprint.version===trace.version
    ? blueprint.nodes.map(n=>[n.id,n.label]) : [])
  const visited=new Set<string>()
  const events=record.events.map(event=>{
    const repeat=visited.has(event.step)
    visited.add(event.step)
    return {...event,label:labels.get(event.step),repeat}
  })
  return {events,correct:record.correct,deviation:path?.deviation,difference:path?.difference?.description}
}

// Replay only the responsibility at one step. Keep the path fixed and
// distinguish cases that reached it from the number of times it ran.
export function stepWorkload(row:ReturnType<typeof goalEvidence>[number],step:string) {
  const {records,population}=row.sample.trace
  if (!row.revisionCurrent || row.simulation || !row.identity || row.gaps.length ||
    records.length!==population) return
  let cases=0, visits=0
  for (const record of records) {
    const before=visits
    for (const event of record.events) if(event.step===step) visits++
    if (visits>before) cases++
  }
  if (visits) return {cases,visits,total:records.length}
}

// An operator report about another deployment is not evidence for this link.
export function workflowEvidence(entry: TreeEntry, journal: Journal, now: number, url: string) {
  const identity = studioWorkflowIdentity(url)
  if (!identity || !entry.p.workflows.some(w => w.url === url)) return []
  return goalEvidence(entry, journal, now).filter(row =>
    !row.simulation && row.identity && row.identity.workflowId === identity.workflowId &&
    row.identity.environmentId === identity.environmentId)
}

// Journal positions include decisions for other targets and cohorts. Compare
// only reviews of the same cases under the same revision of a single goal.
export function reviewHistory(reviews: OutcomeReview[], review: OutcomeReview) {
  const series = reviews.filter(r => r.reference === review.reference && r.stage === review.stage &&
    r.result === review.result && r.revision === review.revision)
  const prior = series.findLast(r => r.previous < review.previous)
  const changed: string[] = []
  if (prior) {
    if (prior.decision !== review.decision) changed.push('decision')
    if (prior.unit !== review.unit) changed.push('measure')
    if (prior.population !== review.population) changed.push('cases covered')
    if (prior.start !== review.start || prior.end !== review.end) changed.push('reporting period')
    if (prior.aligned !== review.aligned) changed.push('scope confirmation')
    if (prior.feedback !== review.feedback) changed.push('feedback')
    if (prior.reason !== review.reason) changed.push('reason')
  }
  return { prior, changed, superseded: series.some(r => r.previous > review.previous) }
}

// One decision per sample and key result. Rows are already scoped to this
// company and process and ordered by event date. Keep cohorts separate.
export function decisionsForTarget(rows: ReturnType<typeof goalEvidence>, result: string, revision: number) {
  return rows.flatMap((row, index) => {
    const review = row.reviews.findLast(r => r.result === result && r.revision === revision)
    if (!review) return []
    const source = row.simulation ? 'Simulation' : 'Operator report'
    const context = row.sharedConflict ? 'Review shared workflow'
      : row.studio?.discrepancy ? 'Check Studio deployment'
      : !row.revisionCurrent ? 'Earlier design or deployment'
      : row.gaps.length || review.reasons.length || review.reading === null ? 'Context only'
      : 'Scope confirmed at review'
    return [{ index, review, source, context }]
  })
}

export function goalEvidence(entry: EvidenceScope, journal: Journal, now: number) {
  return journal.history
    .flatMap((row) => {
      if (
        row.company !== entry.companyId ||
        row.process !== entry.p.id ||
        row.blueprint !== entry.p.blueprintId ||
        row.action.kind !== 'Optimize'
      )
        return []
      const { rates } = row.action
      return (['later', 'baseline'] as const).flatMap(stage => {
        const sample = row[stage]
        return sample ? evidence(entry, sample, rates, now, journal).map(item => ({
          ...item, stage, reference: row.id, previous: row.reviews?.length ?? 0,
          reviews: row.reviews?.filter(r => r.stage === stage) ?? [],
        })) : []
      })
    })
    .sort((a, b) => b.last - a.last)
}
