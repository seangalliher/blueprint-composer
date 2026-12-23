import { z } from 'zod'
import { validateBlueprint } from './blueprint.js'
import type { Blueprint } from './contracts.js'

export const governanceIdSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/)
export const governanceHashSchema = z.string().regex(/^[a-f0-9]{64}$/)
export const governanceTimeSchema = z.iso.datetime({ offset: true })
export const governanceReasonSchema = z.string().trim().min(1).max(2000)
export const governanceRoleSchema = z.enum(['reader', 'steward', 'process-reviewer', 'deployment-reviewer', 'action-reviewer', 'action-proposer', 'executor', 'policy-admin'])
export const reviewScopeSchema = z.enum(['process-acceptance', 'deployment-permission', 'business-action'])
export const principalReferenceSchema = z.strictObject({
  id: governanceIdSchema,
  kind: z.enum(['human', 'agent']),
  authentication: z.enum(['isolated-local', 'organization']),
})
const grantSchema = z.strictObject({
  workspaceId: governanceIdSchema,
  roles: z.array(governanceRoleSchema).min(1).max(8),
  processIds: z.array(governanceIdSchema).min(1).max(128),
  sourceIds: z.array(governanceIdSchema).max(512),
}).refine(grant => new Set(grant.roles).size === grant.roles.length && new Set(grant.processIds).size === grant.processIds.length && new Set(grant.sourceIds).size === grant.sourceIds.length, 'Grants must not contain duplicates.')
export const principalSchema = principalReferenceSchema.extend({ grants: z.array(grantSchema).min(1).max(32) })
export const revisionReferenceSchema = z.strictObject({
  blueprintId: governanceIdSchema,
  revisionId: governanceIdSchema,
  version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1),
  contentHash: governanceHashSchema,
})
export const governedBlueprintSchema = z.custom<Blueprint>(value => validateBlueprint(value).valid, 'A valid canonical blueprint is required.')
export const semanticDiffSchema = z.strictObject({
  kind: z.enum(['revision', 'source-update', 'node-impact', 'action']),
  targetId: governanceIdSchema,
  beforeHash: governanceHashSchema,
  afterHash: governanceHashSchema,
  summary: governanceReasonSchema,
})
export const reviewEvidenceSchema = z.strictObject({
  id: governanceIdSchema,
  kind: z.enum(['source-passage', 'structural-validation', 'test', 'state']),
  contentHash: governanceHashSchema,
  summary: governanceReasonSchema,
  sourceId: governanceIdSchema.optional(),
  sourceRevisionId: governanceIdSchema.optional(),
  passage: z.strictObject({ startLine: z.number().int().positive(), endLine: z.number().int().positive(), text: z.string().max(50_000) })
    .refine(passage => passage.endLine >= passage.startLine).optional(),
}).refine(evidence => evidence.kind !== 'source-passage' || Boolean(evidence.sourceId && evidence.sourceRevisionId && evidence.passage), 'Source evidence needs an exact revision and passage.')
export const authorizationPolicySchema = z.strictObject({
  separateMakerReviewer: z.literal(true),
  maximumReviewLifetimeMs: z.number().int().positive().max(30 * 24 * 60 * 60 * 1000),
  maximumPendingReviews: z.number().int().positive().max(100),
})
const recordFields = { id: governanceIdSchema, workspaceId: governanceIdSchema, processId: governanceIdSchema }
export const reviewTaskSchema = z.strictObject({
  ...recordFields,
  kind: z.literal('review'),
  scope: reviewScopeSchema,
  revision: revisionReferenceSchema,
  subjectType: z.enum(['revision', 'source-proposal', 'action-intent']),
  subjectId: governanceIdSchema,
  subjectHash: governanceHashSchema,
  requestedBy: principalReferenceSchema,
  reason: governanceReasonSchema,
  snapshot: governedBlueprintSchema,
  sourceIds: z.array(governanceIdSchema).max(512),
  semanticDiff: z.array(semanticDiffSchema).min(1).max(256),
  evidence: z.array(reviewEvidenceSchema).min(1).max(512),
  unresolvedConflicts: z.array(governanceReasonSchema).max(256),
  status: z.enum(['pending', 'approved', 'rejected', 'changes-requested', 'superseded', 'expired']),
  decisionId: governanceIdSchema.optional(),
  createdAt: governanceTimeSchema,
  expiresAt: governanceTimeSchema,
})
export const delegationSchema = z.strictObject({
  ...recordFields,
  kind: z.literal('delegation'),
  reviewId: governanceIdSchema,
  subjectHash: governanceHashSchema,
  scope: reviewScopeSchema,
  grantor: principalReferenceSchema,
  delegatee: principalReferenceSchema,
  reason: governanceReasonSchema,
  createdAt: governanceTimeSchema,
  expiresAt: governanceTimeSchema,
}).refine(delegation => delegation.grantor.kind === 'human' && delegation.delegatee.kind === 'human' && delegation.grantor.id !== delegation.delegatee.id, 'Only distinct humans can delegate review.')
export const reviewDecisionSchema = z.strictObject({
  ...recordFields,
  kind: z.literal('decision'),
  reviewId: governanceIdSchema,
  revision: revisionReferenceSchema,
  subjectHash: governanceHashSchema,
  scope: reviewScopeSchema,
  reviewer: principalReferenceSchema,
  outcome: z.enum(['approved', 'rejected', 'changes-requested']),
  reason: governanceReasonSchema,
  decidedAt: governanceTimeSchema,
  expiresAt: governanceTimeSchema,
  delegationId: governanceIdSchema.optional(),
}).refine(decision => decision.reviewer.kind === 'human', 'A decision requires an accountable human.')
export const commandReceiptSchema = z.strictObject({
  ...recordFields,
  kind: z.literal('command'),
  operation: governanceIdSchema,
  actor: principalReferenceSchema,
  requestHash: governanceHashSchema,
  correlationId: governanceIdSchema,
  idempotencyKey: governanceIdSchema,
  status: z.enum(['completed', 'denied']),
  resultKind: governanceIdSchema.optional(),
  resultId: governanceIdSchema.optional(),
  errorCode: governanceIdSchema.optional(),
  createdAt: governanceTimeSchema,
})
export const governanceAuditSchema = z.strictObject({
  ...recordFields,
  kind: z.literal('audit'),
  operation: governanceIdSchema,
  actor: principalReferenceSchema.nullable(),
  correlationId: governanceIdSchema.nullable(),
  outcome: z.enum(['allowed', 'denied']),
  code: governanceIdSchema,
  at: governanceTimeSchema,
})
export const sourceRevisionReferenceSchema = z.strictObject({ sourceId: governanceIdSchema, revisionId: governanceIdSchema, contentHash: governanceHashSchema })
export const sourceImpactSchema = z.strictObject({
  complete: z.boolean(),
  processes: z.array(z.strictObject({ processId: governanceIdSchema, variantId: governanceIdSchema, revision: revisionReferenceSchema })).min(1).max(100),
  workflows: z.array(z.strictObject({ processId: governanceIdSchema, workflowId: governanceIdSchema, blueprintRevision: revisionReferenceSchema })).max(256),
})
export const sourceChangeProposalSchema = z.strictObject({
  ...recordFields,
  kind: z.literal('proposal'),
  baseRevision: revisionReferenceSchema,
  oldSource: sourceRevisionReferenceSchema,
  newSource: sourceRevisionReferenceSchema,
  proposedBy: principalReferenceSchema,
  contentHash: governanceHashSchema,
  baseline: governedBlueprintSchema,
  candidate: governedBlueprintSchema,
  affectedNodeIds: z.array(governanceIdSchema).max(120),
  impact: sourceImpactSchema,
  semanticDiff: z.array(semanticDiffSchema).min(1).max(256),
  evidence: z.array(reviewEvidenceSchema).min(1).max(512),
  unresolvedConflicts: z.array(governanceReasonSchema).max(256),
  reviewId: governanceIdSchema,
  createdAt: governanceTimeSchema,
})
export const isolatedTargetSchema = z.strictObject({ kind: z.literal('isolated-test-record'), id: governanceIdSchema })
export const isolatedToolSchema = z.literal('isolated.set-value')
export const isolatedParametersSchema = z.strictObject({ value: z.number().int().min(0).max(1_000_000) })
export const actionVersionsSchema = z.strictObject({ capabilityVersion: governanceIdSchema, bindingVersion: governanceIdSchema, adapterVersion: governanceIdSchema })
export const actionModeSchema = z.enum(['observe', 'propose', 'standing', 'exact-approval'])
export const isolatedStateSchema = z.strictObject({
  workspaceId: governanceIdSchema, processId: governanceIdSchema, target: isolatedTargetSchema,
  value: z.number().int().min(0).max(1_000_000), version: z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1),
})
export const actionObservationSchema = z.strictObject({
  ...recordFields, kind: z.literal('observation'), revision: revisionReferenceSchema, observedBy: principalReferenceSchema,
  readIdentityId: governanceIdSchema, adapterId: governanceIdSchema, versions: actionVersionsSchema,
  state: isolatedStateSchema, stateHash: governanceHashSchema, observedAt: governanceTimeSchema,
})
export const actionPolicyBoundsSchema = z.strictObject({
  minimumValue: z.number().int().min(0).max(1_000_000), maximumValue: z.number().int().min(0).max(1_000_000),
  maximumCostPerAction: z.number().int().positive().max(1_000_000), totalCostBudget: z.number().int().positive().max(1_000_000),
  maximumEffects: z.number().int().positive().max(1000), evidenceMaxAgeMs: z.number().int().positive().max(300_000),
  timeoutMs: z.number().int().positive().max(5000), maximumReconciliations: z.number().int().positive().max(3),
}).refine(bounds => bounds.minimumValue <= bounds.maximumValue && bounds.maximumCostPerAction <= bounds.totalCostBudget, 'Policy bounds must be consistent.')
export const standingPolicySchema = z.strictObject({
  ...recordFields, kind: z.literal('policy'), version: z.literal(1), revision: revisionReferenceSchema,
  processApprovalId: governanceIdSchema, issuedBy: principalReferenceSchema, executor: principalReferenceSchema,
  readIdentityId: governanceIdSchema, adapterId: governanceIdSchema, tool: isolatedToolSchema, target: isolatedTargetSchema,
  versions: actionVersionsSchema, modes: z.array(actionModeSchema).min(1).max(4), reversible: z.boolean(), bounds: actionPolicyBoundsSchema,
  reason: governanceReasonSchema, createdAt: governanceTimeSchema, expiresAt: governanceTimeSchema, contentHash: governanceHashSchema,
}).refine(policy => policy.issuedBy.kind === 'human' && policy.issuedBy.id !== policy.executor.id && policy.readIdentityId !== policy.executor.id &&
  new Set(policy.modes).size === policy.modes.length && (!policy.modes.includes('standing') || policy.reversible), 'Standing authority requires a distinct human issuer and read/write identities; standing execution must be reversible.')
export const policyStateSchema = z.strictObject({
  ...recordFields, kind: z.literal('policy-state'), disabled: z.boolean(), spentCost: z.number().int().min(0).max(1_000_000), effectCount: z.number().int().min(0).max(1000),
  disabledBy: principalReferenceSchema.optional(), disableReason: governanceReasonSchema.optional(), updatedAt: governanceTimeSchema,
})
export const actionIntentSchema = z.strictObject({
  ...recordFields, kind: z.literal('intent'), revision: revisionReferenceSchema, requestedBy: principalReferenceSchema, executor: principalReferenceSchema,
  policyId: governanceIdSchema, policyVersion: z.literal(1), policyHash: governanceHashSchema,
  readIdentityId: governanceIdSchema, adapterId: governanceIdSchema, mode: actionModeSchema,
  tool: isolatedToolSchema, target: isolatedTargetSchema, parameters: isolatedParametersSchema, versions: actionVersionsSchema,
  observationId: governanceIdSchema, expectedStateHash: governanceHashSchema, cost: z.number().int().positive().max(1_000_000),
  reason: governanceReasonSchema, expiresAt: governanceTimeSchema, contentHash: governanceHashSchema,
  reviewId: governanceIdSchema.optional(), createdAt: governanceTimeSchema,
}).refine(intent => intent.mode !== 'exact-approval' || Boolean(intent.reviewId), 'Exact action intents need a review task.')
export const exactActionApprovalSchema = reviewDecisionSchema.safeExtend({ scope: z.literal('business-action'), outcome: z.literal('approved') })
export const isolatedOutcomeSchema = z.strictObject({
  effectId: governanceIdSchema, intentHash: governanceHashSchema, workspaceId: governanceIdSchema, processId: governanceIdSchema,
  target: isolatedTargetSchema, tool: isolatedToolSchema, status: z.enum(['applied', 'not-applied', 'unknown']),
  receiptId: governanceIdSchema.optional(), state: isolatedStateSchema.optional(),
}).refine(result => result.status === 'unknown' || Boolean(result.receiptId && result.state), 'A definite effect outcome requires a receipt and observed state.')
export const actionEffectSchema = z.strictObject({
  ...recordFields, kind: z.literal('effect'), intentId: governanceIdSchema, intentHash: governanceHashSchema, executor: principalReferenceSchema,
  authorizationKind: z.enum(['standing-policy', 'exact-approval']), authorizationId: governanceIdSchema, authorizationHash: governanceHashSchema,
  status: z.enum(['attempting', 'succeeded', 'not-applied', 'uncertain']), attemptedAt: governanceTimeSchema, attemptDeadline: governanceTimeSchema,
  reconciliationCount: z.number().int().min(0).max(3), evidenceId: governanceIdSchema.optional(), failureCode: governanceIdSchema.optional(), updatedAt: governanceTimeSchema,
})
export const effectEvidenceSchema = z.strictObject({
  ...recordFields, kind: z.literal('effect-evidence'), effectId: governanceIdSchema, intentHash: governanceHashSchema,
  origin: z.enum(['execute', 'reconcile']), adapterId: governanceIdSchema, adapterVersion: governanceIdSchema,
  outcome: isolatedOutcomeSchema, observedAt: governanceTimeSchema,
})
export const governanceRecordSchema = z.discriminatedUnion('kind', [
  reviewTaskSchema, delegationSchema, reviewDecisionSchema, commandReceiptSchema, governanceAuditSchema, sourceChangeProposalSchema,
  actionObservationSchema, standingPolicySchema, policyStateSchema, actionIntentSchema, actionEffectSchema, effectEvidenceSchema,
])
export const governanceCommandFields = {
  workspaceId: governanceIdSchema,
  processId: governanceIdSchema,
  expectedRevision: revisionReferenceSchema,
  correlationId: governanceIdSchema,
  idempotencyKey: governanceIdSchema,
}
export const requestReviewSchema = z.strictObject({
  ...governanceCommandFields,
  scope: z.enum(['process-acceptance', 'deployment-permission']),
  reason: governanceReasonSchema,
  expiresAt: governanceTimeSchema,
})
export const decideReviewSchema = z.strictObject({
  ...governanceCommandFields,
  reviewId: governanceIdSchema,
  subjectHash: governanceHashSchema,
  scope: reviewScopeSchema,
  outcome: z.enum(['approved', 'rejected', 'changes-requested']),
  reason: governanceReasonSchema,
  expiresAt: governanceTimeSchema,
  delegationId: governanceIdSchema.optional(),
})
export const delegateReviewSchema = z.strictObject({
  ...governanceCommandFields,
  reviewId: governanceIdSchema,
  subjectHash: governanceHashSchema,
  scope: reviewScopeSchema,
  delegateeId: governanceIdSchema,
  reason: governanceReasonSchema,
  expiresAt: governanceTimeSchema,
})
export const inspectReviewSchema = z.strictObject({ workspaceId: governanceIdSchema, processId: governanceIdSchema, reviewId: governanceIdSchema })
export const inspectProcessSchema = z.strictObject({ workspaceId: governanceIdSchema, processId: governanceIdSchema })
export const listReviewsSchema = inspectProcessSchema.extend({ limit: z.number().int().min(1).max(100).default(25), offset: z.number().int().min(0).max(1_000_000).default(0) })
export const sourceChangeSchema = z.strictObject({
  ...governanceCommandFields,
  oldSource: sourceRevisionReferenceSchema,
  newSource: sourceRevisionReferenceSchema,
  reason: governanceReasonSchema,
  expiresAt: governanceTimeSchema,
  budget: z.strictObject({
    maxCharacters: z.number().int().positive().max(50_000),
    maxChangedPassages: z.number().int().positive().max(100),
    maxAffectedNodes: z.number().int().positive().max(120),
    deadline: governanceTimeSchema,
  }),
})
export const observeActionSchema = z.strictObject({ ...governanceCommandFields, target: isolatedTargetSchema })
export const createStandingPolicySchema = z.strictObject({
  ...governanceCommandFields, processApprovalId: governanceIdSchema, executorId: governanceIdSchema, readIdentityId: governanceIdSchema,
  tool: isolatedToolSchema, target: isolatedTargetSchema, versions: actionVersionsSchema,
  modes: z.array(actionModeSchema).min(1).max(4), reversible: z.boolean(), bounds: actionPolicyBoundsSchema,
  reason: governanceReasonSchema, expiresAt: governanceTimeSchema,
}).refine(policy => new Set(policy.modes).size === policy.modes.length && (!policy.modes.includes('standing') || policy.reversible), 'Standing mode must be reversible and modes must be unique.')
export const disablePolicySchema = z.strictObject({ ...governanceCommandFields, policyId: governanceIdSchema, reason: governanceReasonSchema })
export const proposeActionSchema = z.strictObject({
  ...governanceCommandFields, policyId: governanceIdSchema, policyVersion: z.literal(1), executorId: governanceIdSchema,
  mode: actionModeSchema, tool: isolatedToolSchema, target: isolatedTargetSchema, parameters: isolatedParametersSchema,
  versions: actionVersionsSchema, observationId: governanceIdSchema, expectedStateHash: governanceHashSchema,
  cost: z.number().int().positive().max(1_000_000), reason: governanceReasonSchema, expiresAt: governanceTimeSchema,
})
export const executeActionSchema = z.strictObject({ ...governanceCommandFields, intentId: governanceIdSchema, intentHash: governanceHashSchema, approvalId: governanceIdSchema.optional() })
export const reconcileActionSchema = z.strictObject({ ...governanceCommandFields, intentId: governanceIdSchema, intentHash: governanceHashSchema, effectId: governanceIdSchema })
export const inspectActionSchema = z.strictObject({ workspaceId: governanceIdSchema, processId: governanceIdSchema, intentId: governanceIdSchema })

export type Principal = z.infer<typeof principalSchema>
export type PrincipalReference = z.infer<typeof principalReferenceSchema>
export type GovernanceRole = z.infer<typeof governanceRoleSchema>
export type ReviewScope = z.infer<typeof reviewScopeSchema>
export type RevisionReference = z.infer<typeof revisionReferenceSchema>
export type ReviewTask = z.infer<typeof reviewTaskSchema>
export type ReviewDecision = z.infer<typeof reviewDecisionSchema>
export type Delegation = z.infer<typeof delegationSchema>
export type CommandReceipt = z.infer<typeof commandReceiptSchema>
export type GovernanceRecord = z.infer<typeof governanceRecordSchema>
export type GovernanceRecordKind = GovernanceRecord['kind']
export type GovernanceRecordOf<Kind extends GovernanceRecordKind> = Extract<GovernanceRecord, { kind: Kind }>
export type GovernanceCommand = z.infer<z.ZodObject<typeof governanceCommandFields>>
export type AuthorizationPolicy = z.infer<typeof authorizationPolicySchema>
export type SourceRevisionReference = z.infer<typeof sourceRevisionReferenceSchema>
export type SourceImpact = z.infer<typeof sourceImpactSchema>
export type SourceChangeProposal = z.infer<typeof sourceChangeProposalSchema>
export type IsolatedTarget = z.infer<typeof isolatedTargetSchema>
export type IsolatedState = z.infer<typeof isolatedStateSchema>
export type IsolatedOutcome = z.infer<typeof isolatedOutcomeSchema>
export type ActionVersions = z.infer<typeof actionVersionsSchema>
export type ActionObservation = z.infer<typeof actionObservationSchema>
export type StandingPolicy = z.infer<typeof standingPolicySchema>
export type PolicyState = z.infer<typeof policyStateSchema>
export type ActionIntent = z.infer<typeof actionIntentSchema>
export type ActionEffect = z.infer<typeof actionEffectSchema>
export type EffectEvidence = z.infer<typeof effectEvidenceSchema>
export type ExactActionApproval = z.infer<typeof exactActionApprovalSchema>