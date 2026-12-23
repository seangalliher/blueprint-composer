import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BlueprintStore } from '../store.js'
import { testBlueprint } from '../test-fixtures.js'
import type { ProvisioningOperation } from './schemas.js'

const operation = (overrides: Partial<ProvisioningOperation> = {}): ProvisioningOperation => ({
  id: 'operation-1', planHash: 'a'.repeat(64), provider: 'pac', request: { name: 'Composer Sandbox', type: 'Sandbox', region: 'unitedstates', currency: 'USD', language: 'English' },
  providerIdentity: { account: 'maker@example.test', tenantId: '00000000-0000-4000-8000-000000000001', objectId: '00000000-0000-4000-8000-0000000000a1' },
  composerIdentity: { account: 'maker@example.test', tenantId: '00000000-0000-4000-8000-000000000001' }, hintEnvironmentIds: [],
  state: 'submitted', startedAt: '2026-12-20T12:00:00.000Z', updatedAt: '2026-12-20T12:00:05.000Z', note: 'Waiting.', ...overrides,
})

describe('what is kept about creating an environment (#109)', () => {
  let directory: string
  let stores: BlueprintStore[]

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'pbc-provisioning-store-'))
    stores = []
  })
  afterEach(() => {
    for (const store of stores) store.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const open = () => {
    const store = new BlueprintStore(directory, [testBlueprint()])
    stores.push(store)
    return store
  }

  it('keeps an operation and what became of it across a restart, newest first', () => {
    const first = open()
    first.saveProvisioningOperation(operation())
    first.saveProvisioningOperation(operation({ id: 'operation-2', startedAt: '2026-12-20T13:00:00.000Z', updatedAt: '2026-12-20T13:00:00.000Z', state: 'refused', providerOutput: 'No capacity.' }))
    first.saveProvisioningOperation(operation({ state: 'available', environmentId: '44444444-4444-4444-8444-444444444444', correlation: 'id', hintEnvironmentIds: ['44444444-4444-4444-8444-444444444444'] }))
    first.close()
    stores.length = 0

    const second = open()
    expect(second.getProvisioningOperation('operation-1')).toMatchObject({
      state: 'available', environmentId: '44444444-4444-4444-8444-444444444444', correlation: 'id', hintEnvironmentIds: ['44444444-4444-4444-8444-444444444444'],
      providerIdentity: { account: 'maker@example.test', tenantId: '00000000-0000-4000-8000-000000000001' }, composerIdentity: { account: 'maker@example.test' },
    })
    expect(second.listProvisioningOperations(10).map(entry => entry.id)).toEqual(['operation-2', 'operation-1'])
    expect(second.listProvisioningOperations(1).map(entry => entry.id)).toEqual(['operation-2'])
    expect(second.getProvisioningOperation('missing')).toBeUndefined()
  })

  it('refuses to keep a record that is not a valid operation', () => {
    const store = open()
    expect(() => store.saveProvisioningOperation({ ...operation(), state: 'finished' as never })).toThrow()
    expect(() => store.saveProvisioningOperation({ ...operation(), request: { ...operation().request, type: 'Production' as never } })).toThrow()
    // Who the request was sent as is what a later look is checked against, so a record without a valid tenant is not kept.
    expect(() => store.saveProvisioningOperation({ ...operation(), providerIdentity: { account: 'maker@example.test', tenantId: 'not-a-tenant' } })).toThrow()
    expect(() => store.saveProvisioningOperation({ ...operation(), hintEnvironmentIds: ['Not-A-Guid'] })).toThrow()
    expect(store.listProvisioningOperations(10)).toEqual([])
  })

  it('spends a confirmation once, also after a restart, in the record that the publish approvals use', () => {
    const first = open()
    const spend = (store: BlueprintStore) => store.consumeProvisioningApproval({ approvalHash: 'b'.repeat(64), operation: 'create-environment', key: 'pac:composer sandbox', at: '2026-12-20T12:00:00.000Z' })
    spend(first)
    expect(first.hasConsumedStudioApproval('b'.repeat(64))).toBe(true)
    expect(() => spend(first)).toThrow('already been consumed')
    first.close()
    stores.length = 0
    expect(() => spend(open())).toThrow('already been consumed')
  })
})
