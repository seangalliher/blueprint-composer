import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseRequirementDocument, validateBlueprint } from './blueprint'
import { assertPortableContent, automationRecordSchema, canonicalJson, comparePackSources, decodeProcessPack, encodeProcessPack, importProcessPack, PACK_LIMITS, PACK_SCHEMA_VERSION, parseBoundedJson, portableHash, PortableLimitError, processPackSchema, proposeAgenticVariant, requirePortablePath, sourceOperationCheck, type ProcessPack } from './process-packs'

const at = '2026-09-11T00:00:00.000Z'
function fixture(): ProcessPack {
  const blueprint = { ...parseRequirementDocument('Equipment request', '1. Check the equipment policy\n2. Record the deterministic limit'), createdAt: at, reviewStatus: 'reviewed' as const }
  return {
    schemaVersion: PACK_SCHEMA_VERSION, id: 'equipment-pack', revision: 2, createdAt: at, mode: 'standalone',
    blueprints: [blueprint],
    processes: [{
      process: { id: 'equipment-process', version: 3, name: blueprint.name, businessArea: 'Workplace', ownerRole: 'Original owner', blueprintId: blueprint.id, workflows: [], outcome: { description: 'Complete equipment requests', metric: 'Review time', direction: 'reduce' } },
      sourceIds: ['source-1'], sourceOwnership: 'local', sourceOwner: 'Original owner', overlayOwner: 'Original owner',
    }],
    sources: [{ id: 'source-1', system: 'local', artifactId: 'requirements-1', revision: '2', contentHash: `sha256:${'a'.repeat(64)}`, locator: 'requirements.json', owner: 'Original owner', rights: { read: true, reuse: true, redistribute: true, basis: 'Synthetic fixture permission' }, classification: 'internal', freshness: { state: 'current', observedAt: at, expiresAt: '2026-12-01T00:00:00.000Z' } }],
    parameters: [{ name: 'cost-center', type: 'string', required: true, binding: 'environment', sourceId: 'source-1', sourcePointer: '/costCenter' }],
    references: [{ id: 'upstream-review', sourceId: 'source-1', revision: '2', locator: 'reviews.json#/review-1', kind: 'review', authority: 'reference-only' }], extensions: {},
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('versioned portable process packs', () => {
  it('encodes exact sorted UTF-8 JSON with LF and a stable SHA-256 digest, without external calls', async () => {
    const fetch = vi.fn(() => { throw new Error('External calls forbidden') })
    vi.stubGlobal('fetch', fetch)
    expect(canonicalJson({ zebra: 1, alpha: [true, { second: 2, first: 1 }] })).toBe('{"alpha":[true,{"first":1,"second":2}],"zebra":1}\n')
    expect(await portableHash('abc')).toBe('sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    const pack = fixture()
    const encoded = encodeProcessPack(pack)
    expect(encodeProcessPack(decodeProcessPack(encoded))).toBe(encoded)
    expect(encodeProcessPack(Object.fromEntries(Object.entries(pack).reverse()))).toBe(encoded)
    expect(await portableHash(encoded)).toBe(await portableHash(encodeProcessPack(pack)))
    expect(fetch).not.toHaveBeenCalled()
  })

  it('creates new draft IDs, keeps source ownership and references, and refuses replay collisions', async () => {
    const pack = fixture()
    const original = encodeProcessPack(pack)
    const options = { namespace: 'import-1', localOwner: 'Local reviewer', importedAt: at, existingIds: [] }
    const first = await importProcessPack(original, options)
    expect(first.pack.processes[0]).toMatchObject({ sourceOwner: 'Original owner', overlayOwner: 'Local reviewer', sourceOwnership: 'local', process: { id: 'import-1-process-1', version: 1, ownerRole: 'Local reviewer', workflows: [] } })
    expect(first.pack.blueprints[0]).toMatchObject({ id: 'import-1-blueprint-1', reviewStatus: 'draft', version: 1 })
    expect(first.pack.blueprints[0].nodes.map(node => node.id)).not.toEqual(pack.blueprints[0].nodes.map(node => node.id))
    expect(validateBlueprint(first.pack.blueprints[0])).toEqual({ valid: true, errors: [] })
    expect(first.pack.sources).toEqual(pack.sources)
    expect(first.pack.references).toEqual(pack.references)
    expect(first.authority).toBe('draft-only')
    expect(first.lineage.hash).toBe(await portableHash(original))
    expect(encodeProcessPack(pack)).toBe(original)
    expect(await importProcessPack(original, options)).toEqual(first)
    await expect(importProcessPack(original, { ...options, existingIds: ['import-1-blueprint-1'] })).rejects.toThrow('collision')
    await expect(importProcessPack(original, { ...options, namespace: '../replace' })).rejects.toThrow()
  })

  it('preserves external authority in read-only coexistence; outages do not block independent work', async () => {
    const pack = fixture()
    pack.mode = 'coexist'
    pack.sources[0].system = 'bpm'
    pack.sources[0].freshness.state = 'unavailable'
    pack.processes[0].sourceOwnership = 'external'
    const imported = await importProcessPack(encodeProcessPack(pack), { namespace: 'coexist-1', localOwner: 'Overlay owner', importedAt: at, existingIds: [] })
    expect(imported.pack.mode).toBe('coexist')
    expect(imported.pack.processes[0].sourceOwnership).toBe('external')
    expect(sourceOperationCheck(pack.sources, [], at)).toEqual({ allowed: true, reasons: [] })
    expect(sourceOperationCheck(pack.sources, ['source-1'], at).allowed).toBe(false)
    expect(sourceOperationCheck(pack.sources, ['source-1'], at, false).allowed).toBe(true)
    expect(sourceOperationCheck(pack.sources, ['missing'], at, false).allowed).toBe(false)
    pack.sources[0].freshness.state = 'revoked'
    expect(sourceOperationCheck(pack.sources, ['source-1'], at, false).allowed).toBe(false)
    expect(() => encodeProcessPack(pack)).toThrow('revoked')
  })

  it('reports source changes, deletions and ownership/revision conflicts without mutating either snapshot', () => {
    const previous = fixture().sources
    const next = structuredClone(previous)
    next[0].contentHash = `sha256:${'b'.repeat(64)}`
    expect(comparePackSources(previous, next).changes[0].kind).toBe('revision-conflict')
    next[0].revision = '3'
    expect(comparePackSources(previous, next)).toMatchObject({ action: 'proposal-only', reviewRequired: true, changes: [{ sourceId: 'source-1', kind: 'changed' }] })
    next[0].owner = 'Different owner'
    expect(comparePackSources(previous, next).changes[0].kind).toBe('ownership-conflict')
    expect(comparePackSources(previous, []).changes[0].kind).toBe('missing')
    expect(comparePackSources(previous, previous).reviewRequired).toBe(false)
    expect(previous[0].owner).toBe('Original owner')
  })

  it.each(['schema', 'extension', 'duplicate', 'dependency', 'rights', 'classification', 'traversal', 'secret', 'binding', 'approval'] as const)('rejects unsafe %s content', kind => {
    const pack = fixture()
    const input: Record<string, unknown> = pack as unknown as Record<string, unknown>
    if (kind === 'schema') input.schemaVersion = 'pbc.process-pack/v2'
    if (kind === 'extension') input.extensions = { 'x-unknown-v1': {} }
    if (kind === 'duplicate') pack.blueprints.push(pack.blueprints[0])
    if (kind === 'dependency') pack.processes[0].sourceIds.push('missing')
    if (kind === 'rights') pack.sources[0].rights.redistribute = false
    if (kind === 'classification') pack.sources[0].classification = 'unknown'
    if (kind === 'traversal') pack.sources[0].locator = '../requirements.json'
    if (kind === 'secret') pack.blueprints[0].summary = 'Authorization: Bearer synthetic-secret-token'
    if (kind === 'binding') input.parameters = [{ ...pack.parameters[0], defaultValue: 'environment-specific' }]
    if (kind === 'approval') input.references = [{ ...pack.references[0], authority: 'approved' }]
    expect(() => encodeProcessPack(input)).toThrow()
  })

  it.each([
    '../a.json', 'folder/./a.json', 'folder//a.json', '/a.json', 'C:/a.json', 'folder\\a.json',
    'a#../b', 'a#..', 'a#./b', 'a#/../b', 'a#/step/../b', 'a#/step/./b', 'a#fragment',
    'a#/bad~', 'a#/bad~2', 'a#/%2e%2e/b', 'a#/a%2fb', 'a%2f..%2fb.json', 'a#/#/b',
  ])('rejects unsafe path or JSON Pointer fragment without normalization: %s', value => {
    expect(() => requirePortablePath(value)).toThrow('Unsafe portable path')
    const pack = fixture()
    pack.sources[0].locator = value
    expect(() => encodeProcessPack(pack)).toThrow('Unsafe portable path')
    pack.sources[0].locator = 'requirements.json'
    pack.references[0].locator = value
    expect(() => encodeProcessPack(pack)).toThrow('Unsafe portable path')
  })

  it.each(['a.json', 'a.json#', 'a.json#/', 'folder/a.json#/nodes/a~1b', 'a.json#/a~0b/0', 'a.json#/a~01b', 'a.json#/a//b'])('preserves a portable locator and its inert JSON Pointer exactly: %s', value => {
    expect(() => requirePortablePath(value)).not.toThrow()
    const pack = fixture()
    pack.sources[0].locator = value
    pack.references[0].locator = value
    const decoded = decodeProcessPack(encodeProcessPack(pack))
    expect(decoded.sources[0].locator).toBe(value)
    expect(decoded.references[0].locator).toBe(value)
  })

  it.each([
    { parameters: { token1: { type: 'String', value: 'CANARY-unredacted' } } },
    { parameters: { token1: { type: 'String', vendor: { unknown: ['CANARY-unredacted'] } } } },
    { parameters: { privateKey: { type: 'String', value: 'CANARY-unredacted' } } },
    { parameters: { hmac: { type: 'String', value: 'CANARY-unredacted' } } },
    { parameters: { signature2: { type: 'String', value: 'CANARY-unredacted' } } },
    { properties: { hmacSignature: '0123456789abcdef'.repeat(4) } },
    { vendor: { 'private.keyHint': 'CANARY-unredacted', 'private key': 'CANARY-unredacted' } },
    { vendor: { serviceHMACValue: 'CANARY-unredacted' } },
    { authorization2: 'CANARY-unredacted' },
    { authenticationContext: 'CANARY-unredacted' },
    { cookies: 'CANARY-unredacted' },
    { sig2: 'CANARY-unredacted' },
    { signal: 'CANARY-unredacted' },
    { properties: { accessTokenHint: 'CANARY-unredacted' } },
    { properties: { credentialPayload: { type: 'Object', unknown: { value: 'CANARY-unredacted' } } } },
    { vendor: { properties: { apiKeyHint: { type: 'string', examples: ['CANARY-unredacted'] } } } },
    { properties: { passwordHint: { type: 'CANARY-unredacted' } } },
    { vendor: { properties: { 'api.keyHint': { type: 'string', value: 'CANARY-unredacted' } } } },
    { vendor: { 'api key': 'CANARY-unredacted' } },
    { tokenCount: 'CANARY-unredacted' },
    { accessTokenHint: 123456 },
  ])('rejects secretish fields independently of the automation sanitizer: %j', unsafe => {
    const pack = fixture()
    pack.extensions['x-pbc-automation-v1'] = [{
      schemaVersion: 'pbc.automation/v1', adapterVersion: '1.0.0', sourceId: 'source-1', blueprintId: pack.blueprints[0].id,
      format: 'logic-apps-definition', workflowKind: 'unspecified',
      definition: { $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#', ...unsafe }, envelope: {},
      constructs: [{ pointer: '/actions/Review', category: 'action', type: 'Compose', status: 'opaque', reason: 'Inert fixture' }],
      dependencies: [], redactions: [], executable: false, targetBlockers: ['Fixture only'],
    }]
    expect(() => encodeProcessPack(pack)).toThrow('sensitive')
    expect(() => decodeProcessPack(canonicalJson(pack))).toThrow('sensitive')
  })

  it('allows numeric token metrics, redacted declaration types and secret binding enums without exempting their other contents', () => {
    expect(() => assertPortableContent({
      tokenCount: 100, 'token-count': 12, token_count: 8, maxTokens: 1024, maxOutputTokens: 256, inputTokens: 128,
      assignment: 'ordinary-input', design: 'review',
      parameters: { token1: { type: 'String', value: '[redacted]', vendor: { nested: [null, '[redacted]'] } } },
      properties: { apiKeyHint: { type: 'string', value: { $pbcParameter: 'key-binding' } } },
      binding: 'secret', type: 'string', enum: ['secret', 'input', 'environment'],
    })).not.toThrow()
    const pack = fixture()
    pack.parameters[0].binding = 'secret'
    expect(decodeProcessPack(encodeProcessPack(pack)).parameters[0].binding).toBe('secret')
    expect(() => assertPortableContent({ tokenCount: { value: 'CANARY-unredacted' } })).toThrow('sensitive')
    expect(() => assertPortableContent({ apiKeyHint: { type: 'String', unknown: '[redacted]' } })).toThrow('sensitive')
  })

  it('rejects malformed, duplicate decoded keys, prototype injection, large, deep and non-JSON data', () => {
    for (const input of ['{"same":1,"sa\\u006de":2}', '{"__proto__":{"polluted":true}}', '{"constructor":1}', '{"a":1,}', '[1,]', '1e999', '9007199254740993', '"\\ud800"', '\ufeff{}']) expect(() => parseBoundedJson(input)).toThrow()
    expect(() => parseBoundedJson('['.repeat(PACK_LIMITS.depth + 1) + '0' + ']'.repeat(PACK_LIMITS.depth + 1))).toThrow('depth')
    expect(() => parseBoundedJson(' '.repeat(PACK_LIMITS.bytes + 1))).toThrow('2 MiB')
    expect(() => canonicalJson({ value: undefined })).toThrow('JSON')
    expect(() => canonicalJson(new Date())).toThrow('plain')
    const getter = vi.fn()
    expect(() => canonicalJson(Object.defineProperty({}, 'value', { enumerable: true, get: getter }))).toThrow('accessor')
    expect(getter).not.toHaveBeenCalled()
    expect({}).not.toHaveProperty('polluted')
  })

  it('bounds canonical encoding incrementally and refuses original pack/node identity collisions', async () => {
    expect(() => canonicalJson(Array.from({ length: 100 }, () => 'x'.repeat(100000)))).toThrow('2 MiB')
    const pack = fixture()
    pack.id = 'collision-pack'
    await expect(importProcessPack(encodeProcessPack(pack), { namespace: 'collision', localOwner: 'New owner', importedAt: at, existingIds: [] })).rejects.toThrow('collision')
    const original = fixture()
    const blueprint = original.blueprints[0]
    const priorId = blueprint.nodes[0].id
    blueprint.nodes[0].id = 'collision-blueprint-1-node-1'
    blueprint.edges = blueprint.edges.map(edge => ({ ...edge, from: edge.from === priorId ? blueprint.nodes[0].id : edge.from }))
    await expect(importProcessPack(encodeProcessPack(original), { namespace: 'collision', localOwner: 'New owner', importedAt: at, existingIds: [] })).rejects.toThrow('collision')
  })

  it('aligns parameter and dependency schema bounds while retaining coded aggregate payload limits', () => {
    const pack = fixture()
    const parameters = Array.from({ length: PACK_LIMITS.parameters }, (_, index) => ({ ...pack.parameters[0], name: `parameter-${index}`, sourcePointer: `/literal/${index}` }))
    expect(PACK_LIMITS.parameters).toBe(4000)
    expect(processPackSchema.parse({ ...pack, parameters }).parameters).toHaveLength(4000)
    expect(processPackSchema.safeParse({ ...pack, parameters: [...parameters, { ...parameters[0], name: 'too-many' }] }).success).toBe(false)
    const dependencies = parameters.map(parameter => ({ pointer: parameter.sourcePointer, kind: 'parameter' as const, resolved: false as const }))
    expect(automationRecordSchema.shape.dependencies.parse(dependencies)).toHaveLength(4000)
    expect(automationRecordSchema.shape.dependencies.safeParse([...dependencies, dependencies[0]]).success).toBe(false)
    expect(() => encodeProcessPack({ ...pack, parameters })).toThrow(PortableLimitError)
    expect(() => encodeProcessPack({ ...pack, parameters: Array.from({ length: PACK_LIMITS.parameters + 1 }, () => null) })).toThrow(expect.objectContaining({ code: 'PACK_PARAMETER_LIMIT' }))
    expect(() => encodeProcessPack({ ...pack, parameters: [{ ...pack.parameters[0], sourcePointer: `/${'a'.repeat(1000)}` }] })).toThrow(expect.objectContaining({ code: 'PACK_SCHEMA_LIMIT' }))
    expect(() => canonicalJson(Array.from({ length: PACK_LIMITS.values + 1 }, () => null))).toThrow(expect.objectContaining({ code: 'PACK_VALUE_LIMIT' }))
    expect(() => parseBoundedJson(' '.repeat(PACK_LIMITS.bytes + 1))).toThrow(expect.objectContaining({ code: 'PACK_BYTE_LIMIT' }))
  })

  it('adds one bounded advisory proposal while retaining every deterministic node and approval branch', async () => {
    const blueprint = fixture().blueprints[0]
    const before = canonicalJson(blueprint)
    const afterNodeId = blueprint.nodes.find(node => node.kind === 'rule')!.id
    const proposalOptions = { variantId: 'review-variant', expectedBaselineHash: await portableHash(before), afterNodeId, purpose: 'explain-exceptions' as const, createdAt: at }
    const proposal = await proposeAgenticVariant(blueprint, proposalOptions)
    expect(proposal.variant.reviewStatus).toBe('draft')
    expect(proposal.diff.addedNodes).toHaveLength(1)
    expect(proposal.diff.removedNodeIds).toEqual([])
    expect(proposal.bounds).toMatchObject({ addedAgents: 1, tools: 0, requestedOutputCharacters: 4000 })
    for (const node of blueprint.nodes) expect(proposal.variant.nodes.find(candidate => candidate.id === node.id)).toEqual(node)
    for (const approval of proposal.diff.retainedApprovalIds) expect(proposal.variant.edges.filter(edge => edge.from === approval)).toEqual(blueprint.edges.filter(edge => edge.from === approval))
    expect(validateBlueprint(proposal.variant).valid).toBe(true)
    expect(canonicalJson(blueprint)).toBe(before)
    await expect(proposeAgenticVariant({ ...blueprint, summary: 'Changed revision' }, proposalOptions)).rejects.toThrow('baseline changed')
    await expect(proposeAgenticVariant(blueprint, { ...proposalOptions, afterNodeId: 'document-approval' })).rejects.toThrow('unconditional')
    await expect(proposeAgenticVariant(blueprint, { ...proposalOptions, variantId: blueprint.id })).rejects.toThrow('new variant')
  })

  it.each(['password: synthetic-password', '{"api_key":"synthetic-key"}', 'ConnectionString=Server=private;Database=private', 'https://user:pass@example.invalid/doc'])('rejects labeled secrets in narrative evidence: %s', value => {
    const pack = fixture()
    pack.blueprints[0].sources[0].text = value
    expect(() => encodeProcessPack(pack)).toThrow('secret')
  })
})