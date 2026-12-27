import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpServer, request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import * as domain from '../src/domain/index.js'
import type { HostProbeReport } from './agent-host/probe.js'
import { createApp } from './app.js'
import { buildReference, desktopBuild } from './desktop-build.js'
import { fetchLoopbackBrowserTabs, formatSetupCheckReport, hostProbeEnvironment, parseLoopbackHttpOrigin, runSetupCheck, type SetupCheckOptions } from './setup-check.js'

const tempDirs: string[] = []
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'pbc-setup-check-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

const validWorkflowUrl = 'https://copilotstudio.preview.microsoft.com/environments/11111111-1111-4111-8111-111111111111/flows/22222222-2222-4222-8222-222222222222'

function connectedHostReport(): HostProbeReport {
  return {
    status: 'connected',
    directories: [],
    hosts: [{
      summary: {
        kind: 'standalone',
        pid: process.pid,
        instanceId: 'standalone-test',
        endpoint: { type: 'tcp', host: '127.0.0.1', port: 47801 },
        tokenPublished: true,
        origin: 'entry',
      },
      usable: true,
    }],
    ignored: [],
    connection: {
      protocolVersion: '1.0.0',
      extensions: 0,
      root: { agents: [], activeSessions: 0 },
    },
  }
}

function noHostReport(): HostProbeReport {
  return { status: 'no-host', directories: [], hosts: [], ignored: [] }
}

function unreachableHostReport(): HostProbeReport {
  return {
    status: 'unreachable',
    directories: [],
    hosts: connectedHostReport().hosts,
    ignored: [],
    failure: { code: 'AGENT_HOST_UNREACHABLE', detail: 'Host did not answer.' },
  }
}

function baseOptions(envFilePath: string, overrides: Partial<SetupCheckOptions> = {}): SetupCheckOptions {
  return {
    mode: 'cli',
    nodeVersion: '24.14.0',
    envFilePath,
    env: {},
    checkPortAvailable: async () => true,
    listBrowserTabs: async () => [],
    checkBridge: () => ({ state: 'ready', entry: '/bridge/mcp.mjs', version: '1.0.2' }),
    probeHost: async () => connectedHostReport(),
    now: () => new Date('2026-12-12T00:00:00.000Z'),
    ...overrides,
  }
}

async function withLoopbackHttpServer(
  handler: Parameters<typeof createHttpServer>[0],
  work: (origin: string) => Promise<void>,
): Promise<void> {
  const server = createHttpServer(handler)
  await new Promise<void>(resolveListen => server.listen(0, '127.0.0.1', () => resolveListen()))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected TCP address')
    await work(`http://127.0.0.1:${address.port}`)
  } finally {
    await new Promise<void>(resolveClose => server.close(() => resolveClose()))
  }
}

describe('first-run setup check', () => {
  it('passes all checks on a clean configured machine and fits on one screen', async () => {
    const dir = makeTempDir()
    const envFile = join(dir, '.env')
    writeFileSync(envFile, 'PORT=4174\nPBC_DEV_ORIGINS=http://127.0.0.1:5173\n')
    const report = await runSetupCheck(baseOptions(envFile))
    expect(report.ok).toBe(true)
    expect(report.checks.map(check => [check.id, check.status])).toEqual([
      ['node', 'ok'],
      ['env', 'ok'],
      ['port', 'ok'],
      ['browser', 'skipped'],
      ['studio-bridge', 'ok'],
      ['copilot-host', 'ok'],
    ])
    const formatted = formatSetupCheckReport(report)
    expect(formatted.split('\n').length).toBeLessThanOrEqual(20)
  })

  it('fails when Node.js is below 24.0.0', async () => {
    const dir = makeTempDir()
    const envFile = join(dir, '.env')
    writeFileSync(envFile, 'PORT=4174\n')
    const report = await runSetupCheck(baseOptions(envFile, { nodeVersion: '22.19.0' }))
    expect(report.ok).toBe(false)
    const node = report.checks.find(check => check.id === 'node')!
    expect(node.status).toBe('fail')
    expect(node.fix).toMatch(/Node\.js 24/)
  })

  it('warns when .env is missing or uses deprecated COPILOT_DEV_ORIGINS, and fails on invalid config', async () => {
    const dir = makeTempDir()
    const missing = await runSetupCheck(baseOptions(join(dir, '.env')))
    expect(missing.ok).toBe(true)
    expect(missing.checks.find(check => check.id === 'env')?.status).toBe('warn')

    const legacyEnv = join(dir, 'legacy.env')
    writeFileSync(legacyEnv, 'PORT=4174\nCOPILOT_DEV_ORIGINS=http://127.0.0.1:5173\n')
    const legacy = await runSetupCheck(baseOptions(legacyEnv))
    expect(legacy.ok).toBe(true)
    const legacyItem = legacy.checks.find(check => check.id === 'env')!
    expect(legacyItem.status).toBe('warn')
    expect(legacyItem.fix).toContain('PBC_DEV_ORIGINS')

    const invalidEnv = join(dir, 'invalid.env')
    writeFileSync(invalidEnv, 'PORT=not-a-port\n')
    const invalid = await runSetupCheck(baseOptions(invalidEnv))
    expect(invalid.ok).toBe(false)
    expect(invalid.checks.find(check => check.id === 'env')?.status).toBe('fail')
  })

  it('fails in CLI mode when the configured API port is already in use, and passes in API mode', async () => {
    const dir = makeTempDir()
    const envFile = join(dir, '.env')
    writeFileSync(envFile, 'PORT=4174\n')
    const busy = await runSetupCheck(baseOptions(envFile, { checkPortAvailable: async () => false }))
    expect(busy.ok).toBe(false)
    expect(busy.checks.find(check => check.id === 'port')?.status).toBe('fail')

    const apiMode = await runSetupCheck(baseOptions(envFile, { mode: 'api', checkPortAvailable: async () => false }))
    expect(apiMode.ok).toBe(true)
    expect(apiMode.checks.find(check => check.id === 'port')?.status).toBe('ok')
  })

  it('checks browser endpoint for exactly one generator tab (pass, 0 tabs, duplicate tabs, unreachable)', async () => {
    const dir = makeTempDir()
    const envFile = join(dir, '.env')
    writeFileSync(envFile, `PORT=4174\nCOPILOT_GENERATOR_URL=${validWorkflowUrl}\nCOPILOT_BROWSER_ENDPOINT=http://127.0.0.1:9223\n`)

    const oneTab = await runSetupCheck(baseOptions(envFile, {
      listBrowserTabs: async () => [{ type: 'page', url: validWorkflowUrl }],
    }))
    expect(oneTab.checks.find(check => check.id === 'browser')?.status).toBe('ok')

    const zeroTabs = await runSetupCheck(baseOptions(envFile, {
      listBrowserTabs: async () => [{ type: 'page', url: 'https://example.com/' }],
    }))
    expect(zeroTabs.checks.find(check => check.id === 'browser')?.status).toBe('warn')

    const twoTabs = await runSetupCheck(baseOptions(envFile, {
      listBrowserTabs: async () => [
        { type: 'page', url: validWorkflowUrl },
        { type: 'page', url: `${validWorkflowUrl}?creationMechanism=WorkflowsNew` },
      ],
    }))
    expect(twoTabs.checks.find(check => check.id === 'browser')?.status).toBe('warn')
    expect(twoTabs.checks.find(check => check.id === 'browser')?.summary).toContain('2 matching')

    const unreachable = await runSetupCheck(baseOptions(envFile, {
      listBrowserTabs: async () => { throw new Error('ECONNREFUSED') },
    }))
    expect(unreachable.checks.find(check => check.id === 'browser')?.status).toBe('fail')

    const badEndpointEnv = join(dir, 'bad-endpoint.env')
    writeFileSync(badEndpointEnv, `PORT=4174\nCOPILOT_GENERATOR_URL=${validWorkflowUrl}\nCOPILOT_BROWSER_ENDPOINT=https://evil.example.com:9223\n`)
    const badEndpoint = await runSetupCheck(baseOptions(badEndpointEnv))
    expect(badEndpoint.checks.find(check => check.id === 'browser')?.status).toBe('fail')

    const badUrlEnv = join(dir, 'bad-url.env')
    writeFileSync(badUrlEnv, 'PORT=4174\nCOPILOT_GENERATOR_URL=https://example.com/not-studio\n')
    const badUrl = await runSetupCheck(baseOptions(badUrlEnv))
    expect(badUrl.checks.find(check => check.id === 'browser')?.status).toBe('fail')
  })

  it('probes loopback CDP directly without following redirects or accepting oversized responses', async () => {
    await withLoopbackHttpServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify([{ type: 'page', url: validWorkflowUrl }]))
    }, async (origin) => {
      const tabs = await fetchLoopbackBrowserTabs(origin)
      expect(tabs).toHaveLength(1)
    })

    await withLoopbackHttpServer((_req, res) => {
      res.writeHead(302, { Location: 'http://127.0.0.1:9999/other' })
      res.end()
    }, async (origin) => {
      await expect(fetchLoopbackBrowserTabs(origin)).rejects.toThrow(/status 302/)
    })

    await withLoopbackHttpServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(' '.repeat(4096))
    }, async (origin) => {
      await expect(fetchLoopbackBrowserTabs(origin, 1024)).rejects.toThrow(/maximum allowed size/)
    })

    // Enforce total wall-clock deadline even when a server trickles bytes continuously.
    await withLoopbackHttpServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      const timer = setInterval(() => { if (!res.destroyed) res.write(' ') }, 40)
      res.on('close', () => clearInterval(timer))
    }, async (origin) => {
      const started = Date.now()
      await expect(fetchLoopbackBrowserTabs(origin, 65_536, 200)).rejects.toThrow(/timed out/)
      expect(Date.now() - started).toBeLessThan(1500)
    })

    // Immediately close non-200 streaming responses instead of continuing to download.
    let closedEarly = false
    await withLoopbackHttpServer((_req, res) => {
      res.writeHead(503, { 'Content-Type': 'text/plain' })
      res.write('busy')
      const timer = setInterval(() => { if (!res.destroyed) res.write('x'.repeat(1024)) }, 30)
      res.on('close', () => { closedEarly = true; clearInterval(timer) })
    }, async (origin) => {
      await expect(fetchLoopbackBrowserTabs(origin)).rejects.toThrow(/status 503/)
      await new Promise(resolveWait => setTimeout(resolveWait, 100))
      expect(closedEarly).toBe(true)
    })

    await expect(fetchLoopbackBrowserTabs('https://example.com:9223')).rejects.toThrow(/loopback/)
    await expect(fetchLoopbackBrowserTabs('http://127.0.0.1/extra')).rejects.toThrow(/loopback/)

    // Normalized port-80 loopback origin (from validateBrowserEndpoint('http://127.0.0.1:80') -> 'http://127.0.0.1') is accepted.
    const dir = makeTempDir()
    const port80Env = join(dir, 'port80.env')
    writeFileSync(port80Env, `PORT=4174\nCOPILOT_GENERATOR_URL=${validWorkflowUrl}\nCOPILOT_BROWSER_ENDPOINT=http://127.0.0.1:80\n`)
    let receivedEndpoint = ''
    const port80Report = await runSetupCheck(baseOptions(port80Env, {
      listBrowserTabs: async (endpoint) => {
        receivedEndpoint = endpoint
        return [{ type: 'page', url: validWorkflowUrl }]
      },
    }))
    expect(receivedEndpoint).toBe('http://127.0.0.1')
    expect(parseLoopbackHttpOrigin(receivedEndpoint)).toEqual({ hostname: '127.0.0.1', port: 80 })
    expect(parseLoopbackHttpOrigin('http://[::1]:9223')).toEqual({ hostname: '::1', port: 9223 })
    expect(port80Report.checks.find(check => check.id === 'browser')?.status).toBe('ok')
  })

  it('guides Windows users to Setup without requiring development files or a connector for offline design',async()=>{
    const dir=makeTempDir()
    const report=await runSetupCheck(baseOptions(join(dir,'.env'),{
      mode:'api',env:{PBC_DESKTOP:'1'},checkBridge:()=>({state:'missing'}),
    }))
    expect(report.ok).toBe(true)
    expect(report.checks.find(c=>c.id==='env')).toMatchObject({status:'ok',label:'Desktop settings'})
    expect(report.checks.find(c=>c.id==='studio-bridge')?.fix).toContain('Include Copilot Studio for sandbox testing')
    expect(JSON.stringify(report)).not.toMatch(/npm run|\.env\.example/)
  })

  it('shares only recognized Windows build metadata and refuses inconsistent records',()=>{
    const root=makeTempDir()
    const version='0.1.0-alpha.34'
    writeFileSync(join(root,'composer.install'),version)
    const file=join(root,'composer.build.json')
    expect(desktopBuild(root)).toBeUndefined()
    const local={version,unsigned:true,source:'local'}
    writeFileSync(file,JSON.stringify(local))
    expect(buildReference(root)).toEqual({version,label:desktopBuild(root)})
    expect(desktopBuild(root)).toContain('Local build')
    const build={...local,source:'actions',repository:'seangalliher/blueprint-composer',
      commit:'a'.repeat(40),runId:'1000',attempt:'2'}
    writeFileSync(file,JSON.stringify(build))
    expect(buildReference(root)).toEqual({version,commit:build.commit,label:desktopBuild(root)})
    expect(desktopBuild(root)).toContain('GitHub run 1000 · Attempt 2 · Commit '+build.commit)
    writeFileSync(file,JSON.stringify({...build,tag:'checks/windows/'+version+'/3'}))
    expect(desktopBuild(root)).toContain('Verification build')
    for(const patch of [{path:root},{unsigned:false},{tag:'private'},{repository:'another/project'},
      {version:'0.1.0-alpha.32'},{commit:'unknown'},{runId:'1\n'}]) {
      writeFileSync(file,JSON.stringify({...build,...patch}))
      expect(desktopBuild(root)).toBeUndefined()
    }
  })

  it('checks optional and required Copilot Studio MCP bridge states (ready, missing, unusable)', async () => {
    const dir = makeTempDir()
    const envFile = join(dir, '.env')
    writeFileSync(envFile, 'PORT=4174\n')

    const missingOptional = await runSetupCheck(baseOptions(envFile, { checkBridge: () => ({ state: 'missing' }) }))
    expect(missingOptional.ok).toBe(true)
    expect(missingOptional.checks.find(check => check.id === 'studio-bridge')?.status).toBe('warn')

    const mcpEnv = join(dir, 'mcp.env')
    writeFileSync(mcpEnv, 'PORT=4174\nCOPILOT_STUDIO_TRANSPORT=mcp\n')
    const missingRequired = await runSetupCheck(baseOptions(mcpEnv, { checkBridge: () => ({ state: 'missing' }) }))
    expect(missingRequired.ok).toBe(false)
    expect(missingRequired.checks.find(check => check.id === 'studio-bridge')?.status).toBe('fail')

    const unusable = await runSetupCheck(baseOptions(mcpEnv, { checkBridge: () => ({ state: 'unusable', detail: 'bad version' }) }))
    expect(unusable.ok).toBe(false)
    expect(unusable.checks.find(check => check.id === 'studio-bridge')?.status).toBe('fail')
  })

  it('verifies persistent Copilot agent host attachment (connected ok, unreachable fail, missing warn)', async () => {
    const dir = makeTempDir()
    const envFile = join(dir, '.env')
    writeFileSync(envFile, 'PORT=4174\n')

    const missing = await runSetupCheck(baseOptions(envFile, { probeHost: async () => noHostReport() }))
    expect(missing.ok).toBe(true)
    const missingHost = missing.checks.find(check => check.id === 'copilot-host')!
    expect(missingHost.status).toBe('warn')
    expect(missingHost.fix).toContain('code agent host')

    const unreachable = await runSetupCheck(baseOptions(envFile, { probeHost: async () => unreachableHostReport() }))
    expect(unreachable.ok).toBe(true)
    const failedHost = unreachable.checks.find(check => check.id === 'copilot-host')!
    expect(failedHost.status).toBe('fail')
    expect(failedHost.fix).toContain('code agent kill')

    const forwarded = hostProbeEnvironment({
      VSCODE_APPDATA: 'C:\\custom-appdata',
      VSCODE_PORTABLE: 'C:\\portable-code',
      AGENT_HOST_USER_DATA_DIR: 'C:\\host-data',
      AGENT_HOST_GITHUB_TOKEN: 'secret-token',
      AGENT_HOST_TOKEN: 'secret-host-token',
      GH_TOKEN: 'secret-gh-token',
    })
    expect(forwarded.VSCODE_APPDATA).toBe('C:\\custom-appdata')
    expect(forwarded.VSCODE_PORTABLE).toBe('C:\\portable-code')
    expect(forwarded.AGENT_HOST_USER_DATA_DIR).toBe('C:\\host-data')
    expect(forwarded.AGENT_HOST_GITHUB_TOKEN).toBeUndefined()
    expect(forwarded.AGENT_HOST_TOKEN).toBeUndefined()
    expect(forwarded.GH_TOKEN).toBeUndefined()
  })

  it('never leaks secrets, tokens, cookies, workflow URLs, or account names in report output', async () => {
    const dir = makeTempDir()
    const envFile = join(dir, '.env')
    const secretToken = 'ghp_SecretTokenValueNeverPrint123456'
    writeFileSync(envFile, `PORT=4174\nCOPILOT_GENERATOR_URL=${validWorkflowUrl}\nAGENT_HOST_GITHUB_TOKEN=${secretToken}\n`)
    const report = await runSetupCheck(baseOptions(envFile, {
      listBrowserTabs: async () => [{ type: 'page', url: `${validWorkflowUrl}?cookie=secret_cookie_val` }],
    }))
    const serialized = `${JSON.stringify(report)}\n${formatSetupCheckReport(report)}`
    expect(serialized).not.toContain(secretToken)
    expect(serialized).not.toContain('secret_cookie_val')
    expect(serialized).not.toContain('11111111-1111-4111-8111-111111111111')
    expect(serialized).not.toContain('22222222-2222-4222-8222-222222222222')
  })

  it('serves GET /api/setup-check over the local API boundary', async () => {
    const dir = makeTempDir()
    const envFile = join(dir, '.env')
    writeFileSync(envFile, 'PORT=4174\n')
    const runtime = createApp(domain, {
      dataDirectory: dir,
      TEST_ONLY: {
        setupCheck: () => runSetupCheck(baseOptions(envFile, { mode: 'api' })),
      },
    })
    const server = await new Promise<ReturnType<typeof runtime.app.listen>>((resolveListen) => {
      const listening = runtime.app.listen(0, '127.0.0.1', () => resolveListen(listening))
    })
    try {
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('Expected TCP port')
      const response = await new Promise<{ status: number; body: string }>((resolveReq, rejectReq) => {
        const req = httpRequest({
          hostname: '127.0.0.1',
          port: address.port,
          path: '/api/setup-check',
          method: 'GET',
          headers: { Host: `127.0.0.1:${runtime.configuration.port}` },
        }, res => {
          let raw = ''
          res.on('data', chunk => { raw += chunk })
          res.on('end', () => resolveReq({ status: res.statusCode ?? 0, body: raw }))
        })
        req.on('error', rejectReq)
        req.end()
      })
      expect(response.status).toBe(200)
      const body = JSON.parse(response.body) as { ok: boolean; checks: { id: string; status: string }[] }
      expect(body.ok).toBe(true)
      expect(body.checks).toHaveLength(6)
    } finally {
      await new Promise<void>(resolveClose => server.close(() => resolveClose()))
      await runtime.close()
    }
  })
})
