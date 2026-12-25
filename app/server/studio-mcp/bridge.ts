import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { DetailedApiError } from '../errors.js'
import { BRIDGE_INSTALL_DIRECTORY_PATH } from '../paths.js'

export const BRIDGE_PACKAGE = '@microsoft/copilot-studio-mcp'
export const BRIDGE_SERVER_NAME = 'copilot-studio-mcp-bridge'
/** Bridge versions whose local tool surface and status shape were verified. A bump needs a contract re-check. */
export const SUPPORTED_BRIDGE_VERSIONS: readonly string[] = ['1.0.4']

/**
 * Where `npm run studio:install` puts the bridge: a small project of its own whose lockfile pins the version and its
 * integrity. The bridge is a separate Microsoft package that declares no license, so this project neither bundles it nor
 * depends on it, and a license scan of the Composer's own dependencies never includes it.
 */
export const BRIDGE_INSTALL_DIRECTORY = BRIDGE_INSTALL_DIRECTORY_PATH
/** Names another install directory, or the package directory itself. When it is set nothing else is searched. */
export const BRIDGE_DIRECTORY_VARIABLE = 'PBC_STUDIO_BRIDGE_DIR'
export const BRIDGE_INSTALL_COMMAND = 'npm run studio:install --prefix app'
export const BRIDGE_DOCUMENTATION_URL = 'https://learn.microsoft.com/microsoft-copilot-studio/agents-experience/copilot-studio-mcp'
export const BRIDGE_PACKAGE_URL = 'https://www.npmjs.com/package/@microsoft/copilot-studio-mcp'

/** Network settings the bridge needs behind a proxy. No token or application variable is forwarded. */
const forwardedEnvironment = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'NODE_USE_ENV_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE'] as const

/**
 * The bridge's own switch for remembering a sign-in. From 1.0.4 it keeps the sign-in in an encrypted per-user cache (DPAPI, the
 * login Keychain or libsecret) unless this is `0`. The Composer keeps the promise of the earlier versions, that a sign-in lives in
 * memory only, so it always sets the variable and never leaves the bridge's default in force.
 */
export const BRIDGE_PERSIST_VARIABLE = 'COPILOT_STUDIO_PERSIST_CREDENTIALS'
/** Setting this to `1` in the Composer's environment is the one way to let the bridge remember the sign-in on this computer. */
export const PERSIST_SIGN_IN_VARIABLE = 'PBC_STUDIO_PERSIST_SIGN_IN'

export interface ResolveBridgeOptions {
  /** Where the installer puts the bridge. Defaults to `tools/studio-bridge`. */
  installDirectory?: string
  env?: NodeJS.ProcessEnv
  /** Also look where Node.js resolves the package from, for someone who installed it into the app themselves. Default true. */
  nodeResolution?: boolean
}

export interface ResolvedBridge {
  entry: string
  version: string
}

export type BridgeStatus = { state: 'ready' } & ResolvedBridge | { state: 'missing' } | { state: 'unusable'; detail: string }

/** The bridge's entry point in a package directory, or in a project that has the package installed. */
function entryIn(directory: string): string | undefined {
  const candidates = [join(directory, 'server', 'mcp.mjs'), join(directory, 'node_modules', ...BRIDGE_PACKAGE.split('/'), 'server', 'mcp.mjs')]
  return candidates.find(candidate => existsSync(candidate))
}

function readManifest(entry: string): { name?: unknown; version?: unknown } {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(dirname(entry), '..', 'package.json'), 'utf8'))
    return typeof manifest === 'object' && manifest !== null ? manifest : {}
  } catch {
    return {}
  }
}

/**
 * Finds the installed bridge and checks that it is a supported version. A directory named in the environment wins and is
 * never second-guessed, so a mistake in it is reported instead of quietly running some other copy.
 */
export function resolveBridge(options: ResolveBridgeOptions = {}): ResolvedBridge {
  const named = (options.env ?? process.env)[BRIDGE_DIRECTORY_VARIABLE]?.trim()
  let entry: string | undefined
  if (named) {
    entry = entryIn(resolve(named))
    if (!entry) throw new DetailedApiError('STUDIO_BRIDGE_NOT_INSTALLED', `${BRIDGE_DIRECTORY_VARIABLE} does not contain the bridge package.`)
  } else {
    entry = entryIn(options.installDirectory ?? BRIDGE_INSTALL_DIRECTORY)
    if (!entry && options.nodeResolution !== false) {
      try {
        entry = createRequire(import.meta.url).resolve(`${BRIDGE_PACKAGE}/server/mcp.mjs`)
      } catch {
        // Not installed where Node.js looks either.
      }
    }
    if (!entry) throw new DetailedApiError('STUDIO_BRIDGE_NOT_INSTALLED', 'The bridge package is not installed.')
  }
  const manifest = readManifest(entry)
  if (manifest.name !== BRIDGE_PACKAGE || typeof manifest.version !== 'string' || !SUPPORTED_BRIDGE_VERSIONS.includes(manifest.version)) {
    const found = String(manifest.version)
    throw new DetailedApiError('STUDIO_MCP_UNAVAILABLE', named
      ? `Unsupported bridge package version ${found} in the folder that ${BRIDGE_DIRECTORY_VARIABLE} names. This release supports ${SUPPORTED_BRIDGE_VERSIONS.join(', ')}. Install a supported version there, or remove ${BRIDGE_DIRECTORY_VARIABLE} from the environment and run ${BRIDGE_INSTALL_COMMAND} -- --force, then restart the API.`
      : `Unsupported bridge package version ${found}. This release supports ${SUPPORTED_BRIDGE_VERSIONS.join(', ')}. Replace it with: ${BRIDGE_INSTALL_COMMAND} -- --force`)
  }
  return { entry, version: manifest.version }
}

/** Like `resolveBridge`, but says what is wrong instead of throwing, for places that only want to tell a person. */
export function bridgeStatus(options: ResolveBridgeOptions = {}): BridgeStatus {
  try {
    return { state: 'ready', ...resolveBridge(options) }
  } catch (error) {
    if (error instanceof DetailedApiError && error.code === 'STUDIO_BRIDGE_NOT_INSTALLED') return { state: 'missing' }
    return { state: 'unusable', detail: error instanceof DetailedApiError ? error.detail : 'The bridge could not be checked.' }
  }
}

/** What to tell a person who needs the bridge and does not have it. */
export function bridgeSetupHelp(): string[] {
  return [
    `Install the Copilot Studio bridge with: ${BRIDGE_INSTALL_COMMAND}`,
    `It is a separate Microsoft package that this project does not bundle. Documentation: ${BRIDGE_DOCUMENTATION_URL}`,
  ]
}

/** One sentence for a bridge that is not ready. */
export function bridgeProblem(status: Exclude<BridgeStatus, { state: 'ready' }>): string {
  return status.state === 'missing' ? 'The Copilot Studio bridge is not installed.' : `The Copilot Studio bridge cannot be used: ${status.detail}`
}

/**
 * Lines for the API to print when it starts. The bridge is launched on the first connection request, so without this a
 * missing one would show only as an error then. Empty unless the MCP transport is selected and the bridge is not ready.
 */
export function bridgeStartupWarnings(transport: string, options: ResolveBridgeOptions = {}): string[] {
  if (transport !== 'mcp') return []
  const status = bridgeStatus(options)
  if (status.state === 'ready') return []
  if ((options.env ?? process.env).PBC_DESKTOP==='1') return [
    status.state==='missing' ? 'The optional Studio connector is not installed.' : 'The Studio connector is unavailable.',
    'For sandbox testing, rerun Windows Setup with “Include Copilot Studio for sandbox testing” selected.',
  ]
  return [`COPILOT_STUDIO_TRANSPORT=mcp is set. ${bridgeProblem(status)}`, ...bridgeSetupHelp()]
}

export function bridgeEnvironment(source: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const environment: Record<string, string> = { ...getDefaultEnvironment() }
  for (const name of forwardedEnvironment) {
    const value = source[name]
    if (value) environment[name] = value
  }
  environment[BRIDGE_PERSIST_VARIABLE] = source[PERSIST_SIGN_IN_VARIABLE]?.trim() === '1' ? '1' : '0'
  return environment
}

export function createBridgeTransport(): StdioClientTransport {
  const { entry } = resolveBridge()
  return new StdioClientTransport({ command: process.execPath, args: [entry], env: bridgeEnvironment(), cwd: tmpdir(), stderr: 'ignore' })
}
