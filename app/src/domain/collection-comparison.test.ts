import { it, expect } from 'vitest'
import { compareCollectionFiles, quantityChecks } from './collection-comparison'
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
  local.extensions[collectionKey]!.assets.app.ownerRole = 'Finance lead'
  next.cases[0].expected = 'match'
  expect(await compareCollectionFiles(base, local, update)).toMatchObject([
    { part: 'App', state: 'Separate edits', fields: [
      {field:'name',state:'Library update'},
      {field:'ownerRole',state:'Local change',mine:'"Finance lead"'},
    ] },
    { part: 'Skill', state: 'Conflict', fields: [{field:'prompt',state:'Conflict'}] },
    { part: 'Test cases', state: 'Library update' },
  ])
  expect(quantityChecks(update).filter(row => !row.agrees)).toMatchObject([
    { ordered:10, received:8, invoiced:10, expected:'match', calculated:'investigate' },
  ])
  expect(quantityChecks(base).every(row => row.agrees)).toBe(true)
  expect(encodeProcessPack(base)).toEqual(encoded)
  await expect(compareCollectionFiles(base, local, base)).rejects.toThrow(/newer/)
  await expect(compareCollectionFiles(update, local, update)).rejects.toThrow(/parent/)
})
