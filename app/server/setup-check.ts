import { connectorSetup, desktopBuild } from './desktop-build.js'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import dotenv from 'dotenv'
import type { HostProbeReport } from './agent-host/probe.js'
import { APP_DIRECTORY, DEFAULT_ENV_PATH } from './paths.js'
import {
  createConfiguration,
  DEV_ORIGINS_VARIABLE,
  isGeneratorPage,
  LEGACY_DEV_ORIGINS_VARIABLE,
  validateBrowserEndpoint,
  validateGeneratorUrl,
  type ServerConfiguration,
} from './config.js'
import { BRIDGE_INSTALL_COMMAND, bridgeStatus, type BridgeStatus } from './studio-mcp/bridge.js'

export type SetupCheckId = 'node' | 'env' | 'port' | 'browser' | 'studio-bridge' | 'copilot-host'
export type SetupCheckStatus = 'ok' | 'warn' | 'fail' | 'skipped'

export interface SetupCheckItem {
  readonly id: SetupCheckId
  readonly label: string
  readonly required: boolean
  readonly status: SetupCheckStatus
  readonly summary: string
  readonly fix?: string
}

export interface SetupCheckReport {
  readonly desktopBuild?: string | null
  readonly checkedAt: string
  readonly ok: boolean
  readonly checks: readonly SetupCheckItem[]
}

export interface BrowserTabDescriptor {
  readonly type?: unknown
  readonly url?: unknown
}

export interface SetupCheckOptions {
  /** 'cli' tests whether the configured API port is free to bind; 'api' reports the active server port. */
  mode?: 'cli' | 'api'
  nodeVersion?: string
  envFilePath?: string
  env?: NodeJS.ProcessEnv
  port?: number
  checkPortAvailable?: (port: number) => Promise<boolean>
  listBrowserTabs?: (endpoint: string) => Promise<readonly BrowserTabDescriptor[]>
  checkBridge?: (env: NodeJS.ProcessEnv) => BridgeStatus
  probeHost?: (env: NodeJS.ProcessEnv) => Promise<HostProbeReport>
  now?: () => Date
}

const MINIMUM_NODE_MAJOR = 24
const BROWSER_PROBE_TIMEOUT_MS = 2_000
const HOST_PROBE_TIMEOUT_SECONDS = 4
const HOST_SUBPROCESS_TIMEOUT_MS = 8_000
const MAX_HOST_PROBE_BYTES = 256 * 1024
const MAX_ENV_FILE_BYTES = 128 * 1024
export const MAX_BROWSER_TABS_BYTES = 512 * 1024

const HOST_PROBE_ALLOWED_ENV = [
  'PATH', 'Path', 'SystemRoot', 'ComSpec', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'HOME',
  'HOMEDRIVE', 'HOMEPATH', 'XDG_CONFIG_HOME', 'VSCODE_APPDATA', 'VSCODE_PORTABLE',
  'AGENT_HOST_USER_DATA_DIR', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY',
  'http_proxy', 'https_proxy', 'no_proxy', 'NODE_USE_ENV_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE',
  'TEMP', 'TMP', 'TMPDIR',
] as const

function defaultEnvFilePath(): string {
  return DEFAULT_ENV_PATH
}

function parseNodeMajor(version: string): number | undefined {
  const match = /^v?(\d+)\.\d+\.\d+/.exec(version.trim())
  return match ? Number(match[1]) : undefined
}

function checkNodeVersion(version: string): SetupCheckItem {
  const major = parseNodeMajor(version)
  if (major !== undefined && major >= MINIMUM_NODE_MAJOR) {
    return {
      id: 'node',
      label: 'Node.js runtime',
      required: true,
      status: 'ok',
      summary: `Node.js ${version.replace(/^v/, '')} meets the >= ${MINIMUM_NODE_MAJOR}.0.0 requirement.`,
    }
  }
  return {
    id: 'node',
    label: 'Node.js runtime',
    required: true,
    status: 'fail',
    summary: `Node.js ${version || 'unknown'} does not meet the >= ${MINIMUM_NODE_MAJOR}.0.0 requirement.`,
    fix: `Install Node.js ${MINIMUM_NODE_MAJOR} or newer from https://nodejs.org/ and reopen your terminal.`,
  }
}

function loadEnvInspection(envFilePath: string, baseEnv: NodeJS.ProcessEnv): {
  item: SetupCheckItem
  mergedEnv: NodeJS.ProcessEnv
  configuration?: ServerConfiguration
} {
  let fileExists = false
  let fileKeys = new Set<string>()
  let parsedFile: Record<string, string> = {}
  try {
    fileExists = existsSync(envFilePath)
    if (fileExists) {
      const raw = readFileSync(envFilePath)
      if (raw.byteLength > MAX_ENV_FILE_BYTES) {
        return {
          item: {
            id: 'env',
            label: 'Root .env file',
            required: false,
            status: 'fail',
            summary: 'Root .env exceeds the maximum supported size and was not read.',
            fix: 'Replace .env with a copy of .env.example and keep only configuration keys inside it.',
          },
          mergedEnv: baseEnv,
        }
      }
      parsedFile = dotenv.parse(raw.toString('utf8'))
      fileKeys = new Set(Object.keys(parsedFile))
    }
  } catch {
    return {
      item: {
        id: 'env',
        label: 'Root .env file',
        required: false,
        status: 'fail',
        summary: 'Root .env could not be read.',
        fix: 'Verify file permissions on .env or recreate it from .env.example.',
      },
      mergedEnv: baseEnv,
    }
  }

  // Process environment variables take precedence over .env just like dotenv.config().
  const mergedEnv: NodeJS.ProcessEnv = { ...parsedFile, ...baseEnv }
  let configuration: ServerConfiguration
  try {
    configuration = createConfiguration(mergedEnv)
  } catch {
    return {
      item: {
        id: 'env',
        label: 'Root .env file',
        required: true,
        status: 'fail',
        summary: 'Environment configuration contains an invalid setting.',
        fix: `Check PORT, ${DEV_ORIGINS_VARIABLE}, and COPILOT_STUDIO_TRANSPORT in .env against .env.example.`,
      },
      mergedEnv,
    }
  }

  const hasLegacy = fileKeys.has(LEGACY_DEV_ORIGINS_VARIABLE) || baseEnv[LEGACY_DEV_ORIGINS_VARIABLE] !== undefined
  if (!fileExists && baseEnv.PBC_DESKTOP==='1') {
    return {item:{id:'env',label:'Desktop settings',required:false,status:'ok',
      summary:'Composer is using the built-in settings.'},mergedEnv,configuration}
  }
  if (!fileExists) {
    return {
      item: {
        id: 'env',
        label: 'Root .env file',
        required: false,
        status: 'warn',
        summary: 'Root .env file is missing (built-in defaults will be used).',
        fix: 'Copy .env.example to .env at the repository root.',
      },
      mergedEnv,
      configuration,
    }
  }
  if (hasLegacy) {
    return {
      item: {
        id: 'env',
        label: 'Root .env file',
        required: false,
        status: 'warn',
        summary: `Environment defines deprecated ${LEGACY_DEV_ORIGINS_VARIABLE}.`,
        fix: `Rename ${LEGACY_DEV_ORIGINS_VARIABLE} to ${DEV_ORIGINS_VARIABLE} in .env and restart the API.`,
      },
      mergedEnv,
      configuration,
    }
  }
  return {
    item: {
      id: 'env',
      label: 'Root .env file',
      required: false,
      status: 'ok',
      summary: 'Root .env exists and uses current configuration names.',
    },
    mergedEnv,
    configuration,
  }
}

export function isLoopbackPortFree(port: number): Promise<boolean> {
  return new Promise((resolvePort) => {
    const server = createServer()
    server.unref()
    server.once('error', () => resolvePort(false))
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolvePort(true))
    })
  })
}

async function checkApiPort(mode: 'cli' | 'api', port: number, checkPortAvailable: (port: number) => Promise<boolean>): Promise<SetupCheckItem> {
  if (mode === 'api') {
    return {
      id: 'port',
      label: 'API port',
      required: true,
      status: 'ok',
      summary: `Process Blueprint API is running on 127.0.0.1:${port}.`,
    }
  }
  const available = await checkPortAvailable(port)
  if (available) {
    return {
      id: 'port',
      label: 'API port',
      required: true,
      status: 'ok',
      summary: `API port ${port} on 127.0.0.1 is free.`,
    }
  }
  return {
    id: 'port',
    label: 'API port',
    required: true,
    status: 'fail',
    summary: `API port ${port} on 127.0.0.1 is already in use.`,
    fix: `Check whether Composer is already running. If needed, choose a free API port with PORT in the root .env or shell, then restart npm run dev.`,
  }
}

export function parseLoopbackHttpOrigin(endpoint: string): { hostname: string; port: number } | undefined {
  try {
    const url = new URL(endpoint)
    if (url.protocol !== 'http:' || url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
      return undefined
    }
    const rawHost = url.hostname.toLowerCase()
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(rawHost)) return undefined
    const port = url.port ? Number(url.port) : 80
    if (!Number.isInteger(port) || port < 1 || port > 65535) return undefined
    const hostname = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost
    return { hostname, port }
  } catch {
    return undefined
  }
}

/**
 * Fetches `/json/list` directly from a validated loopback browser CDP endpoint using `node:http` with `agent: false`
 * so environment proxies are never consulted, redirects are never followed, total elapsed time is strictly bounded,
 * and non-200 or oversized responses are destroyed immediately.
 */
export function fetchLoopbackBrowserTabs(
  endpoint: string,
  maxBytes = MAX_BROWSER_TABS_BYTES,
  timeoutMs = BROWSER_PROBE_TIMEOUT_MS,
): Promise<readonly BrowserTabDescriptor[]> {
  const parsed = parseLoopbackHttpOrigin(endpoint)
  if (!parsed) return Promise.reject(new Error('Browser endpoint is not a valid loopback HTTP origin.'))
  const { hostname, port } = parsed
  return new Promise((resolveTabs, rejectTabs) => {
    let settled = false
    let activeResponse: IncomingMessage | undefined
    const finish = (error?: Error, tabs?: readonly BrowserTabDescriptor[]) => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      if (error) rejectTabs(error)
      else resolveTabs(tabs ?? [])
    }
    const request = httpRequest({
      hostname,
      port,
      path: '/json/list',
      method: 'GET',
      agent: false,
      headers: { Accept: 'application/json', Connection: 'close' },
    }, (response) => {
      activeResponse = response
      if (response.statusCode !== 200) {
        response.destroy()
        request.destroy()
        finish(new Error(`Browser endpoint returned status ${String(response.statusCode ?? 0)}.`))
        return
      }
      const chunks: Buffer[] = []
      let totalBytes = 0
      response.on('data', (chunk: Buffer) => {
        totalBytes += chunk.byteLength
        if (totalBytes > maxBytes) {
          response.destroy()
          request.destroy()
          finish(new Error('Browser endpoint response exceeded the maximum allowed size.'))
          return
        }
        chunks.push(chunk)
      })
      response.on('error', () => finish(new Error('Browser endpoint connection failed.')))
      response.on('end', () => {
        if (settled) return
        try {
          const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          finish(undefined, Array.isArray(parsed) ? parsed as BrowserTabDescriptor[] : [])
        } catch {
          finish(new Error('Browser endpoint returned invalid JSON.'))
        }
      })
    })
    const deadline = setTimeout(() => {
      activeResponse?.destroy()
      request.destroy()
      finish(new Error('Browser endpoint probe timed out.'))
    }, timeoutMs)
    deadline.unref()
    request.on('error', () => finish(new Error('Browser endpoint could not be reached.')))
    request.end()
  })
}

async function checkBrowserEndpoint(
  configuration: ServerConfiguration | undefined,
  env: NodeJS.ProcessEnv,
  listBrowserTabs: (endpoint: string) => Promise<readonly BrowserTabDescriptor[]>,
): Promise<SetupCheckItem> {
  if (!configuration || configuration.transport !== 'browser') {
    return {
      id: 'browser',
      label: 'Copilot Studio browser endpoint',
      required: false,
      status: 'skipped',
      summary: 'Browser transport is not selected (optional for offline and MCP use).',
    }
  }
  const rawWorkflowUrl = env.COPILOT_GENERATOR_URL?.trim() ?? ''
  const rawEndpoint = env.COPILOT_BROWSER_ENDPOINT?.trim()
  if (rawWorkflowUrl && !validateGeneratorUrl(rawWorkflowUrl)) {
    return {
      id: 'browser',
      label: 'Copilot Studio browser endpoint',
      required: false,
      status: 'fail',
      summary: 'COPILOT_GENERATOR_URL is set but does not match the canonical Copilot Studio workflow URL format.',
      fix: 'Set COPILOT_GENERATOR_URL to https://copilotstudio.preview.microsoft.com/environments/<GUID>/flows/<GUID> (without query strings) or leave it empty.',
    }
  }
  if (rawEndpoint !== undefined && rawEndpoint !== '' && !validateBrowserEndpoint(rawEndpoint)) {
    return {
      id: 'browser',
      label: 'Copilot Studio browser endpoint',
      required: false,
      status: 'fail',
      summary: 'COPILOT_BROWSER_ENDPOINT is set but is not a valid loopback HTTP origin.',
      fix: 'Set COPILOT_BROWSER_ENDPOINT to a loopback HTTP address such as http://127.0.0.1:9223.',
    }
  }
  if (!configuration.native) {
    return {
      id: 'browser',
      label: 'Copilot Studio browser endpoint',
      required: false,
      status: 'skipped',
      summary: 'Browser transport is not configured (optional for offline and MCP use).',
    }
  }
  try {
    const tabs = await listBrowserTabs(configuration.native.browserEndpoint)
    const matching = tabs.filter(tab =>
      tab && tab.type === 'page' && typeof tab.url === 'string' && isGeneratorPage(tab.url, configuration.native!.workflowUrl),
    ).length
    if (matching === 1) {
      return {
        id: 'browser',
        label: 'Copilot Studio browser endpoint',
        required: false,
        status: 'ok',
        summary: 'Dedicated loopback browser answered with exactly 1 matching generator tab.',
      }
    }
    if (matching === 0) {
      return {
        id: 'browser',
        label: 'Copilot Studio browser endpoint',
        required: false,
        status: 'warn',
        summary: 'Dedicated loopback browser answered, but no matching generator tab is open.',
        fix: 'Open your configured COPILOT_GENERATOR_URL in the dedicated signed-in browser.',
      }
    }
    return {
      id: 'browser',
      label: 'Copilot Studio browser endpoint',
      required: false,
      status: 'warn',
      summary: `Dedicated loopback browser has ${matching} matching generator tabs; expected exactly 1.`,
      fix: 'Close duplicate generator tabs so only one stays open in the dedicated browser.',
    }
  } catch {
    return {
      id: 'browser',
      label: 'Copilot Studio browser endpoint',
      required: false,
      status: 'fail',
      summary: 'Dedicated loopback browser endpoint did not answer.',
      fix: 'Start the dedicated signed-in Edge or Chromium browser with --remote-debugging-port and --user-data-dir.',
    }
  }
}

function checkStudioBridge(
  configuration: ServerConfiguration | undefined,
  env: NodeJS.ProcessEnv,
  checkBridge: (env: NodeJS.ProcessEnv) => BridgeStatus,
): SetupCheckItem {
  const explicitMcp = env.COPILOT_STUDIO_TRANSPORT?.trim() === 'mcp'
  const required = explicitMcp && configuration?.transport === 'mcp'
  const status = checkBridge(env)
  if (status.state === 'ready') {
    return {
      id: 'studio-bridge',
      label: 'Copilot Studio MCP bridge',
      required,
      status: 'ok',
      summary: `Bridge ${status.version} is installed and supported.`,
    }
  }
  if (status.state === 'missing') {
    return {
      id: 'studio-bridge',
      label: 'Copilot Studio MCP bridge',
      required,
      status: required ? 'fail' : 'warn',
      summary: required
        ? 'MCP transport is explicitly configured, but the Copilot Studio bridge is not installed.'
        : 'Copilot Studio MCP bridge is not installed yet (the offline workbench runs without it).',
      fix: env.PBC_DESKTOP==='1' ? connectorSetup : `Run: ${BRIDGE_INSTALL_COMMAND}`,
    }
  }
  return {
    id: 'studio-bridge',
    label: 'Copilot Studio MCP bridge',
    required,
    status: 'fail',
    summary: 'Copilot Studio MCP bridge is installed but unsupported or unusable.',
    fix: env.PBC_DESKTOP==='1' ? connectorSetup : `Reinstall the pinned bridge with: ${BRIDGE_INSTALL_COMMAND} -- --force`,
  }
}

async function checkCopilotHost(
  env: NodeJS.ProcessEnv,
  probeHost: (env: NodeJS.ProcessEnv) => Promise<HostProbeReport>,
): Promise<SetupCheckItem> {
  try {
    const report = await probeHost(env)
    if (report.status === 'connected') {
      const pid = report.hosts.find(host => host.usable)?.summary.pid
      return {
        id: 'copilot-host',
        label: 'Persistent Copilot host',
        required: false,
        status: 'ok',
        summary: pid !== undefined
          ? `Standalone Copilot agent host attached over Agent Host Protocol (pid ${pid}).`
          : 'Standalone Copilot agent host attached over Agent Host Protocol.',
      }
    }
    if (report.status === 'unreachable') {
      return {
        id: 'copilot-host',
        label: 'Persistent Copilot host',
        required: false,
        status: 'fail',
        summary: 'A standalone Copilot agent host was listed in the registry but could not be attached.',
        fix: 'Restart the host with: code agent kill && code agent host (and ensure NO_PROXY exempts 127.0.0.1 if behind a proxy).',
      }
    }
    const editorCount = report.hosts.filter(host => host.summary.kind === 'editor').length
    return {
      id: 'copilot-host',
      label: 'Persistent Copilot host',
      required: false,
      status: 'warn',
      summary: editorCount > 0
        ? `Only ${editorCount} editor-bound host(s) found; no standalone host is running (optional).`
        : 'No standalone Copilot agent host is running (optional; needed only for helper agents).',
      fix: 'Start a standalone host with: code agent host',
    }
  } catch {
    return {
      id: 'copilot-host',
      label: 'Persistent Copilot host',
      required: false,
      status: 'warn',
      summary: 'Could not check the local Copilot agent host (optional).',
      fix: 'Start a standalone host with: code agent host',
    }
  }
}

export function hostProbeEnvironment(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {}
  for (const key of HOST_PROBE_ALLOWED_ENV) {
    if (env[key] !== undefined) clean[key] = env[key]
  }
  return clean
}

/**
 * Runs the read-only host probe in a short-lived subprocess that exits explicitly after printing its JSON report,
 * ensuring a stalled host that ignores WebSocket close can never leak open sockets in the long-lived API process.
 */
function defaultProbeHost(env: NodeJS.ProcessEnv): Promise<HostProbeReport> {
  const compiledProbePath = join(APP_DIRECTORY, 'dist-server', 'agent-host', 'probe-cli.js')
  const useCompiled = import.meta.url.endsWith('.js') && existsSync(compiledProbePath)
  const spawnArgs = useCompiled
    ? [compiledProbePath, '--json', '--timeout', String(HOST_PROBE_TIMEOUT_SECONDS)]
    : [
      '--import',
      pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href,
      fileURLToPath(new URL('./agent-host/probe-cli.ts', import.meta.url)),
      '--json',
      '--timeout',
      String(HOST_PROBE_TIMEOUT_SECONDS),
    ]
  return new Promise((resolveProbe, rejectProbe) => {
    let settled = false
    const finish = (error?: Error, report?: HostProbeReport) => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      if (error) rejectProbe(error)
      else resolveProbe(report!)
    }
    const child = spawn(
      process.execPath,
      spawnArgs,
      {
        env: hostProbeEnvironment(env),
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      },
    )
    const chunks: Buffer[] = []
    let totalBytes = 0
    child.stdout.on('data', (chunk: Buffer) => {
      totalBytes += chunk.byteLength
      if (totalBytes > MAX_HOST_PROBE_BYTES) {
        child.kill('SIGKILL')
        finish(new Error('Host probe output exceeded maximum size.'))
        return
      }
      chunks.push(chunk)
    })
    const deadline = setTimeout(() => {
      child.kill('SIGKILL')
      finish(new Error('Host probe subprocess timed out.'))
    }, HOST_SUBPROCESS_TIMEOUT_MS)
    deadline.unref()
    child.on('error', () => finish(new Error('Host probe subprocess could not start.')))
    child.on('close', () => {
      if (settled) return
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as HostProbeReport
        if (!parsed || typeof parsed.status !== 'string' || !Array.isArray(parsed.hosts)) {
          finish(new Error('Host probe returned an unexpected payload.'))
          return
        }
        finish(undefined, parsed)
      } catch {
        finish(new Error('Host probe returned invalid JSON.'))
      }
    })
  })
}

/**
 * Runs a strictly read-only first-run prerequisite check. Never mutates files or configuration, and never includes
 * secrets, tokens, cookies, workflow URLs, or account names in its output.
 */
export async function runSetupCheck(options: SetupCheckOptions = {}): Promise<SetupCheckReport> {
  const mode = options.mode ?? 'cli'
  const baseEnv = options.env ?? process.env
  const envFilePath = options.envFilePath ?? defaultEnvFilePath()
  const nodeCheck = checkNodeVersion(options.nodeVersion ?? process.versions.node)
  const envResult = loadEnvInspection(envFilePath, baseEnv)
  const port = options.port ?? envResult.configuration?.port ?? 4174
  const [portCheck, browserCheck, hostCheck] = await Promise.all([
    checkApiPort(mode, port, options.checkPortAvailable ?? isLoopbackPortFree),
    checkBrowserEndpoint(envResult.configuration, envResult.mergedEnv, options.listBrowserTabs ?? fetchLoopbackBrowserTabs),
    checkCopilotHost(envResult.mergedEnv, options.probeHost ?? defaultProbeHost),
  ])
  const bridgeCheck = checkStudioBridge(envResult.configuration, envResult.mergedEnv, options.checkBridge ?? (env => bridgeStatus({ env })))
  const checks: SetupCheckItem[] = [nodeCheck, envResult.item, portCheck, browserCheck, bridgeCheck, hostCheck]
  const ok = checks.every(check => !check.required || check.status !== 'fail')
  return {
    ...(mode==='api' && baseEnv.PBC_DESKTOP==='1' ? {desktopBuild:desktopBuild() ?? null} : {}),
    checkedAt: (options.now ?? (() => new Date()))().toISOString(),
    ok,
    checks,
  }
}

const statusTag: Record<SetupCheckStatus, string> = {
  ok: '[OK]  ',
  warn: '[WARN]',
  fail: '[FAIL]',
  skipped: '[SKIP]',
}

export function formatSetupCheckReport(report: SetupCheckReport): string {
  const lines: string[] = ['Blueprint Composer — First-run setup check', '']
  for (const check of report.checks) {
    lines.push(`${statusTag[check.status]} ${check.label}: ${check.summary}`)
    if (check.fix) lines.push(`       Fix: ${check.fix}`)
  }
  lines.push('')
  lines.push(report.ok
    ? 'Ready to run locally with: npm run dev --prefix app'
    : 'Resolve the [FAIL] item(s) above before starting the Composer.')
  return lines.join('\n')
}
