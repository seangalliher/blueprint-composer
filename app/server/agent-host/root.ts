import { cleanText } from './text.js'

export const ROOT_URI = 'ahp-root://'

/** A GitHub token is only ever offered to resources on this origin, whatever else a host advertises. */
const GITHUB_API_ORIGIN = 'https://api.github.com'

const MAX_AGENTS = 50
const MAX_RESOURCES = 20
const MAX_MODELS = 100
const MAX_RESOURCE_LENGTH = 2048

export type ModelPolicy = 'enabled' | 'disabled' | 'unconfigured'

export interface HostModel {
  readonly id: string
  readonly name: string
  /** The most context the model accepts, in tokens, when the host says so. */
  readonly contextWindow?: number
  readonly policy?: ModelPolicy
}

export interface HostAgentSummary {
  readonly provider: string
  readonly displayName: string
  /** How many models the host listed. It can exceed `models`, which keeps only the first few. */
  readonly modelCount: number
  readonly models: readonly HostModel[]
  /** Protected resources the agent needs a credential for. Only the resource and whether it is required. */
  readonly authentication: readonly { readonly resource: string; readonly required: boolean }[]
}

export interface HostRootSummary {
  readonly agents: readonly HostAgentSummary[]
  readonly activeSessions: number | undefined
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function resourceLabel(value: unknown): string {
  if (typeof value !== 'string') return '(invalid)'
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? `${url.origin}${url.pathname === '/' ? '' : cleanText(url.pathname, 80)}` : '(invalid)'
  } catch {
    return '(invalid)'
  }
}

function summarizeModel(candidate: unknown): HostModel | undefined {
  if (!isRecord(candidate)) return undefined
  const id = cleanText(candidate.id, 100)
  if (!id) return undefined
  const window = candidate.maxContextWindow
  const policy = candidate.policyState
  return {
    id,
    name: cleanText(candidate.name, 80) || id,
    ...(typeof window === 'number' && Number.isSafeInteger(window) && window > 0 ? { contextWindow: window } : {}),
    ...(policy === 'enabled' || policy === 'disabled' || policy === 'unconfigured' ? { policy } : {}),
  }
}

/** Reads an agent list defensively. Anything that is not the documented shape is dropped, not trusted. */
export function summarizeAgents(value: unknown): HostAgentSummary[] {
  const agents: HostAgentSummary[] = []
  for (const candidate of (Array.isArray(value) ? value : []).slice(0, MAX_AGENTS)) {
    if (!isRecord(candidate)) continue
    const provider = cleanText(candidate.provider, 60)
    if (!provider) continue
    const resources = Array.isArray(candidate.protectedResources) ? candidate.protectedResources : []
    const models = Array.isArray(candidate.models) ? candidate.models : []
    agents.push({
      provider,
      displayName: cleanText(candidate.displayName, 80) || provider,
      modelCount: models.length,
      models: models.slice(0, MAX_MODELS).map(summarizeModel).filter((model): model is HostModel => model !== undefined),
      authentication: resources
        .slice(0, MAX_RESOURCES)
        .filter(isRecord)
        .map(resource => ({ resource: resourceLabel(resource.resource), required: resource.required !== false })),
    })
  }
  return agents
}

/** Reads the root state defensively. Anything that is not the documented shape is dropped, not trusted. */
export function summarizeRoot(state: unknown): HostRootSummary {
  const root = isRecord(state) ? state : {}
  const sessions = root.activeSessions
  return { agents: summarizeAgents(root.agents), activeSessions: typeof sessions === 'number' && Number.isSafeInteger(sessions) && sessions >= 0 ? sessions : undefined }
}

/** A protected resource an agent cannot work without. */
export interface CredentialNeed {
  /** Exactly what the host advertised. The host expects it back unchanged when a credential is pushed. */
  readonly resource: string
  /** The same resource without its query or fragment, safe to show. */
  readonly label: string
  /** True when a GitHub token is the right kind of credential for it. */
  readonly github: boolean
  /** The agents that need it, by provider. */
  readonly providers: readonly string[]
}

/**
 * Applies `redact` to every piece of host text in an agent list. A host that echoes a credential it was given back in a
 * name then cannot get it into a report.
 */
export function redactAgents(agents: readonly HostAgentSummary[], redact: (text: string) => string): HostAgentSummary[] {
  return agents.map(agent => ({
    provider: redact(agent.provider),
    displayName: redact(agent.displayName),
    modelCount: agent.modelCount,
    models: agent.models.map(model => ({ ...model, id: redact(model.id), name: redact(model.name) })),
    authentication: agent.authentication.map(item => ({ ...item, resource: redact(item.resource) })),
  }))
}

/**
 * The one spelling GitHub's API is advertised under: lower case, no port, no user information, no query, and a path of
 * plain characters. The host expects the string back unchanged, so a spelling that only a URL parser would recognise,
 * such as a backslash, an encoded host name or a look-alike character, is refused instead of being normalised.
 */
const GITHUB_RESOURCE = /^https:\/\/api\.github\.com(?:\/[A-Za-z0-9._~/-]*)?$/

export function isGitHubResource(resource: string): boolean {
  if (!GITHUB_RESOURCE.test(resource)) return false
  try {
    return new URL(resource).origin === GITHUB_API_ORIGIN
  } catch {
    return false
  }
}

/**
 * The resources some agent cannot work without. Optional ones are left out on purpose: the Composer asks for only what
 * is required, and it offers a GitHub token only to GitHub's API, never to a resource a host names on another origin.
 */
export function credentialNeeds(state: unknown): CredentialNeed[] {
  const needs = new Map<string, { providers: Set<string> }>()
  const agents = isRecord(state) && Array.isArray(state.agents) ? state.agents.slice(0, MAX_AGENTS) : []
  for (const agent of agents) {
    if (!isRecord(agent)) continue
    const provider = cleanText(agent.provider, 60)
    if (!provider || !Array.isArray(agent.protectedResources)) continue
    for (const candidate of agent.protectedResources.slice(0, MAX_RESOURCES)) {
      if (!isRecord(candidate) || candidate.required === false) continue
      const resource = candidate.resource
      if (typeof resource !== 'string' || resource.length > MAX_RESOURCE_LENGTH || resourceLabel(resource) === '(invalid)') continue
      if (!needs.has(resource) && needs.size >= MAX_RESOURCES) continue
      const entry = needs.get(resource) ?? { providers: new Set<string>() }
      entry.providers.add(provider)
      needs.set(resource, entry)
    }
  }
  return [...needs].map(([resource, entry]) => ({ resource, label: resourceLabel(resource), github: isGitHubResource(resource), providers: [...entry.providers] }))
}
