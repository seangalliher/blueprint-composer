import { mkdtempSync, rmSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as domain from '../../src/domain/index.js'
import { getSeedBlueprints } from '../../src/domain/seeds.js'
import { createApp } from '../app.js'
import { BlueprintStore } from '../store.js'
import { COMPOSER_MCP_ALLOWED_TOOLS, handleComposerMcpMessage } from './server.js'

function makeTempDir(): string {
  return mkdtempSync(join(tmpdir(), 'pbc-composer-mcp-'))
}

describe('propose-only Composer MCP server (#50)', () => {
  it('lists only the strict 4-tool allowlist, proposes edits without mutating blueprints, and applies/rejects only after human decision', () => {
    const dir = makeTempDir()
    const store = new BlueprintStore(dir, getSeedBlueprints())
    try {
      const init = handleComposerMcpMessage(store, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })
      expect(init?.result).toMatchObject({ serverInfo: { name: 'process-blueprint-composer' } })

      const listed = handleComposerMcpMessage(store, { jsonrpc: '2.0', id: 2, method: 'tools/list' })
      expect(listed?.result).toBeDefined()
      const tools = (listed!.result as { tools: Array<{ name: string }> }).tools
      expect(tools.map(t => t.name)).toEqual([...COMPOSER_MCP_ALLOWED_TOOLS])

      const seed = store.listBlueprints()[0]!
      const targetNode = seed.nodes[0]!
      const originalLabel = targetNode.label

      // Propose an edit via MCP -> recorded as pending with originating toolName, blueprint UNCHANGED.
      const proposed = handleComposerMcpMessage(store, {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'propose_blueprint_edit',
          arguments: {
            blueprintId: seed.id,
            expectedVersion: seed.version,
            nodeId: targetNode.id,
            patch: { label: 'Clarified trigger step label' },
            rationale: 'Align trigger label with updated SOP terminology.',
          },
        },
      })
      expect(proposed?.result).toBeDefined()
      const propResult = (proposed!.result as { structuredContent: { applied: boolean; requiresHumanReview: boolean; proposal: { id: string; toolName: string; status: string } } }).structuredContent
      expect(propResult.applied).toBe(false)
      expect(propResult.requiresHumanReview).toBe(true)
      expect(propResult.proposal).toMatchObject({ toolName: 'propose_blueprint_edit', status: 'pending' })

      // Saved blueprint MUST remain completely unchanged before human review.
      const unchanged = store.getBlueprint(seed.id)!
      expect(unchanged.version).toBe(seed.version)
      expect(unchanged.nodes[0]!.label).toBe(originalLabel)

      // Human applies the proposal -> saved as v2 draft, proposal marked applied, replay refused.
      const applied = store.decideMcpProposal(propResult.proposal.id, 'apply', 'Approved wording clarification')
      expect(applied.proposal.status).toBe('applied')
      expect(applied.blueprint?.version).toBe(seed.version + 1)
      expect(applied.blueprint?.reviewStatus).toBe('draft')
      expect(applied.blueprint?.nodes[0]!.label).toBe('Clarified trigger step label')
      expect(() => store.decideMcpProposal(propResult.proposal.id, 'apply')).toThrow()
    } finally {
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('refuses disallowed/direct-write tools, malformed arguments, and unsafe narratives without mutating state', () => {
    const dir = makeTempDir()
    const store = new BlueprintStore(dir, getSeedBlueprints())
    try {
      const seed = store.listBlueprints()[0]!
      const targetNode = seed.nodes[0]!

      // 0. Invalid JSON-RPC id types (boolean, object, array) must be rejected with -32600 without executing.
      for (const badId of [true, { x: 1 }, [1]]) {
        const res = handleComposerMcpMessage(store, {
          jsonrpc: '2.0',
          id: badId,
          method: 'tools/call',
          params: {
            name: 'propose_blueprint_edit',
            arguments: { blueprintId: seed.id, expectedVersion: seed.version, nodeId: targetNode.id, patch: { label: 'Should not run' }, rationale: 'Invalid id' },
          },
        })
        expect(res?.error?.code).toBe(-32600)
      }
      expect(store.listMcpProposals()).toHaveLength(0)

      // 1. Disallowed tools (direct write, SQL, URL fetch, apply_proposal) are refused.
      for (const badTool of ['save_blueprint', 'delete_blueprint', 'apply_proposal', 'sql_query', 'fetch_url']) {
        const res = handleComposerMcpMessage(store, {
          jsonrpc: '2.0',
          id: `bad-${badTool}`,
          method: 'tools/call',
          params: { name: badTool, arguments: {} },
        })
        expect(res?.error?.code).toBe(-32602)
      }

      // 2. Malformed arguments (extra unknown key, empty patch, control chars in rationale) are rejected.
      const extraKey = handleComposerMcpMessage(store, {
        jsonrpc: '2.0',
        id: 'extra-key',
        method: 'tools/call',
        params: { name: 'list_blueprints', arguments: { sql: 'DROP TABLE blueprints' } },
      })
      expect(extraKey?.error?.code).toBe(-32602)

      const emptyPatch = handleComposerMcpMessage(store, {
        jsonrpc: '2.0',
        id: 'empty-patch',
        method: 'tools/call',
        params: {
          name: 'propose_blueprint_edit',
          arguments: { blueprintId: seed.id, expectedVersion: seed.version, nodeId: targetNode.id, patch: {}, rationale: 'No-op' },
        },
      })
      expect(emptyPatch?.error?.code).toBe(-32602)

      // 3. Unsafe narrative (shell command) is rejected and creates zero proposals.
      const unsafe = handleComposerMcpMessage(store, {
        jsonrpc: '2.0',
        id: 'unsafe',
        method: 'tools/call',
        params: {
          name: 'propose_blueprint_edit',
          arguments: {
            blueprintId: seed.id,
            expectedVersion: seed.version,
            nodeId: targetNode.id,
            patch: { description: 'Run powershell -Command "Remove-Item -Recurse C:\\"' },
            rationale: 'Injected command',
          },
        },
      })
      expect((unsafe?.result as { isError?: boolean })?.isError).toBe(true)

      // 4. Unsafe rationale, non-agent instructions, and >240 char labels are all rejected.
      const unsafeRationale = handleComposerMcpMessage(store, {
        jsonrpc: '2.0',
        id: 'unsafe-rationale',
        method: 'tools/call',
        params: {
          name: 'propose_blueprint_edit',
          arguments: {
            blueprintId: seed.id,
            expectedVersion: seed.version,
            nodeId: targetNode.id,
            patch: { label: 'Safe label' },
            rationale: 'Run powershell -Command "whoami"',
          },
        },
      })
      expect((unsafeRationale?.result as { isError?: boolean })?.isError).toBe(true)

      const nonAgentInstructions = handleComposerMcpMessage(store, {
        jsonrpc: '2.0',
        id: 'non-agent-instr',
        method: 'tools/call',
        params: {
          name: 'propose_blueprint_edit',
          arguments: {
            blueprintId: seed.id,
            expectedVersion: seed.version,
            nodeId: targetNode.id, // trigger node, not agent
            patch: { instructions: 'Agent instructions on a trigger node' },
            rationale: 'Should be rejected for non-agent node',
          },
        },
      })
      expect((nonAgentInstructions?.result as { isError?: boolean })?.isError).toBe(true)

      const longLabel = handleComposerMcpMessage(store, {
        jsonrpc: '2.0',
        id: 'long-label',
        method: 'tools/call',
        params: {
          name: 'propose_blueprint_edit',
          arguments: {
            blueprintId: seed.id,
            expectedVersion: seed.version,
            nodeId: targetNode.id,
            patch: { label: 'L'.repeat(245) },
            rationale: 'Exceeds 240-char HTTP label cap',
          },
        },
      })
      expect(longLabel?.error?.code).toBe(-32602)
      expect(store.listMcpProposals()).toHaveLength(0)
    } finally {
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('enforces loopback Host/Origin checks on HTTP POST /api/mcp and supports /api/mcp/proposals review endpoints', async () => {
    const dir = makeTempDir()
    const runtime = createApp(domain, { dataDirectory: dir, env: { PORT: '4174' } })
    const server = await new Promise<ReturnType<typeof runtime.app.listen>>(resolve => {
      const listening = runtime.app.listen(0, '127.0.0.1', () => resolve(listening))
    })
    const send = (method: 'GET' | 'POST', path: string, body?: unknown, headers: Record<string, string> = {}) =>
      new Promise<{ status: number; json: unknown }>((resolve, reject) => {
        const address = server.address()
        if (!address || typeof address === 'string') { reject(new Error('Expected port')); return }
        const payload = body === undefined ? '' : JSON.stringify(body)
        const req = httpRequest({
          hostname: '127.0.0.1',
          port: address.port,
          path,
          method,
          headers: {
            Host: `127.0.0.1:${runtime.configuration.port}`,
            ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }),
            ...headers,
          },
        }, res => {
          let raw = ''
          res.on('data', chunk => { raw += chunk })
          res.on('end', () => {
            try { resolve({ status: res.statusCode ?? 0, json: raw ? JSON.parse(raw) : undefined }) }
            catch { resolve({ status: res.statusCode ?? 0, json: raw }) }
          })
        })
        req.on('error', reject)
        if (payload) req.write(payload)
        req.end()
      })

    try {
      // Untrusted Origin is rejected by localBoundary.
      const badOrigin = await send('POST', '/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { Origin: 'https://evil.example' })
      expect(badOrigin.status).toBe(403)

      // Valid loopback MCP request lists tools and proposes an edit; human rejects it via HTTP review route.
      const listRes = await send('POST', '/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' })
      expect(listRes.status).toBe(200)
      const bpList = await send('POST', '/api/mcp', { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_blueprints', arguments: {} } })
      const firstBp = ((bpList.json as { result: { structuredContent: { blueprints: Array<{ id: string; version: number }> } } }).result.structuredContent.blueprints)[0]!
      const bpDetail = await send('POST', '/api/mcp', { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_blueprint', arguments: { id: firstBp.id } } })
      const firstNodeId = ((bpDetail.json as { result: { structuredContent: { blueprint: { nodes: Array<{ id: string }> } } } }).result.structuredContent.blueprint.nodes)[0]!.id

      const proposeRes = await send('POST', '/api/mcp', {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'propose_blueprint_edit',
          arguments: {
            blueprintId: firstBp.id,
            expectedVersion: firstBp.version,
            nodeId: firstNodeId,
            patch: { lane: 'Reviewed Lane' },
            rationale: 'Test proposal rejection path',
          },
        },
      })
      expect(proposeRes.status).toBe(200)
      const propId = (proposeRes.json as { result: { structuredContent: { proposal: { id: string } } } }).result.structuredContent.proposal.id

      const pending = await send('GET', '/api/mcp/proposals?status=pending')
      expect(pending.status).toBe(200)
      expect((pending.json as { proposals: Array<{ id: string }> }).proposals.some(p => p.id === propId)).toBe(true)

      const rejected = await send('POST', `/api/mcp/proposals/${propId}/decide`, { decision: 'reject', note: 'Keep original lane' })
      expect(rejected.status).toBe(200)
      expect((rejected.json as { proposal: { status: string } }).proposal.status).toBe('rejected')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      await runtime.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
