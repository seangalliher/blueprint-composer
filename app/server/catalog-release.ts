import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { types } from 'node:util'
import { z } from 'zod'
import {
  CATALOG_RELEASE_LIMITS, assertCatalogReleaseSuccessor, catalogReleaseCanonicalJson, catalogReleaseContextSchema,
  catalogReleaseSchema, encodeCatalogRelease, validateCatalogRelease, type CatalogRelease, type CatalogReleaseContext,
} from '../src/domain/catalog-release.js'
import {
  governedBlueprintSchema, governanceHashSchema, governanceIdSchema, governanceTimeSchema, principalReferenceSchema,
  principalSchema, reviewDecisionSchema, reviewTaskSchema, revisionReferenceSchema, type GovernanceRole, type Principal,
} from '../src/domain/governance.js'
import { canonicalJson, packSourceSchema, sourceOperationCheck, type PackSource } from '../src/domain/process-packs.js'
import { governanceHash, type GovernanceService } from './governance.js'

const actorSchema = principalReferenceSchema.extend({ authentication: z.literal('isolated-local') })
const proposalSchema = z.strictObject({
  release: catalogReleaseSchema, contentHash: packSourceSchema.shape.contentHash,
  proposedBy: actorSchema, proposedAt: governanceTimeSchema,
})
const scope = { workspaceId: governanceIdSchema, processId: governanceIdSchema, catalogId: catalogReleaseSchema.shape.id, version: catalogReleaseSchema.shape.version }
const querySchema = z.strictObject(scope)
const approvalSchema = z.strictObject({
  ...scope, contentHash: packSourceSchema.shape.contentHash, proposalHash: governanceHashSchema,
  approvedBy: actorSchema.extend({ kind: z.literal('human') }), approvedAt: governanceTimeSchema,
  reviewId: governanceIdSchema, decisionId: governanceIdSchema, subjectHash: governanceHashSchema,
  reviewHash: governanceHashSchema, decisionHash: governanceHashSchema, revision: revisionReferenceSchema,
  authority: z.literal('reference-only'), executionAuthorization: z.literal('none'),
})
const approveSchema = querySchema.extend({ contentHash: packSourceSchema.shape.contentHash, reviewId: governanceIdSchema, decisionId: governanceIdSchema })
const currentProcessSchema = z.strictObject({ context: catalogReleaseContextSchema, blueprint: governedBlueprintSchema })
const reviewSchema = z.strictObject({ task: reviewTaskSchema, decisions: z.array(reviewDecisionSchema).max(1) })

export type CatalogReleaseProposal = z.infer<typeof proposalSchema>
export type CatalogReleaseApproval = z.infer<typeof approvalSchema>
export type CatalogReleaseProcess = z.infer<typeof currentProcessSchema>
export type CatalogReleaseQuery = z.infer<typeof querySchema>
export type ApproveCatalogReleaseRequest = z.infer<typeof approveSchema>
export type CatalogReleaseReview = Pick<ReturnType<GovernanceService['inspectReview']>, 'task' | 'decisions'>

export class CatalogReleaseError extends Error {
  readonly status: number

  constructor(readonly code: string) {
    super(`Catalog release operation denied: ${code}.`)
    this.name = 'CatalogReleaseError'
    this.status = code === 'AUTHENTICATION_REQUIRED' ? 401
      : ['FORBIDDEN', 'SOURCE_ACCESS_DENIED', 'HUMAN_REQUIRED', 'SELF_REVIEW', 'SHARE_DENIED'].includes(code) ? 403
        : ['RELEASE_CONFLICT', 'STALE_REVISION', 'STALE_SOURCE', 'REVIEW_REQUIRED', 'HASH_MISMATCH'].includes(code) ? 409 : 422
  }
}

function contentHash(release: CatalogRelease): string {
  return `sha256:${createHash('sha256').update(catalogReleaseCanonicalJson(release)).digest('hex')}`
}

export interface CatalogReleaseRepository {
  transaction<Result>(operation: () => Result): Result
  get(workspaceId: string, catalogId: string, version: number): CatalogReleaseProposal | undefined
  latest(workspaceId: string, catalogId: string): CatalogReleaseProposal | undefined
  approval(workspaceId: string, catalogId: string, version: number): CatalogReleaseApproval | undefined
  insertProposal(proposal: CatalogReleaseProposal): void
  insertApproval(approval: CatalogReleaseApproval): void
}

export class SqliteCatalogReleaseRepository implements CatalogReleaseRepository {
  constructor(private readonly database: DatabaseSync) {
    database.exec(`
      CREATE TABLE IF NOT EXISTS catalog_release_revisions (
        workspace_id TEXT NOT NULL, catalog_id TEXT NOT NULL, version INTEGER NOT NULL CHECK (version > 0),
        process_id TEXT NOT NULL, content_hash TEXT NOT NULL, record_hash TEXT NOT NULL,
        record TEXT NOT NULL CHECK (json_valid(record)), PRIMARY KEY (workspace_id, catalog_id, version),
        UNIQUE (workspace_id, catalog_id, version, process_id, content_hash),
        CHECK (json_extract(record, '$.release.context.workspaceId') IS workspace_id),
        CHECK (json_extract(record, '$.release.context.processId') IS process_id),
        CHECK (json_extract(record, '$.release.id') IS catalog_id AND json_extract(record, '$.release.version') IS version),
        CHECK (json_extract(record, '$.contentHash') IS content_hash)
      );
      CREATE TABLE IF NOT EXISTS catalog_release_approvals (
        workspace_id TEXT NOT NULL, catalog_id TEXT NOT NULL, version INTEGER NOT NULL,
        process_id TEXT NOT NULL, content_hash TEXT NOT NULL, record_hash TEXT NOT NULL,
        record TEXT NOT NULL CHECK (json_valid(record)), PRIMARY KEY (workspace_id, catalog_id, version),
        FOREIGN KEY (workspace_id, catalog_id, version, process_id, content_hash)
          REFERENCES catalog_release_revisions(workspace_id, catalog_id, version, process_id, content_hash),
        CHECK (json_extract(record, '$.workspaceId') IS workspace_id AND json_extract(record, '$.processId') IS process_id),
        CHECK (json_extract(record, '$.catalogId') IS catalog_id AND json_extract(record, '$.version') IS version),
        CHECK (json_extract(record, '$.contentHash') IS content_hash)
      );
    `)
    for (const table of ['catalog_release_revisions', 'catalog_release_approvals']) database.exec(`
      CREATE TRIGGER IF NOT EXISTS ${table}_no_update BEFORE UPDATE ON ${table}
      BEGIN SELECT RAISE(ABORT, 'Catalog release records are immutable'); END;
      CREATE TRIGGER IF NOT EXISTS ${table}_no_delete BEFORE DELETE ON ${table}
      BEGIN SELECT RAISE(ABORT, 'Catalog release records are immutable'); END;
      CREATE TRIGGER IF NOT EXISTS ${table}_no_replace BEFORE INSERT ON ${table}
      WHEN EXISTS (SELECT 1 FROM ${table} WHERE workspace_id = NEW.workspace_id AND catalog_id = NEW.catalog_id AND version = NEW.version)
      BEGIN SELECT RAISE(ABORT, 'Catalog release records cannot be replaced'); END;
    `)
  }

  transaction<Result>(operation: () => Result): Result {
    if (types.isAsyncFunction(operation)) throw new CatalogReleaseError('SYNCHRONOUS_TRANSACTION_REQUIRED')
    const savepoint = this.database.isTransaction ? `catalog_${randomUUID().replaceAll('-', '')}` : undefined
    this.database.exec(savepoint ? `SAVEPOINT ${savepoint}` : 'BEGIN IMMEDIATE')
    try {
      const result = operation()
      if (types.isPromise(result)) {
        void result.catch(() => undefined)
        throw new CatalogReleaseError('SYNCHRONOUS_TRANSACTION_REQUIRED')
      }
      if (result !== null && (typeof result === 'object' || typeof result === 'function') && 'then' in result && typeof result.then === 'function') throw new CatalogReleaseError('SYNCHRONOUS_TRANSACTION_REQUIRED')
      this.database.exec(savepoint ? `RELEASE SAVEPOINT ${savepoint}` : 'COMMIT')
      return result
    } catch (error) {
      if (savepoint) {
        this.database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`)
        this.database.exec(`RELEASE SAVEPOINT ${savepoint}`)
      } else this.database.exec('ROLLBACK')
      throw error
    }
  }

  private row<Output>(row: Record<string, unknown>, schema: z.ZodType<Output>): Output {
    try {
      const record = schema.parse(JSON.parse(row.record as string))
      if (governanceHash(record) !== row.record_hash) throw new Error('Hash mismatch')
      return record
    } catch { throw new CatalogReleaseError('CORRUPT_REPOSITORY') }
  }

  get(workspaceId: string, catalogId: string, version: number): CatalogReleaseProposal | undefined {
    const row = this.database.prepare('SELECT * FROM catalog_release_revisions WHERE workspace_id = ? AND catalog_id = ? AND version = ?').get(workspaceId, catalogId, version)
    if (!row) return undefined
    const record = this.row(row, proposalSchema)
    if (record.release.context.workspaceId !== workspaceId || record.release.id !== catalogId || record.release.version !== version
      || record.release.context.processId !== row.process_id || record.contentHash !== row.content_hash || contentHash(record.release) !== record.contentHash) throw new CatalogReleaseError('CORRUPT_REPOSITORY')
    return record
  }

  latest(workspaceId: string, catalogId: string): CatalogReleaseProposal | undefined {
    const row = this.database.prepare('SELECT version FROM catalog_release_revisions WHERE workspace_id = ? AND catalog_id = ? ORDER BY version DESC LIMIT 1').get(workspaceId, catalogId)
    return row ? this.get(workspaceId, catalogId, Number(row.version)) : undefined
  }

  approval(workspaceId: string, catalogId: string, version: number): CatalogReleaseApproval | undefined {
    const row = this.database.prepare('SELECT * FROM catalog_release_approvals WHERE workspace_id = ? AND catalog_id = ? AND version = ?').get(workspaceId, catalogId, version)
    if (!row) return undefined
    const record = this.row(row, approvalSchema)
    const proposal = this.get(workspaceId, catalogId, version)
    if (!proposal || record.workspaceId !== workspaceId || record.catalogId !== catalogId || record.version !== version
      || record.processId !== proposal.release.context.processId || record.contentHash !== proposal.contentHash
      || record.proposalHash !== governanceHash(proposal) || record.approvedBy.id === proposal.proposedBy.id
      || governanceHash(record.revision) !== governanceHash(proposal.release.context.blueprintRevision)) throw new CatalogReleaseError('CORRUPT_REPOSITORY')
    return record
  }

  insertProposal(input: CatalogReleaseProposal): void {
    const record = proposalSchema.parse(input)
    if (contentHash(record.release) !== record.contentHash) throw new CatalogReleaseError('HASH_MISMATCH')
    this.database.prepare('INSERT INTO catalog_release_revisions (workspace_id, catalog_id, version, process_id, content_hash, record_hash, record) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(record.release.context.workspaceId, record.release.id, record.release.version, record.release.context.processId, record.contentHash, governanceHash(record), JSON.stringify(record))
  }

  insertApproval(input: CatalogReleaseApproval): void {
    const record = approvalSchema.parse(input)
    const proposal = this.get(record.workspaceId, record.catalogId, record.version)
    if (!proposal || record.contentHash !== proposal.contentHash || record.proposalHash !== governanceHash(proposal)) throw new CatalogReleaseError('HASH_MISMATCH')
    this.database.prepare('INSERT INTO catalog_release_approvals (workspace_id, catalog_id, version, process_id, content_hash, record_hash, record) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(record.workspaceId, record.catalogId, record.version, record.processId, record.contentHash, governanceHash(record), JSON.stringify(record))
  }
}

export interface CatalogReleaseServiceOptions {
  repository: CatalogReleaseRepository
  currentPrincipal?: () => unknown
  currentProcess?: (workspaceId: string, processId: string, principal: Principal) => CatalogReleaseProcess | undefined
  currentSources?: (workspaceId: string, processId: string, principal: Principal) => readonly PackSource[] | undefined
  currentReview?: (workspaceId: string, processId: string, reviewId: string, principal: Principal) => CatalogReleaseReview | undefined
  mode?: 'production' | 'isolated-local'
  clock?: () => Date
}

export class CatalogReleaseService {
  constructor(private readonly options: CatalogReleaseServiceOptions) {}

  private now(): string { return governanceTimeSchema.parse((this.options.clock?.() ?? new Date()).toISOString()) }

  private parse<Output>(schema: z.ZodType<Output>, input: unknown): Output {
    try { canonicalJson(input); return schema.parse(input) }
    catch { throw new CatalogReleaseError('INVALID_REQUEST') }
  }

  private principal(): Principal {
    if (this.options.mode !== 'isolated-local') throw new CatalogReleaseError('AUTHENTICATION_REQUIRED')
    try {
      const principal = principalSchema.parse(this.options.currentPrincipal?.())
      if (principal.authentication !== 'isolated-local') throw new Error('Unsupported identity')
      return principal
    } catch { throw new CatalogReleaseError('AUTHENTICATION_REQUIRED') }
  }

  private authorize(principal: Principal, context: Pick<CatalogReleaseContext, 'workspaceId' | 'processId'>, role: GovernanceRole, sourceIds: string[] = []): void {
    const grants = principal.grants.filter(grant => grant.workspaceId === context.workspaceId && grant.processIds.includes(context.processId))
    if (!grants.some(grant => grant.roles.includes(role)) || !grants.some(grant => grant.roles.includes('reader'))) throw new CatalogReleaseError('FORBIDDEN')
    const allowed = new Set(grants.filter(grant => grant.roles.includes('reader')).flatMap(grant => grant.sourceIds))
    if (sourceIds.some(id => !allowed.has(id))) throw new CatalogReleaseError('SOURCE_ACCESS_DENIED')
  }

  private access(release: CatalogRelease, principal: Principal, role: GovernanceRole, operation: 'read' | 'create' | 'approve' | 'share'): void {
    this.authorize(principal, release.context, role, release.sources.map(source => source.id))
    const contexts = new Map([release.context, ...release.processReferences.map(reference => reference.context)].map(context => [context.processId, context]))
    for (const context of contexts.values()) {
      this.authorize(principal, context, 'reader', release.sources.map(source => source.id))
      let current: CatalogReleaseProcess
      try { current = currentProcessSchema.parse(this.options.currentProcess?.(context.workspaceId, context.processId, principal)) }
      catch { throw new CatalogReleaseError('CURRENT_PROCESS_REQUIRED') }
      if (current.context.workspaceId !== context.workspaceId || current.context.processId !== context.processId
        || current.blueprint.id !== current.context.blueprintRevision.blueprintId || current.blueprint.version !== current.context.blueprintRevision.version
        || governanceHash(current.blueprint) !== current.context.blueprintRevision.contentHash) throw new CatalogReleaseError('STALE_REVISION')
      this.authorize(principal, context, 'reader', current.blueprint.sources.map(source => source.id))
      if (operation !== 'read' && governanceHash(current.context) !== governanceHash(context)) throw new CatalogReleaseError('STALE_REVISION')
    }
    let sources: PackSource[]
    try { sources = z.array(packSourceSchema).max(CATALOG_RELEASE_LIMITS.sources).parse(this.options.currentSources?.(release.context.workspaceId, release.context.processId, principal)) }
    catch { throw new CatalogReleaseError('SOURCE_ACCESS_DENIED') }
    if (new Set(sources.map(source => source.id)).size !== sources.length
      || !sourceOperationCheck(sources, release.sources.map(source => source.id), this.now(), operation === 'approve' || operation === 'share').allowed) throw new CatalogReleaseError('SOURCE_ACCESS_DENIED')
    for (const source of release.sources) {
      const current = sources.find(candidate => candidate.id === source.id)!
      if (operation !== 'read' && governanceHash({ ...current, freshness: null }) !== governanceHash({ ...source, freshness: null })) throw new CatalogReleaseError('STALE_SOURCE')
      if (operation === 'share' && (!source.rights.redistribute || !current.rights.redistribute || !['public', 'internal'].includes(current.classification))) throw new CatalogReleaseError('SHARE_DENIED')
    }
  }

  private load(request: CatalogReleaseQuery, principal: Principal): CatalogReleaseProposal {
    this.authorize(principal, request, 'reader')
    const proposal = this.options.repository.get(request.workspaceId, request.catalogId, request.version)
    if (!proposal || proposal.release.context.processId !== request.processId) throw new CatalogReleaseError('FORBIDDEN')
    return proposal
  }

  create(input: unknown): CatalogReleaseProposal {
    const principal = this.principal()
    const request = this.parse(z.strictObject({ release: z.unknown() }), input)
    let release: CatalogRelease
    try { release = validateCatalogRelease(request.release) }
    catch { throw new CatalogReleaseError('INVALID_RELEASE') }
    return this.options.repository.transaction(() => {
      this.access(release, principal, 'steward', 'create')
      const proposedBy = actorSchema.parse({ id: principal.id, kind: principal.kind, authentication: principal.authentication })
      const hash = contentHash(release)
      const retained = this.options.repository.get(release.context.workspaceId, release.id, release.version)
      if (retained) {
        if (retained.contentHash !== hash || governanceHash(retained.proposedBy) !== governanceHash(proposedBy)) throw new CatalogReleaseError('RELEASE_CONFLICT')
        return retained
      }
      const previous = this.options.repository.latest(release.context.workspaceId, release.id)
      if (previous) {
        try { assertCatalogReleaseSuccessor(previous.release, release, previous.contentHash) }
        catch { throw new CatalogReleaseError('RELEASE_CONFLICT') }
      } else if (release.version !== 1) throw new CatalogReleaseError('RELEASE_CONFLICT')
      const proposal = proposalSchema.parse({ release, contentHash: hash, proposedBy, proposedAt: this.now() })
      this.options.repository.insertProposal(proposal)
      return structuredClone(proposal)
    })
  }

  private proof(proposal: CatalogReleaseProposal, request: Pick<ApproveCatalogReleaseRequest, 'reviewId' | 'decisionId'>, principal: Principal) {
    const { context } = proposal.release
    let review: z.infer<typeof reviewSchema>
    try { review = reviewSchema.parse(this.options.currentReview?.(context.workspaceId, context.processId, request.reviewId, principal)) }
    catch { throw new CatalogReleaseError('REVIEW_REQUIRED') }
    const { task } = review
    const decision = review.decisions.find(candidate => candidate.id === request.decisionId)
    const now = Date.parse(this.now())
    if (!decision || task.id !== request.reviewId || task.decisionId !== decision.id || task.status !== 'approved' || decision.outcome !== 'approved'
      || task.scope !== 'process-acceptance' || decision.scope !== task.scope || task.subjectType !== 'revision' || task.subjectId !== context.blueprintRevision.revisionId
      || task.workspaceId !== context.workspaceId || decision.workspaceId !== context.workspaceId || task.processId !== context.processId || decision.processId !== context.processId
      || decision.reviewId !== task.id || task.subjectHash !== context.blueprintRevision.contentHash || decision.subjectHash !== task.subjectHash
      || governanceHash(task.revision) !== governanceHash(context.blueprintRevision) || governanceHash(decision.revision) !== governanceHash(task.revision)
      || governanceHash(task.snapshot) !== task.subjectHash || governanceHash(task.requestedBy) !== governanceHash(proposal.proposedBy)
      || task.unresolvedConflicts.length || decision.delegationId || decision.reviewer.id === task.requestedBy.id
      || decision.reviewer.authentication !== 'isolated-local' || task.requestedBy.authentication !== 'isolated-local'
      || Date.parse(task.createdAt) > Date.parse(decision.decidedAt) || Date.parse(decision.decidedAt) > now
      || Date.parse(task.expiresAt) <= now || Date.parse(decision.expiresAt) <= now || Date.parse(decision.expiresAt) > Date.parse(task.expiresAt)) throw new CatalogReleaseError('REVIEW_REQUIRED')
    this.authorize(principal, context, 'reader', task.sourceIds)
    return { task, decision }
  }

  approve(input: unknown): CatalogReleaseApproval {
    const principal = this.principal()
    if (principal.kind !== 'human') throw new CatalogReleaseError('HUMAN_REQUIRED')
    const request = this.parse(approveSchema, input)
    return this.options.repository.transaction(() => {
      const proposal = this.load(request, principal)
      this.access(proposal.release, principal, 'process-reviewer', 'approve')
      if (principal.id === proposal.proposedBy.id) throw new CatalogReleaseError('SELF_REVIEW')
      if (request.contentHash !== proposal.contentHash) throw new CatalogReleaseError('HASH_MISMATCH')
      if (this.options.repository.latest(request.workspaceId, request.catalogId)?.contentHash !== proposal.contentHash) throw new CatalogReleaseError('RELEASE_CONFLICT')
      const { task, decision } = this.proof(proposal, request, principal)
      const approvedBy = actorSchema.extend({ kind: z.literal('human') }).parse({ id: principal.id, kind: principal.kind, authentication: principal.authentication })
      if (governanceHash(decision.reviewer) !== governanceHash(approvedBy)) throw new CatalogReleaseError('REVIEW_REQUIRED')
      const retained = this.options.repository.approval(request.workspaceId, request.catalogId, request.version)
      if (retained) {
        if (retained.reviewId !== request.reviewId || retained.decisionId !== request.decisionId
          || retained.reviewHash !== governanceHash(task) || retained.decisionHash !== governanceHash(decision)) throw new CatalogReleaseError('RELEASE_CONFLICT')
        return retained
      }
      const approval = approvalSchema.parse({
        ...request, proposalHash: governanceHash(proposal), approvedBy, approvedAt: this.now(),
        subjectHash: task.subjectHash, reviewHash: governanceHash(task), decisionHash: governanceHash(decision), revision: task.revision,
        authority: 'reference-only', executionAuthorization: 'none',
      })
      this.options.repository.insertApproval(approval)
      return structuredClone(approval)
    })
  }

  get(input: unknown): { proposal: CatalogReleaseProposal; acceptance?: CatalogReleaseApproval; authorization: 'not-transferred' } {
    const principal = this.principal()
    const request = this.parse(querySchema, input)
    return this.options.repository.transaction(() => {
      const proposal = this.load(request, principal)
      this.access(proposal.release, principal, 'reader', 'read')
      const acceptance = this.options.repository.approval(request.workspaceId, request.catalogId, request.version)
      return { proposal, ...(acceptance ? { acceptance } : {}), authorization: 'not-transferred' }
    })
  }

  exportRelease(input: unknown): string {
    const principal = this.principal()
    const request = this.parse(querySchema, input)
    return this.options.repository.transaction(() => {
      const proposal = this.load(request, principal)
      this.access(proposal.release, principal, 'reader', 'share')
      const approval = this.options.repository.approval(request.workspaceId, request.catalogId, request.version)
      if (!approval) throw new CatalogReleaseError('REVIEW_REQUIRED')
      const { task, decision } = this.proof(proposal, approval, principal)
      if (approval.reviewHash !== governanceHash(task) || approval.decisionHash !== governanceHash(decision)) throw new CatalogReleaseError('REVIEW_REQUIRED')
      return encodeCatalogRelease(proposal.release)
    })
  }
}