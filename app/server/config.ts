import { existsSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { APP_DIRECTORY, DEFAULT_DATA_DIRECTORY } from './paths.js'
import type { BootstrapData } from '../src/domain/contracts.js'

export const STUDIO_ORIGIN = 'https://copilotstudio.preview.microsoft.com'
export const MAX_PENDING_JOBS = 4
export const JOB_DEADLINE_MS = 240_000
export const NATIVE_RUN_DEADLINE_MS = 180_000
export const CLEANUP_DEADLINE_MS = 10_000

const uuidPattern = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const workflowPattern = new RegExp(`^https://copilotstudio\\.preview\\.microsoft\\.com/environments/${uuidPattern}/flows/${uuidPattern}/?$`, 'i')
const endpointPattern = /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):([1-9][0-9]{0,4})\/?$/
const devOriginPattern = /^http:\/\/(?:127\.0\.0\.1|localhost):([1-9][0-9]{0,4})$/

export interface NativeConfiguration {
  workflowUrl: string
  browserEndpoint: string
}

export type StudioTransport = 'browser' | 'mcp'
export const DEFAULT_ENVIRONMENT_TYPES: readonly string[] = ['sandbox', 'developer', 'trial']

export interface McpConfiguration {
  /** Lower-case environment types where authoring is allowed. `any` disables the check. */
  allowedEnvironmentTypes: readonly string[]
  /** Lower-case environment types that the app may create, among those where authoring is allowed. None turns creation off. */
  provisioningTypes: readonly string[]
  /** The program that creates environments, when it is not `pac` on the PATH. */
  pacCommand?: string
}

export interface ServerConfiguration {
  host: '127.0.0.1'
  port: number
  dataDirectory: string
  allowedHosts: ReadonlySet<string>
  allowedOrigins: ReadonlySet<string>
  transport: StudioTransport
  native: NativeConfiguration | undefined
  mcp: McpConfiguration | undefined
  capabilities: BootstrapData['capabilities']
  /** Notices about settings that still work but should change. The API prints them when it starts. */
  deprecations: readonly string[]
}

export const DEV_ORIGINS_VARIABLE = 'PBC_DEV_ORIGINS'
/** The name this setting had before the project used its own prefix. It still works, with a notice, while the new name is unset. */
export const LEGACY_DEV_ORIGINS_VARIABLE = 'COPILOT_DEV_ORIGINS'

export function parseEnvironmentTypes(value: string | undefined): readonly string[] {
  if (value === undefined || !value.trim()) return DEFAULT_ENVIRONMENT_TYPES
  const types = value.split(',').map(type => type.trim().toLowerCase()).filter(Boolean)
  if (types.length === 0 || types.length > 10 || types.some(type => !/^[a-z][a-z0-9-]{0,31}$/.test(type))) {
    throw new Error('COPILOT_STUDIO_ENVIRONMENT_TYPES must be a comma-separated list of environment types such as sandbox,developer.')
  }
  return [...new Set(types)]
}

export const DEFAULT_PROVISIONING_TYPES: readonly string[] = ['sandbox', 'developer']

/** The types of environment that the app may create. `none` turns creation off. Only types where authoring is allowed too are kept, because the Composer could not use the others. */
export function parseProvisioningTypes(value: string | undefined, allowedEnvironmentTypes: readonly string[]): readonly string[] {
  const text = value?.trim().toLowerCase()
  const types = !text ? DEFAULT_PROVISIONING_TYPES : text === 'none' ? [] : text.split(',').map(type => type.trim()).filter(Boolean)
  if (types.some(type => !DEFAULT_PROVISIONING_TYPES.includes(type))) {
    throw new Error('PBC_PROVISIONING_TYPES must be none, or a comma-separated list of sandbox and developer.')
  }
  const unique = [...new Set(types)]
  return allowedEnvironmentTypes.includes('any') ? unique : unique.filter(type => allowedEnvironmentTypes.includes(type))
}

export function validateGeneratorUrl(value: string): string | undefined {
  if (!workflowPattern.test(value)) return undefined
  const url = new URL(value)
  return `${url.origin}${url.pathname.replace(/\/$/, '')}`
}

export function validateBrowserEndpoint(value: string): string | undefined {
  const match = endpointPattern.exec(value)
  if (!match || Number(match[1]) > 65535) return undefined
  return new URL(value).origin
}

export function isGeneratorPage(value: string, workflowUrl: string): boolean {
  try {
    const candidate = new URL(value)
    const knownQuery = [...candidate.searchParams].every(([key, value]) => key === 'creationMechanism' && value === 'WorkflowsNew')
    return !candidate.username && !candidate.password && knownQuery && !candidate.hash
      && `${candidate.origin}${candidate.pathname.replace(/\/$/, '')}` === workflowUrl
  } catch {
    return false
  }
}

function stripExtendedWindowsPrefix(target: string): string {
  if (process.platform !== 'win32') return target
  if (target.startsWith('\\\\?\\UNC\\')) return `\\\\${target.slice(8)}`
  if (target.startsWith('\\\\?\\')) return target.slice(4)
  return target
}

function canonicalizePath(target: string): string {
  const cleaned = resolve(stripExtendedWindowsPrefix(target))
  const missingTail: string[] = []
  let current = cleaned
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) break
    missingTail.unshift(basename(current))
    current = parent
  }
  const realBase = existsSync(current) ? stripExtendedWindowsPrefix(realpathSync.native(current)) : current
  const joined = missingTail.length > 0 ? resolve(join(realBase, ...missingTail)) : resolve(realBase)
  return process.platform === 'win32' ? joined.toLowerCase() : joined
}

export function resolveConfiguredDataDirectory(value: string | undefined): string {
  if (value === undefined || !value.trim()) return DEFAULT_DATA_DIRECTORY
  const trimmed = value.trim()
  if (trimmed.includes('\0') || !isAbsolute(trimmed)) {
    throw new Error('PBC_DATA_DIR must be an absolute directory path outside app/.')
  }
  const normalized = resolve(stripExtendedWindowsPrefix(trimmed))
  const canonicalApp = canonicalizePath(APP_DIRECTORY)
  const canonicalTarget = canonicalizePath(trimmed)
  const relToApp = relative(canonicalApp, canonicalTarget)
  const isOutside = isAbsolute(relToApp) || relToApp === '..' || relToApp.startsWith(`..${sep}`)
  if (!isOutside) {
    throw new Error('PBC_DATA_DIR must point outside the app/ build directory.')
  }
  return normalized.endsWith(sep) ? normalized : `${normalized}${sep}`
}

export function createConfiguration(env: NodeJS.ProcessEnv = process.env, dataDirectory?: string): ServerConfiguration {
  const configuredPort = env.PORT ?? '4174'
  if (!/^[1-9][0-9]{0,4}$/.test(configuredPort) || Number(configuredPort) > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.')
  }
  const port = Number(configuredPort)
  const deprecations: string[] = []
  let devOriginsName = DEV_ORIGINS_VARIABLE
  let devOriginsValue = env[DEV_ORIGINS_VARIABLE]
  if (env[LEGACY_DEV_ORIGINS_VARIABLE] !== undefined) {
    if (devOriginsValue === undefined) {
      devOriginsName = LEGACY_DEV_ORIGINS_VARIABLE
      devOriginsValue = env[LEGACY_DEV_ORIGINS_VARIABLE]
      deprecations.push(`${LEGACY_DEV_ORIGINS_VARIABLE} is deprecated and will be removed in a later release. Rename it to ${DEV_ORIGINS_VARIABLE}.`)
    } else {
      deprecations.push(`${LEGACY_DEV_ORIGINS_VARIABLE} is ignored because ${DEV_ORIGINS_VARIABLE} is set. Remove it.`)
    }
  }
  const devOrigins = devOriginsValue === undefined
    ? ['http://127.0.0.1:5173', 'http://localhost:5173', 'http://127.0.0.1:5174', 'http://localhost:5174']
    : devOriginsValue.split(',').map((origin) => origin.trim()).filter(Boolean)
  if (devOrigins.length > 10 || devOrigins.some((origin) => {
    const match = devOriginPattern.exec(origin)
    return !match || Number(match[1]) > 65535
  })) {
    throw new Error(`${devOriginsName} must contain only explicit loopback HTTP origins with valid ports.`)
  }
  const allowedOrigins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`, ...devOrigins])
  const explicitTransport = env.COPILOT_STUDIO_TRANSPORT?.trim()
  const transport = explicitTransport || (env.COPILOT_GENERATOR_URL?.trim() ? 'browser' : 'mcp')
  if (transport !== 'browser' && transport !== 'mcp') throw new Error('COPILOT_STUDIO_TRANSPORT must be browser or mcp.')
  const workflowUrl = transport === 'browser' ? validateGeneratorUrl(env.COPILOT_GENERATOR_URL ?? '') : undefined
  const browserEndpoint = transport === 'browser' ? validateBrowserEndpoint(env.COPILOT_BROWSER_ENDPOINT ?? 'http://127.0.0.1:9223') : undefined
  const native = workflowUrl && browserEndpoint ? { workflowUrl, browserEndpoint } : undefined
  const allowedEnvironmentTypes = transport === 'mcp' ? parseEnvironmentTypes(env.COPILOT_STUDIO_ENVIRONMENT_TYPES) : undefined
  const pacCommand = env.PBC_PAC_PATH?.trim()
  if (pacCommand !== undefined && (pacCommand.length > 500 || /["\0\r\n]/.test(pacCommand))) throw new Error('PBC_PAC_PATH must be the path of the Power Platform CLI program, without quotes.')
  const mcp = allowedEnvironmentTypes
    ? { allowedEnvironmentTypes, provisioningTypes: parseProvisioningTypes(env.PBC_PROVISIONING_TYPES, allowedEnvironmentTypes), ...(pacCommand ? { pacCommand } : {}) }
    : undefined
  return {
    host: '127.0.0.1',
    port,
    dataDirectory: dataDirectory ?? resolveConfiguredDataDirectory(env.PBC_DATA_DIR),
    allowedHosts: new Set([...allowedOrigins].map((origin) => new URL(origin).host)),
    allowedOrigins,
    transport,
    native,
    mcp,
    deprecations,
    capabilities: mcp
      ? {
        generatorReady: false,
        mode: 'native-mcp',
        message: 'Copilot Studio MCP transport is active. Install the optional bridge with "npm run studio:install --prefix app", sign in, and select a Sandbox or Developer environment to validate, author, and observe workflows.',
      }
      : {
        generatorReady: Boolean(native),
        mode: native ? 'native-browser' : 'not-configured',
        message: native
          ? 'Native browser generation is configured. Browser sign-in and the dedicated tool-free workflow are checked when a job runs.'
          : 'Configure a dedicated Copilot Studio generator workflow and a loopback browser endpoint. A Copilot subscription is not an API.',
      },
  }
}