import { describe, expect, it } from 'vitest'
import { createConfiguration, DEFAULT_ENVIRONMENT_TYPES, isGeneratorPage, parseEnvironmentTypes, parseProvisioningTypes, validateBrowserEndpoint, validateGeneratorUrl } from './config.js'
import { TEST_WORKFLOW_URL } from './test-fixtures.js'

describe('local server configuration', () => {
  it('binds only loopback and places data outside app with MCP as the default transport', () => {
    const config = createConfiguration({})
    expect(config.host).toBe('127.0.0.1')
    expect(config.port).toBe(4174)
    expect(config.dataDirectory.replaceAll('\\', '/')).toMatch(/\/local-data\/$/)
    expect(config.dataDirectory.replaceAll('\\', '/')).not.toMatch(/\/app\/local-data\/$/)
    expect(config.transport).toBe('mcp')
    expect(config.capabilities).toMatchObject({ generatorReady: false, mode: 'native-mcp' })
    expect(createConfiguration({ COPILOT_STUDIO_TRANSPORT: 'browser' }).capabilities).toMatchObject({ generatorReady: false, mode: 'not-configured' })
  })

  it('requires valid native configuration but does not expose either URL', () => {
    const config = createConfiguration({ COPILOT_GENERATOR_URL: TEST_WORKFLOW_URL })
    expect(config.capabilities.generatorReady).toBe(true)
    expect(config.native?.browserEndpoint).toBe('http://127.0.0.1:9223')
    expect(JSON.stringify(config.capabilities)).not.toContain(TEST_WORKFLOW_URL)
    expect(JSON.stringify(config.capabilities)).not.toContain('9223')
    expect(createConfiguration({ COPILOT_GENERATOR_URL: TEST_WORKFLOW_URL, COPILOT_BROWSER_ENDPOINT: 'http://example.test:9223' }).capabilities.generatorReady).toBe(false)
  })

  it('rejects remote, ambiguous, credentialed, or path-bearing CDP endpoints', () => {
    for (const value of ['https://127.0.0.1:9223', 'http://127.1:9223', 'http://2130706433:9223', 'http://localhost.example.test:9223', 'http://user:secret@127.0.0.1:9223', 'http://127.0.0.1:9223/proxy', 'http://localhost:65536', 'http://localhost:9223/?token=secret']) {
      expect(validateBrowserEndpoint(value), value).toBeUndefined()
    }
    expect(validateBrowserEndpoint('http://[::1]:9223')).toBe('http://[::1]:9223')
  })

  it('accepts only the official exact workflow route', () => {
    expect(validateGeneratorUrl(TEST_WORKFLOW_URL)).toBe(TEST_WORKFLOW_URL)
    for (const value of [TEST_WORKFLOW_URL + '?token=secret', TEST_WORKFLOW_URL + '/runs', TEST_WORKFLOW_URL.replace('https:', 'http:'), TEST_WORKFLOW_URL.replace('.com/', '.com.example.test/'), TEST_WORKFLOW_URL.replace('/flows/', '/agents/')]) {
      expect(validateGeneratorUrl(value), value).toBeUndefined()
    }
    expect(isGeneratorPage(TEST_WORKFLOW_URL, TEST_WORKFLOW_URL)).toBe(true)
    expect(isGeneratorPage(TEST_WORKFLOW_URL + '?creationMechanism=WorkflowsNew', TEST_WORKFLOW_URL)).toBe(true)
    expect(isGeneratorPage(TEST_WORKFLOW_URL + '?token=secret', TEST_WORKFLOW_URL)).toBe(false)
    expect(isGeneratorPage(TEST_WORKFLOW_URL + '?creationMechanism=other', TEST_WORKFLOW_URL)).toBe(false)
    expect(isGeneratorPage(TEST_WORKFLOW_URL.replace(/002$/, '003'), TEST_WORKFLOW_URL)).toBe(false)
    expect(isGeneratorPage('https://login.microsoftonline.com/', TEST_WORKFLOW_URL)).toBe(false)
  })

  it('restricts hosts to configured API and dev authorities, including Vite proxy hosts', () => {
    const config = createConfiguration({})
    expect(config.allowedHosts.has('127.0.0.1:5173')).toBe(true)
    expect(config.allowedOrigins.has('http://localhost:5174')).toBe(true)
    expect(config.allowedHosts.has('localhost:9999')).toBe(false)
    expect(config.allowedHosts.has('attacker.test:4174')).toBe(false)
    expect(config.deprecations).toEqual([])
    const custom = createConfiguration({ PORT: '4180', PBC_DEV_ORIGINS: 'http://localhost:5175' })
    expect([...custom.allowedHosts]).toEqual(['127.0.0.1:4180', 'localhost:4180', 'localhost:5175'])
    expect(custom.deprecations).toEqual([])
  })

  it('still accepts the old dev-origins name, with a notice to rename it', () => {
    const legacy = createConfiguration({ PORT: '4180', COPILOT_DEV_ORIGINS: 'http://localhost:5175' })
    expect([...legacy.allowedHosts]).toEqual(['127.0.0.1:4180', 'localhost:4180', 'localhost:5175'])
    expect(legacy.deprecations).toHaveLength(1)
    expect(legacy.deprecations[0]).toMatch(/COPILOT_DEV_ORIGINS is deprecated.*PBC_DEV_ORIGINS/)
  })

  it('lets the new dev-origins name win over the old one, including when it is empty', () => {
    const both = createConfiguration({ PORT: '4180', PBC_DEV_ORIGINS: 'http://localhost:5176', COPILOT_DEV_ORIGINS: 'http://localhost:5175' })
    expect([...both.allowedHosts]).toEqual(['127.0.0.1:4180', 'localhost:4180', 'localhost:5176'])
    expect(both.deprecations).toEqual(['COPILOT_DEV_ORIGINS is ignored because PBC_DEV_ORIGINS is set. Remove it.'])
    const empty = createConfiguration({ PORT: '4180', PBC_DEV_ORIGINS: '', COPILOT_DEV_ORIGINS: 'http://localhost:5175' })
    expect([...empty.allowedHosts]).toEqual(['127.0.0.1:4180', 'localhost:4180'])
  })

  it('rejects unsafe origin and port configuration under either name, and names the one that was used', () => {
    for (const name of ['PBC_DEV_ORIGINS', 'COPILOT_DEV_ORIGINS']) {
      for (const value of ['*', 'http://example.test:5173', 'http://localhost:5173/path', 'http://localhost:99999']) {
        expect(() => createConfiguration({ [name]: value }), `${name}=${value}`).toThrow(`${name} must contain only explicit loopback HTTP origins`)
      }
    }
    expect(() => createConfiguration({ PORT: '0' })).toThrow()
  })

  it('defaults to the MCP transport, preserves browser when generator URL is set, and validates explicit transport values', () => {
    const defaultConfig = createConfiguration({})
    expect(defaultConfig).toMatchObject({ transport: 'mcp', native: undefined, mcp: { allowedEnvironmentTypes: ['sandbox', 'developer', 'trial'] } })
    for (const COPILOT_STUDIO_TRANSPORT of ['', '   ']) expect(createConfiguration({ COPILOT_STUDIO_TRANSPORT }).transport, JSON.stringify(COPILOT_STUDIO_TRANSPORT)).toBe('mcp')
    expect(createConfiguration({ COPILOT_STUDIO_TRANSPORT: ' browser ' })).toMatchObject({ transport: 'browser', mcp: undefined })
    expect(createConfiguration({ COPILOT_GENERATOR_URL: TEST_WORKFLOW_URL })).toMatchObject({ transport: 'browser', mcp: undefined })
    const mcp = createConfiguration({ COPILOT_STUDIO_TRANSPORT: 'mcp', COPILOT_GENERATOR_URL: TEST_WORKFLOW_URL })
    expect(mcp).toMatchObject({ transport: 'mcp', native: undefined, mcp: { allowedEnvironmentTypes: ['sandbox', 'developer', 'trial'] }, capabilities: { generatorReady: false, mode: 'native-mcp' } })
    expect(() => createConfiguration({ COPILOT_STUDIO_TRANSPORT: 'http' })).toThrow('browser or mcp')
  })

  it('validates the permitted environment types and normalizes them', () => {
    expect(createConfiguration({ COPILOT_STUDIO_TRANSPORT: 'mcp', COPILOT_STUDIO_ENVIRONMENT_TYPES: ' Sandbox, DEVELOPER,sandbox ' }).mcp?.allowedEnvironmentTypes).toEqual(['sandbox', 'developer'])
    expect(parseEnvironmentTypes(undefined)).toEqual(DEFAULT_ENVIRONMENT_TYPES)
    expect(parseEnvironmentTypes('  ')).toEqual(DEFAULT_ENVIRONMENT_TYPES)
    expect(parseEnvironmentTypes('any')).toEqual(['any'])
    for (const value of [',,,', 'prod uction', '1abc', 'a'.repeat(33), Array.from({ length: 11 }, (_, index) => `type${index}`).join(',')]) {
      expect(() => parseEnvironmentTypes(value), value).toThrow('COPILOT_STUDIO_ENVIRONMENT_TYPES')
    }
  })

  it('reads which types of environment the app may create, and only those that it may also author in (#109)', () => {
    expect(createConfiguration({ COPILOT_STUDIO_TRANSPORT: 'mcp' }).mcp?.provisioningTypes).toEqual(['sandbox', 'developer'])
    expect(parseProvisioningTypes(' Sandbox , developer,sandbox ', ['sandbox', 'developer', 'trial'])).toEqual(['sandbox', 'developer'])
    expect(parseProvisioningTypes('none', DEFAULT_ENVIRONMENT_TYPES)).toEqual([])
    expect(parseProvisioningTypes(undefined, ['sandbox'])).toEqual(['sandbox'])
    expect(parseProvisioningTypes('developer', ['sandbox'])).toEqual([])
    expect(parseProvisioningTypes('sandbox,developer', ['any'])).toEqual(['sandbox', 'developer'])
    for (const value of ['production', 'sandbox,trial', 'teams']) expect(() => parseProvisioningTypes(value, ['any']), value).toThrow('PBC_PROVISIONING_TYPES')
    expect(() => createConfiguration({ COPILOT_STUDIO_TRANSPORT: 'mcp', PBC_PROVISIONING_TYPES: 'production' })).toThrow('PBC_PROVISIONING_TYPES')
  })

  it('accepts the path of the CLI that creates environments, and refuses one that is not a path (#109)', () => {
    expect(createConfiguration({ COPILOT_STUDIO_TRANSPORT: 'mcp' }).mcp?.pacCommand).toBeUndefined()
    expect(createConfiguration({ COPILOT_STUDIO_TRANSPORT: 'mcp', PBC_PAC_PATH: ' C:\\Tools\\pac.exe ' }).mcp?.pacCommand).toBe('C:\\Tools\\pac.exe')
    for (const value of ['"pac"', 'pac\nrm', 'x'.repeat(501)]) expect(() => createConfiguration({ COPILOT_STUDIO_TRANSPORT: 'mcp', PBC_PAC_PATH: value }), value).toThrow('PBC_PAC_PATH')
  })
})