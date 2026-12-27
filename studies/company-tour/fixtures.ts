import { readFileSync } from 'node:fs'
import { getSeedBlueprints } from '../../app/src/domain/seeds'
import { initialProcessCatalog } from '../../app/src/domain/process-catalog'
import { assess } from '../../app/src/domain/company-design'
import { decodeProcessPack } from '../../app/src/domain/process-packs'
import { collectionKey } from '../../app/src/domain/collections'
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
export const study = {
  snapshots,
  short: collection.cases.find((c) => c.name === 'Short delivery')!,
  shared,
  companies: fixtures.map(({ current, blueprint, process, stops }) =>
    project(current, blueprint, process.id, stops),
  ),
}
