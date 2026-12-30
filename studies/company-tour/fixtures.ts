import { readFileSync } from 'node:fs'
import { getSeedBlueprints } from '../../app/src/domain/seeds'
import { initialProcessCatalog } from '../../app/src/domain/process-catalog'
import { assess } from '../../app/src/domain/company-design'
import { decodeProcessPack, encodeProcessPack, importProcessPack } from '../../app/src/domain/process-packs'
import { collectionKey } from '../../app/src/domain/collections'
import { traceExample } from '../../app/src/domain/invoice-trace'
import { measure } from '../../app/src/domain/improvements'
import { exampleRates } from '../../app/src/domain/invoice-cost'
import { requireValidBlueprint } from '../../app/src/domain/blueprint'
import { project } from './model.mjs'

const pack = decodeProcessPack(
  readFileSync('../../samples/collections/vendor-invoice-exceptions.blueprint.json', 'utf8'),
)
const collection = pack.extensions[collectionKey]!
const invoice = pack.blueprints[0]
const seeds = getSeedBlueprints()
const service = seeds.find((b) => b.id === 'employee-equipment-request')!
const quality = seeds.find((b) => b.id === 'quality-hold-recovery')!
const companies = ['North Manufacturing', 'West Advisory', 'Peak Supply'].map((name, i) => ({
  id: '018a023d-3bb0-42a1-8911-00000000000' + i,
  name,
  version: 1,
  entity: '',
}))
const originals = [invoice, service, quality]
const catalog = initialProcessCatalog(originals)
const shared = { id: 'independent-review', name: 'Shared review team' }
export const fixtures = originals.map((source, i) => {
  const base = catalog.find((p) => p.blueprintId === source.id)!
  const company = companies[i]
  const blueprint = { ...source, id: 'copy-' + source.id }
  const process = { ...base, id: 'local-' + base.id, blueprintId: blueprint.id }
  const adoption = {
    companyId: company.id,
    processId: process.id,
    blueprintId: blueprint.id,
    sourceId: base.id,
    sourceVersion: base.version,
    baseId: source.id,
    baseVersion: source.version,
    reviewer:
      i === 2 ? 'Quality and finance' : i ? 'Independent manager' : collection.assets.workflow.reviewer,
    today: 'Manual',
    changes: 'Sample',
  }
  const current = assess(
    company.id,
    { pack: i === 1 ? 'Professional services' : 'Acquisition', environment: 'Independent' },
    { companies, adoptions: [adoption] },
    [...catalog, process],
    [...originals, blueprint],
  )
  const p = current.processes[0]
  const { invoiced, received, ordered } = collection.cases.find((c) => c.name === 'Short delivery')!
  const a = collection.assets
  const stops =
    i === 2
      ? []
      : i
        ? [
            {
              id: 'equipment-event',
              kind: 'trigger',
              name: 'Request',
              role: 'Employee',
              title: 'A remote hire needs a laptop',
              detail: 'An employee explains what they need and when. No equipment has been ordered.',
            },
            {
              id: 'equipment-clarify',
              kind: 'agent',
              name: 'Clarification',
              role: 'AI agent',
              title: 'Check what is missing',
              detail: 'The agent summarizes the request. It cannot infer eligibility or approve spending.',
            },
            {
              id: 'equipment-policy',
              kind: 'rule',
              name: 'Policy',
              role: 'Policy rule',
              title: 'Check catalog and funding',
              detail: 'Missing facts or an unsupported request send the case back for human review.',
            },
            {
              id: 'equipment-approval',
              kind: 'approval',
              name: 'Review',
              role: p.reviewer,
              title: 'The manager decides',
              detail:
                'A manager other than the requester reviews the item and cost. Rejection stops fulfillment.',
              shared: shared.id,
            },
            {
              id: 'equipment-end',
              kind: 'end',
              name: 'Outcome',
              role: p.owner,
              title: p.metric,
              detail: p.goal + ' A retained proposal does not mean the equipment shipped.',
            },
          ]
        : [
            {
              id: a.businessSkill.readStep,
              kind: 'read',
              name: 'Receiving',
              role: 'Warehouse team',
              title: received + ' units received',
              detail: 'The supplier billed ' + invoiced + ' units against an order for ' + ordered + '.',
            },
            {
              id: a.skill.ruleStep,
              kind: 'rule',
              name: 'Matching',
              role: 'Matching rule',
              title: invoiced + ' billed · ' + received + ' received',
              detail: 'The difference is ' + (invoiced - received) + ' units. Check for another receipt.',
            },
            {
              id: a.agent.agentStep,
              kind: 'agent',
              name: 'Agent review',
              role: 'AI agent',
              title: 'Explain the shortage',
              detail: 'The agent summarizes the evidence. It cannot authorize payment.',
            },
            {
              id: a.workflow.reviewStep,
              kind: 'approval',
              name: 'Accounts payable',
              role: p.reviewer,
              title: 'The reviewer decides',
              detail: 'The ' + p.reviewer + ' can retain a draft or escalate. No posting or payment.',
              shared: shared.id,
            },
            {
              id: 'invoice-end',
              kind: 'end',
              name: 'Leadership',
              role: p.owner,
              title: a.process.metric,
              detail: a.process.objective + ' No measured results yet.',
            },
          ]
  return { current, blueprint, process, stops, adoption }
})
const revisions: {
  date: string
  version: number
  members: number[]
  insert?: { id: string; label: string; description: string; after: string; before: string }
}[] = JSON.parse(readFileSync('revisions.json', 'utf8'))
const snapshots = revisions.map(({ date, version, members, insert }) => {
  const { blueprint, process, adoption, stops } = fixtures[0]
  const graph = structuredClone(blueprint)
  graph.version = version
  if (insert) {
    const { after, before, ...node } = insert
    const rule = graph.nodes.find((n) => n.id === 'invoice-check')!
    graph.nodes.push({ ...rule, ...node })
    const link = graph.edges.findIndex((e) => e.from === after && e.to === before)
    if (link < 0) throw Error('Invalid sample dependency')
    graph.edges.splice(
      link,
      1,
      { id: after + '-to-' + node.id, from: after, to: node.id },
      { id: node.id + '-to-' + before, from: node.id, to: before },
    )
  }
  requireValidBlueprint(graph)
  const current = assess(
    companies[0].id,
    { pack: 'Acquisition', environment: 'Independent' },
    { companies: members.map((j) => companies[j]), adoptions: [adoption] },
    [...catalog, process],
    [...originals, graph],
  )
  return {
    date,
    model: project(current, graph, process.id, stops),
    members: members.map((j) => companies[j].id),
  }
})
function operation() {
  const { current, blueprint, process, stops } = fixtures[0]
  const sample = traceExample(current.company.id, process, blueprint, collection)
  const { trace, summary } = measure(
    sample,
    current.company.id,
    process,
    blueprint,
    exampleRates(),
    collection,
  )
  const record = trace.records.find((r) => r.scenario === 'Short receipt')!
  const events = record.events
  const path = summary.paths.find((p) => p.caseId === record.case)
  if (!path) throw Error('Missing case comparison')
  const review = events.find((e) => e.step === stops[3].id)
  if (!review || events.at(-1)?.step !== 'invoice-stop' || trace.source !== 'synthetic')
    throw Error('Review sample route')
  return {
    scope: project(current, blueprint, process.id, stops).scope,
    environment: 'Training sandbox',
    source: 'Synthetic invoice replay',
    recorded: events.at(-1)!.at,
    timeline: events.map(({ step, at }) => ({ step, at })),
    quality: record.correct,
    correct: summary.correct,
    difference: path.difference?.description,
    count: summary.count,
    population: trace.population,
    goal: collection.assets.process.objective,
    metric: collection.assets.process.metric,
    assets: stops.map((s, i) => ({
      id: s.id,
      plan: [
        'Receipt lookup',
        'Duplicate check',
        'Advisory agent',
        'AP review workflow',
        'Outcome reporting',
      ][i],
      state: ['Connected', 'Connected', 'Partial deployment', 'Connected', 'Missing binding'][i],
      note: [
        'Purchase order and receipt lookup ready.',
        'Rule is available.',
        'Advice is available. The optional escalation integration is missing.',
        'An independent reviewer is required.',
        'No reporting connection.',
      ][i],
    })),
  }
}
// Derive a portable local variant without any workspace or replay payload.
async function receiptProposal() {
  const { pack: variant, lineage } = await importProcessPack(encodeProcessPack(pack), {
    namespace: 'sample-receipt-review',
    importedAt: pack.createdAt,
    existingIds: [],
    localOwner: 'Accounts payable',
  })
  const b = variant.blueprints[0]
  const read = b.nodes[invoice.nodes.findIndex((n) => n.id === 'invoice-evidence')]
  if (read?.kind !== 'read') throw Error('Missing receipt lookup')
  b.name = variant.processes[0].process.name = 'Review repeated receipt checks'
  b.summary =
    'Synthetic proposal for invoice triage. Test whether showing prior lookup details reduces repeat work. No benefit has been measured.'
  b.assumptions.unshift(
    'Adapted from ' +
      lineage.packId +
      ' revision ' +
      lineage.revision +
      ' (' +
      lineage.hash +
      '). Only the read step guidance changes. Keep all checks and human approval.',
  )
  read.label = 'Review prior lookup and refresh receipts'
  read.description +=
    ' Show the prior lookup time and receipt references to the reviewer. Always refresh the source before deciding. Hold incomplete or changed evidence for human review.'
  return encodeProcessPack(variant)
}
export const study = {
  proposal: await receiptProposal(),
  operation: operation(),
  snapshots,
  short: collection.cases.find((c) => c.name === 'Short delivery')!,
  shared,
  // Synthetic owner assignments, independent of the rendering order.
  capabilities: fixtures.map(({ current, process, blueprint }, i) => ({
    company: current.company.id,
    companyVersion: current.company.version,
    process: process.id,
    processVersion: process.version,
    blueprint: blueprint.id,
    revision: blueprint.version,
    ...[
      { id: 'invoice-control', name: 'Invoice control', style: 'factory' },
      { id: 'workplace-services', name: 'Workplace services', style: 'virtual' },
      { id: 'quality-management', name: 'Quality management', style: 'distribution' },
    ][i],
  })),
  companies: fixtures.map(({ current, blueprint, process, stops }) =>
    project(current, blueprint, process.id, stops),
  ),
}
