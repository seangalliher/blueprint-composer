import { collectionKey, matchInvoice, rebaseCollection } from './collections'
import { originFor } from './lineage'
import {
  canonicalJson,
  encodeProcessPack,
  portableHash,
  validateProcessPack,
  type ProcessPack,
} from './process-packs'

function snapshot(input: ProcessPack, original?: ProcessPack) {
  const pack = validateProcessPack(input)
  const c = pack.extensions[collectionKey]
  const origin = originFor(pack)
  if (
    !c ||
    origin.restricted ||
    pack.processes.length !== 1 ||
    pack.sources.some(
      (s) => !s.rights.read || !s.rights.reuse || ['deleted', 'revoked'].includes(s.freshness.state),
    )
  )
    throw Error('Expected reusable public collection')
  const b = pack.blueprints[0]
  const ids = new Map(b.nodes.map((n, i) => [n.id, 'step-' + i]))
  const prior = new Map(original?.blueprints[0].nodes.map((n, i) => [n.id, 'step-' + i]))
  const bindings = prior.size && [...prior.keys()].every(id => ids.has(id))
    ? new Map([...ids.keys()].map(id => [id, prior.get(id) ?? 'added-' + id]))
    : ids
  const rebased = rebaseCollection(c, bindings)
  const process = pack.processes[0].process
  const parts: Record<string, unknown> = {
    'Collection name': c.name,
    Company: rebased.assets.company,
    Process: rebased.assets.process,
    Workflow: rebased.assets.workflow,
    App: rebased.assets.app,
    Agent: rebased.assets.agent,
    Skill: rebased.assets.skill,
    'Business skill': rebased.assets.businessSkill,
    'Test cases': c.cases,
    Catalog: process.bpc ?? null,
    Outcome: process.outcome,
    Graph: {
      nodes: b.nodes.map((n) => [n.kind, n.label, n.description, n.lane, n.instructions ?? '', n.startPlan ?? null, n.agentModel ?? null]),
      edges: b.edges.map((e) => [ids.get(e.from), ids.get(e.to), e.label ?? '']),
    },
  }
  return { c, parts, origin }
}

function state(original: string, mine: string, theirs: string) {
  if (mine === theirs) return 'Same change'
  if (original === mine) return 'Library update'
  if (original === theirs) return 'Local change'
  return 'Conflict'
}

function changes(part: string, values: unknown[]) {
  // Compare named asset properties separately. Arrays and the graph stay
  // together because position and references matter to their meaning.
  const fields = part !== 'Graph' && values.every(value => value !== null && typeof value === 'object' && !Array.isArray(value))
    ? [...new Set(values.flatMap(value => Object.keys(value as object)))]
    : ['']
  return fields.flatMap(field => {
    const [original, mine, theirs] = values.map(value => {
      if (!field) return canonicalJson(value).trimEnd()
      const record = value as Record<string, unknown>
      return Object.hasOwn(record, field) ? canonicalJson(record[field]).trimEnd() : ''
    })
    if (original === mine && mine === theirs) return []
    return [{field, state: state(original, mine, theirs), original, mine, theirs}]
  })
}

export function quantityChecks(pack: ProcessPack) {
  const collection = pack.extensions[collectionKey]!
  return collection.cases.map(row => {
    const calculated = matchInvoice(row)
    return {...row, calculated, agrees: calculated === row.expected}
  })
}

export async function compareCollectionFiles(base: ProcessPack, local: ProcessPack, update: ProcessPack) {
  const a = snapshot(base),
    b = snapshot(local, base),
    c = snapshot(update, base)
  if (b.origin.credits[0]?.parent !== (await portableHash(encodeProcessPack(base))))
    throw Error('Original file does not match the parent of this copy.')
  if (a.c.id !== b.c.id || a.c.id !== c.c.id || c.c.revision <= a.c.revision)
    throw Error('Choose a newer revision of the same collection.')
  return Object.keys(a.parts).flatMap((part) => {
    const fields = changes(part, [a.parts[part], b.parts[part], c.parts[part]])
    if (!fields.length) return []
    const states = new Set(fields.map(field => field.state))
    const status = states.has('Conflict') ? 'Conflict'
      : states.size > 1 ? 'Separate edits' : fields[0].state
    return [{ part, state: status, fields }]
  })
}
