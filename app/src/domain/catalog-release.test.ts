import { describe, expect, it } from 'vitest'
import { CATALOG_RELEASE_LIMITS, assertCatalogReleaseSuccessor, catalogReleaseHash, catalogReleaseImpact, encodeCatalogRelease, validateCatalogRelease, type CatalogRelease } from './catalog-release.js'

function fixture(): CatalogRelease {
  const context = {
    workspaceId: 'fixture', processId: 'process-one', processRevision: { version: 1, contentHash: 'a'.repeat(64) },
    blueprintRevision: { blueprintId: 'blueprint-one', revisionId: 'blueprint-one-v1', version: 1, contentHash: 'b'.repeat(64) },
  }
  return {
    schemaVersion: 'pbc.catalog-release/v1', id: 'catalog-one', version: 1, previousContentHash: null, context,
    mode: 'standalone', sourceOwnership: 'local', sourceOwner: 'Content owner', overlayOwner: 'Local steward',
    sources: [{
      id: 'catalog-source', system: 'local', artifactId: 'catalog-document', revision: '2026.09', contentHash: `sha256:${'c'.repeat(64)}`,
      locator: 'sources/catalog.json', owner: 'Content owner', rights: { read: true, reuse: true, redistribute: true, basis: 'Synthetic fixture permission' },
      classification: 'internal', freshness: { state: 'current', observedAt: '2026-09-11T00:00:00Z', expiresAt: '2026-09-12T00:00:00Z' },
    }],
    entries: [
      { id: 'root', sourceId: 'catalog-source', sourceRecordId: '10', name: 'Operations', parentIds: [] },
      { id: 'child', sourceId: 'catalog-source', sourceRecordId: '10.10', name: 'Review request', parentIds: ['root'] },
      { id: 'replacement', sourceId: 'catalog-source', sourceRecordId: '10.20', name: 'Review exception', parentIds: ['root'] },
    ],
    processReferences: [{ entryId: 'child', context }], deprecations: [],
    usageObservations: [{ entryId: 'child', sourceId: 'catalog-source', metric: 'process-reference-count', count: 1, kind: 'declared-observation', observedAt: '2026-09-11T00:00:00Z', evidenceLocator: 'observations/catalog.json', evidenceHash: `sha256:${'d'.repeat(64)}` }],
    authority: 'reference-only', executionClaim: 'not-inferred',
  }
}

describe('bounded catalog release contract', () => {
  it('round-trips hierarchy, exact source versions, rights and observation-only counts with deterministic hashes', async () => {
    const release = fixture()
    expect(validateCatalogRelease(encodeCatalogRelease(release))).toEqual(release)
    expect(await catalogReleaseHash(Object.fromEntries(Object.entries(release).reverse()))).toBe(await catalogReleaseHash(release))
    expect(await catalogReleaseHash({ ...release, entries: release.entries.map(entry => ({ ...entry, name: `${entry.name} revised` })) })).not.toBe(await catalogReleaseHash(release))
    expect(release.usageObservations[0]).toMatchObject({ count: 1, kind: 'declared-observation' })
    expect(release.executionClaim).toBe('not-inferred')
  })

  it.each([
    { name: 'duplicate entry IDs', change: (release: CatalogRelease) => { release.entries[1].id = 'root' } },
    { name: 'duplicate source identities', change: (release: CatalogRelease) => { release.entries[1].sourceRecordId = '10' } },
    { name: 'missing parent', change: (release: CatalogRelease) => { release.entries[1].parentIds = ['missing'] } },
    { name: 'parent cycle', change: (release: CatalogRelease) => { release.entries[0].parentIds = ['child'] } },
    { name: 'self parent', change: (release: CatalogRelease) => { release.entries[0].parentIds = ['root'] } },
    { name: 'missing source', change: (release: CatalogRelease) => { release.entries[0].sourceId = 'missing' } },
    { name: 'missing process reference entry', change: (release: CatalogRelease) => { release.processReferences[0].entryId = 'missing' } },
    { name: 'conflicting process pin', change: (release: CatalogRelease) => { release.processReferences[0].context = { ...release.context, processRevision: { version: 2, contentHash: 'e'.repeat(64) } } } },
    { name: 'missing replacement', change: (release: CatalogRelease) => { release.deprecations = [{ id: 'child', replacementIds: ['missing'], reason: 'Replace' }] } },
    { name: 'replacement cycle', change: (release: CatalogRelease) => { release.deprecations = [{ id: 'child', replacementIds: ['replacement'], reason: 'Replace' }, { id: 'replacement', replacementIds: ['child'], reason: 'Replace' }] } },
    { name: 'unknown source rights', change: (release: CatalogRelease) => { release.sources[0].classification = 'unknown' } },
    { name: 'source read denied', change: (release: CatalogRelease) => { release.sources[0].rights.read = false } },
    { name: 'external standalone dependency', change: (release: CatalogRelease) => { release.sources[0].system = 'bpm' } },
  ])('rejects $name', ({ change }) => {
    const release = fixture()
    change(release)
    expect(() => validateCatalogRelease(release)).toThrow()
  })

  it('rejects duplicate JSON keys, authority claims, bindings and oversize content before use', () => {
    const release = fixture()
    expect(() => validateCatalogRelease('{"id":"first","id":"second"}')).toThrow('duplicate JSON property')
    expect(() => validateCatalogRelease({ ...release, approvedBy: 'forged' })).toThrow()
    expect(() => validateCatalogRelease({ ...release, executionClaim: 'executed' })).toThrow()
    expect(() => validateCatalogRelease({ ...release, accessToken: 'secret' })).toThrow()
    expect(() => validateCatalogRelease({ ...release, entries: Array.from({ length: CATALOG_RELEASE_LIMITS.entries + 1 }, (_, index) => ({ ...release.entries[0], id: `entry-${index}`, sourceRecordId: String(index) })) })).toThrow()
    const large = { ...release, entries: Array.from({ length: CATALOG_RELEASE_LIMITS.entries }, (_, index) => ({ ...release.entries[0], id: `entry-${index}`, sourceRecordId: 's'.repeat(1000), name: 'n'.repeat(1000) })) }
    expect(() => validateCatalogRelease(large)).toThrow('byte limit')
  })

  it('retains non-redistributable knowledge locally without allowing sharing', () => {
    const release = fixture()
    release.sources[0].rights.redistribute = false
    expect(validateCatalogRelease(release).sources[0].rights.redistribute).toBe(false)
    expect(() => encodeCatalogRelease(release)).toThrow('redistribution')
  })

  it('preserves authoritative source record identities verbatim and rejects unversioned source hash changes', async () => {
    const previous = fixture()
    previous.entries[0].sourceRecordId = '  upstream record 10  '
    expect(validateCatalogRelease(previous).entries[0].sourceRecordId).toBe(previous.entries[0].sourceRecordId)
    const hash = await catalogReleaseHash(previous)
    const next = { ...structuredClone(previous), version: 2, previousContentHash: hash }
    next.sources[0].contentHash = `sha256:${'f'.repeat(64)}`
    expect(() => assertCatalogReleaseSuccessor(previous, next, hash)).toThrow('without a source revision')
    next.sources[0].revision = '2026.10'
    expect(() => assertCatalogReleaseSuccessor(previous, next, hash)).not.toThrow()
  })

  it('retains tombstones and stable source identities across immutable successor versions', async () => {
    const previous = fixture()
    const hash = await catalogReleaseHash(previous)
    const next = { ...structuredClone(previous), version: 2, previousContentHash: hash, deprecations: [{ id: 'child', replacementIds: ['replacement'], reason: 'A reviewed replacement proposal' }] }
    expect(() => assertCatalogReleaseSuccessor(previous, next, hash)).not.toThrow()
    expect(() => assertCatalogReleaseSuccessor(previous, { ...next, previousContentHash: `sha256:${'e'.repeat(64)}` }, hash)).toThrow('predecessor')
    expect(() => assertCatalogReleaseSuccessor(previous, { ...next, entries: next.entries.map(entry => entry.id === 'child' ? { ...entry, sourceRecordId: 'different' } : entry) }, hash)).toThrow('Stable catalog IDs')
    expect(() => assertCatalogReleaseSuccessor(previous, { ...next, mode: 'ingest' }, hash)).toThrow('ownership changes')
    const reactivated = { ...structuredClone(next), version: 3, previousContentHash: await catalogReleaseHash(next), deprecations: [] }
    expect(() => assertCatalogReleaseSuccessor(next, reactivated, reactivated.previousContentHash)).toThrow('reactivate')
  })

  it('reports descendant and process impacts without reparenting or inferring execution', () => {
    const previous = fixture()
    const next = structuredClone(previous)
    next.entries[0].name = 'Changed parent label'
    const impact = catalogReleaseImpact(previous, next)
    expect(impact).toMatchObject({ changedIds: ['root'], affectedEntryIds: ['child', 'replacement', 'root'], affectedProcessIds: ['process-one'], action: 'proposal-only', executionClaim: 'not-inferred' })
    expect(next.entries[1].parentIds).toEqual(['root'])
  })

  it('reports changed many-to-many references even when catalog entries are unchanged', () => {
    const previous = fixture()
    const next = structuredClone(previous)
    next.processReferences.push({ entryId: 'child', context: { ...next.context, processId: 'process-two' } })
    expect(catalogReleaseImpact(previous, next)).toMatchObject({ changedIds: [], affectedEntryIds: ['child'], affectedProcessIds: ['process-one', 'process-two'], executionClaim: 'not-inferred' })
  })
})