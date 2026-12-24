import { collectionKey } from './collections'
import { fork } from './invoice-redesign'
import { invoiceStarter, libraryPack } from './library-pack'
import { originFor } from './lineage'
import { encodeProcessPack, portableHash, validateProcessPack } from './process-packs'
import { getSeedBlueprints } from './seeds'

// Reconstruct the general method. No local blueprint, sample or review is an input.
export async function receiptPattern() {
  const seed = getSeedBlueprints().find((b) => b.id === 'invoice-exception-triage')!
  const original = await invoiceStarter(seed)
  const parent = originFor(original, await portableHash(encodeProcessPack(original)))
  const design = fork(seed, 'Prevention')
  design.name = 'Supplier invoice review with an early receipt check'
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
