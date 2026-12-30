import { it, expect } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { collectionFit } from '../src/domain/collection-fit.js'
import { BlueprintStore } from './store.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { adaptInvoiceStarter, invoiceStarter, libraryPack, creditExport, customizePack } from '../src/domain/library-pack.js'
import {
  decodeProcessPack,
  encodeProcessPack,
  validateProcessPack,
  canonicalJson,
  portableHash,
} from '../src/domain/process-packs.js'
import { originFor } from '../src/domain/lineage.js'
import { collectionKey, matchInvoice } from '../src/domain/collections.js'

const seeds = getSeedBlueprints()
const invoice = seeds.find((b) => b.id === 'invoice-exception-triage')!
const file = readFileSync('../samples/collections/vendor-invoice-exceptions.blueprint.json', 'utf8')
it('imports the complete sample, forks it, reopens and adopts it without an ERP', async () => {
  const path = mkdtempSync(join(tmpdir(), 'collections-'))
  let s = new BlueprintStore(path, seeds)
  try {
    expect(decodeProcessPack(file)).toEqual(await invoiceStarter(invoice))
    const load = async (content: string, namespace: string) =>
      (
        await s.importPack(content, {
          namespace,
          localOwner: 'Local finance',
          idempotencyKey: namespace,
          requestHash: 'a'.repeat(64),
        })
      ).result.pack
    const first = await load(file, 'starter')
    s.close()
    s = new BlueprintStore(path, seeds)
    const b = s.getBlueprint(first.blueprints[0].id)!
    const shared = await libraryPack(b, false, s.blueprintOrigins()[b.id])
    const fork = await customizePack(shared, {
      title: 'Supplier review',
      app: 'Receiving desk',
      appOwnerRole: ' Finance systems lead ',
      source: 'manual',
      reviewer: 'Controller',
      prompt: 'Compare receipts by warehouse.',
    })
    const output = encodeProcessPack(creditExport(fork, 'Demo', 'Split by warehouse'))
    expect(output).not.toContain('Local finance')
    expect(fork.sources[0].contentHash).toBe(await portableHash(canonicalJson(fork.blueprints[0])))
    const second = await load(output, 'custom')
    const p = second.processes[0].process
    const origin = s.blueprintOrigins()[p.blueprintId]
    expect(origin.credits.map((c) => c.author)).toEqual(['Demo', 'Sean Galliher'])
    expect(origin.credits[0].parent).toEqual(s.blueprintOrigins()[b.id].hash)
    const c = origin.collection!
    expect(c.assets.app.name).toBe('Receiving desk')
    expect(c.assets.app.ownerRole).toBe('Finance systems lead')
    expect(s.blueprintOrigins()[b.id].collection?.assets.app.ownerRole).toBeUndefined()
    const cleared = await customizePack(fork, {
      title: c.name, app: c.assets.app.name, appOwnerRole: ' ', source: 'manual',
      reviewer: 'Controller', prompt: c.assets.skill.prompt,
    })
    expect(cleared.extensions['x-pbc-collection-v1']!.assets.app).not.toHaveProperty('ownerRole')
    expect(c.assets.skill.prompt).toContain('warehouse')
    expect(c.assets.company.source).toBe('manual')
    expect(second.blueprints[0].nodes.find((n) => n.id === c.assets.app.reviewStep)?.label).toContain(
      'Controller',
    )
    expect(c.cases.map(matchInvoice)).toEqual(c.cases.map((r) => r.expected))
    expect((await libraryPack(second.blueprints[0], false, origin)).extensions).toEqual(fork.extensions)
    expect(s.blueprintOrigins()[b.id].collection?.assets.app.name).toBe('Invoice Exception Workbench')
    const company = s.saveCompany({ name: 'Independent supplier', entity: '', version: 1 })
    const local = s.adoptProcess({
      companyId: company.id,
      companyVersion: 1,
      processId: p.id,
      processVersion: p.version,
      blueprintVersion: 1,
      owner: 'Accounts',
      reviewer: 'Controller',
      metric: 'Minutes',
      direction: 'reduce',
      goal: 'Faster',
      today: 'Manual',
      changes: 'Compare receipts',
    })
    expect(s.blueprintOrigins()[local.blueprintId].collection).toEqual(c)
    const fit=(destination:string,designs=s.listBlueprints())=>
      collectionFit(destination,b,s.directory(),s.listProcesses(),designs,s.blueprintOrigins())
    expect(fit(company.id)).toMatchObject({uses:[{id:local.id,revision:2,comparison:{
      identical:false,changed:['app','skill','workflow'],review:['agent','process'],
    }}]})
    expect(fit(company.id,[])).toMatchObject({uses:[{comparison:undefined}]})
    const other=s.saveCompany({name:'West',entity:'',version:1})
    expect(fit(other.id)).toMatchObject({uses:[]})
    const edges = [{owner: other.id, child: company.id, basisPoints: 6000}]
    s.saveOwnership({version:0,effective:'2026-04-01',edges})
    s.saveOwnership({version:1,effective:'2026-05-01',edges})
    s.close()
    s = new BlueprintStore(path, seeds)
    const saved = (v:number) => s.enterpriseSnapshot(v).processes![company.id].items[0].collection
    expect(saved(1)).toMatchObject({
      name:c.name,revision:2,
      app:{ name:'Receiving desk', owner:'Finance systems lead', step:expect.stringContaining('Controller') },
      skill:{ name:c.assets.skill.name, step:expect.any(String) },
      businessSkill:{ name:c.assets.businessSkill.name, step:expect.any(String) },
    })
    expect(s.enterpriseSnapshot(1).processes![other.id].items).toEqual([])
    const sql=s['database']
    const row=sql.prepare('SELECT record FROM ownership_collections WHERE version=2').get()!
    expect(row.record).not.toMatch(/prompt|procedure|instructions|warehouse|cases/)
    const changed=JSON.parse(String(row.record))
    changed.app.step=changed.skill.step
    sql.prepare('UPDATE ownership_collections SET record=? WHERE version=2').run(JSON.stringify(changed))
    expect(saved(2)?.app.step).toBeUndefined()
    expect(saved(1)?.app.step).toContain('Controller')
    sql.exec('DELETE FROM ownership_collections WHERE version=1')
    expect(saved(1)).toBeUndefined()
    expect(saved(2)?.app.owner).toBe('Finance systems lead')
    expect(collectionFit(company.id,{...b,nodes:[]},s.directory(),s.listProcesses(),s.listBlueprints(),s.blueprintOrigins()))
      .toEqual({invalid:true})
    await expect(
      libraryPack(s.getBlueprint(local.blueprintId)!, false, s.blueprintOrigins()[local.blueprintId]),
    ).rejects.toThrow()
    const connected = await customizePack(shared, {
      title: 'Connected',
      app: 'Intake',
      source: 'dynamics365',
      reviewer: 'Finance',
      prompt: 'Verify lines.',
    })
    expect(
      (await load(encodeProcessPack(connected), 'connected')).extensions[collectionKey]?.assets.company
        .source,
    ).toBe('dynamics365')
  } finally {
    s.close()
    rmSync(path, { recursive: true, force: true })
  }
})

it('fails closed on missing designs, cycles, detached approvals, code and secrets', () => {
  for (const edit of [
    { app: undefined },
    { company: { requires: ['workflow'] } },
    { workflow: { requires: ['agent'] } },
    { app: { reviewStep: 'invoice-event' } },
    { app: { script: 'run' } },
    { skill: { prompt: 'password=example' } },
  ]) {
    const p = decodeProcessPack(file)
    const assets = p.extensions[collectionKey]!.assets
    const key = Object.keys(edit)[0] as keyof typeof assets
    const patch = Object.values(edit)[0]
    Object.assign(assets, { [key]: patch ? { ...assets[key], ...patch } : undefined })
    expect(() => validateProcessPack(p)).toThrow()
  }
})

it('adapts the bundled invoice before first save without losing evidence or author attribution', async () => {
  const source = await invoiceStarter(invoice)
  const edits = {title:'Regional exceptions', reviewer:'Regional controller', metric:'Minutes to decision'}
  const draft = await adaptInvoiceStarter(invoice, edits)
  const copy=structuredClone(source)
  expect(await adaptInvoiceStarter(copy,edits)).toEqual(draft)
  expect(await adaptInvoiceStarter(copy,{...edits,title:'Second preview'})).toEqual(await adaptInvoiceStarter(invoice,{...edits,title:'Second preview'}))
  expect(copy).toEqual(source)
  await expect(adaptInvoiceStarter(await libraryPack(invoice,true), edits)).rejects.toThrow()
  const origin = originFor(draft)
  expect(origin.credits.map(c=>c.author)).toEqual(['Local designer','Sean Galliher'])
  expect(origin.credits[0].parent).toBe(await portableHash(encodeProcessPack(source)))
  expect(origin.collection?.assets.workflow.reviewer).toBe(edits.reviewer)
  expect(origin.collection?.assets.process.metric).toBe(edits.metric)
  expect(draft.processes[0].process.outcome.metric).toBe(edits.metric)
  expect(draft.blueprints[0].sources).toEqual(source.blueprints[0].sources)
  expect(draft.blueprints[0].nodes.find(n=>n.kind==='approval')?.label).toContain(edits.reviewer)
  expect(draft.processes[0].process.workflows).toEqual([])
  expect(await invoiceStarter(invoice)).toEqual(source)
  for(const field of ['title','reviewer','metric'])
    await expect(adaptInvoiceStarter(invoice,{...edits,[field]:' '})).rejects.toThrow()
})
