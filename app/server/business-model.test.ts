import { it, expect, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { compareGoals, traceGoal, designKey } from '../src/domain/goal-history.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { libraryPack } from '../src/domain/library-pack.js'
import { encodeProcessPack } from '../src/domain/process-packs.js'

it('keeps historical company goals distinct and checks every link against its company and revision', async () => {
  const path = mkdtempSync(join(tmpdir(), 'company-goals-'))
  const seeds = getSeedBlueprints()
  let s = new BlueprintStore(path, seeds)
  try {
    const source = await libraryPack(
      seeds.find((b) => b.id === 'invoice-exception-triage')!,
      true,
    )
    const { pack } = (
      await s.importPack(encodeProcessPack(source), {
        namespace: 'invoice',
        localOwner: 'Test',
        idempotencyKey: 'test',
        requestHash: 'a'.repeat(64),
      })
    ).result
    const p = pack.processes[0].process
    const a = s.saveCompany({ name: 'Parent', entity: 'A', version: 1 })
    const b = s.saveCompany({ name: 'Joint venture', entity: '', version: 1 })
    const adopt = (companyId: string) => {
      const x = s.adoptProcess({
        companyId,
        companyVersion: 1,
        processId: p.id,
        processVersion: p.version,
        blueprintVersion: pack.blueprints[0].version,
        owner: 'AP',
        reviewer: 'Controller',
        metric: 'Days',
        direction: 'reduce',
        goal: 'Shorten review',
        today: 'Manual',
        changes: 'Investigate',
      })
      return {
        processId: x.id,
        processVersion: x.version,
        blueprintId: x.blueprintId,
        blueprintVersion: s.getBlueprint(x.blueprintId)!.version,
      }
    }
    const first = adopt(a.id),
      second = adopt(b.id)
    function draft(companyId: string, link: typeof first) {
      const id = randomUUID()
      return {
        companyId,
        version: 0,
        companyVersion: 1,
        strategy: 'Reliable supplier relationships',
        capabilities: [{ id, name: 'Payables', processes: [link] }],
        objectives: ['Controller', 'Buyer'].map((owner) => ({
          id: randomUUID(),
          name: 'Pay on time',
          owner,
          results: [
            {
              id: randomUUID(),
              metric: 'Days',
              baseline: 5,
              target: 2,
              period: 'Q1',
              capabilities: [id],
            },
          ],
        })),
      }
    }
    expect(() => s.saveCompanyModel(draft(a.id, second))).toThrow()
    expect(() =>
      s.saveCompanyModel(draft(a.id, { ...first, blueprintVersion: 99 })),
    ).toThrow()
    const invalid = draft(a.id, first)
    invalid.capabilities = []
    expect(() => s.saveCompanyModel(invalid)).toThrow()
    const one = s.saveCompanyModel(draft(a.id, first))
    const other = s.saveCompanyModel(draft(b.id, second))
    const two = s.saveCompanyModel({ ...one, strategy: 'Improve cash flow' })
    expect(() => s.saveCompanyModel(one)).toThrow()
    expect(two.objectives).toEqual(one.objectives)
    expect(two.objectives[0].id).not.toBe(two.objectives[1].id)
    s.close()
    s = new BlueprintStore(path, seeds)
    expect(s.companyModel(a.id, 1)).toEqual(one)
    expect(s.companyModel(a.id)).toEqual(two)
    expect(s.companyModel(b.id)).toEqual(other)
    expect(s.companyModel(b.id, 2)).toBeNull()
    const initial=s.goalSnapshot(a.id,1)
    const next=s.goalSnapshot(a.id,2)
    expect(initial.company).toBe('Parent')
    expect(initial.recorded).toMatch(/^\d{4}-\d{2}-\d{2}T/)
    expect(initial.designs[designKey(first)]?.owner).toBe('AP')
    expect(JSON.stringify(initial)).not.toMatch(/instructions|https?:|evidenceIds|agentModel/)
    expect(compareGoals(initial,next).filter(r=>r.status==='Changed').map(r=>r.key)).toEqual(['strategy'])
    expect(()=>compareGoals(initial,s.goalSnapshot(b.id,1))).toThrow()
    expect(()=>compareGoals(next,initial)).toThrow()
    expect(()=>s.goalSnapshot(b.id,2)).toThrow()
    const renamed=s.saveCompany({...a,name:'New parent'})
    const changed=s.saveProcess({...s.getProcess(first.processId)!,name:'New invoice review',ownerRole:'Regional controller'})
    const cap=two.capabilities[0]
    const third=s.saveCompanyModel({...two,companyVersion:renamed.version,
      objectives:two.objectives.map((o,i)=>i?o:{...o,owner:'New owner',
        results:o.results.map(r=>({...r,target:1}))}),
      capabilities:[{...cap,name:'Supplier payments',processes:[{...first,processVersion:changed.version}]}]})
    const last=s.goalSnapshot(a.id,third.version)
    expect(last.company).toBe('New parent')
    expect(s.goalSnapshot(a.id,1)).toEqual(initial)
    const changes=compareGoals(next,last)
    expect(changes.filter(r=>r.left?.kind==='Objective').map(r=>r.status)).toEqual(['Changed','Unchanged'])
    const process=changes.find(r=>r.right?.kind==='Process')!
    expect(process.status).toBe('Changed')
    const resultKey='result:'+two.objectives[0].results[0].id
    const oldTrace=traceGoal(next,resultKey)!
    expect(oldTrace.groups[0].name).toBe('Payables')
    expect(oldTrace.groups[0].links[0].details).toContain('Owner · AP')
    expect(traceGoal(last,resultKey)?.groups[0].links[0].details).toContain('Owner · Regional controller')
    expect(traceGoal(last,process.key)?.groups[0].links.map(item=>item.details[1]))
      .toEqual(['Pay on time · New owner','Pay on time · Buyer'])
    expect(traceGoal(s.goalSnapshot(b.id,1),process.key)).toBeNull()
    expect(traceGoal(s.goalSnapshot(b.id,1),resultKey)).toBeNull()
    expect(process.left?.details).toContain('Owner · AP')
    expect(process.right?.details).toContain('Owner · Regional controller')
    expect(changes.find(r=>r.right?.kind==='Capability')?.status).toBe('Changed')
    const fourth=s.saveCompanyModel({...third,capabilities:[{...cap,processes:[]}]})
    expect(compareGoals(last,s.goalSnapshot(a.id,fourth.version)).find(r=>r.left?.kind==='Process')?.status).toBe('Removed')
    expect(traceGoal(s.goalSnapshot(a.id,fourth.version),process.key)).toBeNull()
    expect(traceGoal(s.goalSnapshot(a.id,fourth.version),resultKey)?.groups[0].links).toEqual([])
    expect(s.companyModel(a.id)).toEqual(fourth)
    s.close()
    const sql=new DatabaseSync(join(path,'blueprints.sqlite'))
    try {
      sql.prepare('DELETE FROM company_model_metadata WHERE company=? AND version=1').run(a.id)
      // Simulate an older workspace without goal save metadata. Revision rows remain append-only.
    } finally { sql.close() }
    s=new BlueprintStore(path,seeds)
    vi.spyOn(s,'getProcessRevision').mockReturnValueOnce(undefined)
    const partial=s.goalSnapshot(a.id,1)
    expect(partial.recorded).toBeNull()
    expect(partial.company).toBeNull()
    expect(traceGoal(partial,resultKey)?.groups[0].links[0].unavailable).toBe(true)
    expect(partial.designs[designKey(first)]).toBeNull()
    expect(compareGoals(partial,last).find(r=>r.left?.kind==='Process')?.status).toBe('Unknown')
  } finally {
    s.close()
    rmSync(path, { recursive: true, force: true })
  }
})
