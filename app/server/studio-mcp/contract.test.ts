import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DetailedApiError } from '../errors.js'
import { assertUsedToolsUnchanged, compareContracts, contractFingerprint, loadLatestSnapshot, saveSnapshot, shapeOf, snapshotTool, toolFingerprint, type ContractSnapshot } from './contract.js'
import type { ToolDescriptor } from './policy.js'

const tool = (name: string, extra: Partial<ToolDescriptor> = {}): ToolDescriptor => ({ name, description: `${name} tool`, inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['read', 'write'] } } }, ...extra })

const directories: string[] = []
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

describe('studio contract', () => {
  it('fingerprints a tool independent of property order and sensitive to every contract field', () => {
    const base = tool('manage_agents')
    const reordered: ToolDescriptor = { inputSchema: { properties: { action: { enum: ['read', 'write'], type: 'string' } }, type: 'object' }, description: 'manage_agents tool', name: 'manage_agents' }
    expect(toolFingerprint(reordered)).toBe(toolFingerprint(base))
    for (const changed of [
      tool('manage_agents', { description: 'different' }),
      tool('manage_agents', { inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['read', 'write', 'delete'] } } } }),
      tool('manage_agents', { annotations: { readOnlyHint: true } }),
      tool('manage_agents', { outputSchema: { type: 'object' } }),
    ]) expect(toolFingerprint(changed)).not.toBe(toolFingerprint(base))
  })

  it('fingerprints a whole contract independent of tool order', () => {
    expect(contractFingerprint([tool('a'), tool('b')])).toBe(contractFingerprint([tool('b'), tool('a')]))
    expect(contractFingerprint([tool('a'), tool('b')])).not.toBe(contractFingerprint([tool('a')]))
  })

  it('compares contracts and fails closed only for tools the release uses', () => {
    const before = [tool('manage_agents'), tool('manage_workflows'), tool('get_consumption')].map(snapshotTool)
    const live = [tool('manage_agents'), tool('manage_workflows', { description: 'changed' }), tool('new_tool')]
    expect(compareContracts(before, live)).toEqual({ added: ['new_tool'], removed: ['get_consumption'], changed: ['manage_workflows'] })
    const drift = (used: string[]) => {
      try {
        assertUsedToolsUnchanged(before, live, used)
      } catch (error) {
        return error
      }
      return undefined
    }
    expect(drift(['manage_agents'])).toBeUndefined()
    expect(drift(['manage_workflows'])).toBeInstanceOf(DetailedApiError)
    expect(drift(['manage_workflows'])).toMatchObject({ code: 'STUDIO_CONTRACT_CHANGED', detail: expect.stringContaining('manage_workflows') })
    expect(drift(['get_consumption'])).toMatchObject({ code: 'STUDIO_CONTRACT_CHANGED', detail: expect.stringContaining('get_consumption') })
    expect(drift(['new_tool'])).toMatchObject({ code: 'STUDIO_CONTRACT_CHANGED', detail: expect.stringContaining('new_tool') })
  })

  it('records a result structure without any value', () => {
    expect(shapeOf({ name: 'Secret Agent', count: 3, ok: true, nothing: null, items: [{ id: 'x' }, { id: 'y' }], nested: { deep: { deeper: { deepest: { gone: 1 } } } } }))
      .toEqual({ name: 'string', count: 'number', ok: 'boolean', nothing: 'null', items: [{ id: 'string' }, 'length 2'], nested: { deep: { deeper: { deepest: 'object' } } } })
    expect(JSON.stringify(shapeOf({ token: 'abc123', list: ['abc123'] }))).not.toContain('abc123')
    expect(shapeOf([])).toBe('array')
    expect(shapeOf('text')).toBe('string')
  })

  it('saves and reloads the latest snapshot without overwriting an earlier one', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pbc-contract-'))
    directories.push(directory)
    const make = (capturedAt: string): ContractSnapshot => ({
      schemaVersion: 1, capturedAt, bridge: { version: '1.0.2' }, ring: 'prod', localTools: [], onlineTools: [snapshotTool(tool('manage_agents'))], calls: [], fingerprint: 'f',
    })
    expect(await loadLatestSnapshot(directory)).toBeUndefined()
    const first = await saveSnapshot(directory, make('2026-11-04T10:00:00.000Z'))
    const second = await saveSnapshot(directory, make('2026-11-04T11:00:00.000Z'))
    expect(first).not.toBe(second)
    expect(JSON.parse(await readFile(first, 'utf8')).capturedAt).toBe('2026-11-04T10:00:00.000Z')
    expect((await loadLatestSnapshot(directory))?.capturedAt).toBe('2026-11-04T11:00:00.000Z')
    await expect(saveSnapshot(directory, make('2026-11-04T11:00:00.000Z'))).rejects.toThrow()
    expect(await loadLatestSnapshot(join(directory, 'missing'))).toBeUndefined()
  })
})
