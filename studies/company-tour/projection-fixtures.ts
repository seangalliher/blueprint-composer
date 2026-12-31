import { readFileSync } from 'node:fs'
import { readExample, encodeExample, exampleFormat } from '../../app/src/domain/company-example'
import { capacity, snapshot, compareMoments, advance, type Stage } from '../../app/src/domain/summit-scenario'
import { fixtures } from './fixtures'
import { orderCase } from './case-track.mjs'
import { projection } from './projection.mjs'

const raw = readFileSync('../../samples/company-models/summit-pumps.blueprint.json', 'utf8')
const { source, data, original } = await readExample(raw)
const { model } = source
// Only approved synthetic selections can leave this read-only study.
export { readExample }
const digests = []
for (const { id } of model.objects) {
  const { digest } = JSON.parse(await encodeExample(original, null, id))
  digests.push({ id, digest })
}
const path: Stage[] = ['hold']
for (const action of ['find', 'confirm', 'check', 'review', 'accept', 'reverse'])
  path.push(advance(path.at(-1)!, action))
export const review = {
  identity: {
    source: model.source,
    revision: model.revision,
    process: model.collections[0].slots.process,
    digest: source.digest,
  },
  decision: path.indexOf('decision'),
  comparisons: path.map((_, i) =>
    path.slice(0, i).map((_, j) => compareMoments(data, path.slice(0, i + 1), j)),
  ),
  raw,
  digests,
  format: exampleFormat,
  scenarios: [100, 150, 200].flatMap((demand) =>
    [false, true].map((outage) => ({
      demand,
      outage,
      ...capacity(data, demand, outage),
    })),
  ),
}
const pin = model.collections[0]
const steps = new Map(pin.steps.map((item) => [item.node, item.object]))
const graph = source.sources[0].pack.blueprints[0]

const summit = projection({
  source: model.source,
  revision: model.revision,
  digest: source.digest,
  process: pin.slots.process,
  credit: model.author + ' · CC BY 4.0',
  asOf: data.asOf,
  objects: model.objects.map((o) => ({ ...o, code: model.routes.find((r) => r.object === o.id)?.code })),
  relations: [
    ...model.relations,
    ...graph.edges.map((e) => ({
      from: steps.get(e.from),
      to: steps.get(e.to),
      type: 'next',
      label: e.label,
    })),
  ],
  events: path.map((stage) => {
    const s = snapshot(data, stage)
    return {
      id: s.step,
      text:
        stage === 'hold'
          ? 'The supplier billed ' +
            data.billed +
            ' pumps. Receipts cover only ' +
            s.received +
            '. ' +
            s.explanation
          : s.explanation,
      metric: s.received + ' of ' + data.billed + ' pumps recorded',
    }
  }),
})

// Explicit assignments for this fictional case only. The clock is elapsed
// simulation time in minutes. Receiving can find and confirm a slip in one minute.
const [r1, r2] = data.receipts
const refs = [data.invoice, data.order]
const both = [...refs, r1.id, r2.id]
const events = [
  ['hold', 0, 'ap-specialist', 'invoice-check', [...refs, r1.id]],
  ['slip', 4, 'dock-supervisor', 'invoice-evidence', [data.invoice, r2.id]],
  ['recorded', 4, 'dock-supervisor', 'invoice-evidence', both],
  ['proposed', 5, 'discrepancy-analyst', 'invoice-explain', both],
  ['decision', 7, 'ap-owner', 'invoice-approval', both],
  ['retained', 8, 'ap-owner', 'invoice-draft', both],
  ['reversed', 12, 'dock-supervisor', 'invoice-stop', [data.invoice, r2.id]],
] as const
const timeline = events.map(([event, at, actor, step, evidence], order) => {
  if (event !== path[order]) throw Error('Case order differs from the reviewed rehearsal')
  return { ...summit.frames[order], event, at, order, actor, step, evidence }
})
const missing = snapshot(data, advance('slip', 'missing'))
summit.frames = orderCase(summit, timeline)
summit.alternatives = {
  missing: orderCase(summit, [
    ...timeline.slice(0, 2),
    {
      event: 'unconfirmed',
      at: 5,
      order: 2,
      actor: 'dock-supervisor',
      step: missing.step,
      id: missing.step,
      evidence: [data.invoice, r2.id],
      text: missing.explanation,
      metric: missing.received + ' of ' + data.billed + ' pumps recorded',
    },
  ]),
  offline: orderCase(summit, [
    ...timeline.slice(0, 3),
    {
      event: 'offline',
      at: 5,
      order: 3,
      actor: 'ap-specialist',
      step: 'invoice-route',
      id: 'invoice-route',
      evidence: both,
      text: 'The analyst is offline. The AP specialist routes the receipts for manual review. No agent advice or approval. Payment stays on hold.',
      metric: timeline[2].metric,
    },
  ]),
}

// A remote service has no physical rooms. Shared review serves more than one function.
const { current, process, blueprint, stops } = fixtures[1]
const team = (lane: string) => (['Employee', 'Employee services'].includes(lane) ? 'workplace' : 'operations')
const west = projection({
  source: current.company.id,
  revision: current.company.version,
  process: process.id,
  asOf: 'Synthetic baseline',
  credit: 'Composer study · West Advisory',
  objects: [
    { id: current.company.id, name: current.company.name, kind: 'company' },
    { id: 'workplace', kind: 'area', name: 'Workplace services', parent: current.company.id },
    { id: 'operations', kind: 'area', name: 'Business operations', parent: current.company.id },
    { id: process.id, kind: 'process', name: process.name, parent: 'workplace' },
    {
      id: 'shared-review',
      kind: 'role',
      name: stops.find((s) => s.kind === 'approval')!.role,
      parent: current.company.id,
    },
    ...blueprint.nodes.map((n) => ({
      id: n.id,
      kind: n.kind === 'agent' ? 'agent' : 'step',
      name: n.label,
      parent: team(n.lane),
    })),
  ],
  relations: [
    ...blueprint.edges.map((e) => ({ from: e.from, to: e.to, type: 'next', label: e.label })),
    ...blueprint.nodes
      .filter((n) => n.kind === 'approval')
      .map((n) => ({ from: 'shared-review', type: 'approves', to: n.id })),
    ...blueprint.nodes.map((n) => ({ from: process.id, type: 'includes', to: n.id })),
  ],
  events: stops.map((s) => ({ id: s.id, text: s.detail, metric: s.title })),
})
// This illustrative timeline has its own identities and events. Never infer an
// earlier installation from the assets in today's downloadable example.
function period(june: boolean) {
  const object = (id: string, kind: string, name: string, parent = 'summit') => ({ id, kind, name, parent })
  const link = (from: string, type: string, to: string) => ({ from, type, to })
  return projection({
    source: 'summit-history',
    revision: june ? 2 : 1,
    process: 'resolve',
    asOf: june ? '2026-06-30' : '2026-01-31',
    credit: 'Summit Pumps · illustrative history',
    objects: [
      { id: 'summit', kind: 'company', name: 'Summit Pumps' },
      object('finance', 'area', 'Finance'),
      object('payables', 'room', 'Accounts payable', 'finance'),
      object('resolve', 'process', 'Resolve invoice exceptions', 'payables'),
      object('ap-specialist', 'role', 'AP specialist', 'payables'),
      object('ap-owner', 'role', 'AP owner', 'finance'),
      object('invoice-explain', 'step', june ? 'Draft an explanation' : 'Write an explanation', 'resolve'),
      object('invoice-approval', 'step', 'Review the proposed resolution', 'resolve'),
      object('effort', 'outcome', 'Minutes per review'),
      ...(june
        ? [
            object('discrepancy-analyst', 'agent', 'Discrepancy analyst', 'finance'),
            object('check-draft', 'step', 'Verify the draft', 'resolve'),
          ]
        : []),
    ],
    relations: [
      link('invoice-explain', 'uses', june ? 'discrepancy-analyst' : 'ap-specialist'),
      link('invoice-explain', 'next', june ? 'check-draft' : 'invoice-approval'),
      ...(june
        ? [link('check-draft', 'uses', 'ap-specialist'), link('check-draft', 'next', 'invoice-approval')]
        : []),
      link('ap-owner', 'approves', 'invoice-approval'),
      link('effort', 'measures', 'resolve'),
    ],
    events: [
      {
        id: 'invoice-explain',
        metric: 'Two pumps missing',
        text: june
          ? 'The analyst agent drafts a note about the missing receipt.'
          : 'An AP specialist writes up the gap between ten billed and eight received.',
      },
      ...(june
        ? [
            {
              id: 'check-draft',
              metric: 'Human check',
              text: 'An AP specialist checks the draft against the receipt before routing it.',
            },
          ]
        : []),
      {
        id: 'invoice-approval',
        metric: 'Human decision',
        text: 'The AP owner holds the invoice until Receiving confirms the remaining two pumps.',
      },
      {
        id: 'effort',
        metric: june ? 'Time unavailable' : 'Sample · 20 minutes',
        text: june
          ? 'No June duration was recorded. The change in effort is unknown.'
          : 'This example records one review. It cannot establish an average.',
      },
    ],
  })
}
export const examples = [summit, west, period(false), period(true)]
