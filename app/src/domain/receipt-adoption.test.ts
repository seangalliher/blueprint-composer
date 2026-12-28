import { expect, it } from 'vitest'
import raw from '../../../samples/company-models/invoice-collection-r2.json?raw'
import { prepareReceiptCopy } from './receipt-adoption'
import { compareCollectionFiles } from './collection-comparison'
import { collectionKey } from './collections'
import { customizePack, libraryPack } from './library-pack'
import { originFor } from './lineage'
import { decodeProcessPack, encodeProcessPack, portableHash } from './process-packs'
import { receiptProposal } from './receipt-pattern'

const base = decodeProcessPack(raw)
async function regional() {
  const parent = originFor(base, await portableHash(encodeProcessPack(base)))
  const pack = await libraryPack(base.blueprints[0], false, parent, { metric: 'Hours per case', direction: 'reduce' })
  return customizePack(pack, { title: 'Warehouse A', reviewer: 'Controller', source: 'manual',
    prompt: 'Check both slips', app: 'Regional app', appOwnerRole: 'Finance lead' })
}

it('compares retained step bindings by ID after insertions and still reports changes to the process', async () => {
  const local = await regional()
  const update = decodeProcessPack((await receiptProposal(raw)).file)
  const rows = await compareCollectionFiles(base, local, update)
  expect(rows.find(r => r.part === 'Graph')?.state).toBe('Conflict')
  expect(rows.flatMap(r => r.fields.map(f => f.field)).filter(field => field.endsWith('Step'))).toEqual([])
  const c = update.extensions[collectionKey]!
  c.assets.businessSkill.readStep = 'early-order'
  expect((await compareCollectionFiles(base, local, update)).find(r => r.part === 'Business skill')?.fields)
    .toMatchObject([{field:'readStep',state:'Library update'}])
})

it('keeps local overrides, controls, examples and both histories on an independent draft', async () => {
  const local = await regional()
  const before = encodeProcessPack(local)
  const {draft, key} = (await prepareReceiptCopy(local, 'one', raw))!
  expect(encodeProcessPack(local)).toBe(before)
  const c = draft.extensions[collectionKey]!
  expect(c.assets).toMatchObject({ app: { name:'Regional app', ownerRole:'Finance lead' },
    workflow:{ reviewer:'Controller' }, skill:{ prompt:'Check both slips' }, process:{metric:'Hours per case'} })
  expect(draft.blueprints[0].nodes.find(n => n.id === c.assets.workflow.reviewStep)).toMatchObject({
    label:'Controller reviews proposed resolution',kind:'approval' })
  expect(c.cases).toEqual(local.extensions[collectionKey]!.cases)
  expect(draft.processes[0].process.workflows).toEqual([])
  expect(originFor(draft).credits[0].parent).toBe(await portableHash((await receiptProposal(raw)).file))
  expect(originFor(draft).credits.slice(-local.sources.length)).toEqual(originFor(local).credits)
  expect(key).toBe((await prepareReceiptCopy(await regional(), 'one', raw))?.key)
  expect(key).not.toBe((await prepareReceiptCopy(local, 'two', raw))?.key)
  local.extensions[collectionKey]!.assets.app.name = 'Changed'
  expect(key).not.toBe((await prepareReceiptCopy(local, 'one', raw))?.key)
})

it('withholds the offer for an unknown parent, different trigger, changed route or failing case', async () => {
  const local = await regional()
  const check = () => prepareReceiptCopy(local, 'one', raw)
  const trigger = local.blueprints[0].nodes.find(n => n.kind === 'trigger')!
  const label = trigger.label
  trigger.label = 'Only on demand'
  expect(await check()).toBeUndefined()
  trigger.label = label
  const edge = local.blueprints[0].edges.find(e => e.label === 'Rejected or timed out')!
  edge.label = 'Returned'
  expect(await check()).toBeUndefined()
  edge.label = 'Rejected or timed out'
  const row = local.extensions[collectionKey]!.cases[0]
  const expected = row.expected
  row.expected = expected === 'match' ? 'investigate' : 'match'
  expect(await check()).toBeUndefined()
  row.expected = expected
  local.references[0].locator = 'parents/' + '1'.repeat(64)
  expect(await check()).toBeUndefined()
})
