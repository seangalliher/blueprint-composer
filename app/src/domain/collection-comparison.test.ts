import { it, expect } from 'vitest'
import { compareCollectionFiles } from './collection-comparison'
import { invoiceStarter, libraryPack } from './library-pack'
import { originFor } from './lineage'
import { portableHash, encodeProcessPack } from './process-packs'
import { getSeedBlueprints } from './seeds'
import { collectionKey } from './collections'

it('detects overlapping skill forks and independent app changes with identical workflow hashes', async () => {
  const invoice = getSeedBlueprints().find((b) => b.id === 'invoice-exception-triage')!
  const base = await invoiceStarter(invoice)
  const encoded = encodeProcessPack(base)
  const local = await libraryPack(invoice, false, originFor(base, await portableHash(encoded)))
  const update = structuredClone(base)
  const next = update.extensions[collectionKey]!
  next.revision++
  next.assets.skill.prompt = 'Review latest receipt.'
  next.assets.app.name = 'Updated inbox'
  local.extensions[collectionKey]!.assets.skill.prompt = 'Review all receipts.'
  expect(await compareCollectionFiles(base, local, update)).toMatchObject([
    { part: 'App', state: 'Library update' },
    { part: 'Skill', state: 'Conflict' },
  ])
  expect(encodeProcessPack(base)).toEqual(encoded)
  await expect(compareCollectionFiles(base, local, base)).rejects.toThrow(/newer/)
  await expect(compareCollectionFiles(update, local, update)).rejects.toThrow(/parent/)
})
