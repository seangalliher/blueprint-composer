import { describe, expect, it, vi } from 'vitest'
import {
  AGENT365_COMPATIBILITY, agentReferenceKey, agentVersionPinSchema, createSampleAgentInventoryFixture, projectAgentInventory,
  sampleAgentInventorySourceIds, validateAgentInventoryFixture, type AgentInventoryAccessContext,
  buildAgentReuseIndex, compareAgentReuseAlternatives, createSampleAgentReuseRequirements, recommendAgentReuse,
} from './agent-inventory.js'

const now = '2026-09-11T12:00:00.000Z'
function access(): AgentInventoryAccessContext {
  return { workspaceId: 'workspace', processId: 'process', principal: { id: 'human', kind: 'human', authentication: 'isolated-local' }, sourceIds: sampleAgentInventorySourceIds() }
}

describe('sanitized offline Agent 365 inventory', () => {
  it('keeps package, application, manifest, element, identity and runtime references distinct despite duplicate names', () => {
    const fixture = createSampleAgentInventoryFixture()
    const view = projectAgentInventory([fixture], access(), now)
    expect(view.state).toBe('available')
    expect(view.agents).toHaveLength(2)
    const first = view.agents[0]
    expect(first.name).toBe(view.agents[1].name)
    expect(first.pin).toMatchObject({ reference: { packageId: 'fixture:package-one', sourceId: 'fixture:agent-one' }, applicationId: 'fixture:application-one', manifestId: 'fixture:manifest-one', manifestVersion: '2.0', agentIdentity: { id: 'fixture:identity-one' }, runtimeIdentity: { id: 'fixture:runtime-one' } })
    expect(agentVersionPinSchema.parse(first.pin)).toEqual(first.pin)
    expect(agentReferenceKey(first.pin.reference)).not.toBe(agentReferenceKey(view.agents[1].pin.reference))
    expect(view.callability).toBe('unverified')
    expect(AGENT365_COMPATIBILITY).toMatchObject({ tenantValidated: false, adapter: 'unconfigured', fixtureCallsExternalServices: false })
  })

  it('does not merge equal element IDs across packages or tenants', () => {
    const fixture = createSampleAgentInventoryFixture()
    fixture.packages.push({ ...structuredClone(fixture.packages[0]), id: 'fixture:package-two' })
    const otherTenant = { ...structuredClone(fixture), id: 'other-inventory', tenantId: 'fixture:tenant-beta' }
    const view = projectAgentInventory([fixture, otherTenant], access(), now)
    expect(new Set(view.agents.map(agent => agentReferenceKey(agent.pin.reference))).size).toBe(8)
  })

  it.each(['principal', 'credentials', 'allowedUsersAndGroups', 'endpoint', 'unknown'])('rejects unknown or identity-bearing root fields: %s', key => {
    expect(() => validateAgentInventoryFixture({ ...createSampleAgentInventoryFixture(), [key]: 'forbidden' })).toThrow('INVALID_FIXTURE')
  })

  it.each(['https://example.org/agent', 'owner@example.org', '<script>run()</script>', 'Bearer hidden', 'password hidden', 'C:\\private'])('rejects unsanitized metadata: %s', value => {
    const fixture = createSampleAgentInventoryFixture()
    fixture.packages[0].elements[0].description = value
    expect(() => validateAgentInventoryFixture(fixture)).toThrow('INVALID_FIXTURE')
  })

  it('rejects raw tenant identifiers, duplicate identities, excessive payloads and impossible evidence dates', () => {
    const fixture = createSampleAgentInventoryFixture()
    expect(() => validateAgentInventoryFixture({ ...fixture, tenantId: '00000000-0000-4000-8000-000000000001' })).toThrow('INVALID_FIXTURE')
    expect(() => validateAgentInventoryFixture({ ...fixture, packages: [fixture.packages[0], fixture.packages[0]] })).toThrow('INVALID_FIXTURE')
    expect(() => validateAgentInventoryFixture(' '.repeat(1_048_577))).toThrow('INVALID_FIXTURE')
    fixture.packages[0].elements[0].capabilities[0].evidence.observedAt = fixture.validUntil
    expect(() => validateAgentInventoryFixture(fixture)).toThrow('INVALID_FIXTURE')
  })

  it('rejects duplicate JSON keys, serializers, getters and non-JSON values without executing supplied code', () => {
    const fixture = createSampleAgentInventoryFixture()
    const serialized = JSON.stringify(fixture)
    expect(() => validateAgentInventoryFixture(serialized.replace('"workspaceId":"workspace"', '"workspaceId":"other","workspaceId":"workspace"'))).toThrow('INVALID_FIXTURE')
    const hook = vi.fn(() => fixture)
    expect(() => validateAgentInventoryFixture({ ...fixture, toJSON: hook })).toThrow('INVALID_FIXTURE')
    const accessor = { ...fixture }
    Object.defineProperty(accessor, 'packages', { enumerable: true, get: hook })
    expect(() => validateAgentInventoryFixture(accessor)).toThrow('INVALID_FIXTURE')
    expect(() => validateAgentInventoryFixture({ ...fixture, unexpected: undefined })).toThrow('INVALID_FIXTURE')
    expect(hook).not.toHaveBeenCalled()
    fixture.packages[0].elements[0].capabilities[0].quality!.score = Number.NaN
    expect(() => validateAgentInventoryFixture(fixture)).toThrow('INVALID_FIXTURE')
  })

  it('filters workspace, root, package and element permissions before returning searchable metadata', () => {
    const fixture = createSampleAgentInventoryFixture()
    expect(projectAgentInventory([{ ...fixture, workspaceId: 'other' }], access(), now).agents).toEqual([])
    for (const removed of ['fixture:inventory-source', 'fixture:package-access']) {
      expect(projectAgentInventory([fixture], { ...access(), sourceIds: access().sourceIds.filter(id => id !== removed) }, now).agents).toEqual([])
    }
    const restricted = { ...access(), sourceIds: access().sourceIds.filter(id => id !== 'fixture:agent-access-one') }
    const view = projectAgentInventory([fixture], restricted, now)
    expect(view.agents.map(agent => agent.pin.reference.sourceId)).toEqual(['fixture:agent-two'])
    expect(JSON.stringify(view)).not.toContain('fixture:agent-one')
    fixture.packages[0].elements[1].access = 'denied'
    expect(projectAgentInventory([fixture], restricted, now).agents).toEqual([])
    fixture.packages[0].access = 'unknown'
    expect(projectAgentInventory([fixture], access(), now).agents).toEqual([])
  })

  it('redacts owner and capability evidence unless all relevant source and resource grants exist', () => {
    for (const removed of ['fixture:owner-access', 'fixture:evidence-access', 'fixture:tool-access', 'fixture:knowledge-access']) {
      const view = projectAgentInventory([createSampleAgentInventoryFixture()], { ...access(), sourceIds: access().sourceIds.filter(id => id !== removed) }, now)
      if (removed === 'fixture:owner-access') expect(view.agents.every(agent => agent.owner === null)).toBe(true)
      else expect(view.agents.every(agent => !agent.capabilities.length)).toBe(true)
      expect(JSON.stringify(view)).not.toContain(removed)
    }
  })

  it('reports stale, partial and denied observations explicitly without falling back to old inventory', () => {
    const fixture = createSampleAgentInventoryFixture()
    expect(projectAgentInventory([fixture], access(), fixture.validUntil).state).toBe('stale')
    const partial = { ...fixture, id: 'partial', sequence: 2, retrieval: { status: 'partial' as const, pagesRead: 1, totalPages: 2 }, packages: [] }
    expect(projectAgentInventory([fixture, partial], access(), now)).toMatchObject({ state: 'partial', agents: [] })
    const denied = { ...partial, id: 'denied', sequence: 3, retrieval: { status: 'denied' as const, pagesRead: 0, totalPages: null } }
    expect(projectAgentInventory([fixture, partial, denied], access(), now)).toMatchObject({ state: 'denied', agents: [] })
    expect(() => validateAgentInventoryFixture({ ...denied, packages: fixture.packages })).toThrow('INVALID_FIXTURE')
    expect(() => validateAgentInventoryFixture({ ...fixture, retrieval: { status: 'complete', pagesRead: 1, totalPages: 2 } })).toThrow('INVALID_FIXTURE')
  })

  it('preserves an inline node as inline metadata without inventing persistent identity', () => {
    const fixture = createSampleAgentInventoryFixture()
    fixture.packages[0].elements[0] = { ...fixture.packages[0].elements[0], kind: 'inlineWorkflowNode', agentIdentity: null, runtimeIdentity: null }
    const view = projectAgentInventory([fixture], access(), now)
    expect(view.agents[0].pin).toMatchObject({ reference: { entityKind: 'inlineWorkflowNode' }, agentIdentity: null, runtimeIdentity: null })
    view.agents[0].name = 'Changed returned copy'
    expect(fixture.packages[0].elements[0].displayName).toBe('Synthetic review agent')
  })
})

describe('evidence-based persistent agent reuse', () => {
  it('ranks verified capability ahead of self-description without asserting callability or native binding', () => {
    const result = recommendAgentReuse([createSampleAgentInventoryFixture()], access(), createSampleAgentReuseRequirements(), now)
    expect(result.status).toBe('eligible-proposals')
    expect(result.candidates[0]).toMatchObject({ state: 'eligible-proposal', score: 100, matchBasis: 'verified-capability', evidenceConfidence: 0.9, canPropose: true, bindingAllowed: false, callability: 'unverified' })
    expect(result.candidates[0].matches).toEqual(['tasks', 'domains', 'inputs', 'outputs', 'tools', 'knowledge', 'quality'])
    expect(result.candidates[0].evidence?.observedAt).toBe(now)
    expect(result.candidates[1]).toMatchObject({ state: 'needs-validation', score: 0, matchBasis: 'self-description', evidenceConfidence: null, canPropose: false })
    expect(result.bindingAllowed).toBe(false)
  })

  it('never indexes or scores an inaccessible agent, including distinct hidden metadata and quality', () => {
    const fixture = createSampleAgentInventoryFixture()
    const context = { ...access(), sourceIds: access().sourceIds.filter(id => id !== 'fixture:agent-access-one') }
    const before = recommendAgentReuse([fixture], context, createSampleAgentReuseRequirements(), now)
    const indexed = buildAgentReuseIndex([fixture], context, now)
    expect(indexed.size).toBe(1)
    expect([...indexed.values()][0].pin.reference.sourceId).toBe('fixture:agent-two')
    fixture.packages[0].elements[0].displayName = 'Hidden-name-canary'
    fixture.packages[0].elements[0].capabilities[0].quality!.score = 1
    fixture.packages[0].elements[0].capabilities[0].tasks = ['another-hidden-task']
    expect(recommendAgentReuse([fixture], context, createSampleAgentReuseRequirements(), now)).toEqual(before)
    expect(JSON.stringify(before)).not.toContain('fixture:agent-one')
  })

  it.each(['tasks', 'domains', 'inputs', 'outputs'] as const)('treats a verified %s mismatch as incompatible even when description claims a match', dimension => {
    const fixture = createSampleAgentInventoryFixture()
    fixture.packages[0].elements[0].capabilities[0][dimension] = ['incompatible']
    fixture.packages[0].elements[0].description = 'Review operations case-v1 brief-v1 perfectly.'
    const result = recommendAgentReuse([fixture], access(), createSampleAgentReuseRequirements(), now)
    const candidate = result.candidates.find(entry => entry.agent.pin.reference.sourceId === 'fixture:agent-one')!
    expect(candidate).toMatchObject({ state: 'incompatible', canPropose: false, bindingAllowed: false })
    expect(candidate.gaps).toContain(`${dimension}-mismatch`)
  })

  it.each(['tools', 'knowledge'] as const)('requires exact %s matches with resource permissions', dimension => {
    const fixture = createSampleAgentInventoryFixture()
    fixture.packages[0].elements[0].capabilities[0][dimension] = []
    expect(recommendAgentReuse([fixture], access(), createSampleAgentReuseRequirements(), now).candidates.find(entry => entry.agent.pin.reference.sourceId === 'fixture:agent-one')?.state).toBe('incompatible')
  })

  it('requires comparable quality, matching versions, sufficient confidence, fresh evidence and complete inventory', () => {
    const cases = [
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.packages[0].elements[0].capabilities[0].quality!.context = 'different-context' },
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.packages[0].elements[0].capabilities[0].evidence.sourceVersion = 'old' },
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.packages[0].elements[0].capabilities[0].evidence.capabilityVersion = 'old' },
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.packages[0].elements[0].capabilities[0].evidence.confidence = 0.2 },
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.packages[0].elements[0].capabilities[0].evidence.validUntil = now },
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.retrieval = { status: 'partial', pagesRead: 1, totalPages: 2 } },
    ]
    for (const alter of cases) {
      const fixture = createSampleAgentInventoryFixture()
      alter(fixture)
      const candidate = recommendAgentReuse([fixture], access(), createSampleAgentReuseRequirements(), now).candidates.find(entry => entry.agent.pin.reference.sourceId === 'fixture:agent-one')!
      expect(candidate).toMatchObject({ state: 'needs-validation', canPropose: false })
    }
  })

  it('never proposes blocked, retired, inline-only, unsupported-host or failed-quality candidates', () => {
    const cases = [
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.packages[0].blocked = true },
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.packages[0].elements[0].lifecycle = 'retired' },
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.packages[0].elements[0].kind = 'inlineWorkflowNode' },
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.packages[0].supportedHosts = ['different-host'] },
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.packages[0].elements[0].capabilities[0].quality!.score = 0.1 },
      (fixture: ReturnType<typeof createSampleAgentInventoryFixture>) => { fixture.packages[0].elements[0].capabilities[0].evidence.assessment = 'fail' },
    ]
    for (const alter of cases) {
      const fixture = createSampleAgentInventoryFixture()
      alter(fixture)
      const candidate = recommendAgentReuse([fixture], access(), createSampleAgentReuseRequirements(), now).candidates.find(entry => entry.agent.pin.reference.sourceId === 'fixture:agent-one')!
      expect(['blocked', 'incompatible']).toContain(candidate.state)
      expect(candidate.canPropose).toBe(false)
      expect(candidate.bindingAllowed).toBe(false)
    }
  })

  it('does not synthesize a complete capability by merging incompatible profiles', () => {
    const fixture = createSampleAgentInventoryFixture()
    const capability = fixture.packages[0].elements[0].capabilities[0]
    const second = { ...structuredClone(capability), id: 'fixture:other-profile', inputs: ['wrong-input'] }
    capability.outputs = ['wrong-output']
    fixture.packages[0].elements[0].capabilities.push(second)
    expect(recommendAgentReuse([fixture], access(), createSampleAgentReuseRequirements(), now).candidates.every(candidate => !candidate.canPropose)).toBe(true)
  })

  it('drops conflicting identities before indexing and exposes empty or uncertain shortlists without fallback binding', () => {
    const fixture = createSampleAgentInventoryFixture()
    const duplicate = { ...structuredClone(fixture), id: 'conflicting-source', accessSourceId: 'other-source' }
    expect(buildAgentReuseIndex([fixture, duplicate], { ...access(), sourceIds: [...access().sourceIds, 'other-source'] }, now).size).toBe(0)
    expect(recommendAgentReuse([], access(), createSampleAgentReuseRequirements(), now)).toMatchObject({ status: 'no-eligible-match', candidates: [], inventory: { state: 'unconfigured' } })
    expect(recommendAgentReuse([fixture], access(), createSampleAgentReuseRequirements(), fixture.validUntil).status).toBe('needs-validation')
    expect(compareAgentReuseAlternatives().map(alternative => alternative.kind)).toEqual(['existing-agent', 'deterministic', 'human', 'inline', 'new-agent-proposal'])
    expect(compareAgentReuseAlternatives().every(alternative => alternative.automaticAction === false && alternative.tradeoffs.length > 0)).toBe(true)
  })
})