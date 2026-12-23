import { z } from 'zod'

/** The environment types that the Composer can ask a provider to create. Production, Teams and the other types are never created from the app. */
export const PROVISIONABLE_TYPES = ['Sandbox', 'Developer'] as const
export type ProvisionableType = (typeof PROVISIONABLE_TYPES)[number]

/** Regions that are offered by default. The service decides whether a region is open to a tenant, and a name that is not on this list is still accepted. */
export const COMMON_REGIONS = [
  'unitedstates', 'canada', 'europe', 'unitedkingdom', 'asia', 'singapore', 'australia', 'japan', 'india', 'southamerica', 'france', 'germany', 'switzerland', 'norway', 'sweden', 'korea', 'uae', 'southafrica',
] as const

export const DEFAULT_REQUEST_VALUES = { type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' } as const

const environmentName = z.string().trim().min(3).max(100).regex(/^[\p{L}\p{N}][\p{L}\p{N} ._()-]*$/u, 'Use letters, digits, spaces and . _ ( ) - only, starting with a letter or digit.')

export const provisioningRequestSchema = z.strictObject({
  name: environmentName,
  type: z.enum(PROVISIONABLE_TYPES),
  region: z.string().trim().toLowerCase().regex(/^[a-z]{2,30}$/, 'A region is a lower-case name such as unitedstates.'),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'A currency is a three-letter code such as USD.'),
  language: z.string().trim().regex(/^[A-Za-z][A-Za-z -]{1,39}$/, 'A language is a name such as English.'),
  // Letters, digits and single hyphens, and not a hyphen at either end, as the service requires of the part of the address that it gets from the name.
  domain: z.string().trim().regex(/^[A-Za-z0-9](?:[A-Za-z0-9]|-(?!-)){0,22}[A-Za-z0-9]$/, 'A domain has letters, digits and single hyphens, and no hyphen at either end.').optional(),
})
export type ProvisioningRequest = z.infer<typeof provisioningRequestSchema>

export const provisioningConfirmationSchema = z.strictObject({
  planId: z.uuid(),
  planHash: z.string().regex(/^[a-f0-9]{64}$/),
  // The person types the name of the environment, so that the confirmation is something that a click cannot give.
  confirmName: z.string().trim().min(1).max(100),
})
export type ProvisioningConfirmation = z.infer<typeof provisioningConfirmationSchema>

export const OPERATION_STATES = ['submitting', 'submitted', 'available', 'refused', 'uncertain', 'timed-out', 'ambiguous'] as const
export type OperationState = (typeof OPERATION_STATES)[number]

/** The states in which the Composer is still waiting for an answer, so no other creation starts. */
export const ACTIVE_STATES: readonly OperationState[] = ['submitting', 'submitted']

const lowerGuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)

/** Who a tool acts as. The tenant is part of it, because one account can have a profile in several tenants. */
export const providerIdentitySchema = z.strictObject({
  /** The user principal name, lower-case. */
  account: z.string().min(3).max(320),
  /** The tenant identifier, lower-case. */
  tenantId: lowerGuid,
  /** The identifier of the account in the directory, lower-case, when the tool says it. */
  objectId: lowerGuid.optional(),
})
export type ProviderIdentity = z.infer<typeof providerIdentitySchema>

/** Who the Composer is signed in to Copilot Studio as. The tenant is absent when the bridge did not say it. */
export const composerIdentitySchema = z.strictObject({
  account: z.string().min(1).max(320),
  tenantId: lowerGuid.optional(),
})
export type ComposerIdentity = z.infer<typeof composerIdentitySchema>

export const CORRELATIONS = ['id', 'name'] as const

export interface ProvisioningOperation {
  readonly id: string
  readonly planHash: string
  readonly provider: string
  readonly request: ProvisioningRequest
  /** Who the provider acted as, and who the Composer was signed in as, when the request was sent. Looking for the environment needs the same sign-in. */
  readonly providerIdentity: ProviderIdentity
  readonly composerIdentity: ComposerIdentity
  readonly state: OperationState
  readonly startedAt: string
  readonly updatedAt: string
  /** Identifiers that the provider's own answer named, which are a hint and never trusted until the list has an environment with one of them. */
  readonly hintEnvironmentIds: readonly string[]
  /** The environment that was found, once one has been. */
  readonly environmentId?: string
  /** How it was matched: by an identifier that the provider named, or only by name and type, which cannot prove that it is the one that was made. */
  readonly correlation?: (typeof CORRELATIONS)[number]
  /** What the provider said, cut to a short length and stripped of control characters. It is shown as it is and never interpreted. */
  readonly providerOutput?: string
  readonly note: string
}

export const provisioningOperationSchema = z.strictObject({
  id: z.string().min(1).max(100),
  planHash: z.string().regex(/^[a-f0-9]{64}$/),
  provider: z.string().min(1).max(40),
  request: provisioningRequestSchema,
  providerIdentity: providerIdentitySchema,
  composerIdentity: composerIdentitySchema,
  state: z.enum(OPERATION_STATES),
  startedAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  hintEnvironmentIds: z.array(lowerGuid).max(10),
  environmentId: z.string().min(1).max(200).optional(),
  correlation: z.enum(CORRELATIONS).optional(),
  providerOutput: z.string().max(2_000).optional(),
  note: z.string().max(1_000),
}) satisfies z.ZodType<ProvisioningOperation>

const GUID_SOURCE = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
// `Environment Id: <id>`, `"environmentId": "<id>"` and `environment_id=<id>`, and a web address with /environments/ before the identifier. The
// label has to start the word, so that `previousEnvironmentId` and `source_environment_id` are not taken for an environment's.
const ENVIRONMENT_ID_FIELD = new RegExp(`(?<![A-Za-z0-9_])["']?environment[ _-]?id["']?[ \\t]*[:=][ \\t]*["']?(${GUID_SOURCE})`, 'gi')
const ENVIRONMENT_ID_ADDRESS = new RegExp(`/environments/(${GUID_SOURCE})`, 'gi')

/**
 * The identifiers that a provider's answer labels as an environment's, lower-case and without repeats. Another identifier in the answer, such
 * as a tenant, an operation or a directory object, is not an environment's, and taking it for one would keep the Composer waiting for an
 * environment that never has it. They are only a hint, and are trusted when an environment of the list has one of them.
 */
export function environmentIdsIn(text: string): string[] {
  const found = [...text.matchAll(ENVIRONMENT_ID_FIELD), ...text.matchAll(ENVIRONMENT_ID_ADDRESS)].map(match => match[1]!.toLowerCase())
  return [...new Set(found)].slice(0, 10)
}

/** The provider's text is shown to a person, so it is bounded and holds no control characters. */
export function excerptProviderOutput(value: string, maxLength = 1_500): string {
  // oxlint-disable-next-line no-control-regex -- ANSI escapes and other control characters are removed before the text is kept
  const cleaned = value.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '').replace(/\r\n?/g, '\n').trim()
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength)}…` : cleaned
}
