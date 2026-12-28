import { collectionKey, invoiceCollection, rebaseCollection, type Collection } from './collections'
import type { Blueprint } from './contracts'
import { fork } from './invoice-redesign'
import { invoiceStarter, libraryPack } from './library-pack'
import { publicCollection } from './review-selection'
import { originFor, libraryUrl } from './lineage'
import { canonicalJson, decodeProcessPack, encodeProcessPack, portableHash, validateProcessPack } from './process-packs'
import { receiptRehearsal } from './receipt-rehearsal'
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
export async function receiptPattern(published?:string) {
  if(published!==undefined && await portableHash(published)!==publicCollection)throw Error('Unknown public starter')
  const original = published===undefined
    ? await invoiceStarter(getSeedBlueprints().find((b) => b.id === 'invoice-exception-triage')!)
    : decodeProcessPack(published)
  const seed=original.blueprints[0]
  const parent = originFor(original, await portableHash(published??encodeProcessPack(original)))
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

export async function receiptProposal(published:string){
  const file=await receiptPattern(published)
  const digest=await portableHash(file)
  const pack=decodeProcessPack(file)
  const blueprint=encodeProcessPack({...pack,extensions:{}})
  const upstream=libraryUrl+'/blob/5f6e1200d6e0cc65f1ec61f04db807c5da58d00a/vendor-invoice-exceptions/collection.json'
  const rehearsal = receiptRehearsal(decodeProcessPack(published).blueprints[0])
  const brief=[
    '# Review delivery evidence before the invoice arrives',
    'Proposed revision '+pack.revision+' · synthetic design for review only',
    'Source · '+upstream,
    'Parent revision 2 · '+publicCollection,
    'blueprint.json · '+await portableHash(blueprint),
    'collection.json · '+digest,
    ...pack.sources.map(s=>s.owner+' · '+s.rights.basis),
    '## Change and rationale',
    'Check the order against confirmed receipts at Receiving. Hold a mismatch for investigation before AP review. An early check could prevent a false shortage flag when deliveries arrive separately.',
    '## Synthetic checks for the reviewer',
    'Local simulation. ' + rehearsal.first + ' A first-receipt rule still flags a shortage after the second confirmed delivery. A complete match requires AP review. No automatic approval, posting or payment.',
    rehearsal.trials.map(t => '- ' + t.name + ' → ' + t.finding + ' ' + t.route).join('\n'),
    '## Limits and evaluation',
    'Assume one order line and the same unit of measure. The design needs a verified total. It does not implement receipt aggregation or ERP status checks.',
    'Compare false shortage flags per 100 fully delivered split invoices and time spent by both Receiving and AP. Also check missed shortages and skipped reviews.',
    'Illustrative expectations only. Sandbox testing and independent reproduction pending. Obtain process owner and repository maintainer review before adoption.',
  ].join('\n\n')
  return {file,blueprint,brief,rehearsal}
}
