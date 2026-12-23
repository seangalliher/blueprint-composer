import { collectionKey, rebaseCollection } from './collections'
import { originFor } from './lineage'
import {
  canonicalJson,
  encodeProcessPack,
  portableHash,
  validateProcessPack,
  type ProcessPack,
} from './process-packs'

function snapshot(input: ProcessPack) {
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
  const rebased = rebaseCollection(c, ids)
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
      nodes: b.nodes.map((n) => [n.kind, n.label, n.description, n.lane, n.instructions ?? '']),
      edges: b.edges.map((e) => [ids.get(e.from), ids.get(e.to), e.label ?? '']),
    },
  }
  return { c, parts, origin }
}

export async function compareCollectionFiles(base: ProcessPack, local: ProcessPack, update: ProcessPack) {
  const a = snapshot(base),
    b = snapshot(local),
    c = snapshot(update)
  if (b.origin.credits[0]?.parent !== (await portableHash(encodeProcessPack(base))))
    throw Error('Original file does not match the parent of this copy.')
  if (a.c.id !== b.c.id || a.c.id !== c.c.id || c.c.revision <= a.c.revision)
    throw Error('Choose a newer revision of the same collection.')
  return Object.keys(a.parts).flatMap((part) => {
    const [original, mine, theirs] = [a, b, c].map((x) => canonicalJson(x.parts[part]))
    if (original === mine && mine === theirs) return []
    const state =
      mine === theirs
        ? 'Same change'
        : original === mine
          ? 'Library update'
          : original === theirs
            ? 'Local change'
            : 'Conflict'
    return [{ part, state, original, mine, theirs }]
  })
}
