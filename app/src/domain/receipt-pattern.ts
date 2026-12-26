import { collectionKey, invoiceCollection, rebaseCollection, type Collection } from './collections'
import type { Blueprint } from './contracts'
import { fork } from './invoice-redesign'
import { invoiceStarter, libraryPack } from './library-pack'
import { originFor } from './lineage'
import { canonicalJson, encodeProcessPack, portableHash, validateProcessPack } from './process-packs'
import { getSeedBlueprints } from './seeds'

const title = 'Supplier invoice review with an early receipt check'

// Imports allocate fresh node and edge IDs. Match the complete supported
// graph and collection before offering the public example as a reference.
// Neither local revision history nor source evidence is reconstructed.
export function receiptReference(b: Blueprint, collection?: Collection) {
  if (!collection || collection.id !== 'vendor-invoice-exceptions' || collection.name !== title) return
  const seed = getSeedBlueprints().find(candidate => candidate.id === 'invoice-exception-triage')!
  const pattern = fork(seed, 'Prevention')
  if (b.nodes.length !== pattern.nodes.length || b.edges.length !== pattern.edges.length) return
  const ids = new Map(pattern.nodes.map((node, index) => [node.id, b.nodes[index].id]))
  if (ids.size !== new Set(ids.values()).size) return
  if (pattern.nodes.some((n, i) => {
    const local = b.nodes[i]
    return n.kind !== local.kind || n.label !== local.label || n.lane !== local.lane ||
      n.description !== local.description || n.instructions !== local.instructions || !!local.agentModel || !!local.startPlan
  })) return
  const paths = (design: Blueprint, remap?: Map<string,string>) => design.edges.map(edge =>
    JSON.stringify([remap ? remap.get(edge.from) : edge.from, remap ? remap.get(edge.to) : edge.to, edge.label]),
  ).sort()
  if (JSON.stringify(paths(pattern, ids)) !== JSON.stringify(paths(b))) return
  const original = invoiceCollection()
  const expected = rebaseCollection(original, ids)
  expected.name = title
  expected.revision = 3
  if (canonicalJson(expected) !== canonicalJson(collection)) return
  return { seed, collection: original }
}

// Reconstruct the general method. No local blueprint, sample or review is an input.
export async function receiptPattern() {
  const seed = getSeedBlueprints().find((b) => b.id === 'invoice-exception-triage')!
  const original = await invoiceStarter(seed)
  const parent = originFor(original, await portableHash(encodeProcessPack(original)))
  const design = fork(seed, 'Prevention')
  design.name = title
  design.summary =
    'Check receipts against orders before invoice review. Hold missing or mismatched receipts for investigation.'
  const next = await libraryPack(design, true, { ...parent, collection: undefined })
  const collection = original.extensions[collectionKey]!
  collection.name = design.name
  collection.revision = Math.max(original.revision, collection.revision) + 1
  next.extensions[collectionKey] = collection
  next.id = 'pack-early-receipt-check'
  next.revision = collection.revision
  next.sources[0].revision = String(next.revision)
  next.references[0].revision = 'Added a receiving check and hold before invoice review'
  return encodeProcessPack(validateProcessPack(next))
}
