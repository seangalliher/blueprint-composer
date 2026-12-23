import type { ProviderIdentity, ProvisioningRequest } from './schemas.js'

export type { ProviderIdentity }

export function sameIdentity(left: ProviderIdentity, right: ProviderIdentity): boolean {
  return left.account === right.account && left.tenantId === right.tenantId && left.objectId === right.objectId
}

export interface ProvisionerReadiness {
  readonly provider: string
  /** Whether the tool that creates environments can be run at all. */
  readonly installed: boolean
  readonly version?: string
  /** Who the tool acts as, when it says so in a form that can be compared. */
  readonly identity?: ProviderIdentity
  /** What stands in the way, in words that say what to do. */
  readonly problems: readonly string[]
}

/**
 * What a provider answered to a request to create an environment. `accepted`: it took the request and the environment is being
 * made. `refused`: nothing was sent, because the tool could not be run or was not acting as the identity of the plan, and what it said
 * is the text. `uncertain`: the request may or may not have been received, or may have been made as someone else, because the tool
 * stopped, ran out of time, reported an error after it started (which can come after it sent the request), could not be read or changed
 * who it acts as, so nothing is assumed and nothing is retried. A provider answers `refused` only when it can show that nothing was sent.
 */
export type CreateOutcome =
  | { readonly kind: 'accepted'; readonly output: string }
  | { readonly kind: 'refused'; readonly output: string }
  | { readonly kind: 'uncertain'; readonly output: string }

export interface EnvironmentProvisioner {
  readonly id: string
  readiness(signal?: AbortSignal): Promise<ProvisionerReadiness>
  /**
   * Starts creating the environment as `expected`. It never retries, and it is called once for a confirmation that was spent. A tool
   * that cannot be told which identity to use has to read who it acts as just before it sends the request, send nothing when that is
   * not `expected`, and read it again afterwards, so that a change that is still in place afterwards is reported as an outcome that is
   * not known. Two reads cannot see a change that is made and undone in between, and the interface does not claim that they can.
   */
  create(request: ProvisioningRequest, expected: ProviderIdentity, signal?: AbortSignal): Promise<CreateOutcome>
}
