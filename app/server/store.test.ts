import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { parseRequirementDocument } from '../src/domain/blueprint.js'
import type { Blueprint } from '../src/domain/contracts.js'
import { createQualityRecoveryConfiguration, createRecoveryScenarioInstance, type DecisionContext } from '../src/domain/decision-lab.js'
import { initialProcessCatalog, studioWorkflowIdentity, workflowAlignment, type ManagedProcess } from '../src/domain/process-catalog.js'
import { seedScenario } from '../src/domain/recovery.js'
import { buildStudioDraftPlan } from '../src/domain/studio-draft.js'
import { creditExport, libraryPack } from '../src/domain/library-pack.js'
import { encodeProcessPack } from '../src/domain/process-packs.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { SqliteGovernanceRepository } from './governance-repository.js'
import { GovernanceError, GovernanceService, governanceHash } from './governance.js'
import { BlueprintStore } from './store.js'
import type { OutcomePlan, OutcomePlanSave } from '../src/domain/outcomes.js'
import { TEST_WORKFLOW_URL, testBlueprint, testRequest } from './test-fixtures.js'

describe('SQLite persistence', () => {
  let directory: string
  let stores: BlueprintStore[]

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'pbc-server-test-'))
    stores = []
  })

  afterEach(() => {
    vi.restoreAllMocks()
    for (const store of stores) store.close()
    rmSync(directory, { recursive: true, force: true })
  })

  function open(seeds = [testBlueprint()]): BlueprintStore {
    const store = new BlueprintStore(directory, seeds)
    stores.push(store)
    return store
  }

  it('keeps attribution across edits, restarts and two generations of public copies', async () => {
    const seed=getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!
    const store=open()
    const options={namespace:'local-one',localOwner:'Private role',idempotencyKey:'first',requestHash:'a'.repeat(64)}
    const initial=await libraryPack(seed,true)
    const {result}=await store.importPack(encodeProcessPack(initial),options)
    const b=result.pack.blueprints[0]
    store.saveEditedBlueprint({...b,name:'Construction invoice review'})
    store.close()
    stores.pop()
    const reopened=open()
    const origin=reopened.blueprintOrigins()[b.id]
    expect(origin.credits[0].author).toBe('Sean Galliher')
    const copy=creditExport(await libraryPack(reopened.getBlueprint(b.id)!,false,origin),'Builder','Added construction review')
    const content=encodeProcessPack(copy)
    expect(content).not.toContain('Private role')
    expect(content).not.toContain('local-one')
    const next=await reopened.importPack(content,{...options,namespace:'local-two',idempotencyKey:'second'})
    const child=next.result.pack.blueprints[0]
    const history=reopened.blueprintOrigins()[child.id]
    expect(history.credits[0]).toMatchObject({author:'Builder',parent:result.lineage.hash,version:'2'})
    expect(history.credits[0].changes).toContain('Added construction review')
    expect(history.credits[1]).toEqual(origin.credits[0])
    const third=creditExport(await libraryPack(child,false,history),'Reviewer','Adjusted approval')
    expect(third.sources.map(s=>s.owner)).toEqual(['Reviewer','Builder','Sean Galliher'])
    expect(third.references[0].locator).toBe('parents/'+next.result.lineage.hash.slice(7))
    expect(()=>creditExport(third,'password=blocked','')).toThrow()
    await expect(libraryPack(child,false,{...history,restricted:true})).rejects.toThrow()
  })

  function withDatabase<Result>(operation: (database: DatabaseSync) => Result, filename = 'blueprints.sqlite'): Result {
    const database = new DatabaseSync(join(directory, filename))
    try {
      database.exec('PRAGMA foreign_keys = ON')
      return operation(database)
    } finally {
      database.close()
    }
  }

  describe('durable outcome plans', () => {
    function request(store: BlueprintStore): OutcomePlanSave {
      const process = store.listProcesses()[0]
      const blueprint = store.getBlueprint(process.blueprintId)!
      const context: DecisionContext = { workspaceId: 'local', processId: process.id,
        processRevision: { version: process.version, contentHash: store.getProcessRevision(process.id, process.version)!.contentHash },
        blueprintRevision: { blueprintId: blueprint.id, version: blueprint.version, contentHash: store.getBlueprintRevision(blueprint.id, blueprint.version)!.contentHash,
          revisionId: `revision-${governanceHash({ processId: process.id, processVersion: process.version, blueprintId: blueprint.id, version: blueprint.version })}` },
      }
      const plan: OutcomePlan = { schemaVersion: 1, kind: 'outcome-measurement-plan', status: 'draft', context, ownerId: 'proposed-owner', populationId: 'quality-cases', baselineReview: 'required',
        baselineWindow: { start: '2026-08-01T00:00:00Z', end: '2026-09-01T00:00:00Z' }, window: { start: '2026-09-01T00:00:00Z', end: '2026-10-01T00:00:00Z' },
        metrics: [{ id: 'cycle-time', label: 'Cycle time', purpose: 'cycle-time', unit: { dimension: 'duration', unit: 'minutes' }, direction: 'decrease', baseline: null, baselineSourceId: null, baselineSampleSize: null, target: 5 }],
      }
      return { plan, expectedVersion: 0, requestId: 'plan-save-one', changeReason: 'Initial measurement plan' }
    }

    it('retains append-only snapshots after restart without changing process or blueprint records', () => {
      const store = open(getSeedBlueprints())
      const before = { processes: store.listProcesses(), blueprints: store.listBlueprints() }
      const first = request(store)
      const saved = store.saveOutcomePlan(first)
      expect(saved).toMatchObject({ replayed: false, revision: { version: 1, parentVersion: null, authorIdentity: null, authority: 'local-draft', plan: { status: 'draft', baselineReview: 'required' } } })
      const second = store.saveOutcomePlan({ ...first, requestId: 'plan-save-two', expectedVersion: 1, plan: { ...first.plan, metrics: [{ ...first.plan.metrics[0], target: 4 }] } })
      expect(second.revision).toMatchObject({ version: 2, parentVersion: 1 })
      expect(store.listOutcomePlans(first.plan.context, 1, 1)).toMatchObject({ currentVersion: 2, revisions: [saved.revision], page: { total: 2, offset: 1, hasMore: false } })
      expect({ processes: store.listProcesses(), blueprints: store.listBlueprints() }).toEqual(before)
      store.close()
      const reopened = open(getSeedBlueprints())
      expect(reopened.listOutcomePlans(first.plan.context).revisions).toEqual([second.revision, saved.revision])
    })

    it('deduplicates uncertain-save replays and rejects conflicts, forged authority and stale context', () => {
      const store = open(getSeedBlueprints())
      const first = request(store)
      const saved = store.saveOutcomePlan(first)
      expect(store.saveOutcomePlan(first)).toEqual({ ...saved, replayed: true })
      expect(() => store.saveOutcomePlan({ ...first, changeReason: 'Different request' })).toThrow('PLAN_REPLAY_CONFLICT')
      expect(() => store.saveOutcomePlan({ ...first, requestId: 'other-request' })).toThrow('PLAN_VERSION_CONFLICT')
      expect(() => store.saveOutcomePlan({ ...first, plan: { ...first.plan, status: 'approved' } } as unknown as OutcomePlanSave)).toThrow()
      expect(() => store.listOutcomePlans({ ...first.plan.context, workspaceId: 'other' })).toThrow('CONTEXT_MISMATCH')
      const blueprint = store.getBlueprint(first.plan.context.blueprintRevision.blueprintId)!
      store.saveEditedBlueprint({ ...blueprint, summary: 'Changed saved context' })
      expect(store.saveOutcomePlan(first)).toEqual({ ...saved, replayed: true })
      expect(() => store.saveOutcomePlan({ ...first, requestId: 'stale-save', expectedVersion: 1 })).toThrow('STALE_REVISION')
      expect(store.listOutcomePlans(first.plan.context).current).toEqual(saved.revision)
    })

    it('guards stored content and rolls plan saves back with their caller transaction', () => {
      const store = open(getSeedBlueprints())
      const first = request(store)
      expect(() => store['transaction'](() => { store.saveOutcomePlan(first); throw new Error('Rollback caller') })).toThrow('Rollback caller')
      expect(store.listOutcomePlans(first.plan.context).current).toBeNull()
      store.saveOutcomePlan(first)
      const database = store['database']
      expect(() => database.exec('DELETE FROM outcome_plan_revisions')).toThrow('append-only')
      expect(() => database.exec("UPDATE outcome_plan_revisions SET record = '{}' ")).toThrow('append-only')
      database.exec('DROP TRIGGER outcome_plans_no_update')
      const row = database.prepare('SELECT record FROM outcome_plan_revisions').get()!
      const tampered = JSON.parse(row.record as string)
      tampered.plan.metrics[0].target = 100
      database.prepare('UPDATE outcome_plan_revisions SET record = ?').run(JSON.stringify(tampered))
      expect(() => store.listOutcomePlans(first.plan.context)).toThrow('RECORD_HASH_MISMATCH')
    })
  })

  describe('synchronous transactions', () => {
    it('rolls back only failed store work inside an outer governance transaction', () => {
      const store = open()
      const database = store['database']
      const repository = new SqliteGovernanceRepository(database)
      const blueprint = store.listBlueprints()[0]
      repository.transaction(() => {
        database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('outer-before', 'retained')
        expect(() => store['transaction'](() => {
          store.saveEditedBlueprint({ ...blueprint, name: 'Rolled back inner edit' })
          database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('inner-only', 'discarded')
          throw new Error('Injected inner failure')
        })).toThrow('Injected inner failure')
        expect(database.isTransaction).toBe(true)
        expect(database.prepare('SELECT value FROM metadata WHERE key = ?').get('outer-before')?.value).toBe('retained')
        expect(database.prepare('SELECT value FROM metadata WHERE key = ?').get('inner-only')).toBeUndefined()
        expect(store.getBlueprint(blueprint.id)).toEqual(blueprint)
        expect(store.getBlueprintRevision(blueprint.id, 2)).toBeUndefined()
        store.saveEditedBlueprint({ ...blueprint, name: 'Committed outer edit' })
      })
      expect(database.isTransaction).toBe(false)
      expect(store.getBlueprint(blueprint.id)).toMatchObject({ name: 'Committed outer edit', version: 2 })
      expect(store.listBlueprintRevisions(blueprint.id)?.revisions).toHaveLength(2)
    })

    it('leaves successful store savepoints subject to outer governance rollback', () => {
      const store = open()
      const repository = new SqliteGovernanceRepository(store['database'])
      const blueprint = store.listBlueprints()[0]
      expect(() => repository.transaction(() => {
        store.saveEditedBlueprint({ ...blueprint, name: 'Not committed by savepoint release' })
        expect(store.getBlueprintRevision(blueprint.id, 2)).toBeDefined()
        throw new Error('Injected outer failure')
      })).toThrow('Injected outer failure')
      expect(store.getBlueprint(blueprint.id)).toEqual(blueprint)
      expect(store.getBlueprintRevision(blueprint.id, 2)).toBeUndefined()
      expect(store['database'].isTransaction).toBe(false)
    })

    it('retains an outer governance service denial audit while rolling back a failed store callback', () => {
      const store = open()
      const database = store['database']
      const repository = new SqliteGovernanceRepository(database)
      const blueprint = store.listBlueprints()[0]
      const service = new GovernanceService({
        repository, mode: 'isolated-local', clock: () => new Date('2026-09-11T12:00:00Z'),
        identity: {
          current: () => ({ id: 'nested-maker', kind: 'human', authentication: 'isolated-local', grants: [{ workspaceId: 'nested-workspace', processIds: ['nested-process'], sourceIds: blueprint.sources.map(source => source.id), roles: ['reader', 'steward'] }] }),
          lookup: () => undefined,
        },
        currentRevision: () => store['transaction'](() => {
          store.saveEditedBlueprint({ ...blueprint, name: 'Denied callback edit' })
          database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('denied-callback', 'discarded')
          throw new GovernanceError('FORBIDDEN')
        }),
      })
      expect(() => service.requestReview({
        workspaceId: 'nested-workspace', processId: 'nested-process',
        expectedRevision: { blueprintId: blueprint.id, revisionId: 'nested-revision-1', version: blueprint.version, contentHash: governanceHash(blueprint) },
        correlationId: 'nested-correlation', idempotencyKey: 'nested-denial', scope: 'process-acceptance', reason: 'Injected callback failure', expiresAt: '2026-09-11T13:00:00Z',
      })).toThrow('FORBIDDEN')
      expect(database.isTransaction).toBe(false)
      expect(store.getBlueprint(blueprint.id)).toEqual(blueprint)
      expect(store.getBlueprintRevision(blueprint.id, 2)).toBeUndefined()
      expect(database.prepare("SELECT value FROM metadata WHERE key = 'denied-callback'").get()).toBeUndefined()
      expect(repository.list('audit', 'nested-workspace', 'nested-process')).toMatchObject([{ outcome: 'denied', code: 'FORBIDDEN' }])
      expect(repository.list('command', 'nested-workspace', 'nested-process')).toMatchObject([{ status: 'denied', errorCode: 'FORBIDDEN' }])
      expect(repository.list('review', 'nested-workspace', 'nested-process')).toEqual([])
    })

    it.each([
      { name: 'resolved Promise', result: () => Promise.resolve(42) },
      { name: 'rejected Promise', result: () => Promise.reject(new Error('Rejected nested work')) },
      { name: 'object thenable', result: () => ({ then: () => { throw new Error('Do not invoke') } }) },
      { name: 'function thenable', result: () => Object.assign(() => undefined, { then: () => { throw new Error('Do not invoke') } }) },
    ])('isolates $name rejection to its savepoint in an outer governance transaction', ({ result }) => {
      const store = open()
      const database = store['database']
      const repository = new SqliteGovernanceRepository(database)
      repository.transaction(() => {
        database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('outer-guard', 'retained')
        expect(() => Reflect.apply(store['transaction'], store, [() => {
          database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('nested-guard', 'discarded')
          return result()
        }])).toThrow('Store transactions must be synchronous.')
        expect(database.isTransaction).toBe(true)
        expect(database.prepare('SELECT value FROM metadata WHERE key = ?').get('nested-guard')).toBeUndefined()
        expect(store['transaction'](() => 42)).toBe(42)
      })
      expect(database.prepare('SELECT value FROM metadata WHERE key = ?').get('outer-guard')?.value).toBe('retained')
    })

    it('retains synchronous return types and excludes Promise-like callback returns', () => {
      const store = open()
      expectTypeOf(store['transaction']<Promise<void>>).parameter(0).returns.toBeNever()
      expectTypeOf(store['transaction']<PromiseLike<void>>).parameter(0).returns.toBeNever()
      expectTypeOf(store['transaction']<number | Promise<void>>).parameter(0).returns.toBeNever()
      const result = store['transaction'](() => ({ value: 42, then: 'not callable' }))
      expectTypeOf(result).toEqualTypeOf<{ value: number; then: string }>()
      expect(result).toEqual({ value: 42, then: 'not callable' })
    })

    it('rejects native async callbacks before invoking any of their work', async () => {
      const store = open()
      let invoked = false
      let continued = false
      const operation = async () => {
        invoked = true
        await Promise.resolve()
        continued = true
      }
      expect(() => Reflect.apply(store['transaction'], store, [operation])).toThrow('Store transactions must be synchronous.')
      new SqliteGovernanceRepository(store['database']).transaction(() => {
        expect(() => Reflect.apply(store['transaction'], store, [operation])).toThrow('Store transactions must be synchronous.')
        expect(store['database'].isTransaction).toBe(true)
      })
      await Promise.resolve()
      expect(invoked).toBe(false)
      expect(continued).toBe(false)
      expect(store['transaction'](() => 42)).toBe(42)
    })

    it.each([
      { name: 'resolved Promise', result: () => Promise.resolve(42) },
      { name: 'rejected Promise', result: () => Promise.reject(new Error('Rejected asynchronous work')) },
      { name: 'object thenable', result: () => ({ then: () => { throw new Error('Thenable must not be invoked') } }) },
      { name: 'function thenable', result: () => Object.assign(() => undefined, { then: () => { throw new Error('Thenable must not be invoked') } }) },
    ])('rolls back writes before rejecting a $name without committing asynchronous work', ({ result }) => {
      const store = open()
      const database = store['database']
      expect(() => Reflect.apply(store['transaction'], store, [() => {
        database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('transaction-probe', 'pending')
        return result()
      }])).toThrow('Store transactions must be synchronous.')
      expect(database.prepare('SELECT value FROM metadata WHERE key = ?').get('transaction-probe')).toBeUndefined()
      store['transaction'](() => database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('transaction-probe', 'committed'))
      expect(database.prepare('SELECT value FROM metadata WHERE key = ?').get('transaction-probe')?.value).toBe('committed')
    })
  })

  describe('decision bindings', () => {
    async function fixture(store: BlueprintStore) {
      const process = store.listProcesses()[0]
      const blueprint = store.getBlueprint(process.blueprintId)!
      const context: DecisionContext = {
        workspaceId: 'local', processId: process.id,
        processRevision: { version: process.version, contentHash: store.getProcessRevision(process.id, process.version)!.contentHash },
        blueprintRevision: { blueprintId: blueprint.id, version: blueprint.version, contentHash: store.getBlueprintRevision(blueprint.id, blueprint.version)!.contentHash, revisionId: 'binding-test-revision' },
      }
      const provenance = { kind: 'synthetic' as const, sourceId: 'synthetic-scenario', sourceRevision: '1', contentHash: 'a'.repeat(64), recordedAt: '2026-09-11T00:00:00Z', ownerId: 'fixture-owner' }
      const access = { scopeId: 'isolated-fixture', sourceIds: ['synthetic-scenario'], requiredRoles: ['reader' as const] }
      const configuration = await createQualityRecoveryConfiguration({ id: 'explicit-quality-test', version: 1, context, provenance, access })
      const scenario = await createRecoveryScenarioInstance({ version: 1, configuration, inputs: seedScenario, provenance, access })
      return { context, configuration, scenario }
    }

    it('initializes the table before reads, saves atomically, and never overwrites a retained binding on replay or restart', async () => {
      const store = open(getSeedBlueprints())
      const binding = await fixture(store)
      expect(store['database'].prepare("SELECT name FROM sqlite_master WHERE name = 'decision_lab_bindings'").get()?.name).toBe('decision_lab_bindings')
      const statements = vi.spyOn(store['database'], 'exec')
      expect(store.getDecisionBinding(binding.context)).toBeUndefined()
      expect(statements).not.toHaveBeenCalled()
      store.saveDecisionBinding(binding.context, binding.configuration, binding.scenario)
      expect(statements.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN IMMEDIATE', 'COMMIT'])
      store.saveDecisionBinding(binding.context, binding.configuration, binding.scenario)
      expect(() => store.saveDecisionBinding(binding.context, { ...binding.configuration, version: 2 }, binding.scenario)).toThrow(expect.objectContaining({ code: 'VERSION_CONFLICT' }))
      statements.mockClear()
      expect(store.getDecisionBinding(binding.context)).toEqual(binding)
      expect(statements).not.toHaveBeenCalled()
      statements.mockRestore()
      store.close()
      expect(open([]).getDecisionBinding(binding.context)).toEqual(binding)
    })

    it.each(['configuration', 'scenario'] as const)('rejects a mismatched %s context without persisting a binding', async field => {
      const store = open(getSeedBlueprints())
      const binding = await fixture(store)
      binding[field].context = { ...binding.context, processId: 'other-process' }
      expect(() => store.saveDecisionBinding(binding.context, binding.configuration, binding.scenario)).toThrow(expect.objectContaining({ code: 'VERSION_CONFLICT' }))
      expect(store.getDecisionBinding(binding.context)).toBeUndefined()
    })

    it('rolls back partial SQLite writes when a binding insert fails and permits a subsequent save', async () => {
      const store = open(getSeedBlueprints())
      const binding = await fixture(store)
      const database = store['database']
      database.exec(`
        CREATE TRIGGER reject_decision_binding BEFORE INSERT ON decision_lab_bindings
        BEGIN
          INSERT INTO metadata (key, value) VALUES ('binding-side-effect', 'pending');
          SELECT RAISE(FAIL, 'Injected binding failure');
        END;
      `)
      expect(() => store.saveDecisionBinding(binding.context, binding.configuration, binding.scenario)).toThrow('Injected binding failure')
      expect(database.prepare('SELECT value FROM metadata WHERE key = ?').get('binding-side-effect')).toBeUndefined()
      expect(store.getDecisionBinding(binding.context)).toBeUndefined()
      database.exec('DROP TRIGGER reject_decision_binding')
      store.saveDecisionBinding(binding.context, binding.configuration, binding.scenario)
      expect(store.getDecisionBinding(binding.context)).toEqual(binding)
    })
  })

  describe('revision atomicity', () => {
    function reopenWithTrigger(store: BlueprintStore, sql: string): BlueprintStore {
      store.close()
      withDatabase(database => database.exec(sql))
      return open([])
    }

    it('rolls back seed installation and the migration marker when a seed snapshot cannot be inserted', () => {
      expect(() => open([testBlueprint(), { ...testBlueprint('invalid-seed'), version: 0 }])).toThrow()
      withDatabase(database => {
        expect(database.prepare('SELECT * FROM blueprints').all()).toEqual([])
        expect(database.prepare('SELECT * FROM process_catalog').all()).toEqual([])
        expect(database.prepare('SELECT * FROM metadata').all()).toEqual([])
        expect(database.prepare("SELECT name FROM sqlite_master WHERE name IN ('blueprint_revisions', 'process_revisions')").all()).toEqual([])
      })
      const repaired = open()
      expect(repaired.getBlueprintRevision('test-blueprint', 1)?.snapshot).toEqual(testBlueprint())
    })

    it('preserves ignored duplicate seed behavior without appending duplicate revisions', () => {
      const blueprint = testBlueprint()
      const store = open([blueprint, { ...blueprint, name: 'Duplicate seed must not replace the first' }])
      expect(store.listBlueprints()).toEqual([blueprint])
      expect(store.listBlueprintRevisions(blueprint.id)?.revisions).toHaveLength(1)
      expect(store.getBlueprintRevision(blueprint.id, 1)?.snapshot).toEqual(blueprint)
    })

    it('rolls back blueprint edits, reverts, local creates, and generated jobs if a snapshot insert fails', () => {
      const store = reopenWithTrigger(open(), `
        CREATE TRIGGER reject_blueprint_snapshot BEFORE INSERT ON blueprint_revisions
          BEGIN SELECT RAISE(ABORT, 'Injected snapshot failure'); END;
      `)
      const blueprint = store.listBlueprints()[0]
      const history = store.listBlueprintRevisions(blueprint.id)
      expect(() => store.saveEditedBlueprint({ ...blueprint, name: 'Must not survive' })).toThrow('Injected snapshot failure')
      expect(() => store.revertBlueprint(blueprint.id, { targetVersion: 1, expectedCurrentVersion: 1, changeReason: 'Must not survive' })).toThrow('Injected snapshot failure')
      const local = parseRequirementDocument('Local rollback', '1. Receive request\n2. Check request')
      expect(() => store.saveEditedBlueprint(local)).toThrow('Injected snapshot failure')
      expect(store.getBlueprint(local.id)).toBeUndefined()
      expect(store.getBlueprintRevision(local.id, 1)).toBeUndefined()
      const job = store.createJob(testRequest())
      store.startJob(job.id)
      const running = store.getJob(job.id)
      const generated = { ...testBlueprint('generated-rollback'), generator: 'copilot-studio' as const }
      expect(() => store.completeJob(job.id, generated)).toThrow('Injected snapshot failure')
      expect(store.getJob(job.id)).toEqual(running)
      expect(store.getBlueprint(generated.id)).toBeUndefined()
      expect(store.getBlueprintRevision(generated.id, 1)).toBeUndefined()
      expect(store.listBlueprints()).toEqual([blueprint])
      expect(store.listBlueprintRevisions(blueprint.id)).toEqual(history)
    })

    it('rolls back process creation, edits, and reverts if a snapshot insert fails', () => {
      const store = reopenWithTrigger(open(getSeedBlueprints()), `
        CREATE TRIGGER reject_process_snapshot BEFORE INSERT ON process_revisions
          BEGIN SELECT RAISE(ABORT, 'Injected snapshot failure'); END;
      `)
      const processes = store.listProcesses()
      const process = processes[0]
      const history = store.listProcessRevisions(process.id)
      expect(() => store.saveProcess({ ...process, ownerRole: 'Must not survive' })).toThrow('Injected snapshot failure')
      expect(() => store.revertProcess(process.id, { targetVersion: 1, expectedCurrentVersion: 1, changeReason: 'Must not survive' })).toThrow('Injected snapshot failure')
      const created = { ...process, id: 'new-process-rollback' }
      expect(() => store.saveProcess(created)).toThrow('Injected snapshot failure')
      expect(store.getProcess(created.id)).toBeUndefined()
      expect(store.getProcessRevision(created.id, 1)).toBeUndefined()
      expect(store.listProcesses()).toEqual(processes)
      expect(store.listProcessRevisions(process.id)).toEqual(history)
    })

    it.each(['snapshot insert', 'job completion'])('rolls back native linking and job status on %s failure', failure => {
      const trigger = failure === 'snapshot insert'
        ? `CREATE TRIGGER reject_native_snapshot BEFORE INSERT ON process_revisions
            BEGIN SELECT RAISE(ABORT, 'Injected native failure'); END;`
        : `CREATE TRIGGER reject_native_completion BEFORE UPDATE ON studio_drafts
            WHEN json_extract(NEW.record, '$.status') = 'succeeded'
            BEGIN SELECT RAISE(ABORT, 'Injected native failure'); END;`
      const store = reopenWithTrigger(open(getSeedBlueprints()), trigger)
      const process = store.listProcesses()[2]
      const history = store.listProcessRevisions(process.id)
      const plan = buildStudioDraftPlan(process, store.getBlueprint(process.blueprintId)!)
      const job = store.createStudioDraft(plan)
      store.updateStudioDraft(job.id, { status: 'running', workflowUrl: TEST_WORKFLOW_URL })
      const running = store.getStudioDraft(job.id)
      expect(() => store.completeStudioDraft(job.id, plan.name, TEST_WORKFLOW_URL)).toThrow('Injected native failure')
      expect(store.getStudioDraft(job.id)).toEqual(running)
      expect(store.studioPendingCount()).toBe(1)
      expect(store.getProcess(process.id)).toEqual(process)
      expect(store.getProcessRevision(process.id, 2)).toBeUndefined()
      expect(store.listProcessRevisions(process.id)).toEqual(history)
    })

    it('rolls back a generated ID collision and can still commit a distinct result for the same running job', () => {
      const store = open()
      const blueprint = store.listBlueprints()[0]
      const history = store.listBlueprintRevisions(blueprint.id)
      const job = store.createJob(testRequest())
      store.startJob(job.id)
      const running = store.getJob(job.id)
      expect(() => store.completeJob(job.id, { ...blueprint, name: 'Colliding output', generator: 'copilot-studio' })).toThrow()
      expect(store.getJob(job.id)).toEqual(running)
      expect(store.getBlueprint(blueprint.id)).toEqual(blueprint)
      expect(store.listBlueprintRevisions(blueprint.id)).toEqual(history)
      const generated = { ...testBlueprint('distinct-result'), generator: 'copilot-studio' as const }
      store.completeJob(job.id, generated)
      expect(store.getJob(job.id)).toMatchObject({ status: 'succeeded', blueprint: generated })
      expect(store.getBlueprintRevision(generated.id, 1)?.snapshot).toEqual(generated)
      expect(() => store.completeJob(job.id, testBlueprint('duplicate-completion'))).toThrow()
      expect(store.getBlueprintRevision('duplicate-completion', 1)).toBeUndefined()
    })

    it('does not append a native link after the blueprint changes during authoring', () => {
      const store = open(getSeedBlueprints())
      const process = store.listProcesses()[2]
      const blueprint = store.getBlueprint(process.blueprintId)!
      const job = store.createStudioDraft(buildStudioDraftPlan(process, blueprint))
      store.updateStudioDraft(job.id, { status: 'running', workflowUrl: TEST_WORKFLOW_URL })
      store.saveEditedBlueprint({ ...blueprint, name: 'Changed during authoring' })
      const running = store.getStudioDraft(job.id)
      expect(() => store.completeStudioDraft(job.id, 'Stale draft', TEST_WORKFLOW_URL)).toThrow(expect.objectContaining({ status: 409 }))
      expect(store.getStudioDraft(job.id)).toEqual(running)
      expect(store.getProcess(process.id)).toEqual(process)
      expect(store.listProcessRevisions(process.id)?.revisions).toHaveLength(1)
    })

    it('retains strict blueprint validation on direct edit and generation-completion paths', () => {
      const store = open()
      const blueprint = store.listBlueprints()[0]
      const history = store.listBlueprintRevisions(blueprint.id)
      expect(() => store.saveEditedBlueprint({ ...blueprint, ownerIdentity: 'forged' } as Blueprint)).toThrow(expect.objectContaining({ status: 422 }))
      const job = store.createJob(testRequest())
      store.startJob(job.id)
      const running = store.getJob(job.id)
      expect(() => store.completeJob(job.id, { ...testBlueprint('invalid-result'), edges: [{ id: 'invalid', from: 'missing', to: 'end' }] })).toThrow(expect.objectContaining({ status: 422 }))
      expect(store.getJob(job.id)).toEqual(running)
      expect(store.getBlueprint('invalid-result')).toBeUndefined()
      expect(store.getBlueprintRevision('invalid-result', 1)).toBeUndefined()
      expect(store.getBlueprint(blueprint.id)).toEqual(blueprint)
      expect(store.listBlueprintRevisions(blueprint.id)).toEqual(history)
    })
  })

  describe('revision migration', () => {
    function installLegacy(seedsInstalled = true): { blueprint: Blueprint; process: ManagedProcess } {
      const blueprint: Blueprint = { ...testBlueprint('employee-equipment-request'), version: 7, name: 'Existing reviewed design', reviewStatus: 'reviewed' }
      const process: ManagedProcess = {
        ...initialProcessCatalog([blueprint])[0], version: 9, ownerRole: 'Existing owner',
        workflows: [
          { name: 'Retained version', url: TEST_WORKFLOW_URL, blueprintVersion: 7, linkedAt: '2026-01-01T00:00:00.000Z', verification: 'browser-verified', lifecycle: 'draft' },
          { name: 'Unavailable version', url: TEST_WORKFLOW_URL.replace(/2$/, '3'), blueprintVersion: 3, linkedAt: '2025-01-01T00:00:00.000Z', verification: 'user-linked', lifecycle: 'unknown' },
        ],
      }
      withDatabase(database => {
        database.exec(`
          CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
          CREATE TABLE blueprints (id TEXT PRIMARY KEY, model TEXT NOT NULL);
          CREATE TABLE process_catalog (id TEXT PRIMARY KEY, record TEXT NOT NULL);
          CREATE TABLE jobs (
            id TEXT PRIMARY KEY, status TEXT NOT NULL, stage TEXT NOT NULL, request TEXT NOT NULL,
            blueprint TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
          );
        `)
        if (seedsInstalled) {
          database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('seeds-installed', '1')
          database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('process-catalog-seeds-installed', '1')
        }
        database.prepare('INSERT INTO blueprints (id, model) VALUES (?, ?)').run(blueprint.id, JSON.stringify(blueprint))
        database.prepare('INSERT INTO process_catalog (id, record) VALUES (?, ?)').run(process.id, JSON.stringify(process))
        database.prepare('INSERT INTO jobs (id, status, stage, request, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run('legacy-job', 'running', 'Before restart', JSON.stringify(testRequest()), blueprint.createdAt, blueprint.createdAt)
      })
      return { blueprint, process }
    }

    it.each([true, false])('migrates current non-v1 snapshots once with unknown earlier history (seed markers: %s)', seedsInstalled => {
      const { blueprint, process } = installLegacy(seedsInstalled)
      const startedAt = Date.now()
      const first = open([testBlueprint(blueprint.id)])
      expect(first.listBlueprints()).toEqual([blueprint])
      expect(first.listProcesses()).toEqual([process])
      expect(first.getBlueprintRevision(blueprint.id, 7)).toMatchObject({ snapshot: blueprint, origin: 'migration', parentVersion: null, revertedFromVersion: null, authorIdentity: null })
      expect(first.getProcessRevision(process.id, 9)).toMatchObject({ snapshot: process, origin: 'migration', parentVersion: null })
      expect(first.listBlueprintRevisions(blueprint.id)).toMatchObject({ firstAvailableVersion: 7, currentVersion: 7, earlierHistory: 'unknown' })
      expect(first.listProcessRevisions(process.id)).toMatchObject({ firstAvailableVersion: 9, currentVersion: 9, earlierHistory: 'unknown' })
      for (const version of [1, 3, 6]) expect(first.getBlueprintRevision(blueprint.id, version)).toBeUndefined()
      for (const version of [1, 8]) expect(first.getProcessRevision(process.id, version)).toBeUndefined()
      const migration = first.getRevisionMigration()
      expect(migration).toMatchObject({ schemaVersion: 1, historyPolicy: 'current-snapshot-only' })
      expect(Date.parse(migration.appliedAt)).toBeGreaterThanOrEqual(startedAt)
      expect(migration.backupFile).toMatch(/^blueprints\.pre-revisions-[a-f0-9-]+\.sqlite$/)
      withDatabase(database => {
        expect(JSON.parse(database.prepare('SELECT model FROM blueprints WHERE id = ?').get(blueprint.id)!.model as string)).toEqual(blueprint)
        expect(JSON.parse(database.prepare('SELECT record FROM process_catalog WHERE id = ?').get(process.id)!.record as string)).toEqual(process)
        expect(database.prepare('SELECT status FROM jobs WHERE id = ?').get('legacy-job')!.status).toBe('running')
        expect(database.prepare('SELECT value FROM metadata WHERE key = ?').get('revision-history-migration')).toBeUndefined()
        expect(database.prepare("SELECT name FROM sqlite_master WHERE name IN ('blueprint_revisions', 'process_revisions')").all()).toEqual([])
        expect(database.prepare('PRAGMA integrity_check').get()!.integrity_check).toBe('ok')
      }, migration.backupFile!)
      expect(first.getJob('legacy-job')?.status).toBe('failed')
      const edited = first.saveEditedBlueprint({ ...blueprint, name: 'Post-migration design' })
      const updated = first.saveProcess({ ...process, ownerRole: 'Post-migration owner' })
      expect(edited.version).toBe(8)
      expect(updated.version).toBe(10)
      expect(first.getBlueprintRevision(blueprint.id, 8)?.parentVersion).toBe(7)
      expect(first.getProcessRevision(process.id, 10)?.parentVersion).toBe(9)
      expect(first.listBlueprintRevisions(blueprint.id, 1, 1)).toMatchObject({
        firstAvailableVersion: 7, currentVersion: 8, earlierHistory: 'unknown', revisions: [{ version: 8 }],
        page: { limit: 1, offset: 1, total: 2, hasMore: false },
      })
      expect(first.listProcessRevisions(process.id, 1, 100_000)).toEqual({
        id: process.id, firstAvailableVersion: 9, currentVersion: 10, earlierHistory: 'unknown', revisions: [],
        page: { limit: 1, offset: 100_000, total: 2, hasMore: false },
      })
      expect(first.getBlueprintRevision(process.blueprintId, process.workflows[0].blueprintVersion)?.snapshot).toEqual(blueprint)
      expect(first.getBlueprintRevision(process.blueprintId, process.workflows[1].blueprintVersion)).toBeUndefined()
      expect(() => first.revertBlueprint(blueprint.id, { targetVersion: 6, expectedCurrentVersion: 8, changeReason: 'Unknown earlier blueprint' })).toThrow(expect.objectContaining({ status: 404 }))
      expect(() => first.revertProcess(process.id, { targetVersion: 8, expectedCurrentVersion: 10, changeReason: 'Unknown earlier process' })).toThrow(expect.objectContaining({ status: 404 }))
      const blueprintHistory = first.listBlueprintRevisions(blueprint.id)
      const processHistory = first.listProcessRevisions(process.id)
      first.close()
      const restarted = open([testBlueprint(blueprint.id), testBlueprint('uninstalled-seed')])
      expect(restarted.getRevisionMigration()).toEqual(migration)
      expect(restarted.listBlueprintRevisions(blueprint.id)).toEqual(blueprintHistory)
      expect(restarted.listProcessRevisions(process.id)).toEqual(processHistory)
      expect(restarted.listBlueprints()).toEqual([edited])
      expect(restarted.listProcesses()).toEqual([updated])
      expect(restarted.getBlueprintRevision(blueprint.id, 7)?.snapshot).toEqual(blueprint)
      expect(restarted.getProcessRevision(process.id, 9)?.snapshot).toEqual(process)
      expect(blueprintHistory?.revisions).toHaveLength(2)
      expect(processHistory?.revisions).toHaveLength(2)
      expect(readdirSync(directory).filter(filename => filename.startsWith('blueprints.pre-revisions-'))).toEqual([migration.backupFile])
    })

    it('rolls back a failed backfill and its marker while retaining the backup and original records', () => {
      const { blueprint, process } = installLegacy()
      withDatabase(database => database.prepare('UPDATE process_catalog SET record = ? WHERE id = ?').run(JSON.stringify({ ...process, version: 0 }), process.id))
      expect(() => open()).toThrow()
      withDatabase(database => {
        expect(database.prepare("SELECT name FROM sqlite_master WHERE name IN ('blueprint_revisions', 'process_revisions')").all()).toEqual([])
        expect(database.prepare('SELECT value FROM metadata WHERE key = ?').get('revision-history-migration')).toBeUndefined()
        expect(JSON.parse(database.prepare('SELECT model FROM blueprints WHERE id = ?').get(blueprint.id)!.model as string)).toEqual(blueprint)
        expect(JSON.parse(database.prepare('SELECT record FROM process_catalog WHERE id = ?').get(process.id)!.record as string)).toEqual({ ...process, version: 0 })
        expect(database.prepare('SELECT status FROM jobs WHERE id = ?').get('legacy-job')!.status).toBe('running')
        database.prepare('UPDATE process_catalog SET record = ? WHERE id = ?').run(JSON.stringify(process), process.id)
      })
      expect(readdirSync(directory).filter(filename => filename.startsWith('blueprints.pre-revisions-'))).toHaveLength(1)
      const repaired = open()
      expect(repaired.getBlueprintRevision(blueprint.id, 7)?.snapshot).toEqual(blueprint)
      expect(repaired.getProcessRevision(process.id, 9)?.snapshot).toEqual(process)
    })
  })

  describe('revision pagination', () => {
    it.each(['blueprint', 'process'] as const)('bounds %s pages while retaining global history boundaries', kind => {
      const store = open(getSeedBlueprints())
      let blueprint = store.listBlueprints()[0]
      let process = store.listProcesses()[0]
      for (let version = 2; version <= 102; version += 1) {
        if (kind === 'blueprint') blueprint = store.saveEditedBlueprint({ ...blueprint, name: `Revision ${version}` })
        else process = store.saveProcess({ ...process, name: `Revision ${version}` })
      }
      const id = kind === 'blueprint' ? blueprint.id : process.id
      const history = (limit?: number, offset?: number) => kind === 'blueprint'
        ? store.listBlueprintRevisions(id, limit, offset)!
        : store.listProcessRevisions(id, limit, offset)!
      const first = history()
      expect(first).toMatchObject({
        id, currentVersion: 102, firstAvailableVersion: 1, earlierHistory: 'none',
        page: { limit: 50, offset: 0, total: 102, hasMore: true },
      })
      expect(first.revisions.map(revision => revision.version)).toEqual(Array.from({ length: 50 }, (_, index) => index + 1))
      const maximum = history(100)
      expect(maximum.revisions).toHaveLength(100)
      expect(maximum.page).toEqual({ limit: 100, offset: 0, total: 102, hasMore: true })
      const next = history(undefined, 50)
      expect(next).toMatchObject({ currentVersion: 102, firstAvailableVersion: 1, earlierHistory: 'none', page: { limit: 50, offset: 50, total: 102, hasMore: true } })
      expect(next.revisions.map(revision => revision.version)).toEqual(Array.from({ length: 50 }, (_, index) => index + 51))
      const last = history(50, 100)
      expect(last.revisions.map(revision => revision.version)).toEqual([101, 102])
      expect(last.page).toEqual({ limit: 50, offset: 100, total: 102, hasMore: false })
      const single = history(1, 101)
      expect(single.revisions.map(revision => revision.version)).toEqual([102])
      expect(single.page).toEqual({ limit: 1, offset: 101, total: 102, hasMore: false })
      expect(history(1, 100_000)).toEqual({
        id, currentVersion: 102, firstAvailableVersion: 1, earlierHistory: 'none', revisions: [],
        page: { limit: 1, offset: 100_000, total: 102, hasMore: false },
      })
    })

    it.each([
      [0, 0], [-1, 0], [101, 0], [1.5, 0], [NaN, 0], [Infinity, 0], ['1', 0],
      [1, -1], [1, 100_001], [1, 0.5], [1, NaN], [1, Infinity], [1, '1'],
    ])('rejects invalid pagination (limit %s, offset %s) without coercing selectors', (limit, offset) => {
      const store = open(getSeedBlueprints())
      expect(() => store.listBlueprintRevisions(store.listBlueprints()[0].id, limit as number, offset as number)).toThrow()
      expect(() => store.listProcessRevisions(store.listProcesses()[0].id, limit as number, offset as number)).toThrow()
    })
  })

  describe('revision metadata', () => {
    it('hashes the complete snapshot with canonical object keys while preserving array order', () => {
      const blueprint = testBlueprint()
      const store = open([blueprint])
      const canonical = JSON.stringify(blueprint, (_key: string, value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([first], [second]) => first < second ? -1 : first > second ? 1 : 0))
        : value)
      const original = store.getBlueprintRevision(blueprint.id, 1)!
      expect(original).toMatchObject({
        contentHash: createHash('sha256').update(canonical).digest('hex'), hashAlgorithm: 'sha256', canonicalization: 'sorted-json-v1',
        parentVersion: null, revertedFromVersion: null, authorIdentity: null, origin: 'seed',
      })
      const reordered = JSON.parse(JSON.stringify(blueprint, (_key: string, value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse())
        : value)) as Blueprint
      const other = new BlueprintStore(join(directory, 'reordered'), [reordered])
      stores.push(other)
      expect(other.getBlueprintRevision(blueprint.id, 1)?.contentHash).toBe(original.contentHash)
      const different = new BlueprintStore(join(directory, 'array-order'), [{ ...blueprint, nodes: [...blueprint.nodes].reverse() }])
      stores.push(different)
      expect(different.getBlueprintRevision(blueprint.id, 1)?.contentHash).not.toBe(original.contentHash)
      const reviewed = store.saveEditedBlueprint({ ...blueprint, reviewStatus: 'reviewed' })
      expect(store.getBlueprintRevision(blueprint.id, reviewed.version)).toMatchObject({ origin: 'review', parentVersion: 1 })
      expect(store.getBlueprintRevision(blueprint.id, reviewed.version)?.contentHash).not.toBe(original.contentHash)
      const history = store.listBlueprintRevisions(blueprint.id)!
      expect(history.revisions[0]).not.toHaveProperty('snapshot')
      original.snapshot.name = 'Caller mutation'
      original.snapshot.sources[0].text = 'Caller source mutation'
      history.revisions[0].changeReason = 'Caller metadata mutation'
      expect(store.getBlueprintRevision(blueprint.id, 1)?.snapshot).toEqual(blueprint)
      expect(store.getBlueprintRevision(blueprint.id, 1)?.changeReason).toBe('Installed blueprint seed')
      expect(store.getRevisionMigration().backupFile).toBeNull()
    })

    it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '1'])('never coerces invalid revision selectors: %s', version => {
      const store = open(getSeedBlueprints())
      expect(store.getBlueprintRevision(store.listBlueprints()[0].id, version as number)).toBeUndefined()
      expect(store.getProcessRevision(store.listProcesses()[0].id, version as number)).toBeUndefined()
    })

    it.each(['blueprint_revisions', 'process_revisions'])('enforces write-once rows even for replacement SQL in %s', table => {
      const store = open(getSeedBlueprints())
      store.close()
      withDatabase(database => {
        const rows = database.prepare(`SELECT * FROM ${table} ORDER BY id, version`).all()
        expect(rows.length).toBeGreaterThan(0)
        expect(() => database.exec(`UPDATE ${table} SET snapshot = snapshot`)).toThrow('append-only')
        expect(() => database.exec(`UPDATE ${table} SET metadata = metadata`)).toThrow('append-only')
        expect(() => database.exec(`DELETE FROM ${table}`)).toThrow('append-only')
        expect(() => database.exec(`INSERT OR REPLACE INTO ${table} SELECT * FROM ${table}`)).toThrow('append-only')
        expect(() => database.exec(`INSERT INTO ${table} SELECT * FROM ${table}`)).toThrow('append-only')
        expect(database.prepare(`SELECT * FROM ${table} ORDER BY id, version`).all()).toEqual(rows)
      })
    })
  })

  describe('revision reverts', () => {
    it('appends above the current blueprint head, retains lineage, and requires a fresh review', () => {
      const original: Blueprint = { ...testBlueprint(), reviewStatus: 'reviewed' }
      const store = open([original])
      const edited = store.saveEditedBlueprint({ ...original, name: 'Changed design' })
      const reviewed = store.saveEditedBlueprint({ ...edited, reviewStatus: 'reviewed' })
      const reverted = store.revertBlueprint(original.id, { targetVersion: 1, expectedCurrentVersion: 3, changeReason: ' Restore the baseline ' })
      expect(reverted).toEqual({ ...original, version: 4, reviewStatus: 'draft' })
      expect(store.getBlueprint(original.id)).toEqual(reverted)
      expect(store.getBlueprintRevision(original.id, 1)?.snapshot).toEqual(original)
      expect(store.getBlueprintRevision(original.id, 2)?.snapshot).toEqual(edited)
      expect(store.getBlueprintRevision(original.id, 3)?.snapshot).toEqual(reviewed)
      expect(store.getBlueprintRevision(original.id, 4)).toMatchObject({
        snapshot: reverted, parentVersion: 3, revertedFromVersion: 1, origin: 'revert', authorIdentity: null, changeReason: 'Restore the baseline',
      })
      const history = store.listBlueprintRevisions(original.id)
      expect(history).toMatchObject({ id: original.id, currentVersion: 4, firstAvailableVersion: 1, earlierHistory: 'none' })
      expect(history?.revisions.map(revision => revision.version)).toEqual([1, 2, 3, 4])
      expect(() => store.revertBlueprint(original.id, { targetVersion: 1, expectedCurrentVersion: 3, changeReason: 'Stale revert' })).toThrow(expect.objectContaining({ status: 409, code: 'VERSION_CONFLICT' }))
      expect(store.getBlueprint(original.id)).toEqual(reverted)
      expect(store.listBlueprintRevisions(original.id)).toEqual(history)
      store.close()
      expect(open().getBlueprintRevision(original.id, 4)?.snapshot).toEqual(reverted)
    })

    it('pins process handoffs to two adopted designs and rejects stale, duplicate or cross-company links',()=>{
      const store=open(getSeedBlueprints())
      const [one,two]=store.listProcesses()
      const a=store.saveCompany({name:'North',version:1,entity:''})
      const b=store.saveCompany({name:'South',version:1,entity:''})
      function adopt(c:typeof a,source:typeof one){
        const p=store.adoptProcess({companyId:c.id,companyVersion:c.version,processId:source.id,processVersion:source.version,
          blueprintVersion:store.getBlueprint(source.blueprintId)!.version,owner:'Buyer',reviewer:'Lead',metric:'Hours',
          goal:'Fewer delays',today:'',changes:'',direction:'reduce'})
        return {process:p.id,processVersion:p.version,blueprint:p.blueprintId,blueprintVersion:store.getBlueprint(p.blueprintId)!.version}
      }
      const from=adopt(a,one),to=adopt(a,two),other=adopt(b,two)
      const record={companyVersion:a.version,from,to,output:'Receipt details'}
      const save={action:'save',revision:0,record}
      for(const patch of [{to:other},{to:from},{companyVersion:100},{from:{...from,processVersion:70}},
        {to:{...to,blueprintVersion:99}},{output:'https://invalid.example'},{output:' '}])
        expect(()=>store.changeProcessHandoff(a.id,{...save,record:{...record,...patch}})).toThrow()
      const first=store.changeProcessHandoff(a.id,save)
      expect(first.items).toHaveLength(1)
      expect(store.processHandoffs(b.id).items).toEqual([])
      const replace=first.items[0].id
      expect(()=>store.changeProcessHandoff(a.id,{...save,revision:1})).toThrow()
      expect(()=>store.changeProcessHandoff(a.id,{...save,replace})).toThrow()
      expect(()=>store.changeProcessHandoff(a.id,{...save,replace,revision:1,record:{...record,from:to,to:from}})).toThrow()
      const second=store.changeProcessHandoff(a.id,{...save,revision:1,replace,record:{...record,output:'Matched receipt'}})
      expect(second.items[0]).toMatchObject({id:replace,output:'Matched receipt'})
      store.close()
      const reopened=open()
      expect(reopened.processHandoffs(a.id)).toEqual(second)
      expect(reopened.changeProcessHandoff(a.id,{action:'remove',revision:2,id:replace}).items).toEqual([])
    })

    it('keeps local assets distinct, scoped and independent of deployment across restarts',()=>{
      const store=open(getSeedBlueprints())
      const [source]=store.listProcesses()
      function setup(name:string){
        const c=store.saveCompany({name,version:1,entity:''})
        const p=store.adoptProcess({companyId:c.id,companyVersion:1,processId:source.id,processVersion:source.version,blueprintVersion:1,
          owner:'Buyer',reviewer:'Lead',metric:'Hours',goal:'Fewer delays',today:'',changes:'',direction:'reduce'})
        const b=store.getBlueprint(p.blueprintId)!
        return {company:c.id,companyVersion:c.version,process:p.id,processVersion:p.version,blueprint:b.id,
          blueprintVersion:b.version,step:b.nodes[0].id,owner:name+' buyer',responsibility:'Check receipts',goal:name+' target'}
      }
      const north=setup('North'),south=setup('South')
      const asset={kind:'Agent',name:'Supplier review',provider:'Partner',technicalOwner:'Operations',environment:'Test'}
      for(const patch of [{token:'x'},{environment:'https://private.example'},{name:'password=private'}])
        expect(()=>store.changeAsset({action:'add',asset:{...asset,...patch},revision:0})).toThrow()
      const first=store.changeAsset({revision:0,action:'add',asset}).items[0]
      const second=store.changeAsset({revision:1,action:'add',asset}).items[1]
      expect(first.id).not.toBe(second.id)
      const link={revision:2,action:'link',id:first.id,use:north}
      for(const patch of [{company:south.company},{step:'unknown'},{companyVersion:99},{blueprint:south.blueprint},{processVersion:99}])
        expect(()=>store.changeAsset({...link,use:{...north,...patch}})).toThrow()
      const saved=store.changeAsset(link).items[0].uses[0]
      expect(()=>store.changeAsset({...link,use:south})).toThrow()
      expect(()=>store.changeAsset({...link,revision:3})).toThrow()
      expect(()=>store.changeAsset({...link,revision:3,use:south,replace:saved.id})).toThrow()
      store.changeAsset({...link,revision:3,use:south})
      const impacts=()=>store.checkAdopters(source.id).rows.find(r=>r.company===north.company)?.impact?.existing
      expect(impacts()).toMatchObject([{owner:'North buyer',name:'Supplier review'}])
      expect(JSON.stringify(impacts())).not.toContain('South')
      const current=store.saveProcess({...store.getProcess(north.process)!,name:'New process label'})
      expect(impacts()).toMatchObject([{reason:'Review assignment in Existing assets'}])
      expect(JSON.stringify(impacts())).not.toContain('North buyer')
      const review={...link,revision:4,replace:saved.id}
      expect(()=>store.changeAsset(review)).toThrow()
      const updated=store.changeAsset({...review,use:{...north,processVersion:current.version,step:undefined}})
      expect(updated.items[0].uses[0].step).toBeUndefined()
      expect(impacts()).toMatchObject([{step:'Whole process',owner:'North buyer'}])
      expect(()=>store.changeAsset({revision:5,action:'forget',id:first.id})).toThrow()
      store.close()
      const next=open()
      expect(next.existingAssets()).toEqual(updated)
      const after=next.changeAsset({revision:5,action:'unlink',id:first.id,link:saved.id})
      expect(after.items[0].uses).toMatchObject([south])
      expect(next.changeAsset({revision:6,action:'forget',id:second.id}).items).toEqual([after.items[0]])
      expect(next.getProcess(north.process)).toEqual(current)
    })

    it('pins owner-described handoffs to one company process revision without copying Studio bindings',()=>{
      const store=open(getSeedBlueprints())
      const [source]=store.listProcesses()
      const c=store.saveCompany({name:'North',version:1,entity:''})
      const local=store.adoptProcess({companyId:c.id,companyVersion:1,processId:source.id,processVersion:source.version,blueprintVersion:1,
        owner:'Buyer',reviewer:'Lead',metric:'Hours',goal:'Fewer delays',today:'',changes:'',direction:'reduce'})
      const p=store.saveProcess({...local,workflows:[{name:'Review',url:TEST_WORKFLOW_URL,linkedAt:new Date().toISOString(),
        verification:'user-linked',lifecycle:'draft',blueprintVersion:1}]})
      const asset={kind:'Agent',name:'Supplier review',provider:'Partner',technicalOwner:'Operations',environment:'Test'}
      const agent=store.changeAsset({revision:0,action:'add',asset}).items[0]
      const task=store.changeAsset({revision:1,action:'add',asset:{...asset,kind:'Cowork task'}}).items[1]
      const handoff={index:0,linkedAt:p.workflows[0].linkedAt,direction:'agent-starts'}
      const use={company:c.id,companyVersion:c.version,process:p.id,processVersion:p.version,blueprint:p.blueprintId,
        blueprintVersion:1,owner:'Buyer',responsibility:'Check receipts',goal:'Shorter delays',handoff}
      const link={action:'link',revision:2,id:agent.id,use}
      for(const patch of [{index:1},{direction:'starts-task'},{linkedAt:'2000-01-01T00:00:00Z'},{url:TEST_WORKFLOW_URL}])
        expect(()=>store.changeAsset({...link,use:{...use,handoff:{...handoff,...patch}}})).toThrow()
      expect(()=>store.changeAsset({...link,id:task.id})).toThrow()
      const saved=store.changeAsset(link).items[0].uses[0]
      const list=store.changeAsset({...link,revision:3,id:task.id,use:{...use,handoff:{...handoff,direction:'starts-task'}}})
      expect(JSON.stringify(list)).not.toContain(TEST_WORKFLOW_URL)
      store.close()
      const again=open()
      expect(again.existingAssets()).toEqual(list)
      const identity=studioWorkflowIdentity(TEST_WORKFLOW_URL)!
      const target={...identity,linkedAt:handoff.linkedAt,company:c.id,companyVersion:c.version,process:p.id,
        processVersion:p.version,blueprint:p.blueprintId,blueprintVersion:1}
      const map={...identity,start:{kind:'manual' as const,checkedAt:handoff.linkedAt,agents:0,financeReads:0,erpMcp:0},
        steps:[{id:1,label:'Choose',role:'Decision' as const,after:[]},
          {id:2,label:'Prepare',role:'Connector' as const,after:[],parent:1,branch:'Yes'}]}
      const first=again.saveWorkflowBaseline(target,map,null)
      const pin={action:'task-step',revision:4,id:task.id,link:list.items[1].uses[0].id,value:{snapshot:first.id,step:2}}
      for(const patch of [{link:saved.id,id:agent.id},{value:{...pin.value,step:1}},{value:{...pin.value,step:3}},
        {value:{...pin.value,snapshot:crypto.randomUUID()}},{revision:3}])
        expect(()=>again.changeAsset({...pin,...patch})).toThrow()
      expect(again.changeAsset(pin).items[1].uses[0].taskStep).toEqual(pin.value)
      again.close()
      const reopened=open()
      expect(reopened.existingAssets().items[1].uses[0].taskStep).toEqual(pin.value)
      const newer=reopened.saveWorkflowBaseline(target,map,first.id)
      expect(()=>reopened.changeAsset({...pin,revision:5})).toThrow()
      reopened.changeAsset({...pin,revision:5,value:{snapshot:newer.id,step:2}})
      expect(reopened.changeAsset({...pin,revision:6,value:null}).items[1]).toEqual(list.items[1])
      const caller={action:'agent-step',revision:7,id:agent.id,link:saved.id,value:{snapshot:newer.id,step:2}}
      expect(()=>reopened.changeAsset(caller)).toThrow()
      const external={...link,replace:saved.id,revision:7,use:{...use,handoff:{...handoff,direction:'calls-agent'}}}
      const assignment=reopened.changeAsset(external).items[0].uses[0]
      const calls={...map,steps:[...map.steps,
        {id:3,label:'Prepare',role:'Inline agent' as const,after:[]},
        {id:4,label:'Prepare',role:'Agent call and wait' as const,after:[]}]}
      const latest=reopened.saveWorkflowBaseline(target,calls,newer.id)
      const reference={...caller,revision:8,value:{snapshot:latest.id,step:4}}
      for(const step of [1,2,3,5])
        expect(()=>reopened.changeAsset({...reference,value:{snapshot:latest.id,step}})).toThrow()
      expect(()=>reopened.changeAsset({...reference,action:'task-step'})).toThrow()
      expect(()=>reopened.changeAsset({...pin,revision:8,action:'agent-step',value:reference.value})).toThrow()
      expect(reopened.changeAsset(reference).items[0].uses[0]).toEqual({...assignment,agentStep:reference.value})
      reopened.saveWorkflowBaseline(target,calls,latest.id)
      expect(()=>reopened.changeAsset({...reference,revision:9})).toThrow()
      expect(reopened.changeAsset({...external,revision:9}).items[0].uses[0]).toEqual(assignment)
      const current=reopened.saveProcess({...p,workflows:[]})
      expect(()=>reopened.changeAsset({...link,replace:saved.id,revision:10,use:{...use,processVersion:current.version}})).toThrow()
      expect(reopened.changeAsset({action:'unlink',revision:10,id:agent.id,link:saved.id}).items[1]).toEqual(list.items[1])
    })

    it('reopens company maps offline, keeps old revisions and removes only the unlinked copy',()=>{
      const store=open(getSeedBlueprints())
      const [source]=store.listProcesses()
      const environmentId='00000000-0000-4000-8000-000000000001'
      const workflowId='00000000-0000-4000-8000-000000000002'
      const map={environmentId,workflowId,start:{kind:'manual' as const,agents:0,financeReads:0,erpMcp:0,checkedAt:new Date().toISOString()},
        steps:[{id:1,label:'Check receipts',role:'Action' as const,after:[]}]}
      function add(name:string) {
        const c=store.saveCompany({name,version:1,entity:''})
        const local=store.adoptProcess({companyId:c.id,companyVersion:1,processId:source.id,processVersion:source.version,blueprintVersion:1,
          owner:'Buyer',reviewer:'Lead',metric:'Hours',goal:'Fewer delays',today:'',changes:'',direction:'reduce'})
        const p=store.saveProcess({...local,workflows:[{name:'Review',url:TEST_WORKFLOW_URL,linkedAt:new Date().toISOString(),
          verification:'user-linked',lifecycle:'draft',blueprintVersion:1}]})
        const target={company:c.id,companyVersion:c.version,process:p.id,processVersion:p.version,blueprint:p.blueprintId,
          blueprintVersion:1,environmentId,workflowId,linkedAt:p.workflows[0].linkedAt}
        return {target,p,row:store.saveWorkflowBaseline(target,map,null)}
      }
      const north=add('North'),south=add('South')
      for(const patch of [{company:south.target.company},{companyVersion:2},{blueprintVersion:2},{processVersion:3},
        {linkedAt:'2025-01-01T00:00:00Z'},{workflowId:environmentId}])
        expect(()=>store.workflowBaselines({...north.target,...patch})).toThrow()
      expect(()=>store.saveWorkflowBaseline(north.target,{...map,workflowId:environmentId},north.row.id)).toThrow()
      const input={target:north.target,latest:north.row.id,step:1,revision:0,
        value:{role:'Buyer',note:'Check with supplier',status:'question'}}
      for(const changes of [{step:99},{target:south.target},{value:{...input.value,role:'test@example.com'}},
        {value:{...input.value,status:'observed'}},{revision:2}])
        expect(()=>store.reviewMapHandoff({...input,...changes})).toThrow()
      const reviewed=store.reviewMapHandoff(input)
      expect(reviewed.map).toEqual(north.row.map)
      expect(reviewed.review?.items[0]).toMatchObject(input.value)
      expect(()=>store.reviewMapHandoff(input)).toThrow()
      expect(()=>store.forgetWorkflowBaselines(input.target,input.latest)).toThrow()
      const confirmed=store.reviewMapHandoff({...input,revision:1,value:{...input.value,status:'confirmed'}})
      expect(confirmed.review?.items).toHaveLength(1)
      expect(store.workflowBaselines(south.target)[0].review).toBeUndefined()
      const next=store.saveProcess({...north.p,ownerRole:'Review lead'})
      const current={...north.target,processVersion:next.version}
      expect(()=>store.saveWorkflowBaseline(north.target,map,north.row.id)).toThrow()
      expect(()=>store.reviewMapHandoff({...input,target:current,revision:2})).toThrow()
      const second=store.saveWorkflowBaseline(current,map,north.row.id)
      expect(second.review).toBeUndefined()
      store.close()
      const reopened=open(getSeedBlueprints())
      expect(reopened.workflowBaselines(current)).toEqual([second,confirmed])
      expect(reopened.workflowMapIndex(current.company)).toEqual([{target:current,checkedAt:map.start.checkedAt,steps:map.steps.length}])
      expect(()=>reopened.workflowMapIndex('all')).toThrow()
      expect(()=>reopened.forgetWorkflowBaselines(current,north.row.id)).toThrow()
      reopened.saveProcess({...next,workflows:[]})
      expect(reopened.workflowBaselines(south.target)).toEqual([south.row])
      expect(reopened.workflowMapIndex(current.company)).toEqual([])
      expect(reopened.workflowMapIndex(south.target.company)).toHaveLength(1)
      reopened.close()
      expect(withDatabase(db=>db.prepare('SELECT count(*) AS n FROM workflow_baselines').get()?.n)).toBe(1)
    })

    it('retains local workflow purpose per process and checks steps against the receiving blueprint', () => {
      const store = open(getSeedBlueprints())
      const [p, other] = store.listProcesses()
      const b = store.getBlueprint(p.blueprintId)!
      const context = {stepId:b.nodes[1].id, trigger:'finance' as const, cowork:'Draft review', skill:'Match lines', agent:'AP reviewer'}
      const link = {name:'Existing workflow', url:TEST_WORKFLOW_URL, linkedAt:new Date().toISOString(),
        lifecycle:'unknown' as const, verification:'user-linked' as const, blueprintVersion:b.version, context}
      expect(() => store.saveProcess({...p,workflows:[{...link,context:{...context,stepId:'missing-step'}}]})).toThrow()
      const saved = store.saveProcess({...p,workflows:[link]})
      expect(store.getProcess(p.id)?.workflows[0].context).toEqual(context)
      const second=store.saveProcess({...other,workflows:[{...link,context:{trigger:'agent'}}]})
      expect(second.workflows[0].context).toEqual({trigger:'agent'})
      store.saveProcess({...saved,workflows:[]})
      expect(store.getProcess(other.id)?.workflows[0].context).toEqual({trigger:'agent'})
    })

    it('reviews an old owner mapping once against the exact company, process and blueprint',()=>{
      const store=open(getSeedBlueprints())
      const [p]=store.listProcesses()
      const b=store.getBlueprint(p.blueprintId)!
      const previous=store.saveProcess({...p,workflows:[{name:'Discrepancy brief',url:TEST_WORKFLOW_URL,
        linkedAt:new Date().toISOString(),lifecycle:'published',verification:'user-linked',blueprintVersion:b.version,
        serviceRevision:'earlier',context:{stepId:b.nodes[0].id,cowork:'Earlier task'}}]})
      store.saveEditedBlueprint({...b,summary:'Separate review'})
      const review={company:'shared',process:p.id,processVersion:previous.version,blueprint:b.id,
        previous:b.version,current:b.version+1,url:TEST_WORKFLOW_URL,step:b.nodes[1].id,
        description:{cowork:'Updated task',trigger:'agent',caller:'Initiating agent'}}
      for(const patch of [{company:'other'},{processVersion:p.version},{current:b.version},{previous:0},
        {step:'removed'},{step:undefined},{description:{stepId:'injected'}},
        {description:{trigger:'manual',caller:'Agent'}},{description:{caller:'Agent'}},{verification:'service-verified'},
        {url:'other'},{blueprint:'other'}]) expect(()=>store.reviewWorkflowLink({...review,...patch})).toThrow()
      expect(store.getProcess(p.id)).toEqual(previous)
      const updated=store.reviewWorkflowLink(review)
      expect(updated.workflows).toEqual([{name:'Discrepancy brief',url:TEST_WORKFLOW_URL,
        linkedAt:previous.workflows[0].linkedAt,lifecycle:'unknown',verification:'user-linked',blueprintVersion:b.version+1,
        context:{...review.description,stepId:review.step}}])
      expect(store.getProcessRevision(p.id,previous.version)?.snapshot).toEqual(previous)
      expect(()=>store.reviewWorkflowLink(review)).toThrow()
      store.saveEditedBlueprint({...store.getBlueprint(b.id)!,summary:'Second review'})
      const whole=store.reviewWorkflowLink({...review,previous:review.current,current:review.current+1,
        processVersion:updated.version,step:null,description:{}})
      expect(whole.workflows[0].context).toBeUndefined()
    })

    it('restores removed links without recreating historical native verification', () => {
      const store = open(getSeedBlueprints())
      const original = store.listProcesses()[2]
      const job = store.createStudioDraft(buildStudioDraftPlan(original, store.getBlueprint(original.blueprintId)!))
      store.updateStudioDraft(job.id, { status: 'running', workflowUrl: TEST_WORKFLOW_URL })
      store.completeStudioDraft(job.id, 'Verified draft', TEST_WORKFLOW_URL)
      const linked = store.getProcess(original.id)!
      const removed = store.saveProcess({ ...linked, workflows: [], ownerRole: 'Changed owner' })
      const startedAt = Date.now()
      const reverted = store.revertProcess(original.id, { targetVersion: linked.version, expectedCurrentVersion: removed.version, changeReason: 'Restore earlier process' })
      expect(reverted).toMatchObject({ version: 4, ownerRole: original.ownerRole })
      expect(reverted.workflows[0]).toMatchObject({ verification: 'user-linked', lifecycle: 'unknown', blueprintVersion: 1, url: TEST_WORKFLOW_URL })
      expect(Date.parse(reverted.workflows[0].linkedAt)).toBeGreaterThanOrEqual(startedAt)
      expect(store.getProcessRevision(original.id, 1)?.snapshot).toEqual(original)
      expect(store.getProcessRevision(original.id, 2)).toMatchObject({ snapshot: linked, origin: 'native-link', parentVersion: 1 })
      expect(store.getProcessRevision(original.id, 3)?.snapshot).toEqual(removed)
      expect(store.getProcessRevision(original.id, 4)).toMatchObject({ snapshot: reverted, origin: 'revert', parentVersion: 3, revertedFromVersion: 2, authorIdentity: null })
      const history = store.listProcessRevisions(original.id)
      expect(() => store.revertProcess(original.id, { targetVersion: 2, expectedCurrentVersion: 2, changeReason: 'Uses the target instead of the current version' })).toThrow(expect.objectContaining({ status: 409, code: 'VERSION_CONFLICT' }))
      expect(store.getProcess(original.id)).toEqual(reverted)
      expect(store.listProcessRevisions(original.id)).toEqual(history)
      expect(store.getStudioDraft(job.id)?.status).toBe('succeeded')
      store.close()
      const restarted = open(getSeedBlueprints())
      expect(restarted.getProcess(original.id)).toEqual(reverted)
      expect(restarted.getProcessRevision(original.id, 2)?.snapshot.workflows[0].verification).toBe('browser-verified')
    })

    it('preserves an identical currently retained verification without manufacturing a new one', () => {
      const store = open(getSeedBlueprints())
      const original = store.listProcesses()[2]
      const job = store.createStudioDraft(buildStudioDraftPlan(original, store.getBlueprint(original.blueprintId)!))
      store.updateStudioDraft(job.id, { status: 'running', workflowUrl: TEST_WORKFLOW_URL })
      store.completeStudioDraft(job.id, 'Verified draft', TEST_WORKFLOW_URL)
      const linked = store.getProcess(original.id)!
      store.saveProcess({ ...linked, ownerRole: 'Changed owner' })
      const reverted = store.revertProcess(original.id, { targetVersion: 2, expectedCurrentVersion: 3, changeReason: 'Restore owner' })
      expect(reverted).toEqual({ ...linked, version: 4 })
      expect(() => store.saveProcess({ ...reverted, workflows: [{ ...reverted.workflows[0], lifecycle: 'published' }] })).toThrow('user-linked')
    })

    it.each([
      { targetVersion: 0, expectedCurrentVersion: 1, changeReason: 'Invalid target' },
      { targetVersion: 1.5, expectedCurrentVersion: 1, changeReason: 'Fractional target' },
      { targetVersion: '1', expectedCurrentVersion: 1, changeReason: 'Coerced target' },
      { targetVersion: 1, expectedCurrentVersion: 0, changeReason: 'Invalid current' },
      { targetVersion: 1, expectedCurrentVersion: Number.MAX_SAFE_INTEGER + 1, changeReason: 'Unsafe current' },
      { targetVersion: 1, expectedCurrentVersion: 1, changeReason: ' ' },
      { targetVersion: 1, expectedCurrentVersion: 1, changeReason: 'x'.repeat(501) },
      { targetVersion: 1, expectedCurrentVersion: 1, changeReason: 'Forged actor', authorIdentity: 'administrator' },
      { targetVersion: 1, expectedCurrentVersion: 1, changeReason: 'Forged origin', origin: 'native-link' },
      { targetVersion: 1, expectedCurrentVersion: 1, changeReason: 'Forged verification', verification: 'browser-verified' },
      { targetVersion: 1, changeReason: 'Missing current version' },
    ])('rejects invalid or caller-forged revert metadata: %j', request => {
      const store = open(getSeedBlueprints())
      const blueprint = store.listBlueprints()[0]
      const process = store.listProcesses()[0]
      const blueprintHistory = store.listBlueprintRevisions(blueprint.id)
      const processHistory = store.listProcessRevisions(process.id)
      expect(() => store.revertBlueprint(blueprint.id, request)).toThrow(expect.objectContaining({ status: 422 }))
      expect(() => store.revertProcess(process.id, request)).toThrow(expect.objectContaining({ status: 422 }))
      expect(store.getBlueprint(blueprint.id)).toEqual(blueprint)
      expect(store.getProcess(process.id)).toEqual(process)
      expect(store.listBlueprintRevisions(blueprint.id)).toEqual(blueprintHistory)
      expect(store.listProcessRevisions(process.id)).toEqual(processHistory)
    })

    it('rejects missing identities and exact target versions without falling back to the current record', () => {
      const store = open(getSeedBlueprints())
      const blueprint = store.listBlueprints()[0]
      const process = store.listProcesses()[0]
      const request = { targetVersion: 2, expectedCurrentVersion: 1, changeReason: 'Unavailable target' }
      expect(() => store.revertBlueprint(blueprint.id, request)).toThrow(expect.objectContaining({ status: 404 }))
      expect(() => store.revertProcess(process.id, request)).toThrow(expect.objectContaining({ status: 404 }))
      expect(() => store.revertBlueprint('missing', request)).toThrow(expect.objectContaining({ status: 404 }))
      expect(() => store.revertProcess('missing', request)).toThrow(expect.objectContaining({ status: 404 }))
      expect(store.listBlueprintRevisions('missing')).toBeUndefined()
      expect(store.listProcessRevisions('missing')).toBeUndefined()
      expect(store.getBlueprint(blueprint.id)).toEqual(blueprint)
      expect(store.getProcess(process.id)).toEqual(process)
    })
  })

  describe('process catalog', () => {
    it('links only a completed owned draft, preserves verification on edits, and retains interrupted URLs', () => {
      const store = open(getSeedBlueprints())
      const process = store.listProcesses()[2]
      const plan = buildStudioDraftPlan(process, store.getBlueprint(process.blueprintId)!)
      const job = store.createStudioDraft(plan)
      expect(store.studioPendingCount()).toBe(1)
      expect(() => store.completeStudioDraft(job.id, plan.name, TEST_WORKFLOW_URL)).toThrow()
      store.updateStudioDraft(job.id, { status: 'running', workflowUrl: TEST_WORKFLOW_URL })
      expect(store.completeStudioDraft(job.id, plan.name, TEST_WORKFLOW_URL).status).toBe('succeeded')
      const mapped = store.getProcess(process.id)!
      expect(mapped.workflows[0]).toMatchObject({ verification: 'browser-verified', lifecycle: 'draft', blueprintVersion: 1 })
      expect(store.saveProcess({ ...mapped, ownerRole: 'New owner' }).workflows).toEqual(mapped.workflows)
      expect(() => store.saveProcess({ ...store.getProcess(process.id), workflows: [{ ...mapped.workflows[0], lifecycle: 'published' }] })).toThrow('user-linked')
      const interrupted = store.createStudioDraft(plan)
      store.updateStudioDraft(interrupted.id, { status: 'running', workflowUrl: TEST_WORKFLOW_URL })
      store.close()
      const restarted = open(getSeedBlueprints())
      expect(restarted.getStudioDraft(interrupted.id)).toMatchObject({ status: 'failed', workflowUrl: TEST_WORKFLOW_URL, stage: 'Interrupted by restart' })
      expect(restarted.studioPendingCount()).toBe(0)
    })

    it('records the revision of a verified draft only for a draft that is still at the revision that was named (#119)', () => {
      const store = open(getSeedBlueprints())
      const process = store.listProcesses()[2]
      const plan = buildStudioDraftPlan(process, store.getBlueprint(process.blueprintId)!)
      const job = store.createStudioDraft(plan)
      store.updateStudioDraft(job.id, { status: 'running', workflowUrl: TEST_WORKFLOW_URL })
      const linked = store.completeServiceVerifiedDraft({ jobId: job.id, name: plan.name, url: TEST_WORKFLOW_URL, serviceRevision: 'rev-1', ownedFieldsHash: 'a'.repeat(64) }).process
      const identity = studioWorkflowIdentity(TEST_WORKFLOW_URL)!
      const record = (previousRevision: string, serviceRevision: string, workflowId = identity.workflowId) => store.recordStudioDraftRevision({
        processId: process.id, environmentId: identity.environmentId, workflowId, previousRevision, serviceRevision,
      })

      // Only the revision on the link changes, and the history says what happened.
      const moved = record('rev-1', 'rev-2')
      expect(moved.version).toBe(linked.version + 1)
      expect(moved.workflows[0]).toEqual({ ...linked.workflows[0], serviceRevision: 'rev-2' })
      expect(store.getProcessRevision(process.id, moved.version)).toMatchObject({ origin: 'native-link', parentVersion: linked.version, changeReason: expect.stringContaining('(rev rev-1 to rev-2)') })

      // The revision that it was at before is a conflict, and a revision that is on record already changes nothing.
      expect(() => record('rev-1', 'rev-3')).toThrow(expect.objectContaining({ status: 409, code: 'VERSION_CONFLICT' }))
      expect(record('rev-2', 'rev-2')).toEqual(moved)
      expect(store.getProcess(process.id)).toEqual(moved)

      // A link that a person typed in, a workflow that is not linked and a published workflow have no draft revision to record.
      const typedUrl = TEST_WORKFLOW_URL.replace(identity.workflowId, '55555555-5555-4555-8555-555555555555')
      const typed = store.saveProcess({
        ...moved,
        workflows: [...moved.workflows, { name: 'Typed link', url: typedUrl, blueprintVersion: moved.workflows[0].blueprintVersion, linkedAt: new Date().toISOString(), lifecycle: 'draft', verification: 'user-linked' }],
      })
      expect(() => record('rev-2', 'rev-3', '55555555-5555-4555-8555-555555555555')).toThrow(expect.objectContaining({ status: 422 }))
      expect(() => record('rev-2', 'rev-3', '66666666-6666-4666-8666-666666666666')).toThrow(expect.objectContaining({ status: 422 }))
      const published = store.markStudioWorkflowPublished({ processId: process.id, environmentId: identity.environmentId, workflowId: identity.workflowId, serviceRevision: 'rev-2' })
      expect(() => record('rev-2', 'rev-3')).toThrow(expect.objectContaining({ status: 422 }))
      expect(store.getProcess(process.id)).toEqual(published)
      expect(published.version).toBe(typed.version + 1)
    })

    it('retains a created draft without overwriting a process edited during authoring', () => {
      const store = open(getSeedBlueprints())
      const process = store.listProcesses()[2]
      const job = store.createStudioDraft(buildStudioDraftPlan(process, store.getBlueprint(process.blueprintId)!))
      store.updateStudioDraft(job.id, { status: 'running', workflowUrl: TEST_WORKFLOW_URL })
      const edited = store.saveProcess({ ...process, ownerRole: 'Changed during authoring' })
      expect(() => store.completeStudioDraft(job.id, 'New workflow', TEST_WORKFLOW_URL)).toThrow('changed')
      expect(store.getProcess(process.id)).toEqual(edited)
      expect(store.getStudioDraft(job.id)?.workflowUrl).toBe(TEST_WORKFLOW_URL)
    })

    function process(id = 'process-test'): ManagedProcess {
      return {
        id, version: 1, name: 'Request review', businessArea: 'Operations', ownerRole: 'Reviewer', blueprintId: 'test-blueprint',
        outcome: { description: 'Prepare complete requests for review.', metric: 'Time to a review-ready request', direction: 'reduce' },
        workflows: [{ name: 'Request workflow', url: TEST_WORKFLOW_URL, blueprintVersion: 1, linkedAt: '2000-01-01T00:00:00.000Z', lifecycle: 'unknown', verification: 'user-linked' }],
      }
    }

    it('seeds only installed curated blueprints once and preserves process edits across restart', () => {
      const seeds = ['quality-hold-recovery', 'invoice-exception-triage', 'employee-equipment-request'].map(id => testBlueprint(id))
      const first = open(seeds)
      expect(first.listProcesses()).toEqual(initialProcessCatalog(seeds))
      expect(first.listProcesses().every(record => record.workflows.length === 0)).toBe(true)
      const edited = first.saveProcess({ ...first.listProcesses()[0], ownerRole: 'Process lead' })
      expect(edited.version).toBe(2)
      first.close()
      const restarted = open([...seeds.map(blueprint => ({ ...blueprint, name: 'New seed name' })), testBlueprint('another-blueprint')])
      expect(restarted.getProcess(edited.id)).toEqual(edited)
      expect(restarted.listProcesses()).toHaveLength(3)
      expect(restarted.listBlueprints()).toEqual(seeds)
    })

    it('creates and updates records without altering blueprints and stamps new links on the server', () => {
      const first = open()
      const input = process()
      const startedAt = Date.now()
      const saved = first.saveProcess(input)
      expect(saved).toMatchObject({ id: input.id, version: 1 })
      expect(Date.parse(saved.workflows[0].linkedAt)).toBeGreaterThanOrEqual(startedAt)
      expect(Date.parse(saved.workflows[0].linkedAt)).toBeLessThanOrEqual(Date.now())
      expect(input.workflows[0].linkedAt).toBe('2000-01-01T00:00:00.000Z')
      const updated = first.saveProcess({ ...saved, name: 'Managed request review', workflows: [{ ...saved.workflows[0], linkedAt: input.workflows[0].linkedAt, lifecycle: 'draft' }] })
      expect(updated).toMatchObject({ id: input.id, version: 2, name: 'Managed request review' })
      expect(updated.workflows[0]).toMatchObject({ linkedAt: saved.workflows[0].linkedAt, lifecycle: 'draft', verification: 'user-linked' })
      expect(first.listBlueprints()).toEqual([testBlueprint()])
      first.close()
      const restarted = open()
      expect(restarted.getProcess(input.id)).toEqual(updated)
      expect(restarted.listProcesses()).toEqual([updated])
      expect(restarted.listBlueprints()).toEqual([testBlueprint()])
      expect(restarted.getProcessRevision(input.id, 1)?.snapshot).toEqual(saved)
      expect(restarted.getProcessRevision(input.id, 2)?.snapshot).toEqual(updated)
    })

    it('retains old blueprint references and reports drift after an independent blueprint edit', () => {
      const store = open()
      const saved = store.saveProcess(process())
      const blueprint = store.saveEditedBlueprint({ ...testBlueprint(), name: 'Updated blueprint' })
      expect(workflowAlignment(blueprint, saved.workflows[0])).toBe('blueprint-changed')
      expect(store.getProcess(saved.id)).toEqual(saved)
      expect(store.saveProcess({ ...saved, ownerRole: 'New reviewer' }).workflows[0].blueprintVersion).toBe(1)
      expect(store.getBlueprintRevision(saved.blueprintId, saved.workflows[0].blueprintVersion)?.snapshot).toEqual(testBlueprint())
    })

    it('rejects stale versions without replacing saved edits', () => {
      const store = open()
      const saved = store.saveProcess(process())
      const updated = store.saveProcess({ ...saved, ownerRole: 'Process lead' })
      const history = store.listProcessRevisions(saved.id)
      expect(() => store.saveProcess({ ...saved, ownerRole: 'Stale owner' })).toThrow(expect.objectContaining({ status: 409, code: 'VERSION_CONFLICT' }))
      expect(store.getProcess(saved.id)).toEqual(updated)
      expect(store.listProcessRevisions(saved.id)).toEqual(history)
    })

    it('allows a shared workflow across processes and multiple distinct links in one process', () => {
      const store = open()
      const first = store.saveProcess(process())
      const second = store.saveProcess(process('process-second'))
      expect(second.workflows[0].url).toBe(first.workflows[0].url)
      const additional = { ...first.workflows[0], name: 'Another request workflow', url: TEST_WORKFLOW_URL.replace(/2$/, '3') }
      expect(store.saveProcess({ ...first, workflows: [...first.workflows, additional] }).workflows).toHaveLength(2)
    })

    it.each([
      ['unknown blueprint', (record: ManagedProcess) => ({ ...record, blueprintId: 'missing' })],
      ['invalid creation version', (record: ManagedProcess) => ({ ...record, version: 2 })],
      ['future blueprint version', (record: ManagedProcess) => ({ ...record, workflows: [{ ...record.workflows[0], blueprintVersion: 2 }] })],
      ['nonpositive blueprint version', (record: ManagedProcess) => ({ ...record, workflows: [{ ...record.workflows[0], blueprintVersion: 0 }] })],
      ['unsafe URL', (record: ManagedProcess) => ({ ...record, workflows: [{ ...record.workflows[0], url: 'javascript:alert(1)' }] })],
      ['URL with secret query', (record: ManagedProcess) => ({ ...record, workflows: [{ ...record.workflows[0], url: `${TEST_WORKFLOW_URL}?token=not-a-real-token` }] })],
      ['forged browser verification', (record: ManagedProcess) => ({ ...record, workflows: [{ ...record.workflows[0], verification: 'browser-verified' }] })],
      ['duplicate workflow', (record: ManagedProcess) => ({ ...record, workflows: [record.workflows[0], { ...record.workflows[0], url: record.workflows[0].url.replace('.preview.', '.') }] })],
      ['measured outcome', (record: ManagedProcess) => ({ ...record, outcome: { ...record.outcome, measuredSavings: 1000 } })],
      ['execution claim', (record: ManagedProcess) => ({ ...record, workflows: [{ ...record.workflows[0], executed: true }] })],
    ])('rejects %s without persisting a record', (_label, change) => {
      const store = open()
      expect(() => store.saveProcess(change(process()))).toThrow(expect.objectContaining({ status: 422, code: 'INVALID_REQUEST' }))
      expect(store.listProcesses()).toEqual([])
      expect(store.listBlueprints()).toEqual([testBlueprint()])
      expect(store.listProcessRevisions('process-test')).toBeUndefined()
    })

    it('does not reseed or import later generated blueprints after an empty initial install', () => {
      const first = open([])
      const job = first.createJob(testRequest())
      first.startJob(job.id)
      first.completeJob(job.id, testBlueprint('quality-hold-recovery'))
      first.close()
      const restarted = open()
      expect(restarted.listProcesses()).toEqual([])
      expect(restarted.listBlueprints()).toHaveLength(1)
    })
  })

  it('installs seeds once and retains edits and explicit same-content review across restart', () => {
    const first = open()
    const edited = first.saveEditedBlueprint({ ...testBlueprint(), name: 'Edited process', reviewStatus: 'reviewed' })
    expect(edited).toMatchObject({ version: 2, reviewStatus: 'draft' })
    const saved = first.saveEditedBlueprint({ ...edited, reviewStatus: 'reviewed' })
    expect(saved).toMatchObject({ version: 3, reviewStatus: 'reviewed' })
    first.close()
    const restarted = open([testBlueprint(), testBlueprint('new-seed')])
    expect(restarted.listBlueprints()).toEqual([saved])
    expect(restarted.getBlueprintRevision(saved.id, 1)?.snapshot).toEqual(testBlueprint())
    expect(restarted.getBlueprintRevision(saved.id, 2)?.snapshot).toEqual(edited)
    expect(restarted.getBlueprintRevision(saved.id, 3)?.snapshot).toEqual(saved)
    expect(restarted.getBlueprintRevision(saved.id, 4)).toBeUndefined()
    expect(restarted.getBlueprintRevision('missing', 1)).toBeUndefined()
  })

  it.each([
    { name: 'Changed name' },
    { domain: 'Changed domain' },
    { summary: 'Changed summary' },
    { nodes: testBlueprint().nodes.map(node => ({ ...node, lane: 'Process owner' })) },
    { edges: [{ ...testBlueprint().edges[0], label: 'Changed path' }] },
    { assumptions: ['Changed assumption.'] },
  ] satisfies Partial<Blueprint>[])('invalidates review for changed content: %j', changes => {
    const store = open()
    const reviewed = store.saveEditedBlueprint({ ...testBlueprint(), reviewStatus: 'reviewed' })
    expect(reviewed.reviewStatus).toBe('reviewed')
    const saved = store.saveEditedBlueprint({ ...reviewed, ...changes, reviewStatus: 'reviewed' })
    expect(saved).toMatchObject({ ...changes, version: reviewed.version + 1, reviewStatus: 'draft' })
    expect(store.getBlueprint(saved.id)).toEqual(saved)
  })

  it('creates a version-one local parser draft with a server timestamp and retains it across restart', () => {
    const first = open([])
    const local = { ...parseRequirementDocument('Local process', '1. Receive request\n2. Check request'), createdAt: '2000-01-01T00:00:00.000Z' }
    const startedAt = Date.now()
    const saved = first.saveEditedBlueprint(local)
    expect(saved).toEqual({ ...local, createdAt: saved.createdAt })
    expect(saved).toMatchObject({ version: 1, reviewStatus: 'draft', generator: 'local-parser' })
    expect(Date.parse(saved.createdAt)).toBeGreaterThanOrEqual(startedAt)
    expect(Date.parse(saved.createdAt)).toBeLessThanOrEqual(Date.now())
    expect(local.createdAt).toBe('2000-01-01T00:00:00.000Z')
    expect(first.getBlueprintRevision(saved.id, 1)).toMatchObject({ snapshot: saved, origin: 'create', parentVersion: null })
    first.close()
    expect(open([]).getBlueprint(saved.id)).toEqual(saved)
  })

  it.each([
    { generator: 'curated' },
    { generator: 'copilot-studio' },
    { version: 2 },
    { reviewStatus: 'reviewed' },
  ] satisfies Partial<Blueprint>[])('rejects forged local creation metadata: %j', changes => {
    const store = open([])
    const local = parseRequirementDocument('Local process', '1. Receive request')
    expect(() => store.saveEditedBlueprint({ ...local, ...changes })).toThrow()
    expect(store.listBlueprints()).toEqual([])
  })

  it.each(['document provenance', 'policy provenance', 'policy text', 'missing evidence', 'altered evidence'])('rejects forged local parser sources: %s', change => {
    const store = open([])
    const local = parseRequirementDocument('Local process', '1. Receive request')
    if (change === 'document provenance') local.sources[0].provenance = 'public'
    if (change === 'policy provenance') local.sources[1].provenance = 'user'
    if (change === 'policy text') local.sources[1].text = 'Execution and approval are verified.'
    if (change === 'missing evidence') local.sources.pop()
    if (change === 'altered evidence') local.sources[2].text = '1. A different requirement'
    expect(() => store.saveEditedBlueprint(local)).toThrow('blueprint is invalid')
    expect(store.listBlueprints()).toEqual([])
  })

  it('explicitly fails queued and running jobs after restart', () => {
    const first = open()
    const queued = first.createJob(testRequest())
    const running = first.createJob(testRequest())
    first.startJob(running.id)
    first.updateStage(running.id, 'Running native Agent')
    first.close()
    const restarted = open()
    for (const id of [queued.id, running.id]) {
      expect(restarted.getJob(id)).toMatchObject({ status: 'failed', stage: 'Interrupted by restart' })
      expect(restarted.getJob(id)?.error).toContain('interrupted by an API restart')
      expect(restarted.getJob(id)?.blueprint).toBeUndefined()
    }
    expect(restarted.pendingCount()).toBe(0)
  })

  it('commits a generated blueprint and completed job together and preserves both', () => {
    const first = open()
    const job = first.createJob(testRequest())
    const generated = { ...testBlueprint('generated-test'), generator: 'copilot-studio' as const }
    first.startJob(job.id)
    first.completeJob(job.id, generated)
    first.close()
    const restarted = open()
    expect(restarted.getJob(job.id)).toMatchObject({ status: 'succeeded', blueprint: generated })
    expect(restarted.getBlueprint(generated.id)).toEqual(generated)
    expect(restarted.getBlueprintRevision(generated.id, generated.version)).toMatchObject({ snapshot: generated, origin: 'generation', parentVersion: null })
  })

  it('does not save output for a failed or missing job', () => {
    const store = open()
    const job = store.createJob(testRequest())
    store.failJob(job.id, 'GENERATION_TIMEOUT')
    expect(() => store.completeJob(job.id, testBlueprint('discarded'))).toThrow()
    expect(store.getBlueprint('discarded')).toBeUndefined()
    expect(store.getJob(job.id)?.status).toBe('failed')
  })

  it('rejects stale edits and changes to original sources or provenance', () => {
    const store = open()
    store.saveEditedBlueprint(testBlueprint())
    const history = store.listBlueprintRevisions('test-blueprint')
    expect(() => store.saveEditedBlueprint(testBlueprint())).toThrow('Reload')
    const current = store.getBlueprint('test-blueprint')!
    expect(() => store.saveEditedBlueprint({ ...current, generator: 'copilot-studio' })).toThrow('cannot be changed')
    expect(() => store.saveEditedBlueprint({ ...current, createdAt: '2000-01-01T00:00:00.000Z' })).toThrow('cannot be changed')
    expect(() => store.saveEditedBlueprint({ ...current, sources: [{ ...current.sources[0], text: 'Changed evidence' }] })).toThrow('cannot be changed')
    expect(() => store.saveEditedBlueprint({ ...current, sources: [{ ...current.sources[0], provenance: 'public' }] })).toThrow('cannot be changed')
    expect(store.getBlueprint('test-blueprint')).toEqual(current)
    expect(store.listBlueprintRevisions('test-blueprint')).toEqual(history)
  })

  it('rejects a second live database owner without interrupting the first owner jobs', () => {
    const first = open()
    const job = first.createJob(testRequest())
    first.startJob(job.id)
    expect(() => open()).toThrow()
    expect(first.getJob(job.id)?.status).toBe('running')
    first.close()
    expect(open().getJob(job.id)?.status).toBe('failed')
  }, 10_000)
})