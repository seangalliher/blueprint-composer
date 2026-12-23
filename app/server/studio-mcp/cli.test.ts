import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { BRIDGE_DIRECTORY_VARIABLE, BRIDGE_INSTALL_COMMAND, SUPPORTED_BRIDGE_VERSIONS } from './bridge.js'
import { writeFakeBridgeProject } from './bridge-fixture.js'

const installCli = fileURLToPath(new URL('./install-cli.ts', import.meta.url))
const probeCli = fileURLToPath(new URL('./probe-cli.ts', import.meta.url))
const appDirectory = fileURLToPath(new URL('../../', import.meta.url))
const tsxLoader = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href

/** The child starts without proxy settings, so these tests do not depend on the machine that runs them. */
const cleanEnvironment: NodeJS.ProcessEnv = { NODE_USE_ENV_PROXY: '', NODE_OPTIONS: '', HTTP_PROXY: '', http_proxy: '', HTTPS_PROXY: '', https_proxy: '', NO_PROXY: '', no_proxy: '' }

interface CliResult { code: number; stdout: string; stderr: string }

const run = (script: string, args: string[], env: NodeJS.ProcessEnv = {}) =>
  new Promise<CliResult>(resolve => {
    execFile(process.execPath, ['--import', tsxLoader, script, ...args], { cwd: appDirectory, env: { ...process.env, ...cleanEnvironment, ...env }, timeout: 45_000, windowsHide: true }, (error, stdout, stderr) => {
      const failure = error as (NodeJS.ErrnoException & { code?: number | string }) | null
      resolve({ code: failure ? (typeof failure.code === 'number' ? failure.code : 1) : 0, stdout, stderr })
    })
  })

const directories: string[] = []
const temporaryDirectory = () => {
  const directory = mkdtempSync(join(tmpdir(), 'pbc-bridge-cli-'))
  directories.push(directory)
  return directory
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

// Each test points the command at a folder of its own, so a bridge installed on the machine that runs them never matters.
const named = (directory: string) => ({ [BRIDGE_DIRECTORY_VARIABLE]: directory })

describe('studio:install command', () => {
  it('explains itself without installing anything', async () => {
    const result = await run(installCli, ['--help'])
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('Install the Copilot Studio MCP bridge')
    expect(result.stdout).toContain('--check')
    expect(result.stdout).toContain('--force')
    expect(result.stdout).toMatch(/does not bundle/)
  }, 60_000)

  it('rejects an option it does not know and echoes at most a short piece of it', async () => {
    const result = await run(installCli, [`--${'x'.repeat(500)}`])
    expect(result.code).toBe(1)
    expect(result.stderr).toMatch(/Unknown option/)
    expect(result.stderr.length).toBeLessThan(200)
    expect(result.stdout).toBe('')
  }, 60_000)

  it('--check succeeds and names the version when a usable bridge is installed', async () => {
    const directory = temporaryDirectory()
    writeFakeBridgeProject(directory)
    const result = await run(installCli, ['--check'], named(directory))
    expect(result.code, result.stderr).toBe(0)
    expect(result.stdout).toContain(`bridge ${SUPPORTED_BRIDGE_VERSIONS[0]} is installed`)
  }, 60_000)

  it('--check fails and says how to install when there is no bridge', async () => {
    const result = await run(installCli, ['--check'], named(temporaryDirectory()))
    expect(result.code).toBe(1)
    expect(result.stdout).toContain('not installed')
    expect(result.stdout).toContain(BRIDGE_INSTALL_COMMAND)
  }, 60_000)

  it('--check fails and says why when the installed bridge is not a supported version', async () => {
    const directory = temporaryDirectory()
    writeFakeBridgeProject(directory, { version: '9.9.9' })
    const result = await run(installCli, ['--check'], named(directory))
    expect(result.code).toBe(1)
    expect(result.stdout).toMatch(/cannot be used.*9\.9\.9/)
  }, 60_000)
})

describe('studio:probe command without the bridge', () => {
  it('stops before doing anything and says how to install the bridge', async () => {
    const result = await run(probeCli, [], named(temporaryDirectory()))
    expect(result.code).toBe(1)
    expect(result.stderr).toContain('not installed')
    expect(result.stderr).toContain(BRIDGE_INSTALL_COMMAND)
    expect(result.stdout).toBe('')
  }, 60_000)

  it('still prints its help', async () => {
    const result = await run(probeCli, ['--help'], named(temporaryDirectory()))
    expect(result.code).toBe(0)
    expect(result.stdout).toContain('Read-only Copilot Studio contract probe')
  }, 60_000)
})
