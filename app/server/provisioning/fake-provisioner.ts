import { sameIdentity, type CreateOutcome, type EnvironmentProvisioner, type ProviderIdentity, type ProvisionerReadiness } from './provisioner.js'
import type { ProvisioningRequest } from './schemas.js'

export const FAKE_IDENTITY: ProviderIdentity = {
  account: 'maker@example.test', tenantId: '00000000-0000-4000-8000-000000000001', objectId: '00000000-0000-4000-8000-0000000000a1',
}

export interface FakeProvisionerOptions {
  /** How the fake answers a request to create. `throws` is a provider that fails without an answer. */
  readonly outcome?: CreateOutcome['kind'] | 'throws'
  readonly output?: string
  /** Who the tool turns out to act as after the request was sent, to model a profile that changed while it was being sent. */
  readonly identityAfterCreate?: ProviderIdentity
  /** Runs when a request arrives, so that a test can make the new environment appear in the list. */
  readonly onCreate?: (request: ProvisioningRequest) => void
}

/**
 * A provider that creates nothing, for tests. It records what it was asked, and it never contacts anything. Like a real one, it acts
 * as the identity in `state`, sends nothing when that is not the identity it was asked to act as, and reports a change after sending.
 */
export class FakeProvisioner implements EnvironmentProvisioner {
  readonly id = 'fake'
  readonly created: ProvisioningRequest[] = []
  readonly expected: ProviderIdentity[] = []
  readinessReads = 0
  /** What the tool says about itself. A test changes it to model another sign-in. */
  state: ProvisionerReadiness = { provider: 'fake', installed: true, version: '0.0.0-fake', identity: FAKE_IDENTITY, problems: [] }

  constructor(private readonly options: FakeProvisionerOptions = {}) {}

  async readiness(): Promise<ProvisionerReadiness> {
    this.readinessReads += 1
    return this.state
  }

  async create(request: ProvisioningRequest, expected: ProviderIdentity): Promise<CreateOutcome> {
    this.expected.push(expected)
    if (!this.state.identity || !sameIdentity(this.state.identity, expected)) return { kind: 'refused', output: 'The tool acts as someone else now. Nothing was sent.' }
    this.created.push(request)
    this.options.onCreate?.(request)
    const outcome = this.options.outcome ?? 'accepted'
    if (outcome === 'throws') throw new Error('The fake provider stopped without an answer.')
    const output = this.options.output ?? (outcome === 'accepted' ? 'Accepted.' : outcome === 'refused' ? 'Refused: not enough capacity.' : 'No answer.')
    if (this.options.identityAfterCreate && !sameIdentity(this.options.identityAfterCreate, expected)) {
      return { kind: 'uncertain', output: `${output}\nThe tool changed who it acts as while the request was being sent.` }
    }
    return { kind: outcome, output }
  }
}
