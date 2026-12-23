import { z } from 'zod'
import { OPERATION_STATES, PROVISIONABLE_TYPES, composerIdentitySchema, providerIdentitySchema, provisioningOperationSchema, provisioningRequestSchema, type ProviderIdentity, type ProvisioningConfirmation, type ProvisioningOperation, type ProvisioningRequest } from '../../server/provisioning/schemas'
import { parseResponse, StudioMcpClientError } from './studio-mcp-client'

export { provisioningRequestSchema, type ProvisioningConfirmation, type ProvisioningRequest }
export type { OperationState, ProvisioningOperation } from '../../server/provisioning/schemas'

export const provisionerReadinessSchema = z.object({
  provider: z.string(),
  installed: z.boolean(),
  version: z.string().optional(),
  identity: providerIdentitySchema.optional(),
  problems: z.array(z.string()),
})
export type ProvisionerReadiness = z.infer<typeof provisionerReadinessSchema>

export const provisioningOverviewSchema = z.object({
  enabled: z.boolean(),
  provider: z.string(),
  types: z.array(z.enum(PROVISIONABLE_TYPES)),
  regions: z.array(z.string()),
  defaults: z.object({ type: z.enum(PROVISIONABLE_TYPES), region: z.string(), currency: z.string(), language: z.string() }),
  readiness: provisionerReadinessSchema.optional(),
  composerAccount: z.string().optional(),
  composerTenantId: z.string().optional(),
  composerSignInKey: z.string().optional(),
  operations: z.array(provisioningOperationSchema),
})
export type ProvisioningOverview = z.infer<typeof provisioningOverviewSchema>

export const issuedPlanSchema = z.object({
  planId: z.uuid(),
  planHash: z.string().regex(/^[a-f0-9]{64}$/),
  plan: z.object({
    provider: z.string(),
    providerIdentity: providerIdentitySchema.optional(),
    composerIdentity: composerIdentitySchema,
    request: provisioningRequestSchema,
    blockers: z.array(z.string()),
    notes: z.array(z.string()),
    cost: z.string(),
    issuedAt: z.string(),
    expiresAt: z.string(),
  }),
})
export type IssuedPlan = z.infer<typeof issuedPlanSchema>

const post = (path: string, body: unknown, fetcher: typeof fetch, signal?: AbortSignal) => fetcher(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  ...(signal ? { signal } : {}),
})

export async function fetchProvisioning(fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<ProvisioningOverview> {
  return parseResponse(await fetcher('/api/studio/provisioning', { signal }), provisioningOverviewSchema)
}

export async function planProvisioning(request: ProvisioningRequest, fetcher: typeof fetch = fetch, signal?: AbortSignal): Promise<IssuedPlan> {
  return parseResponse(await post('/api/studio/provisioning/plan', request, fetcher, signal), issuedPlanSchema)
}

/** Confirms a plan. A `signal` ends the request, which the service then does not act on if it has not spent the confirmation yet. */
export async function createProvisioning(confirmation: ProvisioningConfirmation, fetcher: typeof fetch = fetch, signal?: AbortSignal) {
  return parseResponse(await post('/api/studio/provisioning/create', confirmation, fetcher, signal), provisioningOperationSchema)
}

export async function fetchProvisioningOperation(id: string, fetcher: typeof fetch = fetch, signal?: AbortSignal) {
  return parseResponse(await fetcher(`/api/studio/provisioning/operations/${encodeURIComponent(id)}`, { signal }), provisioningOperationSchema)
}

/** Stops waiting for a request that has not been found, so that another can be made. It sends nothing to the provider. */
export async function stopProvisioningOperation(id: string, fetcher: typeof fetch = fetch) {
  return parseResponse(await post(`/api/studio/provisioning/operations/${encodeURIComponent(id)}/stop`, {}, fetcher), provisioningOperationSchema)
}

/** The first message for each field of a request that does not pass its schema, so that each field says what is wrong with it. */
export function requestProblems(value: Record<keyof ProvisioningRequest, string>): Partial<Record<keyof ProvisioningRequest, string>> {
  const cleaned = { ...value, ...(value.domain.trim() ? {} : { domain: undefined }) }
  const parsed = provisioningRequestSchema.safeParse(cleaned)
  if (parsed.success) return {}
  const problems: Partial<Record<keyof ProvisioningRequest, string>> = {}
  for (const issue of parsed.error.issues) {
    const field = issue.path[0] as keyof ProvisioningRequest | undefined
    if (field && !problems[field]) problems[field] = issue.code === 'invalid_value' ? `Choose one of: ${PROVISIONABLE_TYPES.join(', ')}.` : issue.message
  }
  return problems
}

/** What each state of a request means to a person, in a word and a tone for its badge. */
export const operationStateLabels: Readonly<Record<(typeof OPERATION_STATES)[number], { label: string; tone: 'accent' | 'success' | 'warning' | 'danger' }>> = {
  submitting: { label: 'Sending the request', tone: 'accent' },
  submitted: { label: 'Waiting for the environment', tone: 'accent' },
  available: { label: 'Available', tone: 'success' },
  refused: { label: 'Refused', tone: 'danger' },
  uncertain: { label: 'Outcome not known', tone: 'warning' },
  'timed-out': { label: 'Did not appear', tone: 'warning' },
  ambiguous: { label: 'Could not identify the environment', tone: 'warning' },
}

/**
 * The badge of a request. An environment that was found only by its name is not shown as available without saying so: environment names
 * are not unique, and the provider did not name this one, so the Composer cannot prove that it is the one that was made. One that was
 * found under another sign-in is not shown as available either, because it may not be in the list of the sign-in that Copilot Studio has now,
 * and neither is one when the sign-in that Copilot Studio has now cannot be told from the one that made the request.
 */
export function operationBadge(operation: Pick<ProvisioningOperation, 'state' | 'correlation'>, scope: OperationScope = 'same'): { label: string; tone: 'accent' | 'success' | 'warning' | 'danger' } {
  if (operation.state === 'available' && scope === 'different') return { label: 'Found under another sign-in', tone: 'warning' }
  if (operation.state === 'available' && scope === 'unknown') return { label: 'Found earlier', tone: 'warning' }
  if (operation.state === 'available' && operation.correlation === 'name') return { label: 'Found by name', tone: 'warning' }
  return operationStateLabels[operation.state]
}

/** Whether a request has been sent and has not been settled. The service takes no other request while one is. */
export function isWaitedFor(operation: Pick<ProvisioningOperation, 'state'> | null | undefined): boolean {
  return operation?.state === 'submitting' || operation?.state === 'submitted'
}

/** The states in which a person has to look before they make another request, because it is not known what became of the one that was made. */
const NEEDS_A_LOOK: readonly ProvisioningOperation['state'][] = ['uncertain', 'ambiguous', 'timed-out']

/**
 * The request that is shown, from the ones that the service lists, newest first. The service lists at most one that is waited for, and it
 * stops every other request, so it is the one that matters, even when it was sent from another page or was still being sent when this one
 * was opened. Else a request that another page made after the one that is shown, and whose outcome is not known, is not hidden behind it.
 * Else it is the one that was shown, as the service has it now, and else the newest: one that the service no longer lists is not kept,
 * because it could not be read again.
 */
export function operationToShow(current: Pick<ProvisioningOperation, 'id'> | null, listed: readonly ProvisioningOperation[]): ProvisioningOperation | null {
  const waited = listed.find(entry => isWaitedFor(entry))
  if (waited) return waited
  const shown = listed.find(entry => entry.id === current?.id)
  const shownAt = shown ? Date.parse(shown.startedAt) : undefined
  const newerUnsettled = shownAt === undefined ? undefined : listed.find(entry => entry.id !== shown!.id && NEEDS_A_LOOK.includes(entry.state) && Date.parse(entry.startedAt) > shownAt)
  return newerUnsettled ?? shown ?? listed[0] ?? null
}

const sameText = (first: string, second: string): boolean => first.toLowerCase() === second.toLowerCase()

export type OperationScope = 'same' | 'different' | 'unknown'

/**
 * Whether a request was made under the sign-in that Copilot Studio has now. The service keeps a request, and what it found, for as long as
 * it runs, and a person can sign in as another account or in another tenant meanwhile, where the environment that was found is not in the
 * list. It is the same only when the account and the tenant are both known on both sides and are the same: the service reads the tenant
 * before it plans a request, so one that is not known is not a sign-in to say anything of. It is different when either is known to be.
 */
export function operationScope(
  operation: { readonly composerIdentity: Pick<ProvisioningOperation['composerIdentity'], 'account' | 'tenantId'> },
  overview: Pick<ProvisioningOverview, 'composerAccount' | 'composerTenantId'>,
): OperationScope {
  const made = operation.composerIdentity
  if (!overview.composerAccount) return 'unknown'
  if (!sameText(made.account, overview.composerAccount)) return 'different'
  if (!made.tenantId || !overview.composerTenantId) return 'unknown'
  return sameText(made.tenantId, overview.composerTenantId) ? 'same' : 'different'
}

/** Whether the tool that creates environments acts as the sign-in of Copilot Studio, as far as both say who they are. */
export type IdentityMatch = 'same' | 'different-account' | 'different-tenant' | 'unknown-tool' | 'unknown-studio' | 'unknown-tenant'

/**
 * Whether the sign-in that the page shows for Copilot Studio is not the one that a reading of the service was made under. Both carry the key
 * of the sign-in, which changes with the account and with its tenant, so the same account name in another tenant is another sign-in. A
 * reading that could not say who was signed in claimed nothing of the sign-in, so there is nothing for the page to disagree with.
 */
export function signInDiffers(overview: Pick<ProvisioningOverview, 'composerSignInKey'> | null, shownKey: string | undefined): boolean {
  return overview?.composerSignInKey !== undefined && overview.composerSignInKey !== shownKey
}

export function identityMatch(tool: Pick<ProviderIdentity, 'account' | 'tenantId'> | undefined, overview: Pick<ProvisioningOverview, 'composerAccount' | 'composerTenantId'>): IdentityMatch {
  if (!tool) return 'unknown-tool'
  if (!overview.composerAccount) return 'unknown-studio'
  if (!sameText(tool.account, overview.composerAccount)) return 'different-account'
  if (!overview.composerTenantId) return 'unknown-tenant'
  return sameText(tool.tenantId, overview.composerTenantId) ? 'same' : 'different-tenant'
}

/**
 * Whether the failure of the request that confirms a plan leaves it not known if the request was sent. A refusal of the service is a
 * refusal before the confirmation was spent. Anything else, such as an answer that never arrived, or arrived in a shape that was not
 * understood, or an error of the service itself, may have come after the request was sent, so it is not known.
 */
export function sendOutcomeUnknown(failure: unknown): boolean {
  return !(failure instanceof StudioMcpClientError && failure.status >= 400 && failure.status < 500)
}

/**
 * Whether a plan that was reviewed can still be confirmed, as far as a new reading of the service can tell. It cannot when creating has
 * been turned off, when the tool that creates environments is not ready, or when that tool or the Copilot Studio sign-in is no longer the
 * account that the plan names. What a reading cannot tell, such as a name that has been taken since, the service decides when the
 * confirmation is sent.
 */
export function planStillConfirmable(
  plan: { readonly plan: Pick<IssuedPlan['plan'], 'providerIdentity' | 'composerIdentity'> },
  overview: Pick<ProvisioningOverview, 'enabled' | 'readiness' | 'composerAccount' | 'composerTenantId'>,
): boolean {
  if (!overview.enabled) return false
  const { readiness } = overview
  if (!readiness || !readiness.installed || readiness.problems.length > 0) return false
  const named = plan.plan.providerIdentity
  if (named && readiness.identity && !(sameText(named.account, readiness.identity.account) && sameText(named.tenantId, readiness.identity.tenantId) && sameText(named.objectId ?? '', readiness.identity.objectId ?? ''))) return false
  return operationScope(plan.plan, overview) !== 'different'
}
