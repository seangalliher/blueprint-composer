import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DetailedApiError } from '../errors.js'
import { BRIDGE_DIRECTORY_VARIABLE, BRIDGE_DOCUMENTATION_URL, BRIDGE_INSTALL_COMMAND, BRIDGE_INSTALL_DIRECTORY, BRIDGE_PERSIST_VARIABLE, BRIDGE_SERVER_NAME, bridgeEnvironment, bridgeSetupHelp, bridgeStartupWarnings, bridgeStatus, createBridgeTransport, PERSIST_SIGN_IN_VARIABLE, resolveBridge, SUPPORTED_BRIDGE_VERSIONS } from './bridge.js'
import { writeFakeBridgePackage, writeFakeBridgeProject } from './bridge-fixture.js'
import { bridgeLocalTools } from './fake-bridge.js'
import { BRIDGE_TOOLS, connectionGrants } from './policy.js'
import { StudioMcpSession } from './session.js'

const directories: string[] = []
const temporaryDirectory = () => {
  const directory = mkdtempSync(join(tmpdir(), 'pbc-bridge-'))
  directories.push(directory)
  return directory
}

afterEach(() => {
  vi.unstubAllEnvs()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

/** Looks only where a test says, so a bridge installed on the machine that runs the tests never changes the outcome. */
const only = (installDirectory: string, env: NodeJS.ProcessEnv = {}) => ({ installDirectory, env, nodeResolution: false })

function failure(action: () => unknown): DetailedApiError {
  try {
    action()
  } catch (error) {
    if (error instanceof DetailedApiError) return error
    throw error
  }
  throw new Error('Expected the call to fail.')
}

describe('finding the Copilot Studio bridge', () => {
  it('finds the package that an install leaves in the install project', () => {
    const directory = temporaryDirectory()
    const entry = writeFakeBridgeProject(directory)
    expect(resolveBridge(only(directory))).toEqual({ entry, version: SUPPORTED_BRIDGE_VERSIONS[0] })
  })

  it('uses the folder named in the environment, whether it is the package or a project that holds it', () => {
    const packageDirectory = temporaryDirectory()
    const packageEntry = writeFakeBridgePackage(packageDirectory)
    expect(resolveBridge(only(temporaryDirectory(), { [BRIDGE_DIRECTORY_VARIABLE]: packageDirectory }))).toEqual({ entry: packageEntry, version: SUPPORTED_BRIDGE_VERSIONS[0] })

    const projectDirectory = temporaryDirectory()
    const projectEntry = writeFakeBridgeProject(projectDirectory)
    expect(resolveBridge(only(temporaryDirectory(), { [BRIDGE_DIRECTORY_VARIABLE]: projectDirectory }))).toEqual({ entry: projectEntry, version: SUPPORTED_BRIDGE_VERSIONS[0] })
  })

  it('never falls back to another copy when the folder named in the environment has none', () => {
    const installed = temporaryDirectory()
    writeFakeBridgeProject(installed)
    const missing = failure(() => resolveBridge(only(installed, { [BRIDGE_DIRECTORY_VARIABLE]: temporaryDirectory() })))
    expect(missing.code).toBe('STUDIO_BRIDGE_NOT_INSTALLED')
    expect(missing.detail).toContain(BRIDGE_DIRECTORY_VARIABLE)
  })

  it('treats a blank environment value as not set', () => {
    const directory = temporaryDirectory()
    const entry = writeFakeBridgeProject(directory)
    expect(resolveBridge(only(directory, { [BRIDGE_DIRECTORY_VARIABLE]: '   ' })).entry).toBe(entry)
  })

  it('reports a bridge that is nowhere as not installed, which is different from one that cannot be used', () => {
    expect(failure(() => resolveBridge(only(temporaryDirectory()))).code).toBe('STUDIO_BRIDGE_NOT_INSTALLED')
  })

  it('refuses a package with another name, an unsupported version or a manifest it cannot read', () => {
    for (const options of [{ name: 'some-other-package' }, { version: '9.9.9' }, { manifest: '{ not json' }, { manifest: '"a string"' }, { manifest: '{}' }]) {
      const directory = temporaryDirectory()
      writeFakeBridgeProject(directory, options)
      expect(failure(() => resolveBridge(only(directory))).code, JSON.stringify(options)).toBe('STUDIO_MCP_UNAVAILABLE')
    }
  })

  it('says ready, missing or unusable without throwing', () => {
    const ready = temporaryDirectory()
    const entry = writeFakeBridgeProject(ready)
    expect(bridgeStatus(only(ready))).toEqual({ state: 'ready', entry, version: SUPPORTED_BRIDGE_VERSIONS[0] })
    expect(bridgeStatus(only(temporaryDirectory()))).toEqual({ state: 'missing' })
    const unsupported = temporaryDirectory()
    writeFakeBridgeProject(unsupported, { version: '9.9.9' })
    expect(bridgeStatus(only(unsupported))).toMatchObject({ state: 'unusable', detail: expect.stringContaining('9.9.9') as string })
    // An older bridge that is already installed, such as 1.0.2 before the move to 1.0.4, is told what to do about it (#103).
    const older = temporaryDirectory()
    writeFakeBridgeProject(older, { version: '1.0.2' })
    const status = bridgeStatus(only(older))
    expect(status).toMatchObject({ state: 'unusable' })
    expect(status.state === 'unusable' ? status.detail : '').toBe(`Unsupported bridge package version 1.0.2. This release supports ${SUPPORTED_BRIDGE_VERSIONS.join(', ')}. Replace it with: ${BRIDGE_INSTALL_COMMAND} -- --force`)
    // Reached through the folder that the environment names, installing into the repository cannot repair it, so the message says to update or unset that folder.
    const named = temporaryDirectory()
    writeFakeBridgeProject(named, { version: '1.0.2' })
    const viaOverride = bridgeStatus(only(temporaryDirectory(), { [BRIDGE_DIRECTORY_VARIABLE]: named }))
    expect(viaOverride.state === 'unusable' ? viaOverride.detail : '').toBe(`Unsupported bridge package version 1.0.2 in the folder that ${BRIDGE_DIRECTORY_VARIABLE} names. This release supports ${SUPPORTED_BRIDGE_VERSIONS.join(', ')}. Install a supported version there, or remove ${BRIDGE_DIRECTORY_VARIABLE} from the environment and run ${BRIDGE_INSTALL_COMMAND} -- --force, then restart the API.`)
  })

  it('tells a person how to install it', () => {
    const help = bridgeSetupHelp().join('\n')
    expect(help).toContain(BRIDGE_INSTALL_COMMAND)
    expect(help).toContain(BRIDGE_DOCUMENTATION_URL)
  })

  it('looks for the installed project inside the repository, next to the app', () => {
    expect(BRIDGE_INSTALL_DIRECTORY.replaceAll('\\', '/')).toMatch(/\/tools\/studio-bridge\/$/)
  })

  it('warns at startup only when the MCP transport is selected and the bridge is not ready', () => {
    const missing = temporaryDirectory()
    expect(bridgeStartupWarnings('browser', only(missing))).toEqual([])
    const desktop = bridgeStartupWarnings('mcp',{...only(missing),env:{PBC_DESKTOP:'1'}}).join(' ')
    expect(desktop).toContain('Include Copilot Studio for sandbox testing')
    expect(desktop).not.toContain(BRIDGE_INSTALL_COMMAND)
    const warnings = bridgeStartupWarnings('mcp', only(missing))
    expect(warnings[0]).toMatch(/COPILOT_STUDIO_TRANSPORT=mcp.*not installed/)
    expect(warnings.join('\n')).toContain(BRIDGE_INSTALL_COMMAND)

    const unsupported = temporaryDirectory()
    writeFakeBridgeProject(unsupported, { version: '9.9.9' })
    expect(bridgeStartupWarnings('mcp', only(unsupported))[0]).toMatch(/cannot be used.*9\.9\.9/)

    const ready = temporaryDirectory()
    writeFakeBridgeProject(ready)
    expect(bridgeStartupWarnings('mcp', only(ready))).toEqual([])
  })

  it('refuses to start a session when the bridge is missing, and names the install step', () => {
    vi.stubEnv(BRIDGE_DIRECTORY_VARIABLE, temporaryDirectory())
    const missing = failure(() => createBridgeTransport())
    expect(missing.code).toBe('STUDIO_BRIDGE_NOT_INSTALLED')
    expect(missing.message).toContain(BRIDGE_INSTALL_COMMAND)
  })
})

describe('the bridge environment', () => {
  it('launches the bridge without secrets or application settings', () => {
    const environment = bridgeEnvironment({ GH_TOKEN: 'secret', GITHUB_TOKEN: 'secret', COPILOT_GENERATOR_URL: 'https://example.test', AZURE_CLIENT_SECRET: 'secret', HTTPS_PROXY: 'http://proxy.test:8080', NO_PROXY: 'localhost' })
    expect(environment).toMatchObject({ HTTPS_PROXY: 'http://proxy.test:8080', NO_PROXY: 'localhost' })
    for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'COPILOT_GENERATOR_URL', 'AZURE_CLIENT_SECRET']) expect(environment[name]).toBeUndefined()
  })

  it('never leaves the bridge to remember a sign-in unless a person opts in (#103)', () => {
    // Bridge 1.0.4 remembers the sign-in on disk unless this is 0, so the variable is always set and the bridge's default is never in force.
    expect(bridgeEnvironment({})[BRIDGE_PERSIST_VARIABLE]).toBe('0')
    // The bridge's own variable is not forwarded from the Composer's environment, so a stray value there cannot turn it on.
    expect(bridgeEnvironment({ [BRIDGE_PERSIST_VARIABLE]: '1' })[BRIDGE_PERSIST_VARIABLE]).toBe('0')
    for (const value of ['0', '', 'true', 'yes', '2', undefined]) {
      expect(bridgeEnvironment({ [PERSIST_SIGN_IN_VARIABLE]: value })[BRIDGE_PERSIST_VARIABLE], String(value)).toBe('0')
    }
    expect(bridgeEnvironment({ [PERSIST_SIGN_IN_VARIABLE]: '1' })[BRIDGE_PERSIST_VARIABLE]).toBe('1')
    expect(bridgeEnvironment({ [PERSIST_SIGN_IN_VARIABLE]: ' 1 ' })[BRIDGE_PERSIST_VARIABLE]).toBe('1')
  })
})

// The bridge is optional, so these tests need it installed (`npm run studio:install --prefix app`). CI installs it and sets
// PBC_REQUIRE_STUDIO_BRIDGE, so a bridge that failed to install fails the run instead of quietly skipping its contract tests.
const installed = bridgeStatus().state === 'ready'

describe('installed Copilot Studio bridge', () => {
  it.runIf(process.env.PBC_REQUIRE_STUDIO_BRIDGE === '1')('is installed where the contract tests look for it', () => {
    expect(bridgeStatus()).toMatchObject({ state: 'ready' })
  })

  describe.skipIf(!installed)('contract', () => {
    it('is at a verified version', () => {
      const { entry, version } = resolveBridge()
      expect(entry).toMatch(/copilot-studio-mcp[\\/]server[\\/]mcp\.mjs$/)
      expect(SUPPORTED_BRIDGE_VERSIONS).toContain(version)
    })

    it('starts signed out and exposes exactly the verified local tool surface', async () => {
      // A sign-in remembered on this computer is restored when the bridge starts with persistence on, and then the bridge is not signed out.
      vi.stubEnv(PERSIST_SIGN_IN_VARIABLE, '0')
      const session = await StudioMcpSession.open({
        transport: createBridgeTransport(), grants: connectionGrants,
        expectServer: { name: BRIDGE_SERVER_NAME, versions: SUPPORTED_BRIDGE_VERSIONS },
      })
      try {
        expect(session.server).toEqual({ name: BRIDGE_SERVER_NAME, version: resolveBridge().version })
        const tools = session.toolList()
        expect(tools.map(tool => tool.name).sort()).toEqual(Object.values(BRIDGE_TOOLS).sort())

        // The test double must keep matching the real bridge, so tests built on it stay meaningful.
        for (const expected of bridgeLocalTools) {
          const real = tools.find(tool => tool.name === expected.name)
          expect(real?.annotations, expected.name).toEqual(expected.annotations)
          expect(real?.inputSchema.required ?? [], expected.name).toEqual(expected.inputSchema.required ?? [])
          expect(Object.keys((real?.inputSchema.properties ?? {}) as object).sort(), expected.name).toEqual(Object.keys((expected.inputSchema.properties ?? {}) as object).sort())
        }
        expect(tools.find(tool => tool.name === BRIDGE_TOOLS.setupConnection)?.annotations).toMatchObject({ destructiveHint: true })

        const status = await session.call(BRIDGE_TOOLS.status)
        expect(status.json).toMatchObject({ bridgeVersion: resolveBridge().version, ring: 'prod', signedIn: false, account: null, environment: null, credentialsPersisted: false })
      } finally {
        await session.close()
      }
    }, 90_000)
  })
})
