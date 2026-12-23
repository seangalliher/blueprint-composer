import { it, expect } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { executionPlan } from './execution-plan'
import { libraryPack } from './library-pack'
import { encodeProcessPack, importProcessPack } from './process-packs'
import { buildStudioDraftPlan } from './studio-draft'

const seeds = getSeedBlueprints()
const invoice = seeds.find(b=>b.id==='invoice-exception-triage')!
it('keeps invoice controls independent of case frequency', () => {
  for (const mode of ['One case','Recurring'] as const) {
    const rows = executionPlan(invoice,'AP',mode)
    expect(rows.map(r=>r.method)).toEqual([mode==='One case'?'Person':'Workflow',
      mode==='One case'?'Cowork':'Business skill','Workflow','Workflow',
      mode==='One case'?'Cowork':'Workflow + inline agent','Workflow','Person','Person','Workflow','Person'])
    expect(rows[6].responsible).toBe('Independent AP reviewer')
  }
})
it('imports starters as independent drafts with no environment links', async () => {
  for (const b of seeds) {
    const pack = await libraryPack(b,true)
    const imported = await importProcessPack(encodeProcessPack(pack),{namespace:'personal',localOwner:'Reviewer',existingIds:[],importedAt:b.createdAt})
    const copy = imported.pack.blueprints[0]
    expect(copy.id).not.toBe(b.id)
    expect(imported.pack.processes[0].process.workflows).toEqual([])
    expect(executionPlan(copy,'Reviewer','Recurring').map(r=>r.method)).toEqual(executionPlan(b,'Reviewer','Recurring').map(r=>r.method))
    if (b===invoice) expect(buildStudioDraftPlan(imported.pack.processes[0].process,copy)).toMatchObject({publish:false,execute:false})
  }
})
it('removes private source text, rejects secrets and approval bypasses',async()=>{
  const copy=structuredClone(invoice)
  copy.sources[0].text='Private material'
  expect(JSON.stringify(await libraryPack(copy))).not.toContain('Private material')
  copy.summary='password=blocked'
  await expect(libraryPack(copy)).rejects.toThrow()
  copy.summary=invoice.summary
  copy.edges[0].to='invoice-draft'
  await expect(libraryPack(copy)).rejects.toThrow()
})
