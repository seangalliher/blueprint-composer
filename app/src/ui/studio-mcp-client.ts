import { coverageSchema } from '../domain/studio-coverage'
import { z } from 'zod'
import { validateBlueprint } from '../domain/blueprint'
import type { Blueprint } from '../domain/contracts'
import { environmentModelListSchema } from '../domain/environment-models'
import { managedProcessSchema, studioWorkflowIdentity, type ManagedProcess, type WorkflowLink } from '../domain/process-catalog'

export const studioEnvironmentSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.string().optional(),
  location: z.string().optional(),
  isDefault:z.boolean().optional(),
  canAuthor:z.boolean().optional(),
  typeConflict:z.literal(true).optional(),
})
export type StudioEnvironment = z.infer<typeof studioEnvironmentSchema>

export const studioConnectionStatusSchema = z.object({
  transport: z.literal('mcp'),
  bridgeVersion: z.string(),
  ring: z.string(),
  signedIn: z.boolean(),
  credentialsPersisted: z.boolean().optional(),
  rememberStudio: z.boolean().optional(),
  signingIn: z.boolean(),
  account: z.string().optional(),
  signInKey: z.string().optional(),
  environment: studioEnvironmentSchema.optional(),
  environmentAllowed: z.boolean().optional(),
  allowedEnvironmentTypes: z.array(z.string()).optional(),
  onlineToolCount: z.number().int().nonnegative(),
  ready: z.boolean(),
  contractVerified: z.boolean().optional(),
  contractCapturedAt: z.string().optional(),
  lastError: z.object({ code: z.string(), at: z.string() }).optional(),
  checkedAt: z.string(),
})
export type StudioConnectionStatus = z.infer<typeof studioConnectionStatusSchema>

/** What a status becomes once the service has signed out: nothing it said about the account, the environment or the tools holds any more. */
export function signedOutStatus(previous: StudioConnectionStatus, checkedAt: string): StudioConnectionStatus {
  return {
    transport: previous.transport,
    bridgeVersion: previous.bridgeVersion,
    ring: previous.ring,
    signedIn: false,
    ...(previous.rememberStudio !== undefined ? { rememberStudio: previous.rememberStudio } : {}),
    signingIn: false,
    ...(previous.allowedEnvironmentTypes ? { allowedEnvironmentTypes: previous.allowedEnvironmentTypes } : {}),
    onlineToolCount: 0,
    ready: false,
    checkedAt,
  }
}

export const studioContractProbeSchema = z.object({
  capturedAt: z.string().min(1),
  bridgeVersion: z.string().min(1),
  ring: z.string().min(1),
  environmentType: z.string().optional(),
  onlineTools: z.array(z.string()),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  difference: z.object({
    added: z.array(z.string()),
    removed: z.array(z.string()),
    changed: z.array(z.string()),
  }).optional(),
})
export type StudioContractProbeResult = z.infer<typeof studioContractProbeSchema>

export const studioValidationFindingSchema = z.object({
  severity: z.enum(['error', 'warning', 'info']),
  code: z.string().optional(),
  message: z.string(),
})
export type StudioValidationFinding = z.infer<typeof studioValidationFindingSchema>

export const studioMcpValidationSchema = z.object({
  valid: z.boolean(),
  environmentId: z.string().min(1),
  environmentName: z.string().min(1),
  displayName: z.string().min(1),
  ownedFieldsHash: z.string().regex(/^[a-f0-9]{64}$/),
  findings: z.array(studioValidationFindingSchema),
  plan: z.object({
    name: z.string(),
    processId: z.string(),
    processVersion: z.number().int().positive(),
    blueprintId: z.string(),
    blueprintVersion: z.number().int().positive(),
    agentCount: z.number().int().positive(),
    handoffs: z.array(z.object({
      step: z.string().min(1),
      previous: z.string().min(1).nullable(),
      model: z.string().min(1),
      label: z.string().min(1),
      fields: z.array(z.string().min(1)).min(1),
    })).optional(),
    decisionCount: z.number().int().nonnegative().optional(),
    coverage: coverageSchema.optional(),
    includedDecisions: z.array(z.object({
      sourceNodeId: z.string().min(1),
      rule: z.enum(['invoice-line-v1','invoice-line-strict-v1']).optional(),
      label: z.string().min(1),
      trueBranchLabel: z.string().min(1),
      falseBranchLabel: z.string().min(1),
    })).optional(),
    omittedControls: z.array(z.object({
      nodeId: z.string().min(1),
      label: z.string().min(1),
      kind: z.string().min(1),
    })).optional(),
    unconfiguredNodeCount: z.number().int().nonnegative(),
  }),
})
export type StudioMcpValidation = z.infer<typeof studioMcpValidationSchema>

export const studioMcpDraftSchema = z.object({
  workflowId: z.string().min(1),
  environmentId: z.string().min(1),
  environmentName: z.string().min(1),
  url: z.string().refine(value => Boolean(studioWorkflowIdentity(value)), 'Expected canonical Copilot Studio URL.'),
  name: z.string().min(1),
  revision: z.string().min(1),
  lifecycle: z.literal('draft'),
  verification: z.literal('service-verified'),
  ownedFieldsHash: z.string().regex(/^[a-f0-9]{64}$/),
  verifiedAt: z.string(),
})
export type StudioMcpDraft = z.infer<typeof studioMcpDraftSchema>

export const studioMcpCreateResponseSchema = z.object({
  draft: studioMcpDraftSchema,
  process: managedProcessSchema,
})
export type StudioMcpCreateResponse = z.infer<typeof studioMcpCreateResponseSchema>

export const studioMcpPublishResponseSchema = z.object({
  result: z.object({
    status: z.enum(['published', 'already-published', 'published-needs-review']),
    environmentId: z.string().min(1),
    workflowId: z.string().min(1),
    state: z.string().min(1),
    revision: z.string().nullable(),
    note: z.string(),
    checkedAt: z.string(),
  }),
  process: managedProcessSchema,
})
export type StudioMcpPublishResponse = z.infer<typeof studioMcpPublishResponseSchema>

export const studioMcpPublishReconcileResponseSchema = z.object({
  result: z.object({
    environmentId: z.string().min(1),
    workflowId: z.string().min(1),
    state: z.string().nullable(),
    published: z.boolean(),
    revision: z.string().nullable(),
    released: z.boolean(),
    blocked: z.boolean(),
    missing: z.boolean(),
    aligned: z.boolean().nullable(),
    recorded: z.boolean(),
    checkedAt: z.string(),
  }),
  process: managedProcessSchema,
})
export type StudioMcpPublishReconcileResponse = z.infer<typeof studioMcpPublishReconcileResponseSchema>

export const studioMcpReverifyResponseSchema = z.object({
  draft: z.object({
    environmentId: z.string().min(1),
    workflowId: z.string().min(1),
    previousRevision: z.string().min(1),
    revision: z.string().min(1),
    changed: z.boolean(),
    checkedAt: z.string(),
  }),
  process: managedProcessSchema,
})
export type StudioMcpReverifyResponse = z.infer<typeof studioMcpReverifyResponseSchema>

export const studioMcpUnresolvedPublishesSchema = z.object({
  attempts: z.array(z.object({
    environmentId: z.string().min(1),
    workflowId: z.string().min(1),
    at: z.string(),
    /** The processes that link the workflow, the one that created it first. Empty when no process links it. */
    processIds: z.array(z.string()),
    name: z.string().nullable(),
  })),
})
export type StudioMcpUnresolvedPublish = z.infer<typeof studioMcpUnresolvedPublishesSchema>['attempts'][number]

export const studioEnvironmentWorkflowItemSchema = z.object({
  workflowId: z.string().min(1),
  name: z.string().min(1),
  lifecycle: z.enum(['draft', 'published', 'unknown']),
  revision: z.string().optional(),
  registered: z.boolean(),
})
export type StudioEnvironmentWorkflowItem = z.infer<typeof studioEnvironmentWorkflowItemSchema>

export const studioInventoryReportSchema = z.object({
  environmentId: z.string().min(1),
  environmentName: z.string().min(1),
  workflows: z.array(studioEnvironmentWorkflowItemSchema),
  unregisteredCount: z.number().int().nonnegative(),
  skippedEntries: z.number().int().nonnegative(),
  truncated: z.boolean(),
  checkedAt: z.string(),
})
export type StudioInventoryReport = z.infer<typeof studioInventoryReportSchema>

export const studioCreditCapacitySchema = z.object({
  status: z.enum(['known', 'exhausted', 'unknown']),
  environmentId: z.string().min(1),
  entitlementId: z.string().optional(),
  available: z.number().finite().nullable(),
  entitled: z.number().finite().nullable(),
  used: z.number().finite().nullable(),
  payAsYouGo: z.boolean().nullable(),
  unit: z.string().optional(),
  checkedAt: z.string(),
})
export type StudioCreditCapacity = z.infer<typeof studioCreditCapacitySchema>

export const studioWorkflowConsumptionSchema = z.object({
  status: z.enum(['known', 'unavailable']),
  workflowId: z.string().min(1),
  environmentId: z.string().min(1),
  startDate: z.string(),
  endDate: z.string(),
  creditsUsed: z.number().finite().nullable(),
  unit: z.string().optional(),
  reportingCutoff: z.string().optional(),
  note: z.string(),
  checkedAt: z.string(),
})
export type StudioWorkflowConsumption = z.infer<typeof studioWorkflowConsumptionSchema>

export const studioWorkflowDriftSchema = z.object({
  lifecycle: z.enum(['draft', 'published', 'unknown']).optional(),
  workflowId: z.string().min(1),
  environmentId: z.string().min(1),
  status: z.enum(['aligned', 'drifted', 'missing']),
  revision: z.string().optional(),
  driftReasons: z.array(z.string()),
  checkedAt: z.string(),
})
export type StudioWorkflowDrift = z.infer<typeof studioWorkflowDriftSchema>

export const studioEnvironmentModelsResponseSchema = z.object({
  status: z.enum(['live', 'fallback']),
  environmentId: z.string().min(1),
  list: environmentModelListSchema.optional(),
  reason: z.string().optional(),
  checkedAt: z.string(),
})
export type StudioEnvironmentModelsResponse = z.infer<typeof studioEnvironmentModelsResponseSchema>

export const studioWorkflowRunItemSchema = z.object({
  runId: z.string().min(1),
  status: z.enum(['succeeded', 'failed', 'cancelled', 'running', 'unknown']),
  startedAt: z.string().optional(),
  completedAt: z.string().optional(),
  durationSeconds: z.number().finite().nullable(),
})
export type StudioWorkflowRunItem = z.infer<typeof studioWorkflowRunItemSchema>

export const studioWorkflowRunsReportSchema = z.object({
  workflowId: z.string().min(1),
  environmentId: z.string().min(1),
  runs: z.array(studioWorkflowRunItemSchema),
  counts: z.object({
    total: z.number().int().nonnegative(),
    succeeded: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
    running: z.number().int().nonnegative(),
    unknown: z.number().int().nonnegative(),
  }),
  skippedEntries: z.number().int().nonnegative(),
  truncated: z.boolean(),
  note: z.string(),
  checkedAt: z.string(),
})
export type StudioWorkflowRunsReport = z.infer<typeof studioWorkflowRunsReportSchema>

export const studioRunDiagnosticsResultSchema = z.object({
  status: z.literal('measured'),
  diagnostics: z.object({
    environmentId: z.string().min(1),
    workflowId: z.string().min(1),
    runId: z.string().min(1),
    status: z.enum(['succeeded', 'failed', 'cancelled', 'running', 'unknown']),
    startedAt: z.string().optional(),
    completedAt: z.string().optional(),
    durationSeconds: z.number().finite().nullable(),
    actionCount: z.number().int().nonnegative().nullable(),
    succeededActionCount: z.number().int().nonnegative().nullable(),
    failedActionCount: z.number().int().nonnegative().nullable(),
    actionsTruncated: z.boolean(),
    contentAccessConfirmed: z.literal(false),
    checkedAt: z.string(),
  }),
  evidence: z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    kind: z.literal('native-node-test'),
    observedAt: z.string(),
    details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  }),
})
export type StudioRunDiagnosticsResult = z.infer<typeof studioRunDiagnosticsResultSchema>

export const studioWorkflowImportResultSchema = z.object({
  status: z.literal('imported-unverified'),
  persisted: z.literal(false),
  executionClaim: z.literal('NOT_INFERRED'),
  sourceWrites: z.literal(0),
  environmentId: z.string().min(1),
  environmentName: z.string().min(1),
  workflowId: z.string().min(1),
  displayName: z.string().min(1),
  revision: z.string().optional(),
  blueprint: z.custom<Blueprint>(
    value => validateBlueprint(value).valid && (value as Blueprint).reviewStatus === 'draft',
    'Expected a valid draft inspection blueprint.',
  ),
  sanitizedDefinition: z.unknown(),
  unrepresentedConstructs: z.array(z.object({
    pointer: z.string(),
    kind: z.string(),
    status: z.enum(['opaque', 'binding-required', 'unsupported']),
    reason: z.string(),
  })),
  redactionCount: z.number().int().nonnegative(),
  coverage: z.object({
    total: z.number().int().nonnegative(),
    mapped: z.number().int().nonnegative(),
    opaque: z.number().int().nonnegative(),
    bindingRequired: z.number().int().nonnegative(),
    unsupported: z.number().int().nonnegative(),
    actions: z.number().int().nonnegative(),
    triggers: z.number().int().nonnegative(),
  }),
  importedAt: z.string(),
})
export type StudioWorkflowImportResult = z.infer<typeof studioWorkflowImportResultSchema>

export class StudioMcpClientError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }

  get isBridgeMissing(): boolean {
    return this.code === 'STUDIO_BRIDGE_NOT_INSTALLED'
  }
}

export async function parseResponse<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  let body: unknown
  try { body = await response.json() } catch { body = undefined }
  if (!response.ok) {
    const record = body !== null && typeof body === 'object' ? body as { code?: unknown; error?: unknown } : {}
    const code = typeof record.code === 'string' ? record.code : `HTTP_${response.status}`
    const message = typeof record.error === 'string' && record.error.trim()
      ? record.error.trim()
      : `Copilot Studio MCP request failed (${response.status}).`
    throw new StudioMcpClientError(response.status, code, message)
  }
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new StudioMcpClientError(response.status, 'INVALID_RESPONSE', 'The local API returned an unexpected Copilot Studio MCP payload.')
  }
  return parsed.data
}

export async function fetchStudioConnectionStatus(fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<StudioConnectionStatus> {
  const response = await fetcher('/api/studio/connection', { signal })
  return parseResponse(response, studioConnectionStatusSchema)
}

export async function beginStudioSignIn(fetcher: typeof fetch = fetch): Promise<StudioConnectionStatus> {
  const response = await fetcher('/api/studio/connection/sign-in', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  return parseResponse(response, studioConnectionStatusSchema)
}

export async function cancelStudioSignIn(fetcher: typeof fetch = fetch): Promise<StudioConnectionStatus> {
  const response = await fetcher('/api/studio/connection/sign-in/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  return parseResponse(response, studioConnectionStatusSchema)
}

export async function fetchStudioEnvironments(query?: string, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<StudioEnvironment[]> {
  const qs = query?.trim() ? `?query=${encodeURIComponent(query.trim())}` : ''
  const response = await fetcher(`/api/studio/connection/environments${qs}`, { signal })
  const parsed = await parseResponse(response, z.object({ environments: z.array(studioEnvironmentSchema) }))
  const ids = parsed.environments.map(row => row.id.trim().toLowerCase())
  if (ids.includes('') || new Set(ids).size !== ids.length)
    throw new Error('The environment list has missing or repeated IDs. Refresh before choosing a target.')
  return parsed.environments
}

export async function selectStudioEnvironment(environment: string, fetcher: typeof fetch = fetch): Promise<StudioConnectionStatus> {
  const response = await fetcher('/api/studio/connection/environment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ environment }),
  })
  return parseResponse(response, studioConnectionStatusSchema)
}

export async function disconnectStudio(fetcher: typeof fetch = fetch): Promise<StudioConnectionStatus> {
  const response = await fetcher('/api/studio/connection/disconnect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  return parseResponse(response, studioConnectionStatusSchema)
}

export type DeploymentTarget = { company: { id:string; version:number } | null; signInKey: string; environmentId: string; blueprintId: string }
export async function validateStudioMcpDraft(
  request: { processId: string; processVersion: number; blueprintVersion: number; deployment?: DeploymentTarget },
  fetcher: typeof fetch = fetch,
): Promise<StudioMcpValidation> {
  const response = await fetcher('/api/studio/mcp/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  return parseResponse(response, studioMcpValidationSchema)
}

export async function createStudioMcpDraft(
  request: {
    processId: string
    processVersion: number
    blueprintVersion: number
    confirmEnvironmentId: string
    confirmDisplayName: string
    deployment?: DeploymentTarget & { ownedFieldsHash: string }
  },
  fetcher: typeof fetch = fetch,
): Promise<StudioMcpCreateResponse> {
  const response = await fetcher('/api/studio/mcp/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  return parseResponse(response, studioMcpCreateResponseSchema)
}

export async function publishStudioMcpWorkflow(
  request: {
    processId: string
    processVersion: number
    blueprintVersion: number
    workflowId: string
    confirmEnvironmentId: string
    confirmWorkflowName: string
    confirmRevision: string
    confirmScope: 'review-only'
  },
  fetcher: typeof fetch = fetch,
): Promise<StudioMcpPublishResponse> {
  const response = await fetcher('/api/studio/mcp/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  return parseResponse(response, studioMcpPublishResponseSchema)
}

export async function reconcileStudioMcpPublish(
  request: { processId: string; workflowId: string; confirmEnvironmentId: string },
  fetcher: typeof fetch = fetch,
): Promise<StudioMcpPublishReconcileResponse> {
  const response = await fetcher('/api/studio/mcp/publish/reconcile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  return parseResponse(response, studioMcpPublishReconcileResponseSchema)
}

/**
 * Reads a verified draft again and, when it still matches what Composer created, records the revision it is at now. It publishes
 * nothing. A publish is confirmed afterwards, at the revision this records.
 */
export async function reverifyStudioMcpDraft(
  request: { processId: string; workflowId: string; environmentId: string; recordedRevision: string },
  fetcher: typeof fetch = fetch,
): Promise<StudioMcpReverifyResponse> {
  const response = await fetcher('/api/studio/mcp/reverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  })
  return parseResponse(response, studioMcpReverifyResponseSchema)
}

/** The API's own messages for these codes describe other operations, so verifying again says what happened in its own words. */
export function describeReverifyFailure(failure: unknown): string {
  if (!(failure instanceof StudioMcpClientError)) return failure instanceof Error ? failure.message : 'Verifying the draft again failed.'
  switch (failure.code) {
    case 'VERSION_CONFLICT':
      return 'The revision on record is not the one that you were shown, so nothing was recorded. Reload the process and try again.'
    case 'NOT_FOUND':
      return 'This process no longer links that draft. Reload the process.'
    case 'STUDIO_CALL_REFUSED':
      return 'The Composer did not record a new revision. The draft may no longer match what it created, may no longer be a draft that it created and verified, or its revision could not be read. Review it in Copilot Studio.'
    case 'STUDIO_WRITE_UNCERTAIN':
      return 'Copilot Studio did not confirm an earlier publish of this workflow, so nothing was recorded. Use Check the workflow\'s state first.'
    case 'NATIVE_BUSY':
      return 'The Composer is busy with another Copilot Studio request. Wait for it to finish, then try again.'
    case 'STUDIO_CALL_FAILED':
    case 'STUDIO_CALL_TIMEOUT':
      return 'Copilot Studio could not be read, so nothing was recorded. Try again.'
    default:
      return failure.message
  }
}

/**
 * The record of an unconfirmed publish is kept on the server, so the panel does not hold it. It asks, and shows what is there:
 * after a reload, after switching environments, and when the process no longer links the workflow.
 */
export async function fetchStudioMcpUnresolvedPublishes(
  environmentId: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<StudioMcpUnresolvedPublish[]> {
  const response = await fetcher(`/api/studio/mcp/publish/unresolved?environmentId=${encodeURIComponent(environmentId)}`, { signal })
  return (await parseResponse(response, studioMcpUnresolvedPublishesSchema)).attempts
}

/** The unconfirmed attempts one process offers a check for: those of workflows it links, and those that no process links any more. */
export function unresolvedPublishesFor(attempts: readonly StudioMcpUnresolvedPublish[], processId: string): StudioMcpUnresolvedPublish[] {
  return attempts.filter(attempt => attempt.processIds.length === 0 || attempt.processIds.includes(processId))
}

export function describeUnresolvedPublish(attempt: Pick<StudioMcpUnresolvedPublish, 'name' | 'workflowId'>): string {
  return attempt.name ?? `a workflow that no process links any more (${attempt.workflowId.slice(0, 8)})`
}

/**
 * The drafts a check is offered for: those that Composer created and read back through the service, in this environment.
 * A check only reads, so it does not depend on the blueprint revision the draft was made for. A draft of an older revision
 * can be published too, and then it needs the check most.
 */
export function checkableDrafts(links: readonly WorkflowLink[], environmentId: string | undefined): WorkflowLink[] {
  return links.filter(link => {
    const identity = studioWorkflowIdentity(link.url)
    return Boolean(identity && environmentId !== undefined && identity.environmentId === environmentId.toLowerCase()
      && link.verification === 'service-verified' && link.lifecycle === 'draft')
  })
}

/** The drafts that can be published: checkable ones, at the revision the person confirms, and made for the current blueprint revision. */
export function publishableDrafts(links: readonly WorkflowLink[], environmentId: string | undefined, blueprintVersion: number): WorkflowLink[] {
  return checkableDrafts(links, environmentId).filter(link => Boolean(link.serviceRevision) && link.blueprintVersion === blueprintVersion)
}

function studioRead(resource:'inventory'|'capacity'|'models', fetcher:typeof fetch, signal?:AbortSignal, environment?:string, signIn?:string) {
  const query = environment ? '?environmentId='+encodeURIComponent(environment) : ''
  return fetcher('/api/studio/mcp/'+resource+query, {
    signal,
    ...(signIn ? { headers: { 'X-Composer-Sign-In': signIn } } : {}),
  })
}

export async function fetchStudioMcpInventory(fetcher: typeof fetch = fetch, signal?: AbortSignal, expectedEnvironmentId?: string, expectedSignIn?: string): Promise<StudioInventoryReport> {
  const response = await studioRead('inventory',fetcher,signal,expectedEnvironmentId,expectedSignIn)
  return parseResponse(response, studioInventoryReportSchema)
}

export async function fetchStudioMcpCapacity(fetcher: typeof fetch = fetch, signal?: AbortSignal, expectedEnvironmentId?: string, expectedSignIn?: string): Promise<StudioCreditCapacity> {
  const response = await studioRead('capacity',fetcher,signal,expectedEnvironmentId,expectedSignIn)
  return parseResponse(response, studioCreditCapacitySchema)
}

export async function fetchStudioMcpModels(fetcher: typeof fetch = fetch, signal?: AbortSignal, expectedEnvironmentId?: string, expectedSignIn?: string): Promise<StudioEnvironmentModelsResponse> {
  const response = await studioRead('models',fetcher,signal,expectedEnvironmentId,expectedSignIn)
  return parseResponse(response, studioEnvironmentModelsResponseSchema)
}

export async function fetchStudioMcpWorkflowConsumption(
  workflowId: string,
  startDate: string,
  endDate: string,
  environmentId?: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<StudioWorkflowConsumption> {
  const params = new URLSearchParams({ startDate, endDate })
  if (environmentId) params.set('environmentId', environmentId)
  const response = await fetcher(`/api/studio/mcp/workflows/${encodeURIComponent(workflowId)}/consumption?${params.toString()}`, { signal })
  return parseResponse(response, studioWorkflowConsumptionSchema)
}

export async function checkStudioMcpWorkflowDrift(
  request: { processId: string; environmentId: string; workflowId: string
    deployment?: DeploymentTarget & {processVersion:number;blueprintVersion:number}
    review?: {company:string;fingerprint:string;version:number;signInKey:string} },
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<StudioWorkflowDrift> {
  const response = await fetcher('/api/studio/mcp/drift', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  })
  return parseResponse(response, studioWorkflowDriftSchema)
}

export async function runStudioContractProbe(
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<StudioContractProbeResult> {
  const response = await fetcher('/api/studio/connection/probe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
    signal,
  })
  return parseResponse(response, studioContractProbeSchema)
}

export async function fetchStudioMcpWorkflowRuns(
  workflowId: string,
  limit = 10,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<StudioWorkflowRunsReport> {
  const response = await fetcher(`/api/studio/mcp/workflows/${encodeURIComponent(workflowId)}/runs?limit=${encodeURIComponent(String(limit))}`, { signal })
  return parseResponse(response, studioWorkflowRunsReportSchema)
}

export async function fetchStudioMcpRunDiagnostics(
  workflowId: string,
  runId: string,
  environmentId?: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<StudioRunDiagnosticsResult> {
  const qs = environmentId ? `?environmentId=${encodeURIComponent(environmentId)}` : ''
  const response = await fetcher(
    `/api/studio/mcp/workflows/${encodeURIComponent(workflowId)}/runs/${encodeURIComponent(runId)}/diagnostics${qs}`,
    { signal },
  )
  return parseResponse(response, studioRunDiagnosticsResultSchema)
}

export async function importStudioMcpWorkflow(
  request: { workflowId: string; expectedEnvironmentId: string; signInKey: string; expectedRevision?: string },
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<StudioWorkflowImportResult> {
  const response = await fetcher('/api/studio/mcp/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  })
  return parseResponse(response, studioWorkflowImportResultSchema)
}

export async function verifyStudioMcpDraft(jobId: string, fetcher: typeof fetch = fetch): Promise<StudioMcpCreateResponse> {
  const response = await fetcher(`/api/studio/mcp/verify/${encodeURIComponent(jobId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  return parseResponse(response, studioMcpCreateResponseSchema)
}

/**
 * States the capacity figures the service reported as separate facts. Its entitlement is not a ceiling on the available
 * figure (one Sandbox reports 539,624.28 available against 375.42 entitled), so no "of" relation is implied (#91).
 */
export function describeKnownCreditCapacity(capacity: StudioCreditCapacity): string {
  const unit = capacity.unit ?? 'Copilot Credits'
  const format = (value: number) => value.toLocaleString('en-US')
  const facts = [
    capacity.entitled !== null ? `entitlement ${format(capacity.entitled)}` : undefined,
    capacity.used !== null ? `used ${format(capacity.used)}` : undefined,
    capacity.payAsYouGo ? 'pay-as-you-go enabled' : undefined,
  ].filter((fact): fact is string => fact !== undefined)
  const available = capacity.available !== null ? `${format(capacity.available)} ${unit} available` : `${unit} capacity reported`
  return facts.length > 0 ? `${available} (${facts.join('; ')})` : available
}

/**
 * Ensures exact-scope confirmation matches the current saved process, blueprint revision, and selected environment.
 */
export function validationMatchesContext(
  validation: StudioMcpValidation | null,
  status: StudioConnectionStatus | null,
  process: ManagedProcess | undefined,
  blueprint: { id: string; version: number } | undefined,
): boolean {
  if (!validation || !status?.ready || !status.environment || !process || !blueprint) return false
  return validation.valid
    && validation.environmentId.toLowerCase() === status.environment.id.toLowerCase()
    && validation.plan.processId === process.id
    && validation.plan.processVersion === process.version
    && validation.plan.blueprintId === blueprint.id
    && validation.plan.blueprintVersion === blueprint.version
}
