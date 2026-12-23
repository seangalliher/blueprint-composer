import { DetailedApiError } from '../errors.js'
import { AgentHostConnection, type ConnectOptions, type CredentialRequest, DEFAULT_VERDICT_WAIT_MS, type HostTarget, type ModelOutcome, type RevokeProblem } from './connection.js'
import { type CredentialSource, describeSource, type GitHubCredential, readCredential } from './credential.js'
import type { HostEndpoint } from './endpoint.js'
import { classifyHosts, type HostEntrySummary, type IgnoredEntry, pickHost, readRegistry, type RegistryOptions, unusableReasons } from './registry.js'
import type { HostAgentSummary, HostRootSummary } from './root.js'
import { isUnexpectedFailure } from './stop.js'
import { cleanText } from './text.js'

/** What a person is asked to agree to before a credential is read or sent. */
export interface LoanConsent {
  /** Where the credential would come from, in words. */
  readonly source: string
  /** The kind of source, which decides the advice given with the question. */
  readonly kind: CredentialSource['kind']
  /** Which host would receive it, in words. */
  readonly host: string
  /** The resources it would be offered for, with the agents that need them. */
  readonly requests: readonly CredentialRequest[]
  /** Required resources that need some other kind of credential, which the Composer does not offer. */
  readonly unmet: readonly string[]
}

/** What the person is told before anything is read or sent. */
export function formatLoanConsent(consent: LoanConsent): string[] {
  const lines = [`The agent host (${consent.host}) needs a GitHub credential before it will list models:`]
  for (const request of consent.requests) lines.push(`  ${request.resource}  (needed by ${request.agents.join(', ')})`)
  lines.push(`You chose to take it from ${consent.source}. If you continue, the Composer will:`)
  lines.push('  1. read the token on this computer,')
  lines.push('  2. offer it to that host, a program on this computer, which sends it to GitHub to check it and to list the models it can use,')
  lines.push('  3. revoke it from the host as soon as the models are read.')
  lines.push('No session is created and no model turn is run. The token is never printed or saved.')
  if (consent.kind === 'gh') {
    lines.push('A GitHub CLI token usually carries wider permissions than Copilot needs. For the narrowest, use a fine-grained personal access token')
    lines.push('with only the "Copilot Requests" account permission, put it in AGENT_HOST_GITHUB_TOKEN and use --authenticate-with env.')
  }
  if (consent.unmet.length) lines.push(`It will not be offered for ${consent.unmet.join(', ')}, which needs a different kind of credential.`)
  return lines
}

/** What is about to happen while a credential is lent, for a person who is waiting. */
export interface LoanProgress {
  readonly stage: 'offering'
  /** The most the host is given to take the credential and list its models, in milliseconds. */
  readonly waitMs: number
}

export interface HostProbeLend {
  /** Where the credential comes from. The person named it. */
  source: CredentialSource
  /** Asked once the host has said what it needs and before anything is read or sent. Anything but true stops the run. */
  consent: (consent: LoanConsent) => boolean | Promise<boolean>
  /** Replaces reading the credential, for tests. */
  read?: (source: CredentialSource) => Promise<GitHubCredential>
  /**
   * Runs the part of the loan that can leave a credential on the host, the offer and the wait for its verdict, with a
   * signal that stops it early. A caller that has to react to being told to stop, such as the command line, holds that
   * reaction here and only here, so ending the process is never held up while nothing is lent. Without it the loan
   * cannot be stopped early.
   */
  guard?: <T>(work: (signal: AbortSignal) => Promise<T>) => Promise<T>
  /** Told just before the credential is offered, because the wait that follows can be long. */
  progress?: (event: LoanProgress) => void
  /** How long to wait, in milliseconds, for the host to take the credential and list models. */
  waitMs?: number
  /** How long to wait, in milliseconds, for the host to confirm the revoke and show that it lists nothing for the credential. */
  revokeWaitMs?: number
  /** How long to let a host that had not yet decided do so before the credential is revoked after a stop, in milliseconds. */
  settleMs?: number
}

export interface HostProbeOptions {
  registry?: RegistryOptions
  /** A host the operator named. The registry is not read. */
  target?: HostTarget
  /** Choose the registry host with this process id. */
  pid?: number
  /** False lists hosts without connecting to any. */
  connect?: boolean
  connection?: ConnectOptions
  /** Lend a GitHub credential to the host just long enough to read its models, then revoke it. Without this, nothing is signed in. */
  lend?: HostProbeLend
}

/** `found` means a usable host was listed and, by request, not contacted. */
export type HostProbeStatus = 'connected' | 'found' | 'no-host' | 'unreachable'

export interface HostProbeHost {
  readonly summary: HostEntrySummary
  readonly usable: boolean
  readonly note?: string
  readonly selected: boolean
}

/**
 * `declined` means the person did not agree. `unavailable` means the credential could not be read. Nothing was sent in
 * either case. `failed` means the probe itself hit an unexpected failure while the credential was lent and wound down,
 * and `revoked` says whether the credential was taken back.
 */
export type HostProbeCredentialOutcome = ModelOutcome | 'declined' | 'unavailable' | 'failed'

export interface HostProbeCredential {
  /** Where the credential came from, in words. Never the credential. */
  readonly source: string
  readonly outcome: HostProbeCredentialOutcome
  /** The resources the credential was offered for. Empty when nothing was sent. */
  readonly sentFor: readonly string[]
  readonly unmet: readonly string[]
  /**
   * True when nothing was sent, or when the host acknowledged the revoke of everything that was and then listed no
   * models for the credential, which it did not before the offer.
   */
  readonly revoked: boolean
  /** Why `revoked` is false, when something was sent. */
  readonly revokeProblem?: RevokeProblem
  /** What the host announced while the credential was offered. Informational. */
  readonly observed: { readonly agentChanges: number; readonly credentialRequests: number }
  readonly failure?: { readonly code: string; readonly detail: string }
}

export interface HostProbeReport {
  readonly status: HostProbeStatus
  readonly directories: readonly string[]
  readonly hosts: readonly HostProbeHost[]
  readonly ignored: readonly IgnoredEntry[]
  /** The process id the caller asked for, when it matched no usable host. */
  readonly unmatchedPid?: number
  readonly connection?: { readonly protocolVersion: string; readonly root: HostRootSummary; readonly extensions: number }
  /** Present only when a credential was asked for. */
  readonly credential?: HostProbeCredential
  readonly failure?: { readonly code: string; readonly detail: string }
}

function describeHost(endpoint: HostEndpoint, summary?: HostEntrySummary): string {
  const address = endpoint.type === 'tcp' ? `tcp ${cleanText(endpoint.host, 80)}:${endpoint.port}` : 'a named pipe or socket'
  return summary ? `${summary.kind} host, pid ${summary.pid}, ${address}` : `host at ${address}`
}

async function lendCredential(connection: AgentHostConnection, lend: HostProbeLend, host: string): Promise<{ credential: HostProbeCredential; agents: readonly HostAgentSummary[] }> {
  const source = describeSource(lend.source)
  const plan = connection.loanPlan()
  const none = { source, sentFor: [], unmet: plan.unmet, revoked: true, observed: { agentChanges: 0, credentialRequests: 0 } }
  if (plan.outcome !== 'ready') return { credential: { ...none, outcome: plan.outcome }, agents: connection.agents }
  if ((await lend.consent({ source, kind: lend.source.kind, host, requests: plan.requests, unmet: plan.unmet })) !== true) return { credential: { ...none, outcome: 'declined' }, agents: connection.agents }
  let credential: GitHubCredential
  try {
    credential = await (lend.read ?? readCredential)(lend.source)
  } catch (error) {
    if (!(error instanceof DetailedApiError)) throw error
    return { credential: { ...none, outcome: 'unavailable', failure: { code: error.code, detail: error.detail } }, agents: connection.agents }
  }
  let stop: AbortSignal | undefined
  const read = await (lend.guard ?? (work => work(new AbortController().signal)))(signal => {
    stop = signal
    lend.progress?.({ stage: 'offering', waitMs: lend.waitMs ?? DEFAULT_VERDICT_WAIT_MS })
    return connection.readModels(credential, { waitMs: lend.waitMs, revokeWaitMs: lend.revokeWaitMs, settleMs: lend.settleMs, signal })
  })
  // A run that was cut short is the person's doing unless the stop says the probe itself failed.
  const outcome: HostProbeCredentialOutcome = read.outcome === 'cancelled' && stop?.aborted && isUnexpectedFailure(stop.reason) ? 'failed' : read.outcome
  return {
    credential: {
      source,
      outcome,
      sentFor: read.sentFor,
      unmet: read.unmet,
      revoked: read.revoked,
      ...(read.revokeProblem ? { revokeProblem: read.revokeProblem } : {}),
      observed: read.observed,
      ...(read.failure ? { failure: read.failure } : {}),
    },
    agents: read.agents,
  }
}

/**
 * Discovers agent hosts, picks the newest persistent one and reads its root state. Without `lend` it never signs in,
 * creates a session or starts a model turn. With `lend` it also offers one GitHub credential, after the person agrees,
 * to read the models and revokes it straight away. It never returns a token. Expected failures are reported, not thrown.
 */
export async function runHostProbe(options: HostProbeOptions = {}): Promise<HostProbeReport> {
  const snapshot = options.target ? { directories: [], entries: [], ignored: [] } : await readRegistry(options.registry)
  const candidates = classifyHosts(snapshot.entries)
  const chosen = options.target ? undefined : pickHost(candidates, options.pid)
  const base = {
    directories: snapshot.directories,
    hosts: candidates.map(candidate => ({
      summary: candidate.entry.summary(),
      usable: candidate.usable,
      ...(candidate.reason ? { note: unusableReasons[candidate.reason] } : {}),
      selected: candidate === chosen,
    })),
    ignored: snapshot.ignored,
  }
  const target = options.target ?? chosen?.entry
  if (!target) return { status: 'no-host', ...base, ...(options.pid !== undefined && candidates.some(candidate => candidate.usable) ? { unmatchedPid: options.pid } : {}) }
  if (options.connect === false) return { status: 'found', ...base }
  try {
    const connection = await AgentHostConnection.open(target, options.connection)
    try {
      const lent = options.lend ? await lendCredential(connection, options.lend, describeHost(target.endpoint, chosen?.entry.summary())) : undefined
      const root: HostRootSummary = lent ? { agents: lent.agents, activeSessions: connection.root.activeSessions } : connection.root
      return {
        status: 'connected',
        ...base,
        connection: { protocolVersion: connection.protocolVersion, root, extensions: connection.extensions.length },
        ...(lent ? { credential: lent.credential } : {}),
      }
    } finally {
      await connection.close()
    }
  } catch (error) {
    if (error instanceof DetailedApiError) return { status: 'unreachable', ...base, failure: { code: error.code, detail: error.detail } }
    throw error
  }
}

const DONE_WELL: readonly HostProbeCredentialOutcome[] = ['listed', 'not-needed', 'already-signed-in']

/** 0 host found, 2 no usable host, 1 a host could not be reached, or a credential that was asked for did not do its job or was not confirmed revoked. */
export function probeExitCode(report: HostProbeReport): number {
  if (report.status === 'no-host') return 2
  if (report.status === 'unreachable') return 1
  const credential = report.credential
  return credential && (!credential.revoked || !DONE_WELL.includes(credential.outcome)) ? 1 : 0
}

function describeEndpoint(summary: HostEntrySummary): string {
  return summary.endpoint.type === 'tcp' ? `tcp ${cleanText(summary.endpoint.host, 80)}:${summary.endpoint.port}` : 'named pipe or socket'
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

const outcomeText: Record<HostProbeCredentialOutcome, (credential: HostProbeCredential) => string> = {
  listed: () => 'The host accepted it and listed its models.',
  none: credential =>
    `The host acknowledged it but listed no models in time (meanwhile it announced ${plural(credential.observed.agentChanges, 'agent change')} and asked for a credential ${plural(credential.observed.credentialRequests, 'time')}). ` +
    'The account may have no GitHub Copilot access, or the host was slow: try again with a longer --wait.',
  rejected: () => 'The host did not accept it: it asked for a new credential. Check that the token is valid and belongs to an account with GitHub Copilot access.',
  refused: credential => `The host refused it. ${credential.failure?.detail ?? ''}`.trim(),
  interrupted: credential => `The connection failed after the credential was offered. ${credential.failure?.detail ?? ''}`.trim(),
  cancelled: () => 'You stopped the probe before the host decided.',
  failed: () => 'The probe stopped early because of an unexpected failure, so it did not wait for the host to decide.',
  'not-needed': () => 'No agent on this host needs a GitHub credential, so nothing was sent.',
  'already-signed-in': () => 'The host is already signed in, so nothing was sent and its sign-in was left as it was.',
  'unsupported-protocol': () => 'The host speaks only the older protocol line, where a revoke is not known to work, so nothing was sent.',
  declined: () => 'You did not confirm, so nothing was read or sent.',
  unavailable: credential => `It could not be read, so nothing was sent. ${credential.failure?.detail ?? ''}`.trim(),
}

function describeRevoke(credential: HostProbeCredential): string {
  if (credential.revoked) {
    return credential.outcome === 'listed' ? '  The host acknowledged the revoke and no longer lists the models.' : '  The host acknowledged the revoke and lists no models for the credential.'
  }
  const why =
    credential.revokeProblem === 'models-remain'
      ? 'acknowledged the revoke but still lists models for the credential'
      : credential.revokeProblem === 'unverified'
        ? 'acknowledged the revoke but would not say whether it still lists models for the credential'
        : 'did not acknowledge the revoke'
  const falseAlarm = credential.revokeProblem === 'models-remain' ? ' If another client signed the host in meanwhile, this is a false alarm.' : ''
  return `  WARNING: the host ${why}, so the credential may still be on it.${falseAlarm} Stop the host with "code agent kill" to be sure.`
}

export function formatHostProbeReport(report: HostProbeReport): string[] {
  const lines: string[] = ['Agent host probe']
  if (report.directories.length) lines.push(`Registry: ${report.directories.join('; ')}`)
  const usable = report.hosts.filter(host => host.usable).length
  lines.push(`Hosts listed: ${report.hosts.length} (${usable} usable)`)
  for (const host of report.hosts) {
    const { summary } = host
    lines.push(`  ${host.selected ? '*' : host.usable ? '+' : '-'} ${summary.kind} host, pid ${summary.pid}, ${describeEndpoint(summary)}${host.note ? `. ${host.note}` : ''}`)
  }
  if (report.ignored.length) {
    const counts = new Map<string, number>()
    for (const entry of report.ignored) counts.set(entry.reason, (counts.get(entry.reason) ?? 0) + 1)
    lines.push(`Ignored entries: ${[...counts].map(([reason, count]) => `${count} ${reason}`).join(', ')}`)
  }
  if (report.status === 'no-host' && report.unmatchedPid !== undefined) {
    lines.push(`No usable host has process id ${report.unmatchedPid}. Pick one marked + above, or leave --pid out.`)
  } else if (report.status === 'no-host') {
    lines.push('No persistent host is running. Start one that keeps running after VS Code and the Agents app close:')
    lines.push('  code agent host')
  }
  if (report.status === 'found') lines.push('A usable host was found. It was not contacted because connecting was turned off.')
  if (report.status === 'unreachable' && report.failure) lines.push(`Could not attach: ${report.failure.code}. ${report.failure.detail}`)
  if (report.status === 'connected' && report.connection) {
    const { connection } = report
    lines.push(`Attached over the Agent Host Protocol ${connection.protocolVersion}. Host extensions advertised: ${connection.extensions}.`)
    if (connection.root.activeSessions !== undefined) lines.push(`Active sessions on the host: ${connection.root.activeSessions}.`)
    if (!connection.root.agents.length) lines.push('The host lists no agents.')
    for (const agent of connection.root.agents) {
      const needs = agent.authentication.map(item => `${item.resource} (${item.required ? 'required' : 'optional'})`).join(', ')
      lines.push(`  Agent ${agent.displayName} [${agent.provider}]: ${agent.modelCount} models listed${needs ? `; credential for ${needs}` : '; no credential needed'}`)
      for (const model of agent.models) {
        const details = [model.name !== model.id ? model.name : '', model.contextWindow ? `${model.contextWindow.toLocaleString('en-US')} tokens of context` : '', model.policy === 'disabled' ? 'disabled by policy' : ''].filter(Boolean)
        lines.push(`      ${model.id}${details.length ? ` (${details.join(', ')})` : ''}`)
      }
      if (agent.modelCount > agent.models.length) lines.push(`      ...and ${agent.modelCount - agent.models.length} more`)
    }
    if (!report.credential && connection.root.agents.some(agent => agent.modelCount === 0 && agent.authentication.some(item => item.required))) {
      lines.push('Models appear once the host holds a GitHub credential. Add --authenticate-with to lend one briefly and read them.')
    }
  }
  const credential = report.credential
  if (credential) {
    lines.push(`Credential (${credential.source}): ${outcomeText[credential.outcome](credential)}`)
    if (credential.sentFor.length) {
      lines.push(`  It was offered for ${credential.sentFor.join(', ')}.`)
      lines.push(describeRevoke(credential))
    }
    if (credential.unmet.length) lines.push(`  Needs a different kind of credential, which was not offered: ${credential.unmet.join(', ')}.`)
  }
  if (credential?.sentFor.length) lines.push('No session was created and no model turn was run. No token is shown or saved.')
  else if (report.status === 'connected' || report.status === 'unreachable') lines.push('Nothing was signed in, created or run, and no token is shown.')
  return lines
}
