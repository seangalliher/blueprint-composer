import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { BRIDGE_DIRECTORY_VARIABLE, BRIDGE_DOCUMENTATION_URL, BRIDGE_INSTALL_DIRECTORY, BRIDGE_PACKAGE, BRIDGE_PACKAGE_URL, SUPPORTED_BRIDGE_VERSIONS } from './bridge.js'
import { writeFakeBridgePackage, writeFakeBridgeProject, writeFakeInstallProject } from './bridge-fixture.js'
import {
  BRIDGE_MINIMUM_NODE, BridgeInstallError, excerpt, installBridge, installEnvironment, installNotice, nodeSatisfies, npmArguments, npmCommand, quoteForCmd, runNpm, spawnNpm,
  type NpmContext, type NpmRun, type NpmRunner,
} from './install.js'

const directories: string[] = []
const temporaryDirectory = (prefix = 'pbc-install-') => {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  directories.push(directory)
  return directory
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

/** Stands in for npm, so nothing is downloaded. `onRun` can leave files behind the way a real install would. */
function fakeNpm(onRun: () => void = () => undefined, result: NpmRun = { code: 0, output: '' }) {
  const calls: { args: readonly string[]; context: NpmContext }[] = []
  const run: NpmRunner = (args, context) => {
    calls.push({ args, context })
    onRun()
    return Promise.resolve(result)
  }
  return { run, calls }
}

async function rejection(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise
  } catch (error) {
    if (error instanceof Error) return error
    throw error
  }
  throw new Error('Expected the call to fail.')
}

describe('the Node.js version the bridge needs', () => {
  it.each([
    ['22.18.0', true], ['22.18.1', true], ['22.19.0', true], ['23.0.0', true], ['24.1.0', true], ['22.18', true],
    ['22.17.9', false], ['22.0.0', false], ['20.19.0', false], ['18.20.4', false], ['22', false], ['garbage', false], ['', false],
  ])('%s is %s', (version, allowed) => {
    expect(nodeSatisfies(version)).toBe(allowed)
  })

  it('is the engine the pinned bridge declares', () => {
    const lock = JSON.parse(readFileSync(join(BRIDGE_INSTALL_DIRECTORY, 'package-lock.json'), 'utf8')) as { packages: Record<string, { engines?: { node?: string } }> }
    expect(lock.packages[`node_modules/${BRIDGE_PACKAGE}`]?.engines?.node).toBe(`>=${BRIDGE_MINIMUM_NODE}`)
  })
})

describe('what npm is asked to do', () => {
  it('installs exactly what the lockfile pins, runs no scripts, and stays inside the install project', () => {
    expect(npmArguments('/somewhere/studio-bridge')).toEqual(['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--no-progress', '--prefix', '/somewhere/studio-bridge'])
  })

  it('drops the settings that would point a nested npm at the app, and keeps registry, proxy and certificate settings', () => {
    const environment = installEnvironment({
      npm_config_prefix: 'C:\\app', npm_config_local_prefix: 'C:\\app', npm_config_global: 'false', npm_config_location: 'project',
      npm_config_workspace: 'a', npm_config_workspaces: 'true', npm_config_include_workspace_root: 'true', NPM_CONFIG_PREFIX: 'C:\\app',
      npm_config_registry: 'https://registry.example.test/', npm_config_cafile: 'ca.pem', HTTPS_PROXY: 'http://proxy.test:8080', PATH: '/bin', npm_execpath: '/x/npm-cli.js',
    })
    expect(Object.keys(environment).sort()).toEqual(['HTTPS_PROXY', 'PATH', 'npm_config_cafile', 'npm_config_registry', 'npm_execpath'])
  })

  it('tells a person what is being installed, and that it is not this project, before anything is downloaded', () => {
    const notice = installNotice('/somewhere/studio-bridge').join('\n')
    expect(notice).toContain(BRIDGE_PACKAGE)
    expect(notice).toMatch(/separate Microsoft package/)
    expect(notice).toMatch(/not covered by its Apache-2\.0 license/)
    expect(notice).toContain(BRIDGE_PACKAGE_URL)
    expect(notice).toContain(BRIDGE_DOCUMENTATION_URL)
    expect(notice).toMatch(/No install scripts run/)
  })
})

describe('finding npm', () => {
  const execPath = join(tmpdir(), 'node-home', 'node')
  const startedBy = join(tmpdir(), 'npm', 'bin', 'npm-cli.js')
  const bundledNextToNode = join(dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  const bundledInPrefix = join(dirname(execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')
  const existing = (...paths: string[]) => (path: string) => paths.includes(path)

  it('uses the npm that started this command, through Node.js and without a shell', () => {
    expect(npmCommand({ env: { npm_execpath: startedBy }, platform: 'linux', execPath, exists: existing(startedBy, bundledNextToNode) })).toEqual({ command: execPath, args: [startedBy], shell: false })
  })

  it('ignores a package manager that is not npm, and a script that is not there', () => {
    const pnpm = join(tmpdir(), 'pnpm', 'bin', 'pnpm.cjs')
    expect(npmCommand({ env: { npm_execpath: pnpm }, platform: 'linux', execPath, exists: existing(pnpm) })).toEqual({ command: 'npm', args: [], shell: false })
    expect(npmCommand({ env: { npm_execpath: startedBy }, platform: 'linux', execPath, exists: existing() })).toEqual({ command: 'npm', args: [], shell: false })
  })

  it('uses the npm bundled with this Node.js, in either of its two layouts', () => {
    expect(npmCommand({ env: {}, platform: 'win32', execPath, exists: existing(bundledNextToNode) })).toEqual({ command: execPath, args: [bundledNextToNode], shell: false })
    expect(npmCommand({ env: {}, platform: 'linux', execPath, exists: existing(bundledInPrefix) })).toEqual({ command: execPath, args: [bundledInPrefix], shell: false })
  })

  it('falls back to npm on the path, and only Windows needs a shell for it', () => {
    expect(npmCommand({ env: {}, platform: 'win32', execPath, exists: existing() })).toEqual({ command: 'npm.cmd', args: [], shell: true })
    for (const platform of ['linux', 'darwin'] as const) expect(npmCommand({ env: {}, platform, execPath, exists: existing() })).toEqual({ command: 'npm', args: [], shell: false })
  })
})

describe('starting npm', () => {
  const environment = () => installEnvironment(process.env)
  const printed = (output: string) => output.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => resolve(line).toLowerCase())

  // `npm config get prefix --prefix <folder>` prints the folder it was given and touches no network, so it shows that the
  // arguments and the working folder arrive intact, including a name with spaces, which is what this repository's own
  // path can look like.
  it('starts the installed npm with a folder name that has spaces', async () => {
    const directory = temporaryDirectory('pbc install spaced ')
    const result = await runNpm(['config', 'get', 'prefix', '--prefix', directory], { cwd: directory, env: environment() })
    expect(result.code, result.output).toBe(0)
    expect(printed(result.output)).toContain(resolve(directory).toLowerCase())
  }, 60_000)

  it('reports the version of the npm it started', async () => {
    const result = await runNpm(['--version'], { cwd: temporaryDirectory(), env: environment() })
    expect(result.code, result.output).toBe(0)
    expect(result.output.trim()).toMatch(/^\d+\.\d+\.\d+/)
  }, 60_000)

  it.runIf(process.platform === 'win32')('starts npm through the command shell with a folder name that has spaces', async () => {
    const directory = temporaryDirectory('pbc install spaced ')
    const result = await spawnNpm({ command: 'npm.cmd', args: [], shell: true }, ['config', 'get', 'prefix', '--prefix', directory], { cwd: directory, env: environment() })
    expect(result.code, result.output).toBe(0)
    expect(printed(result.output)).toContain(resolve(directory).toLowerCase())
  }, 60_000)

  it('says so when npm cannot be started', async () => {
    const result = await spawnNpm({ command: 'pbc-no-such-command', args: [], shell: false }, [], { cwd: temporaryDirectory(), env: environment() })
    expect(result.code).toBe(127)
    expect(result.output).toMatch(/^npm could not be started/)
  })

  it('refuses to pass the command shell a folder name it could misread, without starting anything', async () => {
    const result = await spawnNpm({ command: 'npm.cmd', args: [], shell: true }, ['ci', '--prefix', 'C:\\one&two'], { cwd: temporaryDirectory(), env: environment() })
    expect(result.code).toBe(127)
    expect(result.output).toMatch(/cannot be started safely/)
  })

  it('quotes only what needs quoting, and refuses what cmd.exe could read as something else', () => {
    expect(quoteForCmd('ci')).toBe('ci')
    expect(quoteForCmd('C:\\My Folder\\bridge')).toBe('"C:\\My Folder\\bridge"')
    for (const unsafe of ['a&b', 'a|b', 'a"b', '100%', 'a^b', 'a<b', 'a>b', 'a!b', 'a\nb']) expect(() => quoteForCmd(unsafe), JSON.stringify(unsafe)).toThrow(BridgeInstallError)
  })
})

describe('what is shown when npm fails', () => {
  it('keeps the useful lines and drops any that could carry a credential', () => {
    const shown = excerpt([
      'npm error code EINTEGRITY',
      'npm error //registry.example.test/:_authToken=abc123',
      'npm error Authorization: Bearer abc123',
      'npm error password=hunter2',
      'npm error request to https://user:secret@registry.example.test/pkg failed',
      '',
      'npm error sha512 integrity checksum failed',
    ].join('\n'))
    expect(shown).toContain('EINTEGRITY')
    expect(shown).toContain('integrity checksum failed')
    for (const secret of ['abc123', 'hunter2', 'secret', 'Bearer', '_authToken']) expect(shown).not.toContain(secret)
  })

  it('is bounded, and empty when npm printed nothing', () => {
    expect(excerpt('')).toBe('')
    expect(excerpt('   \n\n  ')).toBe('')
    expect(excerpt('x'.repeat(50_000)).length).toBeLessThanOrEqual(1501)
  })
})

describe('installing the bridge', () => {
  const nodeVersion = '24.1.0'

  it('runs npm ci in the install project, after the notice, and verifies what it left there', async () => {
    const directory = temporaryDirectory()
    writeFakeInstallProject(directory)
    const lines: string[] = []
    let linesWhenNpmRan = -1
    const npm = fakeNpm(() => {
      linesWhenNpmRan = lines.length
      writeFakeBridgeProject(directory)
    })
    const env = { npm_config_prefix: 'C:\\somewhere\\app', npm_config_registry: 'https://registry.example.test/', HTTPS_PROXY: 'http://proxy.test:8080' }

    const result = await installBridge({ directory, run: npm.run, log: line => lines.push(line), env, nodeVersion })

    expect(result).toEqual({ outcome: 'installed', version: SUPPORTED_BRIDGE_VERSIONS[0], directory, entry: join(directory, 'node_modules', '@microsoft', 'copilot-studio-mcp', 'server', 'mcp.mjs') })
    expect(npm.calls).toHaveLength(1)
    expect(npm.calls[0]?.args).toEqual(npmArguments(directory))
    expect(npm.calls[0]?.context.cwd).toBe(directory)
    expect(npm.calls[0]?.context.env).toEqual({ npm_config_registry: 'https://registry.example.test/', HTTPS_PROXY: 'http://proxy.test:8080' })
    expect(linesWhenNpmRan).toBe(installNotice(directory).length)
    expect(lines.at(-1)).toContain(`Installed @microsoft/copilot-studio-mcp ${SUPPORTED_BRIDGE_VERSIONS[0]}`)
  })

  it('does nothing when a usable bridge is already in the install project, unless asked to reinstall', async () => {
    const directory = temporaryDirectory()
    writeFakeInstallProject(directory)
    writeFakeBridgeProject(directory)
    const npm = fakeNpm()
    const lines: string[] = []

    expect(await installBridge({ directory, run: npm.run, log: line => lines.push(line), nodeVersion })).toMatchObject({ outcome: 'already-installed', version: SUPPORTED_BRIDGE_VERSIONS[0] })
    expect(npm.calls).toHaveLength(0)
    expect(lines.join('\n')).toMatch(/already installed/)

    expect(await installBridge({ directory, run: npm.run, force: true, nodeVersion })).toMatchObject({ outcome: 'installed' })
    expect(npm.calls).toHaveLength(1)
  })

  it('reinstalls over a copy it cannot use', async () => {
    const directory = temporaryDirectory()
    writeFakeInstallProject(directory)
    writeFakeBridgeProject(directory, { version: '0.0.1' })
    const npm = fakeNpm(() => writeFakeBridgeProject(directory))
    expect(await installBridge({ directory, run: npm.run, nodeVersion })).toMatchObject({ outcome: 'installed', version: SUPPORTED_BRIDGE_VERSIONS[0] })
    expect(npm.calls).toHaveLength(1)
  })

  it('does not take a copy installed somewhere else as the install', async () => {
    const directory = temporaryDirectory()
    writeFakeInstallProject(directory)
    const elsewhere = temporaryDirectory()
    writeFakeBridgePackage(elsewhere)
    const npm = fakeNpm(() => writeFakeBridgeProject(directory))
    const result = await installBridge({ directory, run: npm.run, env: { [BRIDGE_DIRECTORY_VARIABLE]: elsewhere }, nodeVersion })
    expect(result.outcome).toBe('installed')
    expect(npm.calls).toHaveLength(1)
  })

  it('refuses a Node.js that is too old, before running anything', async () => {
    const directory = temporaryDirectory()
    writeFakeInstallProject(directory)
    const npm = fakeNpm()
    const failure = await rejection(installBridge({ directory, run: npm.run, nodeVersion: '22.17.0' }))
    expect(failure).toBeInstanceOf(BridgeInstallError)
    expect(failure.message).toContain(BRIDGE_MINIMUM_NODE)
    expect(npm.calls).toHaveLength(0)
  })

  it('refuses an install project that lost its manifest or its lockfile, before running anything', async () => {
    for (const missing of ['package.json', 'package-lock.json']) {
      const directory = temporaryDirectory()
      writeFakeInstallProject(directory)
      rmSync(join(directory, missing))
      const npm = fakeNpm()
      const failure = await rejection(installBridge({ directory, run: npm.run, nodeVersion }))
      expect(failure).toBeInstanceOf(BridgeInstallError)
      expect(failure.message, missing).toContain(missing)
      expect(npm.calls).toHaveLength(0)
    }
  })

  it('reports an npm failure with its exit code and no credential', async () => {
    const directory = temporaryDirectory()
    writeFakeInstallProject(directory)
    const npm = fakeNpm(() => undefined, { code: 1, output: 'npm error code EINTEGRITY\nnpm error //registry.example.test/:_authToken=abc123\n' })
    const failure = await rejection(installBridge({ directory, run: npm.run, nodeVersion }))
    expect(failure).toBeInstanceOf(BridgeInstallError)
    expect(failure.message).toMatch(/exit 1/)
    expect(failure.message).toContain('EINTEGRITY')
    expect(failure.message).not.toContain('abc123')
  })

  it('does not trust a success that left no usable bridge behind', async () => {
    const missingDirectory = temporaryDirectory()
    writeFakeInstallProject(missingDirectory)
    expect((await rejection(installBridge({ directory: missingDirectory, run: fakeNpm().run, nodeVersion }))).message).toMatch(/not where it was expected/)

    const unsupportedDirectory = temporaryDirectory()
    writeFakeInstallProject(unsupportedDirectory)
    const unsupported = fakeNpm(() => writeFakeBridgeProject(unsupportedDirectory, { version: '9.9.9' }))
    expect((await rejection(installBridge({ directory: unsupportedDirectory, run: unsupported.run, nodeVersion }))).message).toMatch(/cannot be used.*9\.9\.9/)
  })

  it('installs into the project that the repository ships', async () => {
    const npm = fakeNpm(() => undefined, { code: 1, output: '' })
    await rejection(installBridge({ run: npm.run, force: true, nodeVersion }))
    expect(npm.calls[0]?.context.cwd).toBe(BRIDGE_INSTALL_DIRECTORY)
    expect(npm.calls[0]?.args).toEqual(npmArguments(BRIDGE_INSTALL_DIRECTORY))
  })
})

describe('the pinned install project and the Composer dependency tree', () => {
  const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as Record<string, any>
  const app = fileURLToPath(new URL('../../', import.meta.url))
  const project = BRIDGE_INSTALL_DIRECTORY
  const entry = `node_modules/${BRIDGE_PACKAGE}`

  it('pins one exact version that the Composer has verified', () => {
    const version = read(join(project, 'package.json')).dependencies[BRIDGE_PACKAGE] as string
    expect(version).toMatch(/^\d+\.\d+\.\d+$/)
    expect(SUPPORTED_BRIDGE_VERSIONS).toContain(version)
  })

  it('locks that version with an integrity hash, holds the bridge alone, and records no registry address', () => {
    const lock = read(join(project, 'package-lock.json'))
    const version = read(join(project, 'package.json')).dependencies[BRIDGE_PACKAGE] as string
    expect(Object.keys(lock.packages as object).sort()).toEqual(['', entry])
    expect(lock.packages[entry]).toMatchObject({ version })
    expect(lock.packages[entry].integrity).toMatch(/^sha512-/)
    expect(lock.packages[entry].resolved).toBeUndefined()
    expect(readFileSync(join(project, '.npmrc'), 'utf8')).toMatch(/^omit-lockfile-registry-resolved=true$/m)
  })

  it('is not a dependency of the Composer, so its license-less package never joins the Composer tree', () => {
    const manifest = read(join(app, 'package.json'))
    for (const group of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) expect(Object.keys((manifest[group] ?? {}) as object), group).not.toContain(BRIDGE_PACKAGE)
    const lock = read(join(app, 'package-lock.json'))
    expect(Object.keys(lock.packages as object)).not.toContain(entry)
    expect(JSON.stringify(lock.packages[''])).not.toContain(BRIDGE_PACKAGE)
  })
})
