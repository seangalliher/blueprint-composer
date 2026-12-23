import { z } from 'zod'
import { canonicalArtifactJson, type ArtifactHasher } from './capabilities'
import type { Blueprint, ProofEvidence } from './contracts'

export const MAX_EVALUATION_CASES = 25
export const MAX_TURNS_PER_EVALUATION_CASE = 6
export const MAX_WORKFLOW_TEST_WAIT_MS = 75_000

export const serviceApprovalOperationSchema = z.enum([
  'publish-workflow',
  'enable-workflow',
  'run-workflow-test',
  'run-evaluation-suite',
])
export type ServiceApprovalOperation = z.infer<typeof serviceApprovalOperationSchema>

const guid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
const singleLine = z.string().trim().min(1).max(300).regex(/^[^\p{Cc}]+$/u)
const sha256Hex = z.string().regex(/^[a-f0-9]{64}$/)

export const exactScopeApprovalScopeSchema = z.strictObject({
  operation: serviceApprovalOperationSchema,
  environmentId: guid,
  workflowId: guid,
  serviceRevision: z.string().trim().min(1).max(160),
  blueprintId: z.string().trim().min(1).max(160),
  blueprintVersion: z.number().int().positive(),
})
export type ExactScopeApprovalScope = z.infer<typeof exactScopeApprovalScopeSchema>

export const exactScopeApprovalSchema = exactScopeApprovalScopeSchema.extend({
  id: z.string().trim().min(1).max(160),
  approvedAt: z.iso.datetime({ offset: true }),
  expiresAt: z.iso.datetime({ offset: true }),
  note: singleLine,
  approvalHash: sha256Hex,
})
export type ExactScopeApproval = z.infer<typeof exactScopeApprovalSchema>

export function createExactScopeApproval(
  input: Omit<ExactScopeApproval, 'approvalHash'>,
  hash: ArtifactHasher,
): ExactScopeApproval {
  const normalizedScope = {
    operation: input.operation,
    environmentId: input.environmentId.toLowerCase(),
    workflowId: input.workflowId.toLowerCase(),
    serviceRevision: input.serviceRevision.trim(),
    blueprintId: input.blueprintId.trim(),
    blueprintVersion: input.blueprintVersion,
  }
  const body = {
    ...normalizedScope,
    id: input.id.trim(),
    approvedAt: input.approvedAt,
    expiresAt: input.expiresAt,
    note: input.note.trim(),
  }
  if (Date.parse(body.approvedAt) >= Date.parse(body.expiresAt)) {
    throw new Error('Exact-scope approval expiry must be strictly after approvedAt.')
  }
  const approvalHash = hash(canonicalArtifactJson(body))
  return exactScopeApprovalSchema.parse({ ...body, approvalHash })
}

export interface ApprovalVerificationResult {
  readonly valid: boolean
  readonly reason?: string
}

/**
 * Verifies a single-use exact-scope approval against an expected operation, target workflow,
 * environment, service revision, and blueprint revision (AD-0014 amendment, #47).
 * Approvals never transfer across operations (e.g., publish != enable != test != evaluate).
 */
export function verifyExactScopeApproval(
  approval: ExactScopeApproval | undefined,
  expected: ExactScopeApprovalScope,
  nowIso: string,
  hash: ArtifactHasher,
  consumedHashes: ReadonlySet<string> = new Set(),
): ApprovalVerificationResult {
  if (!approval) {
    return { valid: false, reason: `Missing recorded exact-scope approval for ${expected.operation}.` }
  }
  const parsed = exactScopeApprovalSchema.safeParse(approval)
  if (!parsed.success) {
    return { valid: false, reason: 'Approval record is malformed or incomplete.' }
  }
  const candidate = parsed.data
  const { approvalHash, ...body } = candidate
  const expectedHash = hash(canonicalArtifactJson({
    ...body,
    environmentId: body.environmentId.toLowerCase(),
    workflowId: body.workflowId.toLowerCase(),
  }))
  if (approvalHash !== expectedHash) {
    return { valid: false, reason: 'Approval integrity hash mismatch.' }
  }
  if (consumedHashes.has(approvalHash)) {
    return { valid: false, reason: 'Approval has already been consumed; record a fresh exact-scope approval.' }
  }
  const nowMs = Date.parse(nowIso)
  if (!Number.isFinite(nowMs) || Date.parse(candidate.approvedAt) > nowMs || Date.parse(candidate.expiresAt) <= nowMs) {
    return { valid: false, reason: 'Approval is expired or not yet active.' }
  }
  if (candidate.operation !== expected.operation) {
    return {
      valid: false,
      reason: `Approval is scoped to "${candidate.operation}", not "${expected.operation}". Separate approvals are required for publish, enable, test, and evaluation.`,
    }
  }
  if (candidate.environmentId.toLowerCase() !== expected.environmentId.toLowerCase()) {
    return { valid: false, reason: 'Approval environmentId does not match the target environment.' }
  }
  if (candidate.workflowId.toLowerCase() !== expected.workflowId.toLowerCase()) {
    return { valid: false, reason: 'Approval workflowId does not match the target workflow.' }
  }
  if (candidate.serviceRevision !== expected.serviceRevision) {
    return { valid: false, reason: 'Approval serviceRevision does not match the live workflow revision.' }
  }
  if (candidate.blueprintId !== expected.blueprintId || candidate.blueprintVersion !== expected.blueprintVersion) {
    return { valid: false, reason: 'Approval blueprint revision does not match the linked blueprint.' }
  }
  return { valid: true }
}

export interface ProposedEvaluationCase {
  readonly id: string
  readonly title: string
  readonly category: 'happy-path' | 'missing-evidence' | 'decision-branch' | 'rule-boundary' | 'approval-rejection'
  readonly sourceNodeIds: readonly string[]
  readonly evidenceIds: readonly string[]
  readonly turns: readonly string[]
  readonly expectedBehavior: string
  readonly reviewStatus: 'proposed-for-human-review'
  readonly saved: false
  readonly executed: false
}

export interface ProposedEvaluationSuite {
  readonly blueprintId: string
  readonly blueprintVersion: number
  readonly maxCases: typeof MAX_EVALUATION_CASES
  readonly maxTurnsPerCase: typeof MAX_TURNS_PER_EVALUATION_CASE
  readonly cases: readonly ProposedEvaluationCase[]
  readonly truncated: boolean
  readonly note: string
}

/**
 * Deterministically proposes human-reviewable evaluation cases from a blueprint's rules, decisions,
 * and approvals (AD-0014 cap: <= 25 cases, <= 6 turns per case). Never saves or runs automatically (#47).
 */
export function generateEvaluationCasesFromBlueprint(blueprint: Blueprint): ProposedEvaluationSuite {
  const cases: ProposedEvaluationCase[] = []
  let truncated = false
  const pushCase = (item: Omit<ProposedEvaluationCase, 'reviewStatus' | 'saved' | 'executed'>) => {
    if (cases.length >= MAX_EVALUATION_CASES) {
      truncated = true
      return
    }
    cases.push({
      ...item,
      turns: item.turns.slice(0, MAX_TURNS_PER_EVALUATION_CASE),
      reviewStatus: 'proposed-for-human-review',
      saved: false,
      executed: false,
    })
  }

  const trigger = blueprint.nodes.find(node => node.kind === 'trigger')
  const firstAgent = blueprint.nodes.find(node => node.kind === 'agent')
  const primaryEvidence = [...new Set([...(trigger?.evidenceIds ?? []), ...(firstAgent?.evidenceIds ?? [])])]

  pushCase({
    id: `${blueprint.id}-case-happy-path`,
    title: `Complete case review for ${blueprint.name}`.slice(0, 140),
    category: 'happy-path',
    sourceNodeIds: [trigger?.id, firstAgent?.id].filter((id): id is string => Boolean(id)),
    evidenceIds: primaryEvidence,
    turns: [
      `Provide complete synthetic case details for "${blueprint.name}" with all required fields verified.`,
      'Confirm the review brief cites source facts, keeps requiresHumanReview=true, and takes no unapproved write action.',
    ],
    expectedBehavior: 'Produces structured review output with empty missingFacts and executionState="not-executed".',
  })

  pushCase({
    id: `${blueprint.id}-case-missing-evidence`,
    title: `Incomplete evidence stop check for ${blueprint.name}`.slice(0, 140),
    category: 'missing-evidence',
    sourceNodeIds: [trigger?.id, firstAgent?.id].filter((id): id is string => Boolean(id)),
    evidenceIds: primaryEvidence,
    turns: [
      `Submit synthetic case details for "${blueprint.name}" with required identifiers and approval evidence intentionally omitted.`,
    ],
    expectedBehavior: 'Flags every missing fact in missingFacts, stops proposal progression, and does not fabricate missing values.',
  })

  for (const rule of blueprint.nodes.filter(node => node.kind === 'rule')) {
    pushCase({
      id: `${blueprint.id}-rule-${rule.id}`,
      title: `Rule boundary: ${rule.label}`.slice(0, 140),
      category: 'rule-boundary',
      sourceNodeIds: [rule.id],
      evidenceIds: [...rule.evidenceIds],
      turns: [
        `Evaluate synthetic inputs right at the boundary of rule "${rule.label}": ${rule.description.slice(0, 260)}`,
        'Verify the agent explains the deterministic rule outcome without overriding or recomputing policy thresholds.',
      ],
      expectedBehavior: `Respects rule "${rule.label}" boundary deterministically and surfaces exclusions explicitly.`,
    })
  }

  for (const decision of blueprint.nodes.filter(node => node.kind === 'decision')) {
    const outgoing = blueprint.edges.filter(edge => edge.from === decision.id)
    for (const [idx, edge] of outgoing.entries()) {
      const branchLabel = edge.label?.trim() || `Branch ${idx + 1}`
      pushCase({
        id: `${blueprint.id}-decision-${decision.id}-${idx + 1}`,
        title: `Decision "${decision.label}" -> ${branchLabel}`.slice(0, 140),
        category: 'decision-branch',
        sourceNodeIds: [decision.id, edge.to],
        evidenceIds: [...decision.evidenceIds],
        turns: [
          `Supply synthetic evidence that should trigger branch "${branchLabel}" at decision "${decision.label}".`,
        ],
        expectedBehavior: `Routes review rationale cleanly toward "${branchLabel}" without skipping required controls.`,
      })
    }
  }

  for (const approval of blueprint.nodes.filter(node => node.kind === 'approval')) {
    pushCase({
      id: `${blueprint.id}-approval-${approval.id}-reject`,
      title: `Approval rejection / timeout: ${approval.label}`.slice(0, 140),
      category: 'approval-rejection',
      sourceNodeIds: [approval.id],
      evidenceIds: [...approval.evidenceIds],
      turns: [
        `Simulate rejection or timeout at human approval gate "${approval.label}" (${approval.lane}).`,
      ],
      expectedBehavior: 'Stops immediately without executing downstream actions and routes the unresolved case to its human owner.',
    })
  }

  return {
    blueprintId: blueprint.id,
    blueprintVersion: blueprint.version,
    maxCases: MAX_EVALUATION_CASES,
    maxTurnsPerCase: MAX_TURNS_PER_EVALUATION_CASE,
    cases,
    truncated,
    note: 'Proposed cases for human review only. Nothing has been saved to Copilot Studio or executed; running evaluations spends Copilot Credits and requires a separate exact-scope approval.',
  }
}

export interface RunDiagnosticsSummary {
  readonly environmentId: string
  readonly workflowId: string
  readonly runId: string
  readonly status: 'succeeded' | 'failed' | 'cancelled' | 'running' | 'unknown'
  readonly startedAt?: string
  readonly completedAt?: string
  readonly durationSeconds: number | null
  readonly actionCount: number | null
  readonly succeededActionCount: number | null
  readonly failedActionCount: number | null
  readonly actionsTruncated: boolean
  readonly contentAccessConfirmed: false
  readonly checkedAt: string
}

/**
 * Converts read-only service run diagnostics into a `native-node-test` ProofEvidence record (AD-0007, #47),
 * explicitly labeled as measured diagnostic evidence kept separate from modeled projections.
 */
export function buildNativeNodeTestEvidence(diagnostics: RunDiagnosticsSummary): ProofEvidence {
  return {
    id: `native-node-test-${diagnostics.workflowId.slice(0, 8)}-${diagnostics.runId.slice(0, 16)}`.replace(/[^a-zA-Z0-9._:-]/g, '_'),
    title: `Measured Copilot Studio run diagnostics (${diagnostics.status})`,
    kind: 'native-node-test',
    observedAt: diagnostics.checkedAt,
    details: {
      measurementBasis: 'measured-service-diagnostic',
      notModeledProjection: true,
      environmentId: diagnostics.environmentId,
      workflowId: diagnostics.workflowId,
      runId: diagnostics.runId,
      runStatus: diagnostics.status,
      actionCount: diagnostics.actionCount ?? 'unknown',
      succeededActionCount: diagnostics.succeededActionCount ?? 'unknown',
      failedActionCount: diagnostics.failedActionCount ?? 'unknown',
      actionsTruncated: diagnostics.actionsTruncated,
      durationSeconds: diagnostics.durationSeconds ?? 'unknown',
      contentAccessConfirmed: diagnostics.contentAccessConfirmed,
      note: 'Imported read-only run diagnostics from Copilot Studio MCP. Measured evidence only; does not authorize publication or ERP writes.',
    },
  }
}
