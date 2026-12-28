import { collectionKey } from './collections'
import { quantityChecks } from './collection-comparison'
import { controlLoss, fork, replayRoles } from './invoice-redesign'
import { invoiceStarter, libraryPack } from './library-pack'
import { originFor } from './lineage'
import { canonicalJson, decodeProcessPack, encodeProcessPack, portableHash, validateProcessPack, type ProcessPack } from './process-packs'
import { receiptProposal } from './receipt-pattern'
import { getSeedBlueprints } from './seeds'

export async function prepareReceiptCopy(input: ProcessPack, localId: string, published: string) {
  const local = validateProcessPack(input)
  const c = local.extensions[collectionKey]
  if (!c || !localId || c.id !== 'vendor-invoice-exceptions' || local.blueprints.length !== 1 ||
      local.processes.length !== 1 || local.sources.some(s => !s.rights.read || !s.rights.reuse ||
        !s.rights.redistribute || ['deleted', 'revoked'].includes(s.freshness.state))) return
  const origin = originFor(local)
  if (origin.restricted) return
  const seed = getSeedBlueprints().find(b => b.id === 'invoice-exception-triage')!
  const parents = await Promise.all([decodeProcessPack(published), await invoiceStarter(seed)]
    .map(p => portableHash(encodeProcessPack(p))))
  if (!origin.credits.some(credit => credit.parent && parents.includes(credit.parent))) return
  const b = local.blueprints[0]
  const roles = replayRoles(b, c)
  const trigger = seed.nodes.find(n => n.kind === 'trigger')!
  if (!roles || roles.trigger.label !== trigger.label || roles.trigger.description !== trigger.description ||
      roles.trigger.lane !== trigger.lane || roles.trigger.instructions || roles.trigger.startPlan ||
      quantityChecks(local).some(row => !row.agrees)) return
  const proposal = await receiptProposal(published)
  const upstream = originFor(decodeProcessPack(proposal.file), await portableHash(proposal.file))
  const next = fork(b, 'Prevention', c)
  if (controlLoss(b, next, c).length) return
  const measure = local.processes[0].process.outcome
  next.name = c.name.slice(0, 76).trimEnd() + ' · Early receipt check'
  next.summary = 'Receiving compares the order and confirmed delivery before invoice review. Keep discrepancies on hold for investigation.'
  const draft = await libraryPack(next, false, {
    ...upstream,
    credits: [...upstream.credits, ...origin.credits],
    collection: c,
  }, measure)
  const collection = draft.extensions[collectionKey]!
  collection.revision = Math.max(c.revision, upstream.collection!.revision) + 1
  collection.name = next.name
  draft.revision = collection.revision
  draft.sources[0].revision = String(draft.revision)
  draft.references[0].revision = 'Added the early receipt check to a separate local draft'
  const key = 'composer.receipt.' + await portableHash(canonicalJson({
    localId, proposal: upstream.hash, collection: c, nodes: b.nodes, edges: b.edges, measure,
    title: b.name, summary: b.summary, catalog: b.bpc ?? null,
  }))
  return { key, draft: validateProcessPack(draft), rehearsal: proposal.rehearsal }
}
