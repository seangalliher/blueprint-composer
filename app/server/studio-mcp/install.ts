import { spawn, type StdioOptions } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { BRIDGE_DOCUMENTATION_URL, BRIDGE_INSTALL_DIRECTORY, BRIDGE_PACKAGE, BRIDGE_PACKAGE_URL, bridgeStatus } from './bridge.js'

/** The oldest Node.js that runs the bridge, from its own `engines` field. */
export const BRIDGE_MINIMUM_NODE = '22.18.0'

/** Time allowed for `npm ci` to fetch and verify the one pinned package. */
const INSTALL_TIMEOUT_MS = 5 * 60_000
const OUTPUT_LIMIT = 4000
const EXCERPT_LIMIT = 1500

export class BridgeInstallError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BridgeInstallError'
  }
}

export interface NpmRun {
  code: number
  output: string
}

export interface NpmContext {
  cwd: string
  env: NodeJS.ProcessEnv
}

/** Runs npm with these arguments. A test supplies its own so nothing is downloaded. */
export type NpmRunner = (args: readonly string[], context: NpmContext) => Promise<NpmRun>

export interface InstallOptions {
  /** The project that pins the bridge. Defaults to `tools/studio-bridge`. */
  directory?: string
  /** Reinstall even when a usable bridge is already there. */
  force?: boolean
  run?: NpmRunner
  log?: (line: string) => void
  env?: NodeJS.ProcessEnv
  nodeVersion?: string
}

export interface InstallResult {
  outcome: 'already-installed' | 'installed'
  version: string
  entry: string
  directory: string
}

function versionParts(version: string): number[] {
  return version.split('.').slice(0, 3).map(part => Number.parseInt(part, 10) || 0)
}

export function nodeSatisfies(version: string, minimum: string = BRIDGE_MINIMUM_NODE): boolean {
  const have = versionParts(version)
  const need = versionParts(minimum)
  for (let index = 0; index < 3; index += 1) {
    const left = have[index] ?? 0
    const right = need[index] ?? 0
    if (left !== right) return left > right
  }
  return true
}

/** What a person is told before anything is downloaded, because the bridge is not this project's code. */
export function installNotice(directory: string): string[] {
  return [
    `${BRIDGE_PACKAGE} is a separate Microsoft package. It is not part of this project and is not covered by its Apache-2.0 license.`,
    'The version pinned here declares no license of its own, so use it under the terms that apply to Copilot Studio.',
    `  Package:        ${BRIDGE_PACKAGE_URL}`,
    `  Documentation:  ${BRIDGE_DOCUMENTATION_URL}`,
    `Installing the version and integrity pinned in ${directory}. No install scripts run.`,
  ]
}

export function npmArguments(directory: string): string[] {
  return ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--no-progress', '--prefix', directory]
}

/**
 * A nested npm inherits the settings of the npm that ran this script. `npm run ... --prefix app` would otherwise make the
 * install land in the app instead of in the bridge's own project. Registry, proxy and certificate settings carry over.
 */
const NPM_LOCATION_SETTINGS = /^npm_config_(prefix|local_prefix|global|location|workspace|workspaces|include_workspace_root)$/i

export function installEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(source).filter(([name]) => !NPM_LOCATION_SETTINGS.test(name)))
}

export interface NpmCommandContext {
  env: NodeJS.ProcessEnv
  platform: NodeJS.Platform
  execPath: string
  exists: (path: string) => boolean
}

export interface NpmCommand {
  command: string
  /** Arguments that come before the npm arguments, such as the path of npm's own script. */
  args: string[]
  shell: boolean
}

/**
 * Finds npm without a shell where it can: the script that started this one, then the copy bundled with this Node.js. Only
 * when neither exists does it fall back to `npm` on the path, which Windows can start only through a shell.
 */
export function npmCommand(context: NpmCommandContext): NpmCommand {
  const fromScript = context.env.npm_execpath
  if (fromScript && /npm-cli\.[cm]?js$/.test(fromScript) && context.exists(fromScript)) return { command: context.execPath, args: [fromScript], shell: false }
  const bundled = [
    join(dirname(context.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(dirname(context.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].find(candidate => context.exists(candidate))
  if (bundled) return { command: context.execPath, args: [bundled], shell: false }
  return context.platform === 'win32' ? { command: 'npm.cmd', args: [], shell: true } : { command: 'npm', args: [], shell: false }
}

const UNSAFE_FOR_CMD = /["%&|<>^!\r\n]/

/** Only used for the shell fallback on Windows. An argument that cmd.exe could read as something else is refused. */
export function quoteForCmd(argument: string): string {
  if (UNSAFE_FOR_CMD.test(argument)) throw new BridgeInstallError('npm cannot be started safely from this folder name. Move the repository to a path without special characters.')
  return /\s/.test(argument) ? `"${argument}"` : argument
}

/** Starts npm as `command` says and waits for it. Its output is kept to the last few thousand characters. */
export function spawnNpm(command: NpmCommand, args: readonly string[], { cwd, env }: NpmContext): Promise<NpmRun> {
  return new Promise<NpmRun>((resolvePromise) => {
    let child: ReturnType<typeof spawn>
    try {
      const stdio: StdioOptions = ['ignore', 'pipe', 'pipe']
      // With a shell the whole command line is built here, from arguments that were each checked and quoted, because Node.js
      // deprecates passing an argument list together with `shell` (DEP0190).
      child = command.shell
        ? spawn([command.command, ...command.args, ...args].map(quoteForCmd).join(' '), { cwd, env, shell: true, windowsHide: true, stdio })
        : spawn(command.command, [...command.args, ...args], { cwd, env, windowsHide: true, stdio })
    } catch (error) {
      resolvePromise({ code: 127, output: error instanceof BridgeInstallError ? error.message : `npm could not be started: ${error instanceof Error ? error.message : 'unknown error'}` })
      return
    }
    let output = ''
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString('utf8')).slice(-OUTPUT_LIMIT)
    }
    child.stdout?.on('data', keep)
    child.stderr?.on('data', keep)
    const timer = setTimeout(() => {
      output += '\nnpm took too long and was stopped.'
      child.kill()
    }, INSTALL_TIMEOUT_MS)
    timer.unref()
    child.once('error', error => {
      clearTimeout(timer)
      resolvePromise({ code: 127, output: `npm could not be started: ${error.message}` })
    })
    child.once('close', code => {
      clearTimeout(timer)
      resolvePromise({ code: code ?? 1, output })
    })
  })
}

export const runNpm: NpmRunner = (args, context) => spawnNpm(npmCommand({ env: context.env, platform: process.platform, execPath: process.execPath, exists: existsSync }), args, context)

/** Lines that name a token or password, or put credentials in a URL, are dropped before npm's output is shown. */
const CREDENTIAL_LINE = /_auth|authtoken|password|bearer|\/\/[^/\s:@]+:[^/\s@]+@/i

/** The end of what npm printed, without any line that could carry a credential. */
export function excerpt(output: string): string {
  const lines = output.split(/\r?\n/).filter(line => line.trim() && !CREDENTIAL_LINE.test(line))
  const text = lines.join('\n').slice(-EXCERPT_LIMIT)
  return text ? `\n${text}` : ''
}

/**
 * Installs the pinned bridge into its own project with `npm ci`, which verifies the package against the integrity in that
 * project's lockfile, and runs no install scripts. It never changes the Composer's own dependencies.
 */
export async function installBridge(options: InstallOptions = {}): Promise<InstallResult> {
  const directory = options.directory ?? BRIDGE_INSTALL_DIRECTORY
  const log = options.log ?? (() => undefined)
  const nodeVersion = options.nodeVersion ?? process.versions.node
  if (!nodeSatisfies(nodeVersion)) throw new BridgeInstallError(`The bridge needs Node.js ${BRIDGE_MINIMUM_NODE} or newer, and this is ${nodeVersion}.`)
  for (const file of ['package.json', 'package-lock.json']) {
    if (!existsSync(join(directory, file))) throw new BridgeInstallError(`${file} is missing from ${directory}. Restore that folder from the repository: it pins the bridge version and its integrity.`)
  }
  // Only the install project counts here, so a copy found elsewhere never makes this skip the install.
  const where = { installDirectory: directory, env: {}, nodeResolution: false }
  const existing = bridgeStatus(where)
  if (existing.state === 'ready' && !options.force) {
    log(`The Copilot Studio bridge ${existing.version} is already installed in ${directory}.`)
    return { outcome: 'already-installed', version: existing.version, entry: existing.entry, directory }
  }
  for (const line of installNotice(directory)) log(line)
  const run = options.run ?? runNpm
  const result = await run(npmArguments(directory), { cwd: directory, env: installEnvironment(options.env ?? process.env) })
  if (result.code !== 0) throw new BridgeInstallError(`npm could not install the bridge (exit ${result.code}).${excerpt(result.output)}`)
  const installed = bridgeStatus(where)
  if (installed.state === 'missing') throw new BridgeInstallError('npm reported success, but the bridge is not where it was expected.')
  if (installed.state === 'unusable') throw new BridgeInstallError(`The installed bridge cannot be used: ${installed.detail}`)
  log(`Installed ${BRIDGE_PACKAGE} ${installed.version} in ${directory}.`)
  return { outcome: 'installed', version: installed.version, entry: installed.entry, directory }
}
