import { it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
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
  } finally {
    s.close()
    rmSync(path, { recursive: true, force: true })
  }
})
