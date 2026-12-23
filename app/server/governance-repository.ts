import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { governanceIdSchema, governanceRecordSchema, isolatedOutcomeSchema, isolatedStateSchema, type GovernanceRecord, type GovernanceRecordKind, type GovernanceRecordOf, type IsolatedOutcome, type IsolatedState, type IsolatedTarget } from '../src/domain/governance.js'
import { GovernanceError, governanceHash, isRetryableDenial, type IsolatedActionAdapter, type IsolatedActionCall } from './governance.js'

export interface GovernanceRepository {
  transaction<Result>(operation: () => Result): Result
  get<Kind extends GovernanceRecordKind>(kind: Kind, workspaceId: string, id: string): GovernanceRecordOf<Kind> | undefined
  list<Kind extends GovernanceRecordKind>(kind: Kind, workspaceId: string, processId: string, limit?: number, offset?: number): GovernanceRecordOf<Kind>[]
  countPendingReviews(workspaceId: string, processId: string): number
  insert(record: GovernanceRecord): void
  update(record: GovernanceRecord): void
}

export class RecordIntegrityError extends Error {
  constructor() {
    super('Invalid governance record integrity.')
    this.name = 'RecordIntegrityError'
  }
}

export class SqliteGovernanceRepository implements GovernanceRepository {
  private readonly database: DatabaseSync

  constructor(database: DatabaseSync) {
    this.database = database
    database.exec(`
      CREATE TABLE IF NOT EXISTS governance_records (
        kind TEXT NOT NULL,
        workspace_id TEXT NOT NULL,
        id TEXT NOT NULL,
        process_id TEXT NOT NULL,
        record TEXT NOT NULL CHECK (json_valid(record)),
        PRIMARY KEY (kind, workspace_id, id)
      );
      CREATE INDEX IF NOT EXISTS governance_process ON governance_records (kind, workspace_id, process_id);
    `)
  }

  transaction<Result>(operation: () => Result): Result {
    const savepoint = this.database.isTransaction ? `governance_${randomUUID().replaceAll('-', '')}` : undefined
    this.database.exec(savepoint ? `SAVEPOINT ${savepoint}` : 'BEGIN IMMEDIATE')
    try {
      const result = operation()
      if (result instanceof Promise) throw new Error('Governance transactions must be synchronous.')
      this.database.exec(savepoint ? `RELEASE SAVEPOINT ${savepoint}` : 'COMMIT')
      return result
    } catch (error) {
      if (savepoint) {
        this.database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`)
        this.database.exec(`RELEASE SAVEPOINT ${savepoint}`)
      } else {
        this.database.exec('ROLLBACK')
      }
      throw error
    }
  }

  get<Kind extends GovernanceRecordKind>(kind: Kind, workspaceId: string, id: string): GovernanceRecordOf<Kind> | undefined {
    const row = this.database.prepare('SELECT record FROM governance_records WHERE kind = ? AND workspace_id = ? AND id = ?').get(kind, workspaceId, id)
    if (!row) return undefined
    let value: unknown
    try {
      value = JSON.parse(row.record as string)
    } catch (error) {
      if (error instanceof SyntaxError) throw new RecordIntegrityError()
      throw error
    }
    const parsed = governanceRecordSchema.safeParse(value)
    if (!parsed.success || parsed.data.kind !== kind || parsed.data.workspaceId !== workspaceId || parsed.data.id !== id) throw new RecordIntegrityError()
    return parsed.data as GovernanceRecordOf<Kind>
  }

  list<Kind extends GovernanceRecordKind>(kind: Kind, workspaceId: string, processId: string, limit = 100, offset = 0): GovernanceRecordOf<Kind>[] {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || !Number.isInteger(offset) || offset < 0) throw new Error('Invalid governance page.')
    const rows = this.database.prepare('SELECT id FROM governance_records WHERE kind = ? AND workspace_id = ? AND process_id = ? ORDER BY rowid LIMIT ? OFFSET ?')
      .all(kind, workspaceId, processId, limit, offset)
    return rows.map(row => this.get(kind, workspaceId, row.id as string)!)
  }

  countPendingReviews(workspaceId: string, processId: string): number {
    return this.database.prepare("SELECT COUNT(*) AS count FROM governance_records WHERE kind = 'review' AND workspace_id = ? AND process_id = ? AND json_extract(record, '$.status') = 'pending'")
      .get(workspaceId, processId)!.count as number
  }

  insert(record: GovernanceRecord): void {
    const parsed = governanceRecordSchema.parse(record)
    this.database.prepare('INSERT INTO governance_records (kind, workspace_id, id, process_id, record) VALUES (?, ?, ?, ?, ?)')
      .run(parsed.kind, parsed.workspaceId, parsed.id, parsed.processId, JSON.stringify(parsed))
  }

  update(record: GovernanceRecord): void {
    if (!['review', 'command', 'policy-state', 'effect'].includes(record.kind)) throw new Error('This governance record is immutable.')
    const parsed = governanceRecordSchema.parse(record)
    if (parsed.kind === 'command') {
      const retained = this.get('command', parsed.workspaceId, parsed.id)
      if (!retained || retained.status !== 'denied' || !isRetryableDenial(retained.errorCode) || retained.requestHash !== parsed.requestHash ||
        retained.processId !== parsed.processId || retained.operation !== parsed.operation || retained.idempotencyKey !== parsed.idempotencyKey ||
        retained.correlationId !== parsed.correlationId || governanceHash(retained.actor) !== governanceHash(parsed.actor)) throw new GovernanceError('IDEMPOTENCY_CONFLICT')
    }
    const result = this.database.prepare('UPDATE governance_records SET record = ? WHERE kind = ? AND workspace_id = ? AND process_id = ? AND id = ?')
      .run(JSON.stringify(parsed), parsed.kind, parsed.workspaceId, parsed.processId, parsed.id)
    if (result.changes !== 1) throw new Error('Governance record does not exist.')
  }
}

export class SqliteIsolatedActionAdapter implements IsolatedActionAdapter {
  readonly kind = 'isolated-test' as const
  readonly id = 'sqlite-isolated-fixture'
  readonly version = '1'
  readonly readIdentityId: string
  readonly writeIdentityId: string
  private readonly database: DatabaseSync
  private readonly clock: () => Date

  constructor(database: DatabaseSync, identities: { readIdentityId: string; writeIdentityId: string }, clock = () => new Date()) {
    this.database = database
    this.readIdentityId = governanceIdSchema.parse(identities.readIdentityId)
    this.writeIdentityId = governanceIdSchema.parse(identities.writeIdentityId)
    this.clock = clock
    if (this.readIdentityId === this.writeIdentityId) throw new Error('Isolated read and write identities must differ.')
    database.exec(`
      CREATE TABLE IF NOT EXISTS governance_isolated_state (
        workspace_id TEXT NOT NULL, process_id TEXT NOT NULL, target_id TEXT NOT NULL, state TEXT NOT NULL CHECK (json_valid(state)),
        PRIMARY KEY (workspace_id, process_id, target_id)
      );
      CREATE TABLE IF NOT EXISTS governance_isolated_receipts (
        effect_id TEXT PRIMARY KEY, call_hash TEXT NOT NULL, receipt TEXT NOT NULL CHECK (json_valid(receipt))
      );
    `)
  }

  seed(state: IsolatedState): void {
    const parsed = isolatedStateSchema.parse(state)
    this.database.prepare('INSERT OR IGNORE INTO governance_isolated_state (workspace_id, process_id, target_id, state) VALUES (?, ?, ?, ?)')
      .run(parsed.workspaceId, parsed.processId, parsed.target.id, JSON.stringify(parsed))
  }

  observe(workspaceId: string, processId: string, target: IsolatedTarget): IsolatedState | undefined {
    const row = this.database.prepare('SELECT state FROM governance_isolated_state WHERE workspace_id = ? AND process_id = ? AND target_id = ?').get(workspaceId, processId, target.id)
    return row ? isolatedStateSchema.parse(JSON.parse(row.state as string)) : undefined
  }

  private unknown(call: IsolatedActionCall): IsolatedOutcome {
    return { effectId: call.effectId, intentHash: call.intentHash, workspaceId: call.workspaceId, processId: call.processId, target: call.target, tool: call.tool, status: 'unknown' }
  }

  async execute(call: IsolatedActionCall, signal: AbortSignal): Promise<IsolatedOutcome> {
    if (call.target.kind !== 'isolated-test-record' || call.tool !== 'isolated.set-value' || call.executor.authentication !== 'isolated-local' ||
      call.executor.id !== this.writeIdentityId || call.readIdentityId !== this.readIdentityId || call.versions.adapterVersion !== this.version) return this.unknown(call)
    this.database.exec('BEGIN IMMEDIATE')
    try {
      const retained = this.database.prepare('SELECT call_hash, receipt FROM governance_isolated_receipts WHERE effect_id = ?').get(call.effectId)
      if (retained) {
        const outcome = retained.call_hash === governanceHash(call) ? isolatedOutcomeSchema.parse(JSON.parse(retained.receipt as string)) : this.unknown(call)
        this.database.exec('COMMIT')
        return outcome
      }
      const state = this.observe(call.workspaceId, call.processId, call.target)
      if (!state) {
        this.database.exec('COMMIT')
        return this.unknown(call)
      }
      const canApply = !signal.aborted && Date.parse(call.expiresAt) > this.clock().getTime() && governanceHash(state) === call.expectedStateHash
      const next = canApply ? isolatedStateSchema.parse({ ...state, value: call.parameters.value, version: state.version + 1 }) : state
      if (canApply) this.database.prepare('UPDATE governance_isolated_state SET state = ? WHERE workspace_id = ? AND process_id = ? AND target_id = ?')
        .run(JSON.stringify(next), call.workspaceId, call.processId, call.target.id)
      const outcome = isolatedOutcomeSchema.parse({ ...this.unknown(call), status: canApply ? 'applied' : 'not-applied', receiptId: call.effectId, state: next })
      this.database.prepare('INSERT INTO governance_isolated_receipts (effect_id, call_hash, receipt) VALUES (?, ?, ?)').run(call.effectId, governanceHash(call), JSON.stringify(outcome))
      this.database.exec('COMMIT')
      return outcome
    } catch (error) {
      this.database.exec('ROLLBACK')
      throw error
    }
  }

  async reconcile(call: IsolatedActionCall, _signal: AbortSignal): Promise<IsolatedOutcome> {
    const row = this.database.prepare('SELECT call_hash, receipt FROM governance_isolated_receipts WHERE effect_id = ?').get(call.effectId)
    return row && row.call_hash === governanceHash(call) ? isolatedOutcomeSchema.parse(JSON.parse(row.receipt as string)) : this.unknown(call)
  }
}