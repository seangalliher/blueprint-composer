import { z } from 'zod'
import { governanceHashSchema, governanceIdSchema, revisionReferenceSchema } from './governance.js'
import { assertPortableContent, canonicalJson, packSourceSchema, parseBoundedJson, portableHash } from './process-packs.js'

export const CATALOG_RELEASE_SCHEMA_VERSION = 'pbc.catalog-release/v1' as const
export const CATALOG_RELEASE_LIMITS = Object.freeze({ bytes: 512 * 1024, entries: 500, sources: 100, references: 200, observations: 200 })

const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/)
const text = z.string().min(1).max(1000).regex(/\S/)
const version = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1)
const digest = packSourceSchema.shape.contentHash
export const catalogReleaseContextSchema = z.strictObject({
  workspaceId: governanceIdSchema,
  processId: governanceIdSchema,
  processRevision: z.strictObject({ version, contentHash: governanceHashSchema }),
  blueprintRevision: revisionReferenceSchema,
})
export const catalogReleaseSchema = z.strictObject({
  schemaVersion: z.literal(CATALOG_RELEASE_SCHEMA_VERSION),
  id: identifier,
  version,
  previousContentHash: digest.nullable(),
  context: catalogReleaseContextSchema,
  mode: z.enum(['standalone', 'ingest', 'coexist']),
  sourceOwnership: z.enum(['local', 'external']),
  sourceOwner: text,
  overlayOwner: text,
  sources: z.array(packSourceSchema).min(1).max(CATALOG_RELEASE_LIMITS.sources),
  entries: z.array(z.strictObject({
    id: identifier, sourceId: identifier, sourceRecordId: text, name: text,
    parentIds: z.array(identifier).max(20),
  })).min(1).max(CATALOG_RELEASE_LIMITS.entries),
  processReferences: z.array(z.strictObject({ entryId: identifier, context: catalogReleaseContextSchema })).min(1).max(CATALOG_RELEASE_LIMITS.references),
  deprecations: z.array(z.strictObject({ id: identifier, replacementIds: z.array(identifier).max(20), reason: text })).max(CATALOG_RELEASE_LIMITS.entries),
  usageObservations: z.array(z.strictObject({
    entryId: identifier, sourceId: identifier,
    metric: z.enum(['process-reference-count', 'workflow-link-count']),
    count: z.number().int().min(0).max(1_000_000),
    kind: z.literal('declared-observation'),
    observedAt: z.iso.datetime({ offset: true }),
    evidenceLocator: packSourceSchema.shape.locator,
    evidenceHash: digest,
  })).max(CATALOG_RELEASE_LIMITS.observations),
  authority: z.literal('reference-only'),
  executionClaim: z.literal('not-inferred'),
})

export type CatalogReleaseContext = z.infer<typeof catalogReleaseContextSchema>
export type CatalogRelease = z.infer<typeof catalogReleaseSchema>

function unique(values: readonly string[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`Duplicate catalog ${label}.`)
}

export function validateCatalogRelease(input: unknown): CatalogRelease {
  const decoded = typeof input === 'string' ? parseBoundedJson(input) : input
  const encoded = canonicalJson(decoded)
  if (new TextEncoder().encode(encoded).length > CATALOG_RELEASE_LIMITS.bytes) throw new Error('Catalog release exceeds its byte limit.')
  assertPortableContent(decoded)
  const release = catalogReleaseSchema.parse(decoded)
  if ((release.version === 1) !== (release.previousContentHash === null)) throw new Error('Catalog release requires exact predecessor lineage.')
  unique(release.sources.map(source => source.id), 'source IDs')
  unique(release.entries.map(entry => entry.id), 'entry IDs')
  unique(release.entries.map(entry => JSON.stringify([entry.sourceId, entry.sourceRecordId])), 'source record identities')
  unique(release.deprecations.map(entry => entry.id), 'deprecations')
  unique(release.processReferences.map(reference => JSON.stringify([reference.entryId, reference.context.processId])), 'process references')
  const sources = new Map(release.sources.map(source => [source.id, source]))
  const entries = new Map(release.entries.map(entry => [entry.id, entry]))
  const deprecated = new Set(release.deprecations.map(entry => entry.id))
  for (const source of release.sources) {
    if (!source.rights.read || !source.rights.reuse || ['unknown', 'restricted'].includes(source.classification)) throw new Error('Catalog source read and reuse rights are required.')
    if (source.owner !== release.sourceOwner) throw new Error('Catalog source ownership must be explicit and preserved.')
    if (Date.parse(source.freshness.expiresAt) < Date.parse(source.freshness.observedAt)) throw new Error('Invalid catalog source observation interval.')
  }
  if (release.mode === 'standalone' && (release.sourceOwnership !== 'local' || release.sources.some(source => source.system !== 'local'))
    || release.mode === 'coexist' && release.sourceOwnership !== 'external') throw new Error('Catalog ownership does not match the operating mode.')
  for (const entry of release.entries) {
    unique(entry.parentIds, 'parent references')
    if (!sources.has(entry.sourceId)) throw new Error('Missing catalog source dependency.')
    if (entry.parentIds.some(parentId => !entries.has(parentId))) throw new Error('Missing catalog parent; hierarchy never implies execution order.')
  }
  const visited = new Set<string>()
  const visiting = new Set<string>()
  function visit(id: string): void {
    if (visiting.has(id)) throw new Error('Catalog hierarchy contains a cycle.')
    if (visited.has(id)) return
    visiting.add(id)
    for (const parentId of entries.get(id)!.parentIds) visit(parentId)
    visiting.delete(id)
    visited.add(id)
  }
  for (const entry of release.entries) visit(entry.id)
  const contexts = new Map<string, string>([[release.context.processId, canonicalJson(release.context)]])
  for (const reference of release.processReferences) {
    if (!entries.has(reference.entryId) || reference.context.workspaceId !== release.context.workspaceId) throw new Error('Missing or cross-workspace catalog process reference.')
    const previous = contexts.get(reference.context.processId)
    const current = canonicalJson(reference.context)
    if (previous && previous !== current) throw new Error('Conflicting catalog process revision references.')
    contexts.set(reference.context.processId, current)
  }
  if (!release.processReferences.some(reference => reference.context.processId === release.context.processId)) throw new Error('Catalog review context must have a process reference.')
  for (const deprecation of release.deprecations) {
    unique(deprecation.replacementIds, 'replacement IDs')
    if (!entries.has(deprecation.id) || deprecation.replacementIds.some(id => !entries.has(id) || deprecated.has(id))) throw new Error('Catalog deprecations require retained IDs and active replacements.')
  }
  for (const observation of release.usageObservations) {
    if (!entries.has(observation.entryId) || !sources.has(observation.sourceId)) throw new Error('Missing catalog usage observation dependency.')
  }
  return structuredClone(release)
}

export function catalogReleaseCanonicalJson(input: unknown): string {
  return canonicalJson(validateCatalogRelease(input))
}

export async function catalogReleaseHash(input: unknown): Promise<string> {
  return portableHash(catalogReleaseCanonicalJson(input))
}

export function encodeCatalogRelease(input: unknown): string {
  const release = validateCatalogRelease(input)
  if (release.sources.some(source => !source.rights.redistribute || !['public', 'internal'].includes(source.classification))) throw new Error('Catalog source redistribution is not permitted.')
  return canonicalJson(release)
}

export function assertCatalogReleaseSuccessor(previousInput: unknown, nextInput: unknown, previousContentHash: string): void {
  const previous = validateCatalogRelease(previousInput)
  const next = validateCatalogRelease(nextInput)
  if (next.id !== previous.id || next.context.workspaceId !== previous.context.workspaceId || next.context.processId !== previous.context.processId
    || next.version !== previous.version + 1 || next.previousContentHash !== previousContentHash) throw new Error('Catalog release predecessor conflict.')
  if (next.mode !== previous.mode || next.sourceOwnership !== previous.sourceOwnership || next.sourceOwner !== previous.sourceOwner || next.overlayOwner !== previous.overlayOwner) throw new Error('Catalog ownership changes require a separately reviewed contract.')
  for (const source of previous.sources) {
    const replacement = next.sources.find(candidate => candidate.id === source.id)
    if (!replacement || replacement.system !== source.system || replacement.artifactId !== source.artifactId || replacement.owner !== source.owner) throw new Error('Catalog source identity cannot be replaced or removed.')
    if (replacement.revision === source.revision && replacement.contentHash !== source.contentHash) throw new Error('Catalog source hash changed without a source revision.')
  }
  for (const entry of previous.entries) {
    const replacement = next.entries.find(candidate => candidate.id === entry.id)
    if (!replacement || replacement.sourceId !== entry.sourceId || replacement.sourceRecordId !== entry.sourceRecordId) throw new Error('Stable catalog IDs cannot be replaced or removed; retain a deprecation.')
  }
  if (previous.deprecations.some(entry => !next.deprecations.some(candidate => candidate.id === entry.id))) throw new Error('Catalog deprecations cannot silently reactivate an ID.')
}

export function catalogReleaseImpact(previousInput: unknown | undefined, nextInput: unknown) {
  const previous = previousInput === undefined ? undefined : validateCatalogRelease(previousInput)
  const next = validateCatalogRelease(nextInput)
  const affected = new Set<string>()
  const addedIds: string[] = []
  const changedIds: string[] = []
  for (const entry of next.entries) {
    const before = previous?.entries.find(candidate => candidate.id === entry.id)
    if (!before) addedIds.push(entry.id)
    else if (canonicalJson(before) !== canonicalJson(entry)
      || canonicalJson(previous!.sources.find(source => source.id === before.sourceId)) !== canonicalJson(next.sources.find(source => source.id === entry.sourceId))) changedIds.push(entry.id)
  }
  const deprecatedIds = next.deprecations.filter(entry => !previous?.deprecations.some(before => canonicalJson(before) === canonicalJson(entry))).map(entry => entry.id)
  for (const id of [...addedIds, ...changedIds, ...deprecatedIds]) affected.add(id)
  for (const reference of [...(previous?.processReferences ?? []), ...next.processReferences]) {
    const before = previous?.processReferences.find(candidate => candidate.entryId === reference.entryId && candidate.context.processId === reference.context.processId)
    const after = next.processReferences.find(candidate => candidate.entryId === reference.entryId && candidate.context.processId === reference.context.processId)
    if (!before || !after || canonicalJson(before) !== canonicalJson(after)) affected.add(reference.entryId)
  }
  for (let pass = 0; pass < next.entries.length; pass += 1) {
    let changed = false
    for (const entry of next.entries) if (!affected.has(entry.id) && entry.parentIds.some(parentId => affected.has(parentId))) {
      affected.add(entry.id)
      changed = true
    }
    if (!changed) break
  }
  return {
    addedIds, changedIds, deprecatedIds, affectedEntryIds: [...affected].sort(),
    affectedProcessIds: [...new Set([...(previous?.processReferences ?? []), ...next.processReferences].filter(reference => affected.has(reference.entryId)).map(reference => reference.context.processId))].sort(),
    action: 'proposal-only' as const, executionClaim: 'not-inferred' as const,
  }
}