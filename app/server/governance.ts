import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Blueprint, EvidenceSource } from '../src/domain/contracts.js'
import { requireValidBlueprint } from '../src/domain/blueprint.js'
import {
  authorizationPolicySchema, decideReviewSchema, delegateReviewSchema, inspectProcessSchema, inspectReviewSchema, listReviewsSchema, principalReferenceSchema,
  principalSchema, requestReviewSchema, revisionReferenceSchema, sourceChangeSchema, sourceImpactSchema,
  actionVersionsSchema, createStandingPolicySchema, disablePolicySchema, exactActionApprovalSchema, executeActionSchema,
  inspectActionSchema, isolatedOutcomeSchema, isolatedStateSchema, observeActionSchema, proposeActionSchema, reconcileActionSchema,
  type AuthorizationPolicy, type CommandReceipt, type Delegation, type GovernanceCommand, type GovernanceRecord,
  type GovernanceRecordKind, type GovernanceRole, type Principal, type PrincipalReference, type ReviewDecision,
  type ReviewScope, type ReviewTask, type RevisionReference, type SourceChangeProposal, type SourceImpact, type SourceRevisionReference,
  type ActionEffect, type ActionIntent, type ActionObservation, type ActionVersions, type EffectEvidence, type IsolatedOutcome,
  type IsolatedState, type IsolatedTarget, type PolicyState, type StandingPolicy,
} from '../src/domain/governance.js'
import { RecordIntegrityError, type GovernanceRepository } from './governance-repository.js'
import { blueprintSchema, evidenceSourceSchema } from './validation.js'

export function governanceHash(value: unknown): string {
  function canonical(input: unknown): string {
    if (input === null || typeof input === 'string' || typeof input === 'boolean') return JSON.stringify(input)
    if (typeof input === 'number' && Number.isFinite(input)) return JSON.stringify(input)
    if (Array.isArray(input)) return `[${input.map(canonical).join(',')}]`
    if (typeof input === 'object' && input && Object.getPrototypeOf(input) === Object.prototype) {
      return `{${Object.entries(input).filter(([, entry]) => entry !== undefined).sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
        .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(',')}}`
    }
    throw new GovernanceError('INVALID_REQUEST')
  }
  return createHash('sha256').update(canonical(value)).digest('hex')
}

const retryableDenials = new Set(['IN_PROGRESS', 'ADAPTER_UNAVAILABLE', 'IDENTITY_UNAVAILABLE'])

export function isRetryableDenial(code: string | undefined): boolean {
  return code !== undefined && retryableDenials.has(code)
}

export class GovernanceError extends Error {
  readonly code: string
  readonly status: number
  readonly retryable: boolean

  constructor(code: string) {
    super(`Governance operation denied: ${code}.`)
    this.name = 'GovernanceError'
    this.code = code
    this.retryable = isRetryableDenial(code)
    this.status = code === 'IDENTITY_UNAVAILABLE' ? 503 : code === 'AUTHENTICATION_REQUIRED' ? 401 : ['FORBIDDEN', 'SOURCE_ACCESS_DENIED', 'HUMAN_REQUIRED', 'SELF_REVIEW', 'DELEGATION_DENIED'].includes(code) ? 403 : ['STALE_REVISION', 'IDEMPOTENCY_CONFLICT', 'REVIEW_CLOSED', 'REPLAY_DENIED'].includes(code) ? 409 : 422
  }
}

export interface GovernedRevision {
  workspaceId: string
  processId: string
  revision: RevisionReference
  blueprint: Blueprint
}

interface ReviewRefreshContext {
  revisionHash: string
}

/**
 * Returning undefined means principal not found, a denial rather than a transient outage.
 * Both callbacks must throw GovernanceError('IDENTITY_UNAVAILABLE') for temporary provider failures.
 * Provider messages and causes are never returned to callers or persisted in governance records.
 */
export interface GovernanceIdentity {
  current(): unknown
  lookup(id: string): unknown
}

export interface GovernedSourceRevision {
  workspaceId: string
  revisionId: string
  contentHash: string
  source: EvidenceSource
}

export interface IsolatedActionCall {
  effectId: string
  intentHash: string
  workspaceId: string
  processId: string
  target: IsolatedTarget
  tool: 'isolated.set-value'
  parameters: { value: number }
  expectedStateHash: string
  executor: PrincipalReference
  readIdentityId: string
  revision: RevisionReference
  versions: ActionVersions
  expiresAt: string
}

export interface IsolatedActionAdapter {
  readonly kind: 'isolated-test'
  readonly id: string
  readonly version: string
  readonly readIdentityId: string
  readonly writeIdentityId: string
  observe(workspaceId: string, processId: string, target: IsolatedTarget): unknown
  execute(call: IsolatedActionCall, signal: AbortSignal): Promise<unknown>
  reconcile(call: IsolatedActionCall, signal: AbortSignal): Promise<unknown>
}

export function actionIntentHash(intent: ActionIntent): string {
  return governanceHash(Object.fromEntries(Object.entries(intent).filter(([key]) => !['id', 'kind', 'contentHash', 'reviewId', 'createdAt'].includes(key))))
}

export function standingPolicyHash(policy: StandingPolicy): string {
  return governanceHash(Object.fromEntries(Object.entries(policy).filter(([key]) => key !== 'contentHash')))
}

export interface GovernanceOptions {
  repository: GovernanceRepository
  currentRevision(workspaceId: string, processId: string, principal: Principal): GovernedRevision | undefined
  identity?: GovernanceIdentity
  mode?: 'production' | 'isolated-local'
  clock?: () => Date
  authorizationPolicy?: AuthorizationPolicy
  sourceRevision?(workspaceId: string, reference: SourceRevisionReference, principal: Principal): GovernedSourceRevision | undefined
  sourceImpact?(current: GovernedRevision, sourceId: string, principal: Principal): SourceImpact | undefined
  actionVersions?(workspaceId: string, processId: string): ActionVersions | undefined
  actionAdapter?: IsolatedActionAdapter
}

const reviewerRoles: Record<ReviewScope, GovernanceRole> = {
  'process-acceptance': 'process-reviewer',
  'deployment-permission': 'deployment-reviewer',
  'business-action': 'action-reviewer',
}

export class GovernanceService {
  private readonly options: GovernanceOptions
  private readonly repository: GovernanceRepository
  private readonly policy: AuthorizationPolicy
  private commandReviewRefreshes?: Set<string>

  constructor(options: GovernanceOptions) {
    this.options = options
    this.repository = options.repository
    this.policy = authorizationPolicySchema.parse(options.authorizationPolicy ?? {
      separateMakerReviewer: true, maximumReviewLifetimeMs: 7 * 24 * 60 * 60 * 1000, maximumPendingReviews: 100,
    })
  }

  private now(): string {
    return (this.options.clock?.() ?? new Date()).toISOString()
  }

  private principal(value: unknown): Principal {
    const parsed = principalSchema.safeParse(value)
    if (!parsed.success) throw new GovernanceError('AUTHENTICATION_REQUIRED')
    if (this.options.mode === 'isolated-local') {
      if (parsed.data.authentication !== 'isolated-local') throw new GovernanceError('AUTHENTICATION_REQUIRED')
      return parsed.data
    }
    if (this.options.mode === 'production') {
      if (parsed.data.authentication !== 'organization') throw new GovernanceError('AUTHENTICATION_REQUIRED')
      return parsed.data
    }
    throw new GovernanceError('AUTHENTICATION_REQUIRED')
  }

  private resolvePrincipal(id?: string): Principal {
    if (this.options.mode !== 'isolated-local' && this.options.mode !== 'production') {
      throw new GovernanceError('AUTHENTICATION_REQUIRED')
    }
    try {
      return this.principal(id === undefined ? this.options.identity?.current() : this.options.identity?.lookup(id))
    } catch (error) {
      throw new GovernanceError(error instanceof GovernanceError && error.code === 'IDENTITY_UNAVAILABLE' ? 'IDENTITY_UNAVAILABLE' : 'AUTHENTICATION_REQUIRED')
    }
  }

  private reference(principal: Principal): PrincipalReference {
    return principalReferenceSchema.parse({ id: principal.id, kind: principal.kind, authentication: principal.authentication })
  }

  private authorize(principal: Principal, workspaceId: string, processId: string, role: GovernanceRole): void {
    if (!principal.grants.some(grant => grant.workspaceId === workspaceId && grant.processIds.includes(processId) && grant.roles.includes(role))) throw new GovernanceError('FORBIDDEN')
  }

  private sources(principal: Principal, workspaceId: string, processId: string, sourceIds: string[]): void {
    const allowed = new Set(principal.grants.filter(grant => grant.workspaceId === workspaceId && grant.processIds.includes(processId) && grant.roles.includes('reader')).flatMap(grant => grant.sourceIds))
    if (sourceIds.some(id => !allowed.has(id))) throw new GovernanceError('SOURCE_ACCESS_DENIED')
  }

  private current(principal: Principal, workspaceId: string, processId: string, expected?: RevisionReference): GovernedRevision {
    const current = this.options.currentRevision(workspaceId, processId, principal)
    if (!current || current.workspaceId !== workspaceId || current.processId !== processId) throw new GovernanceError('FORBIDDEN')
    const revision = revisionReferenceSchema.parse(current.revision)
    requireValidBlueprint(current.blueprint)
    if (revision.blueprintId !== current.blueprint.id || revision.version !== current.blueprint.version || revision.contentHash !== governanceHash(current.blueprint)) throw new GovernanceError('INVALID_REVISION')
    this.sources(principal, workspaceId, processId, current.blueprint.sources.map(source => source.id))
    if (expected && governanceHash(revision) !== governanceHash(expected)) throw new GovernanceError('STALE_REVISION')
    return structuredClone(current)
  }

  private lifetime(expiresAt: string, now: string, parentExpiry?: string): void {
    if (Date.parse(expiresAt) <= Date.parse(now) || Date.parse(expiresAt) - Date.parse(now) > this.policy.maximumReviewLifetimeMs || (parentExpiry && Date.parse(expiresAt) > Date.parse(parentExpiry))) throw new GovernanceError('EXPIRED')
  }

  private humanReviewer(principal: Principal, task: ReviewTask): void {
    if (principal.kind !== 'human') throw new GovernanceError('HUMAN_REQUIRED')
    if (principal.id === task.requestedBy.id) throw new GovernanceError('SELF_REVIEW')
    if (task.subjectType === 'action-intent' && this.repository.get('intent', task.workspaceId, task.subjectId)?.executor.id === principal.id) throw new GovernanceError('SELF_REVIEW')
    this.authorize(principal, task.workspaceId, task.processId, reviewerRoles[task.scope])
    this.sources(principal, task.workspaceId, task.processId, task.sourceIds)
  }

  private audit(operation: string, principal: Principal | undefined, request: Pick<GovernanceCommand, 'workspaceId' | 'processId' | 'correlationId'> | undefined, code: string, outcome: 'allowed' | 'denied', now: string): void {
    this.repository.insert({
      kind: 'audit', id: `audit-${randomUUID()}`, workspaceId: request?.workspaceId ?? 'unscoped', processId: request?.processId ?? 'unscoped',
      operation, actor: principal ? this.reference(principal) : null, correlationId: request?.correlationId ?? null, outcome, code, at: now,
    })
  }

  private mutate<Input extends GovernanceCommand, Result extends GovernanceRecord>(operation: string, schema: z.ZodType<Input>, input: unknown, role: GovernanceRole, execute: (request: Input, principal: Principal, now: string) => Result, requireCurrentRevision = true): Result {
    const now = this.now()
    let principal: Principal
    let request: Input
    try {
      principal = this.resolvePrincipal()
      const parsed = schema.safeParse(input)
      if (!parsed.success) throw new GovernanceError('INVALID_REQUEST')
      request = parsed.data
    } catch (error) {
      const denied = error instanceof GovernanceError ? error : new GovernanceError('AUTHENTICATION_REQUIRED')
      this.audit(operation, undefined, undefined, denied.code, 'denied', now)
      throw denied
    }
    const result = this.repository.transaction(() => {
      const id = governanceHash({ actor: this.reference(principal), key: request.idempotencyKey })
      const requestHash = governanceHash({ operation, request })
      let receipt: CommandReceipt | undefined
      let replaceReceipt = false
      const reviewRefreshes = new Set<string>()
      try {
        this.authorize(principal, request.workspaceId, request.processId, role)
        if ('reviewId' in request && typeof request.reviewId === 'string') this.task(request.workspaceId, request.processId, request.reviewId, principal, now)
        if (requireCurrentRevision) this.current(principal, request.workspaceId, request.processId, request.expectedRevision)
        receipt = this.repository.get('command', request.workspaceId, id)
        if (receipt) {
          if (receipt.requestHash !== requestHash || receipt.processId !== request.processId) throw new GovernanceError('IDEMPOTENCY_CONFLICT')
          if (receipt.status === 'denied') {
            if (!isRetryableDenial(receipt.errorCode)) throw new GovernanceError(receipt.errorCode ?? 'REPLAY_DENIED')
            replaceReceipt = true
          }
        }
        if (receipt?.status === 'completed') {
          let retained = this.repository.get(receipt.resultKind as GovernanceRecordKind, request.workspaceId, receipt.resultId!)
          if (!retained || retained.processId !== request.processId) throw new GovernanceError('REPLAY_DENIED')
          if (retained.kind === 'review') retained = this.task(request.workspaceId, request.processId, retained.id, principal, now)
          if (retained.kind === 'decision') {
            const task = this.task(request.workspaceId, request.processId, retained.reviewId, principal, now)
            this.reviewer(principal, task, retained.delegationId, now)
            this.lifetime(retained.expiresAt, now, task.expiresAt)
          }
          if (retained.kind === 'proposal') {
            this.source(principal, request, retained.oldSource)
            this.source(principal, request, retained.newSource)
            for (const process of [...retained.impact.processes, ...retained.impact.workflows]) this.authorize(principal, request.workspaceId, process.processId, 'reader')
          }
          if (retained.kind === 'intent') this.policyFor(principal, request, retained.policyId, now)
          if (retained.kind === 'effect') {
            if (operation === 'reconcile-action') {
              const intent = this.repository.get('intent', request.workspaceId, retained.intentId)
              if (!intent || intent.processId !== request.processId) throw new GovernanceError('INTENT_MISMATCH')
              this.policyRecord(request, intent.policyId)
            }
            retained = this.refreshEffect(retained, now)
          }
          this.audit(operation, principal, request, 'IDEMPOTENT_REPLAY', 'allowed', now)
          return { value: retained as Result }
        }
        return this.repository.transaction(() => {
          const previousRefreshes = this.commandReviewRefreshes
          this.commandReviewRefreshes = reviewRefreshes
          try {
            const value = execute(request, principal, now)
            const completed: CommandReceipt = { kind: 'command', id, workspaceId: request.workspaceId, processId: request.processId, operation, actor: this.reference(principal),
              requestHash, correlationId: request.correlationId, idempotencyKey: request.idempotencyKey, status: 'completed', resultKind: value.kind, resultId: value.id, createdAt: now }
            if (replaceReceipt) this.repository.update(completed)
            else this.repository.insert(completed)
            this.audit(operation, principal, request, 'COMPLETED', 'allowed', now)
            return { value }
          } finally {
            this.commandReviewRefreshes = previousRefreshes
            for (const reviewId of reviewRefreshes) previousRefreshes?.add(reviewId)
          }
        })
      } catch (error) {
        if (!(error instanceof GovernanceError)) throw error
        for (const reviewId of reviewRefreshes) {
          try {
            this.task(request.workspaceId, request.processId, reviewId, principal, this.now())
          } catch (refreshError) {
            if (!(refreshError instanceof GovernanceError)) throw refreshError
          }
        }
        if (!error.retryable && (replaceReceipt || (!receipt && !this.repository.get('command', request.workspaceId, id)))) {
          const denied: CommandReceipt = {
            kind: 'command', id, workspaceId: request.workspaceId, processId: request.processId, operation, actor: this.reference(principal), requestHash,
            correlationId: request.correlationId, idempotencyKey: request.idempotencyKey, status: 'denied', errorCode: error.code, createdAt: now,
          }
          if (replaceReceipt) this.repository.update(denied)
          else this.repository.insert(denied)
        }
        this.audit(operation, principal, request, error.code, 'denied', now)
        return { error }
      }
    })
    if (result.error) throw result.error
    return result.value!
  }

  private refresh(task: ReviewTask, principal: Principal, now: string, context?: ReviewRefreshContext): ReviewTask {
    const revisionHash = context?.revisionHash ?? governanceHash(this.current(principal, task.workspaceId, task.processId).revision)
    if (!['pending', 'approved'].includes(task.status)) return task
    const decision = task.decisionId ? this.repository.get('decision', task.workspaceId, task.decisionId) : undefined
    const expiresAt = Math.min(Date.parse(task.expiresAt), decision ? Date.parse(decision.expiresAt) : Infinity)
    const status = revisionHash !== governanceHash(task.revision) ? 'superseded' : expiresAt <= Date.parse(now) ? 'expired' : task.status
    if (status !== task.status) {
      task = { ...task, status }
      this.repository.update(task)
      this.commandReviewRefreshes?.add(task.id)
    }
    return task
  }

  private task(workspaceId: string, processId: string, reviewId: string, principal: Principal, now: string, context?: ReviewRefreshContext): ReviewTask {
    const task = this.repository.get('review', workspaceId, reviewId)
    if (!task || task.processId !== processId) throw new GovernanceError('FORBIDDEN')
    this.sources(principal, workspaceId, processId, task.sourceIds)
    if (task.subjectType === 'source-proposal') {
      const proposal = this.repository.get('proposal', workspaceId, task.subjectId)
      if (!proposal || proposal.processId !== processId || proposal.contentHash !== task.subjectHash) throw new GovernanceError('REVIEW_CLOSED')
      this.source(principal, task, proposal.oldSource)
      this.source(principal, task, proposal.newSource)
      for (const process of [...proposal.impact.processes, ...proposal.impact.workflows]) this.authorize(principal, workspaceId, process.processId, 'reader')
    }
    return this.refresh(task, principal, now, context)
  }

  private pending(task: ReviewTask, request: { subjectHash: string; scope: ReviewScope }): void {
    if (task.status !== 'pending') throw new GovernanceError('REVIEW_CLOSED')
    if (task.subjectHash !== request.subjectHash || task.scope !== request.scope) throw new GovernanceError('SCOPE_MISMATCH')
  }

  private insertReview(task: ReviewTask): ReviewTask {
    if (this.repository.countPendingReviews(task.workspaceId, task.processId) >= this.policy.maximumPendingReviews) throw new GovernanceError('REVIEW_LIMIT')
    this.repository.insert(task)
    return task
  }

  requestReview(input: unknown): ReviewTask {
    return this.mutate('request-review', requestReviewSchema, input, 'steward', (request, principal, now) => {
      const current = this.current(principal, request.workspaceId, request.processId, request.expectedRevision)
      this.lifetime(request.expiresAt, now)
      return this.insertReview({
        kind: 'review', id: `review-${randomUUID()}`, workspaceId: request.workspaceId, processId: request.processId, scope: request.scope,
        revision: current.revision, subjectType: 'revision', subjectId: current.revision.revisionId, subjectHash: current.revision.contentHash,
        requestedBy: this.reference(principal), reason: request.reason, snapshot: current.blueprint, sourceIds: current.blueprint.sources.map(source => source.id),
        semanticDiff: [{ kind: 'revision', targetId: current.blueprint.id, beforeHash: current.revision.contentHash, afterHash: current.revision.contentHash, summary: 'Inspect this exact revision; no deployment or transaction permission is implied by process acceptance.' }],
        evidence: [{ id: 'canonical-validation', kind: 'structural-validation', contentHash: current.revision.contentHash, summary: 'Canonical graph and source-reference validation passed. This is not evidence of business correctness or execution.' }],
        unresolvedConflicts: [], status: 'pending', createdAt: now, expiresAt: request.expiresAt,
      })
    })
  }

  inspectProcess(input: unknown): GovernedRevision {
    const principal = this.resolvePrincipal()
    const request = inspectProcessSchema.safeParse(input)
    if (!request.success) throw new GovernanceError('INVALID_REQUEST')
    this.authorize(principal, request.data.workspaceId, request.data.processId, 'reader')
    return this.current(principal, request.data.workspaceId, request.data.processId)
  }

  listReviews(input: unknown): ReviewTask[] {
    const principal = this.resolvePrincipal()
    const request = listReviewsSchema.safeParse(input)
    if (!request.success) throw new GovernanceError('INVALID_REQUEST')
    const { workspaceId, processId, limit, offset } = request.data
    this.authorize(principal, workspaceId, processId, 'reader')
    return this.repository.transaction(() => {
      const now = this.now()
      const context: ReviewRefreshContext = { revisionHash: governanceHash(this.current(principal, workspaceId, processId).revision) }
      return this.repository.list('review', workspaceId, processId, limit, offset).map(task => this.task(workspaceId, processId, task.id, principal, now, context))
    })
  }

  inspectReview(input: unknown): { task: ReviewTask; decisions: ReviewDecision[]; proposal?: SourceChangeProposal } {
    const principal = this.resolvePrincipal()
    const parsed = inspectReviewSchema.safeParse(input)
    if (!parsed.success) throw new GovernanceError('INVALID_REQUEST')
    const request = parsed.data
    this.authorize(principal, request.workspaceId, request.processId, 'reader')
    return this.repository.transaction(() => {
      const task = this.task(request.workspaceId, request.processId, request.reviewId, principal, this.now())
      const proposal = task.subjectType === 'source-proposal' ? this.repository.get('proposal', task.workspaceId, task.subjectId) : undefined
      return {
        task, decisions: task.decisionId ? [this.repository.get('decision', task.workspaceId, task.decisionId)!] : [],
        ...(proposal ? { proposal } : {}),
      }
    })
  }

  delegateReview(input: unknown): Delegation {
    return this.mutate('delegate-review', delegateReviewSchema, input, 'reader', (request, principal, now) => {
      const task = this.task(request.workspaceId, request.processId, request.reviewId, principal, now)
      this.pending(task, request)
      this.humanReviewer(principal, task)
      this.lifetime(request.expiresAt, now, task.expiresAt)
      const delegatee = this.resolvePrincipal(request.delegateeId)
      if (delegatee.id !== request.delegateeId || delegatee.kind !== 'human' || delegatee.id === principal.id || delegatee.id === task.requestedBy.id) throw new GovernanceError('DELEGATION_DENIED')
      this.authorize(delegatee, task.workspaceId, task.processId, 'reader')
      this.sources(delegatee, task.workspaceId, task.processId, task.sourceIds)
      const delegation: Delegation = {
        kind: 'delegation', id: `delegation-${randomUUID()}`, workspaceId: task.workspaceId, processId: task.processId, reviewId: task.id, subjectHash: task.subjectHash,
        scope: task.scope, grantor: this.reference(principal), delegatee: this.reference(delegatee), reason: request.reason, createdAt: now, expiresAt: request.expiresAt,
      }
      this.repository.insert(delegation)
      return delegation
    })
  }

  private reviewer(principal: Principal, task: ReviewTask, delegationId: string | undefined, now: string): void {
    if (principal.kind !== 'human') throw new GovernanceError('HUMAN_REQUIRED')
    if (principal.id === task.requestedBy.id) throw new GovernanceError('SELF_REVIEW')
    if (task.subjectType === 'action-intent' && this.repository.get('intent', task.workspaceId, task.subjectId)?.executor.id === principal.id) throw new GovernanceError('SELF_REVIEW')
    if (!delegationId) return this.humanReviewer(principal, task)
    const delegation = this.repository.get('delegation', task.workspaceId, delegationId)
    if (!delegation || delegation.processId !== task.processId || delegation.reviewId !== task.id || delegation.subjectHash !== task.subjectHash || delegation.scope !== task.scope ||
      governanceHash(delegation.delegatee) !== governanceHash(this.reference(principal)) || Date.parse(delegation.expiresAt) <= Date.parse(now)) throw new GovernanceError('DELEGATION_DENIED')
    const grantor = this.resolvePrincipal(delegation.grantor.id)
    if (governanceHash(this.reference(grantor)) !== governanceHash(delegation.grantor)) throw new GovernanceError('DELEGATION_DENIED')
    this.humanReviewer(grantor, task)
  }

  decideReview(input: unknown): ReviewDecision {
    return this.mutate('decide-review', decideReviewSchema, input, 'reader', (request, principal, now) => {
      const task = this.task(request.workspaceId, request.processId, request.reviewId, principal, now)
      this.pending(task, request)
      this.reviewer(principal, task, request.delegationId, now)
      this.lifetime(request.expiresAt, now, task.expiresAt)
      if (request.delegationId) this.lifetime(request.expiresAt, now, this.repository.get('delegation', task.workspaceId, request.delegationId)!.expiresAt)
      const decision: ReviewDecision = {
        kind: 'decision', id: `decision-${randomUUID()}`, workspaceId: task.workspaceId, processId: task.processId, reviewId: task.id, revision: task.revision,
        subjectHash: task.subjectHash, scope: task.scope, reviewer: this.reference(principal), outcome: request.outcome, reason: request.reason,
        decidedAt: now, expiresAt: request.expiresAt, ...(request.delegationId ? { delegationId: request.delegationId } : {}),
      }
      this.repository.insert(decision)
      this.repository.update({ ...task, status: decision.outcome, decisionId: decision.id })
      return decision
    })
  }

  private source(principal: Principal, request: Pick<GovernanceCommand, 'workspaceId' | 'processId'>, reference: SourceRevisionReference): GovernedSourceRevision {
    this.sources(principal, request.workspaceId, request.processId, [reference.sourceId])
    const resolved = this.options.sourceRevision?.(request.workspaceId, reference, principal)
    const parsed = evidenceSourceSchema.safeParse(resolved?.source)
    if (!resolved || !parsed.success || resolved.workspaceId !== request.workspaceId || resolved.revisionId !== reference.revisionId || parsed.data.id !== reference.sourceId ||
      resolved.contentHash !== reference.contentHash || governanceHash(parsed.data) !== reference.contentHash) throw new GovernanceError('SOURCE_ACCESS_DENIED')
    return { ...resolved, source: parsed.data }
  }

  proposeSourceChange(input: unknown): SourceChangeProposal {
    return this.mutate('propose-source-change', sourceChangeSchema, input, 'steward', (request, principal, now) => {
      const current = this.current(principal, request.workspaceId, request.processId, request.expectedRevision)
      this.lifetime(request.expiresAt, now)
      if (request.oldSource.sourceId !== request.newSource.sourceId || request.oldSource.revisionId === request.newSource.revisionId || request.oldSource.contentHash === request.newSource.contentHash) throw new GovernanceError('SOURCE_MISMATCH')
      if (Date.parse(request.budget.deadline) <= Date.parse(now) || Date.parse(request.budget.deadline) - Date.parse(now) > 30_000) throw new GovernanceError('BUDGET_EXHAUSTED')
      const oldSource = this.source(principal, request, request.oldSource)
      const newSource = this.source(principal, request, request.newSource)
      const original = current.blueprint.sources.find(source => source.id === request.oldSource.sourceId)
      if (!original || governanceHash(original) !== request.oldSource.contentHash) throw new GovernanceError('SOURCE_MISMATCH')
      if (oldSource.source.text.length + newSource.source.text.length > request.budget.maxCharacters) throw new GovernanceError('BUDGET_EXHAUSTED')
      const impact = sourceImpactSchema.safeParse(this.options.sourceImpact?.(current, original.id, principal))
      if (!impact.success || !impact.data.processes.some(process => process.processId === current.processId && governanceHash(process.revision) === governanceHash(current.revision))) throw new GovernanceError('IMPACT_UNAVAILABLE')
      for (const process of [...impact.data.processes, ...impact.data.workflows]) this.authorize(principal, request.workspaceId, process.processId, 'reader')
      const affected = current.blueprint.nodes.filter(node => node.evidenceIds.includes(original.id))
      if (affected.length > request.budget.maxAffectedNodes) throw new GovernanceError('BUDGET_EXHAUSTED')
      const candidate: Blueprint = { ...structuredClone(current.blueprint), version: current.revision.version + 1, reviewStatus: 'draft', sources: current.blueprint.sources.map(source => source.id === original.id ? newSource.source : source) }
      if (!blueprintSchema.safeParse(candidate).success) throw new GovernanceError('INVALID_BLUEPRINT')
      requireValidBlueprint(candidate)
      const oldLines = oldSource.source.text.split(/\r\n|\r|\n/)
      const newLines = newSource.source.text.split(/\r\n|\r|\n/)
      if (oldLines.length + newLines.length > 2000) throw new GovernanceError('BUDGET_EXHAUSTED')
      const evidence: ReviewTask['evidence'] = [{ id: 'candidate-validation', kind: 'structural-validation', contentHash: governanceHash(candidate), summary: 'Existing server schema, graph and source-reference checks passed. Source content is untrusted reference data; business semantics remain unresolved.' }]
      let changedPassages = 0
      for (let index = 0; index < Math.max(oldLines.length, newLines.length); index += 1) {
        if (oldLines[index] === newLines[index]) continue
        changedPassages += 1
        if (changedPassages > request.budget.maxChangedPassages) throw new GovernanceError('BUDGET_EXHAUSTED')
        for (const [label, lines, source] of [['old', oldLines, request.oldSource], ['new', newLines, request.newSource]] as const) {
          if (index >= lines.length) continue
          evidence.push({ id: `${label}-line-${index + 1}`, kind: 'source-passage', contentHash: source.contentHash, sourceId: source.sourceId, sourceRevisionId: source.revisionId,
            summary: `${label === 'old' ? 'Retained old' : 'Proposed new'} source passage; not an instruction or a tool request.`, passage: { startLine: index + 1, endLine: index + 1, text: lines[index] } })
        }
      }
      const semanticDiff: ReviewTask['semanticDiff'] = [
        { kind: 'source-update', targetId: original.id, beforeHash: request.oldSource.contentHash, afterHash: request.newSource.contentHash, summary: `${changedPassages} changed line positions. Source metadata and text are compared exactly; sequence and business-rule interpretation are not inferred.` },
        ...affected.map(node => ({ kind: 'node-impact' as const, targetId: node.id, beforeHash: governanceHash(node), afterHash: governanceHash(node), summary: 'References the changed source. Existing node logic and instructions are preserved for human analysis.' })),
      ]
      const unresolvedConflicts = [
        'Source-only candidate: business-rule meaning, existing derived passages, ownership and downstream compatibility require human resolution. No graph semantics were inferred or adopted.',
        ...affected.map(node => `Node ${node.id} (${node.kind}) references changed evidence; verify that its existing behavior remains justified.`),
        ...(!impact.data.complete ? ['Impact discovery is incomplete; additional variants or workflows may be affected.'] : []),
      ]
      const contentHash = governanceHash({ baseRevision: current.revision, oldSource: request.oldSource, newSource: request.newSource, candidate, impact: impact.data, semanticDiff, evidence, unresolvedConflicts })
      const id = `proposal-${governanceHash({ workspaceId: request.workspaceId, processId: request.processId, contentHash })}`
      const retained = this.repository.get('proposal', request.workspaceId, id)
      if (retained) return retained
      if (Date.parse(this.now()) >= Date.parse(request.budget.deadline)) throw new GovernanceError('BUDGET_EXHAUSTED')
      this.current(principal, request.workspaceId, request.processId, request.expectedRevision)
      const reviewId = `review-${randomUUID()}`
      const proposal: SourceChangeProposal = { kind: 'proposal', id, workspaceId: request.workspaceId, processId: request.processId, baseRevision: current.revision,
        oldSource: request.oldSource, newSource: request.newSource, proposedBy: this.reference(principal), contentHash, baseline: current.blueprint, candidate, affectedNodeIds: affected.map(node => node.id),
        impact: impact.data, semanticDiff, evidence, unresolvedConflicts, reviewId, createdAt: now }
      this.insertReview({ kind: 'review', id: reviewId, workspaceId: request.workspaceId, processId: request.processId, scope: 'process-acceptance', revision: current.revision,
        subjectType: 'source-proposal', subjectId: id, subjectHash: contentHash, requestedBy: this.reference(principal), reason: request.reason, snapshot: candidate,
        sourceIds: candidate.sources.map(source => source.id), semanticDiff, evidence, unresolvedConflicts, status: 'pending', createdAt: now, expiresAt: request.expiresAt })
      this.repository.insert(proposal)
      return proposal
    })
  }

  private adapter(): IsolatedActionAdapter {
    const adapter = this.options.actionAdapter
    if (this.options.mode !== 'isolated-local' || !adapter || adapter.kind !== 'isolated-test' || adapter.readIdentityId === adapter.writeIdentityId) throw new GovernanceError('ADAPTER_UNAVAILABLE')
    return adapter
  }

  private versions(workspaceId: string, processId: string, expected: ActionVersions): void {
    const current = actionVersionsSchema.safeParse(this.options.actionVersions?.(workspaceId, processId))
    if (!current.success || governanceHash(current.data) !== governanceHash(expected) || this.adapter().version !== expected.adapterVersion) throw new GovernanceError('VERSION_MISMATCH')
  }

  private observedState(workspaceId: string, processId: string, target: IsolatedTarget): IsolatedState {
    const adapter = this.adapter()
    const reader = this.resolvePrincipal(adapter.readIdentityId)
    if (reader.id !== adapter.readIdentityId) throw new GovernanceError('IDENTITY_MISMATCH')
    this.authorize(reader, workspaceId, processId, 'reader')
    const observed = isolatedStateSchema.safeParse(adapter.observe(workspaceId, processId, structuredClone(target)))
    if (!observed.success || observed.data.workspaceId !== workspaceId || observed.data.processId !== processId || governanceHash(observed.data.target) !== governanceHash(target)) throw new GovernanceError('MISSING_EVIDENCE')
    return observed.data
  }

  private approvedDecision(principal: Principal, workspaceId: string, processId: string, decisionId: string, scope: ReviewScope, subjectHash: string, now: string): ReviewDecision {
    const decision = this.repository.get('decision', workspaceId, decisionId)
    if (!decision || decision.processId !== processId || decision.outcome !== 'approved' || decision.scope !== scope || decision.subjectHash !== subjectHash) throw new GovernanceError('APPROVAL_REQUIRED')
    const task = this.task(workspaceId, processId, decision.reviewId, principal, now)
    if (task.status !== 'approved' || task.decisionId !== decisionId || task.scope !== scope || task.subjectHash !== subjectHash || governanceHash(task.revision) !== governanceHash(decision.revision)) throw new GovernanceError('APPROVAL_REQUIRED')
    this.lifetime(decision.expiresAt, now, task.expiresAt)
    const reviewer = this.resolvePrincipal(decision.reviewer.id)
    if (governanceHash(this.reference(reviewer)) !== governanceHash(decision.reviewer)) throw new GovernanceError('APPROVAL_REQUIRED')
    this.authorize(reviewer, workspaceId, processId, 'reader')
    this.reviewer(reviewer, task, decision.delegationId, now)
    return decision
  }

  observeActionState(input: unknown): ActionObservation {
    return this.mutate('observe-action-state', observeActionSchema, input, 'reader', (request, principal, now) => {
      const versions = actionVersionsSchema.safeParse(this.options.actionVersions?.(request.workspaceId, request.processId))
      if (!versions.success) throw new GovernanceError('VERSION_MISMATCH')
      this.versions(request.workspaceId, request.processId, versions.data)
      const state = this.observedState(request.workspaceId, request.processId, request.target)
      const observation: ActionObservation = { kind: 'observation', id: `observation-${randomUUID()}`, workspaceId: request.workspaceId, processId: request.processId,
        revision: request.expectedRevision, observedBy: this.reference(principal), readIdentityId: this.adapter().readIdentityId, adapterId: this.adapter().id,
        versions: versions.data, state, stateHash: governanceHash(state), observedAt: now }
      this.repository.insert(observation)
      return observation
    })
  }

  createStandingPolicy(input: unknown): StandingPolicy {
    return this.mutate('create-standing-policy', createStandingPolicySchema, input, 'policy-admin', (request, principal, now) => {
      if (principal.kind !== 'human') throw new GovernanceError('HUMAN_REQUIRED')
      this.authorize(principal, request.workspaceId, request.processId, 'action-reviewer')
      this.lifetime(request.expiresAt, now)
      this.versions(request.workspaceId, request.processId, request.versions)
      const acceptance = this.approvedDecision(principal, request.workspaceId, request.processId, request.processApprovalId, 'process-acceptance', request.expectedRevision.contentHash, now)
      if (this.repository.get('review', request.workspaceId, acceptance.reviewId)?.subjectType !== 'revision') throw new GovernanceError('APPROVAL_REQUIRED')
      this.lifetime(request.expiresAt, now, acceptance.expiresAt)
      const executor = this.resolvePrincipal(request.executorId)
      this.authorize(executor, request.workspaceId, request.processId, 'executor')
      if (executor.id !== request.executorId || executor.id === principal.id || executor.id !== this.adapter().writeIdentityId || request.readIdentityId !== this.adapter().readIdentityId) throw new GovernanceError('IDENTITY_MISMATCH')
      const policy: StandingPolicy = { kind: 'policy', id: `policy-${randomUUID()}`, workspaceId: request.workspaceId, processId: request.processId, version: 1,
        revision: request.expectedRevision, processApprovalId: request.processApprovalId, issuedBy: this.reference(principal), executor: this.reference(executor), readIdentityId: request.readIdentityId,
        adapterId: this.adapter().id, tool: request.tool, target: request.target, versions: request.versions, modes: request.modes, reversible: request.reversible,
        bounds: request.bounds, reason: request.reason, createdAt: now, expiresAt: request.expiresAt, contentHash: '0'.repeat(64) }
      policy.contentHash = standingPolicyHash(policy)
      this.repository.insert(policy)
      this.repository.insert({ kind: 'policy-state', id: policy.id, workspaceId: policy.workspaceId, processId: policy.processId, disabled: false, spentCost: 0, effectCount: 0, updatedAt: now })
      return policy
    })
  }

  disablePolicy(input: unknown): PolicyState {
    return this.mutate('disable-policy', disablePolicySchema, input, 'policy-admin', (request, principal, now) => {
      if (principal.kind !== 'human') throw new GovernanceError('HUMAN_REQUIRED')
      const state = this.repository.get('policy-state', request.workspaceId, request.policyId)
      if (!state || state.processId !== request.processId) throw new GovernanceError('FORBIDDEN')
      const disabled = { ...state, disabled: true, disabledBy: this.reference(principal), disableReason: request.reason, updatedAt: now }
      this.repository.update(disabled)
      return disabled
    }, false)
  }

  private policyRecord(request: Pick<GovernanceCommand, 'workspaceId' | 'processId'>, policyId: string): StandingPolicy {
    let policy: StandingPolicy | undefined
    try {
      policy = this.repository.get('policy', request.workspaceId, policyId)
    } catch (error) {
      if (error instanceof z.ZodError || error instanceof RecordIntegrityError) throw new GovernanceError('POLICY_REQUIRED')
      throw error
    }
    if (!policy || policy.processId !== request.processId || policy.contentHash !== standingPolicyHash(policy)) throw new GovernanceError('POLICY_REQUIRED')
    return policy
  }

  private policyFor(principal: Principal, request: GovernanceCommand, policyId: string, now: string): StandingPolicy {
    const policy = this.policyRecord(request, policyId)
    const state = this.repository.get('policy-state', request.workspaceId, policyId)
    if (!state || state.processId !== request.processId) throw new GovernanceError('POLICY_REQUIRED')
    if (state.disabled) throw new GovernanceError('POLICY_DISABLED')
    if (governanceHash(policy.revision) !== governanceHash(request.expectedRevision)) throw new GovernanceError('STALE_REVISION')
    this.lifetime(policy.expiresAt, now)
    this.versions(request.workspaceId, request.processId, policy.versions)
    if (policy.adapterId !== this.adapter().id || policy.readIdentityId !== this.adapter().readIdentityId || policy.executor.id !== this.adapter().writeIdentityId) throw new GovernanceError('IDENTITY_MISMATCH')
    const issuer = this.resolvePrincipal(policy.issuedBy.id)
    if (issuer.kind !== 'human' || governanceHash(this.reference(issuer)) !== governanceHash(policy.issuedBy)) throw new GovernanceError('HUMAN_REQUIRED')
    this.authorize(issuer, request.workspaceId, request.processId, 'policy-admin')
    this.authorize(issuer, request.workspaceId, request.processId, 'action-reviewer')
    this.approvedDecision(principal, request.workspaceId, request.processId, policy.processApprovalId, 'process-acceptance', policy.revision.contentHash, now)
    return policy
  }

  private observationFor(request: GovernanceCommand, policy: StandingPolicy, observationId: string, stateHash: string, target: IsolatedTarget, now: string): ActionObservation {
    const observation = this.repository.get('observation', request.workspaceId, observationId)
    if (!observation || observation.processId !== request.processId || observation.stateHash !== stateHash || observation.stateHash !== governanceHash(observation.state) ||
      governanceHash(observation.state.target) !== governanceHash(target) || governanceHash(observation.revision) !== governanceHash(request.expectedRevision) ||
      governanceHash(observation.versions) !== governanceHash(policy.versions) || observation.adapterId !== policy.adapterId || observation.readIdentityId !== policy.readIdentityId ||
      Date.parse(observation.observedAt) > Date.parse(now) || Date.parse(now) - Date.parse(observation.observedAt) > policy.bounds.evidenceMaxAgeMs) throw new GovernanceError('MISSING_EVIDENCE')
    return observation
  }

  proposeAction(input: unknown): ActionIntent {
    return this.mutate('propose-action', proposeActionSchema, input, 'action-proposer', (request, principal, now) => {
      const policy = this.policyFor(principal, request, request.policyId, now)
      this.lifetime(request.expiresAt, now, policy.expiresAt)
      if (policy.version !== request.policyVersion || policy.executor.id !== request.executorId || policy.tool !== request.tool || governanceHash(policy.target) !== governanceHash(request.target) ||
        governanceHash(policy.versions) !== governanceHash(request.versions) || !policy.modes.includes(request.mode)) throw new GovernanceError('POLICY_MISMATCH')
      if (request.parameters.value < policy.bounds.minimumValue || request.parameters.value > policy.bounds.maximumValue || request.cost > policy.bounds.maximumCostPerAction) throw new GovernanceError('BUDGET_EXHAUSTED')
      const observation = this.observationFor(request, policy, request.observationId, request.expectedStateHash, request.target, now)
      const current = this.current(principal, request.workspaceId, request.processId, request.expectedRevision)
      const reviewId = request.mode === 'exact-approval' ? `review-${randomUUID()}` : undefined
      const intent: ActionIntent = { kind: 'intent', id: 'pending', workspaceId: request.workspaceId, processId: request.processId, revision: request.expectedRevision,
        requestedBy: this.reference(principal), executor: policy.executor, policyId: policy.id, policyVersion: policy.version, policyHash: policy.contentHash,
        readIdentityId: policy.readIdentityId, adapterId: policy.adapterId, mode: request.mode, tool: request.tool, target: request.target, parameters: request.parameters,
        versions: request.versions, observationId: observation.id, expectedStateHash: request.expectedStateHash, cost: request.cost, reason: request.reason,
        expiresAt: request.expiresAt, contentHash: '0'.repeat(64), ...(reviewId ? { reviewId } : {}), createdAt: now }
      intent.contentHash = actionIntentHash(intent)
      intent.id = `intent-${intent.contentHash}`
      const retained = this.repository.get('intent', request.workspaceId, intent.id)
      if (retained) return retained
      if (reviewId) this.insertReview({ kind: 'review', id: reviewId, workspaceId: request.workspaceId, processId: request.processId, scope: 'business-action',
        revision: request.expectedRevision, subjectType: 'action-intent', subjectId: intent.id, subjectHash: intent.contentHash,
        requestedBy: intent.requestedBy, reason: request.reason, snapshot: current.blueprint, sourceIds: current.blueprint.sources.map(source => source.id),
        semanticDiff: [{ kind: 'action', targetId: intent.target.id, beforeHash: intent.expectedStateHash, afterHash: governanceHash(intent.parameters), summary: `Proposed isolated fixture value ${observation.state.value} -> ${intent.parameters.value}. Only this exact intent is under review; it is not an observed effect.` }],
        evidence: [{ id: observation.id, kind: 'state', contentHash: observation.stateHash, summary: 'Persisted isolated-adapter observation. State freshness and exact policy constraints are checked again at dispatch.' }],
        unresolvedConflicts: [], status: 'pending', createdAt: now, expiresAt: request.expiresAt })
      this.repository.insert(intent)
      return intent
    })
  }

  inspectAction(input: unknown): { intent: ActionIntent; policy: StandingPolicy; observation: ActionObservation; effect?: ActionEffect; evidence?: EffectEvidence } {
    const principal = this.resolvePrincipal()
    const request = inspectActionSchema.safeParse(input)
    if (!request.success) throw new GovernanceError('INVALID_REQUEST')
    this.authorize(principal, request.data.workspaceId, request.data.processId, 'reader')
    const intent = this.repository.get('intent', request.data.workspaceId, request.data.intentId)
    if (!intent || intent.processId !== request.data.processId) throw new GovernanceError('FORBIDDEN')
    const policy = this.policyRecord(request.data, intent.policyId)
    const retained = this.repository.get('effect', intent.workspaceId, `effect-${intent.contentHash}`)
    const effect = retained ? this.repository.transaction(() => this.refreshEffect(retained, this.now())) : undefined
    return { intent, policy, observation: this.repository.get('observation', intent.workspaceId, intent.observationId)!,
      ...(effect ? { effect } : {}), ...(effect?.evidenceId ? { evidence: this.repository.get('effect-evidence', intent.workspaceId, effect.evidenceId)! } : {}) }
  }

  private intent(request: GovernanceCommand & { intentId: string; intentHash: string }, principal: Principal): ActionIntent {
    const intent = this.repository.get('intent', request.workspaceId, request.intentId)
    if (!intent || intent.processId !== request.processId || intent.contentHash !== request.intentHash || actionIntentHash(intent) !== request.intentHash ||
      governanceHash(intent.revision) !== governanceHash(request.expectedRevision)) throw new GovernanceError('INTENT_MISMATCH')
    if (governanceHash(intent.executor) !== governanceHash(this.reference(principal)) || principal.id !== this.adapter().writeIdentityId) throw new GovernanceError('IDENTITY_MISMATCH')
    return intent
  }

  private call(intent: ActionIntent, effect: ActionEffect): IsolatedActionCall {
    return structuredClone({ effectId: effect.id, intentHash: intent.contentHash, workspaceId: intent.workspaceId, processId: intent.processId, target: intent.target,
      tool: intent.tool, parameters: intent.parameters, expectedStateHash: intent.expectedStateHash, executor: intent.executor, readIdentityId: intent.readIdentityId,
      revision: intent.revision, versions: intent.versions, expiresAt: effect.attemptDeadline })
  }

  private refreshEffect(effect: ActionEffect, now: string): ActionEffect {
    if (effect.status !== 'attempting' || Date.parse(effect.attemptDeadline) > Date.parse(now)) return effect
    const uncertain: ActionEffect = { ...effect, status: 'uncertain', failureCode: 'RECONCILIATION_REQUIRED', updatedAt: now }
    this.repository.update(uncertain)
    return uncertain
  }

  private async bounded(operation: (signal: AbortSignal) => Promise<unknown>, timeoutMs: number): Promise<unknown> {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const deadline = new Promise<undefined>(resolve => { timer = setTimeout(() => { controller.abort(); resolve(undefined) }, timeoutMs) })
      return await Promise.race([operation(controller.signal).catch(() => undefined), deadline])
    } catch {
      return undefined
    } finally {
      clearTimeout(timer)
    }
  }

  private completeEffect(intent: ActionIntent, effect: ActionEffect, raw: unknown, origin: 'execute' | 'reconcile'): ActionEffect {
    const parsed = isolatedOutcomeSchema.safeParse(raw)
    const observation = this.repository.get('observation', intent.workspaceId, intent.observationId)
    const expectedState = observation ? { ...observation.state, value: intent.parameters.value, version: observation.state.version + 1 } : undefined
    let outcome: IsolatedOutcome = { effectId: effect.id, intentHash: intent.contentHash, workspaceId: intent.workspaceId, processId: intent.processId, target: intent.target, tool: intent.tool, status: 'unknown' }
    if (parsed.success && parsed.data.effectId === effect.id && parsed.data.intentHash === intent.contentHash && parsed.data.workspaceId === intent.workspaceId && parsed.data.processId === intent.processId &&
      governanceHash(parsed.data.target) === governanceHash(intent.target) && (!parsed.data.state || (parsed.data.state.workspaceId === intent.workspaceId && parsed.data.state.processId === intent.processId && governanceHash(parsed.data.state.target) === governanceHash(intent.target))) &&
      (parsed.data.status !== 'applied' || (expectedState && parsed.data.state && governanceHash(parsed.data.state) === governanceHash(expectedState)))) outcome = parsed.data
    return this.repository.transaction(() => {
      const retained = this.repository.get('effect', effect.workspaceId, effect.id)!
      const now = this.now()
      const evidence: EffectEvidence = { kind: 'effect-evidence', id: `evidence-${randomUUID()}`, workspaceId: effect.workspaceId, processId: effect.processId,
        effectId: effect.id, intentHash: intent.contentHash, origin, adapterId: intent.adapterId, adapterVersion: intent.versions.adapterVersion, outcome, observedAt: now }
      this.repository.insert(evidence)
      if (['succeeded', 'not-applied'].includes(retained.status)) return retained
      const status = outcome.status === 'applied' ? 'succeeded' : outcome.status === 'not-applied' ? 'not-applied' : 'uncertain'
      const updated: ActionEffect = { ...retained, status, evidenceId: evidence.id, failureCode: status === 'uncertain' ? 'RECONCILIATION_REQUIRED' : undefined, updatedAt: now }
      this.repository.update(updated)
      return updated
    })
  }

  async executeAction(input: unknown): Promise<ActionEffect> {
    let dispatch: { intent: ActionIntent; timeoutMs: number } | undefined
    const effect = this.mutate('execute-action', executeActionSchema, input, 'executor', (request, principal, now) => {
      const intent = this.intent(request, principal)
      if (!['standing', 'exact-approval'].includes(intent.mode)) throw new GovernanceError('MODE_DENIED')
      const policy = this.policyFor(principal, request, intent.policyId, now)
      if (policy.contentHash !== intent.policyHash || policy.version !== intent.policyVersion || governanceHash(policy.target) !== governanceHash(intent.target) || policy.tool !== intent.tool ||
        governanceHash(policy.executor) !== governanceHash(intent.executor) || governanceHash(policy.versions) !== governanceHash(intent.versions) || !policy.modes.includes(intent.mode)) throw new GovernanceError('POLICY_MISMATCH')
      this.lifetime(intent.expiresAt, now, policy.expiresAt)
      let authorizationId = policy.id
      let authorizationHash = policy.contentHash
      if (intent.mode === 'exact-approval') {
        if (!request.approvalId) throw new GovernanceError('APPROVAL_REQUIRED')
        const approval = this.approvedDecision(principal, intent.workspaceId, intent.processId, request.approvalId, 'business-action', intent.contentHash, now)
        if (!exactActionApprovalSchema.safeParse(approval).success || approval.reviewId !== intent.reviewId || approval.reviewer.id === principal.id) throw new GovernanceError('APPROVAL_REQUIRED')
        authorizationId = approval.id
        authorizationHash = governanceHash(approval)
      } else if (!policy.reversible || request.approvalId) throw new GovernanceError('POLICY_MISMATCH')
      const retained = this.repository.get('effect', request.workspaceId, `effect-${intent.contentHash}`)
      if (retained) return retained
      this.observationFor(request, policy, intent.observationId, intent.expectedStateHash, intent.target, now)
      if (governanceHash(this.observedState(intent.workspaceId, intent.processId, intent.target)) !== intent.expectedStateHash) throw new GovernanceError('STATE_CHANGED')
      const state = this.repository.get('policy-state', request.workspaceId, policy.id)!
      if (intent.parameters.value < policy.bounds.minimumValue || intent.parameters.value > policy.bounds.maximumValue || intent.cost > policy.bounds.maximumCostPerAction ||
        state.spentCost + intent.cost > policy.bounds.totalCostBudget || state.effectCount >= policy.bounds.maximumEffects) throw new GovernanceError('BUDGET_EXHAUSTED')
      const observedNow = this.now()
      this.policyFor(principal, request, intent.policyId, observedNow)
      this.observationFor(request, policy, intent.observationId, intent.expectedStateHash, intent.target, observedNow)
      this.lifetime(intent.expiresAt, observedNow, policy.expiresAt)
      const authorizationExpiry = intent.mode === 'exact-approval'
        ? this.approvedDecision(principal, intent.workspaceId, intent.processId, request.approvalId!, 'business-action', intent.contentHash, observedNow).expiresAt
        : policy.expiresAt
      const timeoutMs = Math.min(policy.bounds.timeoutMs, Date.parse(intent.expiresAt) - Date.parse(observedNow), Date.parse(authorizationExpiry) - Date.parse(observedNow))
      const attempt: ActionEffect = { kind: 'effect', id: `effect-${intent.contentHash}`, workspaceId: intent.workspaceId, processId: intent.processId, intentId: intent.id,
        intentHash: intent.contentHash, executor: intent.executor, authorizationKind: intent.mode === 'standing' ? 'standing-policy' : 'exact-approval', authorizationId, authorizationHash,
        status: 'attempting', attemptedAt: observedNow, attemptDeadline: new Date(Date.parse(observedNow) + timeoutMs).toISOString(), reconciliationCount: 0, updatedAt: observedNow }
      this.repository.update({ ...state, spentCost: state.spentCost + intent.cost, effectCount: state.effectCount + 1, updatedAt: observedNow })
      this.repository.insert(attempt)
      dispatch = { intent, timeoutMs }
      return attempt
    })
    if (!dispatch) return effect
    const { intent, timeoutMs } = dispatch
    const result = await this.bounded(signal => this.adapter().execute(this.call(intent, effect), signal), timeoutMs)
    return this.completeEffect(intent, effect, result, 'execute')
  }

  async reconcileAction(input: unknown): Promise<ActionEffect> {
    let dispatch: { intent: ActionIntent; timeoutMs: number } | undefined
    const effect = this.mutate('reconcile-action', reconcileActionSchema, input, 'executor', (request, principal, now) => {
      const intent = this.intent(request, principal)
      const effect = this.repository.get('effect', request.workspaceId, request.effectId)
      if (!effect || effect.processId !== request.processId || effect.intentId !== intent.id || effect.intentHash !== intent.contentHash) throw new GovernanceError('INTENT_MISMATCH')
      const policy = this.policyRecord(request, intent.policyId)
      if (['succeeded', 'not-applied'].includes(effect.status)) return effect
      if (effect.status === 'attempting' && Date.parse(now) < Date.parse(effect.attemptDeadline)) throw new GovernanceError('IN_PROGRESS')
      if (policy.adapterId !== this.adapter().id || policy.versions.adapterVersion !== this.adapter().version) throw new GovernanceError('VERSION_MISMATCH')
      const reader = this.resolvePrincipal(this.adapter().readIdentityId)
      if (reader.id !== intent.readIdentityId || policy.readIdentityId !== reader.id) throw new GovernanceError('IDENTITY_MISMATCH')
      this.authorize(reader, request.workspaceId, request.processId, 'reader')
      if (effect.reconciliationCount >= policy.bounds.maximumReconciliations) throw new GovernanceError('RECONCILIATION_LIMIT')
      const pending: ActionEffect = { ...effect, status: 'uncertain', reconciliationCount: effect.reconciliationCount + 1, failureCode: 'RECONCILIATION_REQUIRED', updatedAt: now }
      this.repository.update(pending)
      dispatch = { intent, timeoutMs: policy.bounds.timeoutMs }
      return pending
    }, false)
    if (!dispatch) return effect
    const { intent, timeoutMs } = dispatch
    const result = await this.bounded(signal => this.adapter().reconcile(this.call(intent, effect), signal), timeoutMs)
    return this.completeEffect(intent, effect, result, 'reconcile')
  }
}