import { canonicalArtifactJson } from '../../src/domain/capabilities.js'
import type { ComposerIdentity, ProviderIdentity, ProvisioningRequest } from './schemas.js'

export const CREATE_ENVIRONMENT_OPERATION = 'create-environment'
/** How long a plan that was shown to a person can be confirmed. */
export const PLAN_LIFETIME_MS = 10 * 60_000

/** What a person is shown, and what a confirmation covers. A change to anything in it is a different plan with a different hash. */
export interface EnvironmentPlan {
  readonly provider: string
  /** Who the provider will create the environment as. It is absent when the provider could not say. */
  readonly providerIdentity?: ProviderIdentity
  readonly composerIdentity: ComposerIdentity
  readonly request: ProvisioningRequest
  /** What stops the creation. A plan with a blocker can be shown, and it cannot be confirmed. */
  readonly blockers: readonly string[]
  readonly notes: readonly string[]
  readonly cost: string
  readonly issuedAt: string
  readonly expiresAt: string
}

export function hashPlan(plan: EnvironmentPlan, hash: (text: string) => string): string {
  return hash(canonicalArtifactJson(plan))
}
