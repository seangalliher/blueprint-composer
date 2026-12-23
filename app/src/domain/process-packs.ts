import { collectionKey, collectionSchema, rebaseCollection, validateCollection } from './collections'
import { z } from 'zod'
import { validateBlueprint } from './blueprint'
import type { Blueprint } from './contracts'
import { managedProcessSchema } from './process-catalog'
import { ADVISORY_PURPOSES, planAdvisoryInsertion, type AdvisoryPurpose } from './review-agents'

export const PACK_SCHEMA_VERSION = 'pbc.process-pack/v1' as const
export const PACK_LIMITS = Object.freeze({ bytes: 2 * 1024 * 1024, depth: 32, values: 50000, string: 200000, processes: 20, blueprints: 20, sources: 100, parameters: 4000, references: 200 })

export class PortableLimitError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'PortableLimitError'
    this.code = code
  }
}

const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/)
const text = z.string().min(1).max(1000).regex(/\S/)
const timestamp = z.iso.datetime({ offset: true })
const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const classification = z.enum(['public', 'internal', 'confidential', 'restricted', 'unknown'])
const freshnessState = z.enum(['current', 'stale', 'unknown', 'unavailable', 'deleted', 'revoked'])

export function requirePortablePath(value: string): void {
  const parts = value.split('#')
  const [path, fragment] = parts
  const unsafePath = !path || path.length > 500 || path.startsWith('/') || path.split('/').some(segment => !segment || segment === '.' || segment === '..')
  const unsafeFragment = fragment !== undefined && (!/^(?:\/(?:[^/~]|~[01])*)*$/.test(fragment) || fragment.split('/').some(segment => segment === '.' || segment === '..'))
  // oxlint-disable-next-line no-control-regex -- a portable path containing control characters is refused
  if (unsafePath || unsafeFragment || value.length > 1000 || parts.length > 2 || /[\\:%\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('Unsafe portable path.')
  }
}

const locator = z.string().max(1000).superRefine((value, context) => {
  try { requirePortablePath(value) } catch { context.addIssue({ code: 'custom', message: 'Unsafe portable path.' }) }
})

export const packSourceSchema = z.strictObject({
  id: identifier,
  system: z.enum(['local', 'bpm', 'power-automate', 'logic-apps']),
  artifactId: text,
  revision: text,
  contentHash: digest,
  locator,
  owner: text,
  rights: z.strictObject({ read: z.boolean(), reuse: z.boolean(), redistribute: z.boolean(), basis: text }),
  classification,
  freshness: z.strictObject({ state: freshnessState, observedAt: timestamp, expiresAt: timestamp }),
})
export type PackSource = z.infer<typeof packSourceSchema>

export const packParameterSchema = z.strictObject({
  name: identifier,
  type: z.enum(['string', 'number', 'boolean', 'object', 'array']),
  required: z.boolean(),
  binding: z.enum(['input', 'environment', 'secret']),
  sourceId: identifier,
  sourcePointer: z.string().max(1000).regex(/^(?:\/(?:[^~]|~[01])*)*$/),
})
export type PackParameter = z.infer<typeof packParameterSchema>

const constructSchema = z.strictObject({
  pointer: z.string().min(1).max(1000),
  category: z.enum(['trigger', 'action', 'property']),
  type: text,
  status: z.enum(['mapped', 'opaque', 'binding-required', 'unsupported']),
  reason: text,
})
const jsonObject = z.record(z.string(), z.unknown())
export const automationRecordSchema = z.strictObject({
  schemaVersion: z.literal('pbc.automation/v1'),
  adapterVersion: z.literal('1.0.0'),
  sourceId: identifier,
  blueprintId: identifier,
  format: z.enum(['power-automate-solution-workflow', 'logic-apps-definition']),
  workflowKind: z.literal('unspecified'),
  definition: jsonObject,
  envelope: jsonObject,
  constructs: z.array(constructSchema).min(1).max(4000),
  dependencies: z.array(z.strictObject({ pointer: z.string().max(1000), kind: z.enum(['connection', 'parameter', 'child-workflow']), resolved: z.literal(false) })).max(4000),
  redactions: z.array(z.strictObject({ pointer: z.string().max(1000), reason: z.enum(['secret', 'environment', 'payload']) })).max(4000),
  executable: z.literal(false),
  targetBlockers: z.array(text).min(1).max(100),
})
export type AutomationRecord = z.infer<typeof automationRecordSchema>

const templateRecordSchema = z.strictObject({
  schemaVersion: z.literal('pbc.blueprint-template/v1'),
  blueprintId: identifier,
  sourceId: identifier,
  baselineHash: digest,
  document: jsonObject,
  parameterNames: z.array(identifier).max(PACK_LIMITS.parameters),
  requiresBindingReview: z.literal(true),
  executable: z.literal(false),
})

const blueprintSchema = z.custom<Blueprint>(value => validateBlueprint(value).valid, 'Invalid canonical blueprint.')
export const processPackSchema = z.strictObject({
  schemaVersion: z.literal(PACK_SCHEMA_VERSION),
  id: identifier,
  revision: z.number().int().positive(),
  createdAt: timestamp,
  mode: z.enum(['standalone', 'ingest', 'coexist']),
  processes: z.array(z.strictObject({
    process: managedProcessSchema,
    sourceIds: z.array(identifier).min(1).max(PACK_LIMITS.sources),
    sourceOwnership: z.enum(['local', 'external']),
    sourceOwner: text,
    overlayOwner: text,
  })).min(1).max(PACK_LIMITS.processes),
  blueprints: z.array(blueprintSchema).min(1).max(PACK_LIMITS.blueprints),
  sources: z.array(packSourceSchema).min(1).max(PACK_LIMITS.sources),
  parameters: z.array(packParameterSchema).max(PACK_LIMITS.parameters),
  references: z.array(z.strictObject({
    id: identifier, sourceId: identifier, revision: text, locator,
    kind: z.enum(['revision', 'review', 'policy', 'dependency', 'catalog', 'agent-role', 'fixture', 'validation']),
    authority: z.literal('reference-only'),
  })).max(PACK_LIMITS.references),
  extensions: z.strictObject({
    [collectionKey]: collectionSchema.optional(),
    'x-pbc-automation-v1': z.array(automationRecordSchema).min(1).max(PACK_LIMITS.blueprints).optional(),
    'x-pbc-template-v1': z.array(templateRecordSchema).min(1).max(PACK_LIMITS.blueprints).optional(),
  }),
})
export type ProcessPack = z.infer<typeof processPackSchema>

const unsafeKeys = new Set(['__proto__', 'prototype', 'constructor'])
const unpairedSurrogate = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

export function parseBoundedJson(input: string): unknown {
  if (typeof input !== 'string' || input.length > PACK_LIMITS.bytes || new TextEncoder().encode(input).length > PACK_LIMITS.bytes) throw new PortableLimitError('PACK_BYTE_LIMIT', 'JSON exceeds the 2 MiB limit.')
  let offset = 0
  let values = 0
  function whitespace(): void { while (/[\t\n\r ]/.test(input[offset] ?? '\0')) offset += 1 }
  function quoted(): string {
    const start = offset++
    while (offset < input.length) {
      const character = input[offset++]
      if (character === '\\') offset += 1
      else if (character === '"') {
        let value: string
        try { value = JSON.parse(input.slice(start, offset)) as string } catch { throw new Error('Malformed JSON string.') }
        if (value.length > PACK_LIMITS.string) throw new PortableLimitError('PACK_STRING_LIMIT', 'JSON string exceeds its limit.')
        if (unpairedSurrogate.test(value)) throw new Error('JSON string contains an unpaired surrogate.')
        return value
      }
    }
    throw new Error('Unterminated JSON string.')
  }
  function scan(depth: number): void {
    whitespace()
    if (++values > PACK_LIMITS.values) throw new PortableLimitError('PACK_VALUE_LIMIT', 'JSON exceeds its value limit.')
    if (depth > PACK_LIMITS.depth) throw new PortableLimitError('PACK_DEPTH_LIMIT', 'JSON exceeds its depth limit.')
    const character = input[offset]
    if (character === '"') { quoted(); return }
    if (character === '{' || character === '[') {
      const object = character === '{'
      const close = object ? '}' : ']'
      const keys = new Set<string>()
      offset += 1
      whitespace()
      if (input[offset] === close) { offset += 1; return }
      while (offset < input.length) {
        whitespace()
        if (object) {
          if (input[offset] !== '"') throw new Error('Malformed JSON object.')
          const key = quoted()
          if (unsafeKeys.has(key) || keys.has(key)) throw new Error('Unsafe or duplicate JSON property.')
          keys.add(key)
          whitespace()
          if (input[offset++] !== ':') throw new Error('Malformed JSON property.')
        }
        scan(depth + 1)
        whitespace()
        const delimiter = input[offset++]
        if (delimiter === close) return
        if (delimiter !== ',') throw new Error('Malformed JSON container.')
      }
      throw new Error('Unterminated JSON container.')
    }
    const token = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(input.slice(offset))?.[0]
    if (!token) throw new Error('Malformed JSON value.')
    if (/^-?\d/.test(token)) {
      const number = Number(token)
      if (!Number.isFinite(number) || Number.isInteger(number) && !Number.isSafeInteger(number)) throw new Error('JSON number is not safely representable.')
    }
    offset += token.length
  }
  scan(0)
  whitespace()
  if (offset !== input.length) throw new Error('Unexpected trailing JSON content.')
  return JSON.parse(input) as unknown
}

export function canonicalJson(input: unknown): string {
  let values = 0
  let bytes = 1
  function bounded(fragment: string): string {
    bytes += new TextEncoder().encode(fragment).length
    if (bytes > PACK_LIMITS.bytes) throw new PortableLimitError('PACK_BYTE_LIMIT', 'JSON exceeds the 2 MiB limit.')
    return fragment
  }
  function encode(value: unknown, depth: number): string {
    if (++values > PACK_LIMITS.values) throw new PortableLimitError('PACK_VALUE_LIMIT', 'JSON exceeds its value limit.')
    if (depth > PACK_LIMITS.depth) throw new PortableLimitError('PACK_DEPTH_LIMIT', 'JSON exceeds its depth limit.')
    if (value === null || typeof value === 'boolean') return bounded(JSON.stringify(value))
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || Number.isInteger(value) && !Number.isSafeInteger(value)) throw new Error('JSON number is not safely representable.')
      return bounded(JSON.stringify(value))
    }
    if (typeof value === 'string') {
      if (value.length > PACK_LIMITS.string) throw new PortableLimitError('PACK_STRING_LIMIT', 'JSON string exceeds its limit.')
      if (unpairedSurrogate.test(value)) throw new Error('JSON string contains an unpaired surrogate.')
      return bounded(JSON.stringify(value))
    }
    if (typeof value !== 'object') throw new Error('Only JSON data is portable.')
    if (Array.isArray(value)) {
      if (value.length > PACK_LIMITS.values) throw new PortableLimitError('PACK_VALUE_LIMIT', 'JSON exceeds its value limit.')
      if (Object.keys(value).length !== value.length || Object.getOwnPropertySymbols(value).length) throw new Error('Sparse or decorated arrays are not portable.')
      bounded('[]' + ','.repeat(Math.max(0, value.length - 1)))
      return `[${Array.from({ length: value.length }, (_, index) => {
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
        if (!descriptor || !('value' in descriptor)) throw new Error('JSON accessors are not portable.')
        return encode(descriptor.value, depth + 1)
      }).join(',')}]`
    }
    if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null || Object.getOwnPropertySymbols(value).length) throw new Error('Only plain JSON objects are portable.')
    const keys = Object.keys(value)
    if (keys.length > PACK_LIMITS.values) throw new PortableLimitError('PACK_VALUE_LIMIT', 'JSON exceeds its value limit.')
    bounded('{}' + ':'.repeat(keys.length) + ','.repeat(Math.max(0, keys.length - 1)))
    return `{${keys.sort().map(key => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!
      if (unsafeKeys.has(key) || !('value' in descriptor)) throw new Error('Unsafe JSON key or accessor.')
      return `${encode(key, depth + 1)}:${encode(descriptor.value, depth + 1)}`
    }).join(',')}}`
  }
  const encoded = `${encode(input, 0)}\n`
  if (new TextEncoder().encode(encoded).length > PACK_LIMITS.bytes) throw new PortableLimitError('PACK_BYTE_LIMIT', 'JSON exceeds the 2 MiB limit.')
  return encoded
}

export async function portableHash(input: string | Uint8Array): Promise<string> {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : Uint8Array.from(input)
  const result = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return `sha256:${Array.from(new Uint8Array(result), byte => byte.toString(16).padStart(2, '0')).join('')}`
}

export function portableSecretField(key: string, value: unknown): boolean {
  const metric = key.replace(/[-_]/g, '')
  if (/^(?:(?:input|output|prompt|completion|total|cached|reasoning)?tokens?(?:count|limit|budget)|(?:max|min)(?:input|output)?tokens|(?:input|output|prompt|completion|total|cached|reasoning)tokens)$/i.test(metric)
    && typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return false
  return /password|passphrase|secret|token|credential|api.?key|private.?key|hmac|account[-_]?key|connection[-_]?string|^(?:authorization|authentication|cookie|signature|sig)/i.test(key)
}

export function portableDeclarationType(value: unknown): boolean {
  return typeof value === 'string' && /^(?:securestring|secureobject|string|object|int|integer|float|number|bool|boolean|array|null)$/i.test(value)
}

export function portableTextIssue(value: string): 'secret' | 'environment' | undefined {
  if (/(?:Bearer\s+[A-Za-z0-9._~+/-]{8,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\b(?:password|passphrase|client[_-]?secret|access[_-]?token|api[_-]?key|AccountKey|SharedAccessSignature|connectionstring)["']?\s*[:=]\s*["']?(?!\[redacted\])[^;\s"']+)/i.test(value)) return 'secret'
  if (/(?:https?:\/\/[^\s"'<>]*[?@]|\/subscriptions\/[a-f0-9-]{36}|\/environments\/[a-f0-9-]{36})/i.test(value)) return 'environment'
  return undefined
}

export function assertPortableContent(input: unknown): void {
  canonicalJson(input)
  function redacted(value: unknown): boolean {
    if (value === null || value === '[redacted]') return true
    if (!value || typeof value !== 'object') return false
    if (Object.keys(value).length === 1 && '$pbcParameter' in value) return identifier.safeParse(value.$pbcParameter).success
    return Object.values(value).every(redacted)
  }
  function sanitizedDeclaration(value: unknown, secureOnly = false): boolean {
    return Boolean(value && typeof value === 'object' && !Array.isArray(value) && 'type' in value && portableDeclarationType(value.type)
      && (!secureOnly || /^secure(?:string|object)$/i.test(String(value.type)))
      && Object.entries(value).every(([key, child]) => key === 'type' || redacted(child)))
  }
  function inspect(value: unknown, parentKey = ''): void {
    if (typeof value === 'string' && portableTextIssue(value)) throw new Error('Pack contains a secret or environment binding; sanitize before export or model use.')
    if (!value || typeof value !== 'object') return
    if ('type' in value && typeof value.type === 'string' && /^secure(?:string|object)$/i.test(value.type) && !sanitizedDeclaration(value)) throw new Error('Pack contains an unredacted secured parameter.')
    if ('runtimeConfiguration' in value && value.runtimeConfiguration && typeof value.runtimeConfiguration === 'object' && 'secureData' in value.runtimeConfiguration) {
      const secureData = value.runtimeConfiguration.secureData
      if (secureData && typeof secureData === 'object' && 'properties' in secureData && Array.isArray(secureData.properties)) {
        for (const property of secureData.properties) if (['inputs', 'outputs'].includes(String(property)) && Object.hasOwn(value, property) && !redacted((value as Record<string, unknown>)[property])) throw new Error('Pack contains unredacted secured runtime data.')
      }
    }
    for (const [key, child] of Object.entries(value)) {
      if ((portableSecretField(key, child) || /^(?:tenantid|subscriptionid|environmentid|connectionname|connectionid|connectionreferencelogicalname|resourcegroup)$/i.test(key))
        && !redacted(child) && !sanitizedDeclaration(child, !['parameters', 'properties'].includes(parentKey))) throw new Error('Pack contains an unredacted sensitive field.')
      inspect(child, key)
    }
  }
  inspect(input)
}

function unique(values: string[], label: string): void {
  if (new Set(values).size !== values.length) throw new Error(`Duplicate ${label}.`)
}

export function validateProcessPack(input: unknown): ProcessPack {
  assertPortableContent(input)
  const parsed = processPackSchema.safeParse(input)
  if (!parsed.success) {
    const limit = parsed.error.issues.find(issue => issue.code === 'too_big')
    if (limit) {
      const parameterLimit = limit.origin === 'array' && (limit.path.length === 1 && limit.path[0] === 'parameters' || limit.path.at(-1) === 'parameterNames')
      throw new PortableLimitError(parameterLimit ? 'PACK_PARAMETER_LIMIT' : 'PACK_SCHEMA_LIMIT', parameterLimit ? 'Pack exceeds the 4000-parameter limit.' : 'Pack exceeds a schema collection or field limit.')
    }
    throw parsed.error
  }
  const pack = parsed.data
  unique(pack.sources.map(source => source.id), 'source IDs')
  unique(pack.blueprints.map(blueprint => blueprint.id), 'blueprint IDs')
  unique(pack.processes.map(entry => entry.process.id), 'process IDs')
  unique(pack.parameters.map(parameter => parameter.name), 'parameters')
  unique(pack.parameters.map(parameter => `${parameter.sourceId}:${parameter.sourcePointer}`), 'parameter source locations')
  unique(pack.references.map(reference => reference.id), 'references')
  const sources = new Map(pack.sources.map(source => [source.id, source]))
  const blueprints = new Map(pack.blueprints.map(blueprint => [blueprint.id, blueprint]))
  for (const source of pack.sources) {
    if (!source.rights.read || !source.rights.reuse || !source.rights.redistribute || ['unknown', 'restricted'].includes(source.classification)) throw new Error('Source rights or classification do not permit a portable pack.')
    if (['revoked', 'deleted'].includes(source.freshness.state)) throw new Error('Source is revoked or deleted.')
    if (Date.parse(source.freshness.expiresAt) < Date.parse(source.freshness.observedAt)) throw new Error('Invalid source freshness interval.')
    if (pack.mode === 'standalone' && source.system !== 'local') throw new Error('Standalone packs cannot depend on an external source.')
  }
  for (const entry of pack.processes) {
    identifier.parse(entry.process.id)
    unique(entry.sourceIds, 'process source references')
    if (!blueprints.has(entry.process.blueprintId) || entry.sourceIds.some(sourceId => !sources.has(sourceId))) throw new Error('Process has a missing blueprint or source dependency.')
    if (entry.process.workflows.length) throw new Error('Environment workflow links belong in private overlays, not portable packs.')
    if (pack.mode === 'standalone' && entry.sourceOwnership !== 'local' || pack.mode === 'coexist' && entry.sourceOwnership !== 'external') throw new Error('Source ownership does not match the operating mode.')
    if (entry.sourceIds.some(sourceId => sources.get(sourceId)!.owner !== entry.sourceOwner)) throw new Error('Source ownership must be retained explicitly.')
  }
  for (const blueprint of pack.blueprints) identifier.parse(blueprint.id)
  for (const reference of [...pack.references, ...pack.parameters]) if (!sources.has(reference.sourceId)) throw new Error('Missing reference or parameter source dependency.')
  for (const record of pack.extensions['x-pbc-automation-v1'] ?? []) {
    if (!sources.has(record.sourceId) || !blueprints.has(record.blueprintId)) throw new Error('Missing automation extension dependency.')
    const schema = 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json'
    if (![schema, `${schema}#`].includes(String(record.definition.$schema))) throw new Error('Unknown automation extension workflow schema.')
    unique(record.constructs.map(construct => construct.pointer), 'construct pointers')
  }
  unique((pack.extensions['x-pbc-automation-v1'] ?? []).map(record => record.blueprintId), 'automation blueprint records')
  unique((pack.extensions['x-pbc-template-v1'] ?? []).map(record => record.blueprintId), 'template blueprint records')
  for (const template of pack.extensions['x-pbc-template-v1'] ?? []) {
    const record = pack.extensions['x-pbc-automation-v1']?.find(candidate => candidate.blueprintId === template.blueprintId && candidate.sourceId === template.sourceId)
    if (!record) throw new Error('Missing template source automation record.')
    unique(template.parameterNames, 'template parameters')
    for (const name of template.parameterNames) if (!pack.parameters.some(parameter => parameter.name === name && parameter.sourceId === template.sourceId)) throw new Error('Missing template parameter dependency.')
    function bindings(value: unknown): void {
      if (!value || typeof value !== 'object') return
      if ('$pbcParameter' in value && (Object.keys(value).length !== 1 || typeof value.$pbcParameter !== 'string' || !template.parameterNames.includes(value.$pbcParameter))) throw new Error('Invalid template parameter placeholder.')
      for (const child of Object.values(value)) bindings(child)
    }
    bindings(template.document)
  }
  const collection = pack.extensions[collectionKey]
  if (collection) {
    if (pack.blueprints.length !== 1 || pack.processes.length !== 1 || pack.mode === 'coexist' ||
      Object.keys(pack.extensions).length !== 1 || pack.parameters.length || pack.sources.some(s=>s.classification!=='public'||s.system!=='local'))
      throw Error('Collections require one public design.')
    validateCollection(collection, pack.blueprints[0])
  }
  return structuredClone(pack)
}

export function encodeProcessPack(input: unknown): string { return canonicalJson(validateProcessPack(input)) }
export function decodeProcessPack(input: string): ProcessPack { return validateProcessPack(parseBoundedJson(input)) }

export interface PackImportOptions {
  namespace: string
  localOwner: string
  importedAt: string
  existingIds: readonly string[]
  allowedClassifications?: readonly PackSource['classification'][]
}

export async function importProcessPack(input: string, options: PackImportOptions) {
  const pack = decodeProcessPack(input)
  const namespace = identifier.max(40).parse(options.namespace)
  text.parse(options.localOwner)
  timestamp.parse(options.importedAt)
  if (pack.sources.some(source => !(options.allowedClassifications ?? ['public', 'internal']).includes(source.classification))) throw new Error('Source classification is not permitted in this workspace.')
  const occupied = new Set([pack.id, ...options.existingIds, ...pack.processes.map(entry => entry.process.id), ...pack.blueprints.flatMap(blueprint => [blueprint.id, ...blueprint.nodes.map(node => node.id), ...blueprint.edges.map(edge => edge.id), ...blueprint.sources.map(source => source.id)])])
  function allocate(id: string): string {
    if (occupied.has(id)) throw new Error('Import ID collision; choose a new variant namespace.')
    occupied.add(id)
    return id
  }
  const blueprintIds = new Map(pack.blueprints.map((blueprint, index) => [blueprint.id, allocate(`${namespace}-blueprint-${index + 1}`)]))
  const blueprints = pack.blueprints.map(blueprint => {
    const id = blueprintIds.get(blueprint.id)!
    const nodes = new Map(blueprint.nodes.map((node, index) => [node.id, allocate(`${id}-node-${index + 1}`)]))
    const evidence = new Map(blueprint.sources.map((source, index) => [source.id, allocate(`${id}-evidence-${index + 1}`)]))
    return {
      ...blueprint, id, version: 1, reviewStatus: 'draft' as const, createdAt: options.importedAt,
      sources: blueprint.sources.map(source => ({ ...source, id: evidence.get(source.id)! })),
      nodes: blueprint.nodes.map(node => ({ ...node, id: nodes.get(node.id)!, evidenceIds: node.evidenceIds.map(sourceId => evidence.get(sourceId)!) })),
      edges: blueprint.edges.map((edge, index) => ({ ...edge, id: allocate(`${id}-edge-${index + 1}`), from: nodes.get(edge.from)!, to: nodes.get(edge.to)! })),
    }
  })
  const collection = pack.extensions[collectionKey]
  const variant: ProcessPack = {
    ...pack, id: allocate(`${namespace}-pack`), revision: 1, createdAt: options.importedAt,
    mode: pack.mode === 'coexist' ? 'coexist' : 'ingest', blueprints,
    processes: pack.processes.map((entry, index) => ({
      ...entry, overlayOwner: options.localOwner,
      process: { ...entry.process, id: allocate(`${namespace}-process-${index + 1}`), version: 1, ownerRole: options.localOwner, blueprintId: blueprintIds.get(entry.process.blueprintId)!, workflows: [] },
    })),
    extensions: {
      ...(collection ? { [collectionKey]: rebaseCollection(collection, new Map(pack.blueprints[0].nodes.map((n,i)=>[n.id,blueprints[0].nodes[i].id]))) } : {}),
      ...(pack.extensions['x-pbc-automation-v1'] ? { 'x-pbc-automation-v1': pack.extensions['x-pbc-automation-v1'].map(record => ({ ...record, blueprintId: blueprintIds.get(record.blueprintId)! })) } : {}),
      ...(pack.extensions['x-pbc-template-v1'] ? { 'x-pbc-template-v1': pack.extensions['x-pbc-template-v1'].map(record => ({ ...record, blueprintId: blueprintIds.get(record.blueprintId)! })) } : {}),
    },
  }
  return {
    pack: validateProcessPack(variant),
    lineage: { packId: pack.id, revision: pack.revision, hash: await portableHash(encodeProcessPack(pack)), blueprintIds: Object.fromEntries(blueprintIds), processIds: Object.fromEntries(pack.processes.map((entry, index) => [entry.process.id, variant.processes[index].process.id])) },
    authority: 'draft-only' as const,
  }
}

export function sourceOperationCheck(sources: readonly PackSource[], dependentSourceIds: readonly string[], at: string, requireFresh = true): { allowed: boolean; reasons: string[] } {
  timestamp.parse(at)
  const reasons: string[] = []
  for (const sourceId of new Set(dependentSourceIds)) {
    const source = sources.find(candidate => candidate.id === sourceId)
    if (!source) { reasons.push(`${sourceId}: missing source`); continue }
    packSourceSchema.parse(source)
    if (!source.rights.read || !source.rights.reuse || ['unknown', 'restricted'].includes(source.classification) || ['revoked', 'deleted'].includes(source.freshness.state)) reasons.push(`${sourceId}: source access, classification or reuse unavailable`)
    else if (requireFresh && (source.freshness.state !== 'current' || Date.parse(source.freshness.expiresAt) < Date.parse(at) || Date.parse(source.freshness.observedAt) > Date.parse(at))) reasons.push(`${sourceId}: source freshness required`)
  }
  return { allowed: reasons.length === 0, reasons }
}

export function comparePackSources(previous: readonly PackSource[], next: readonly PackSource[]) {
  unique(previous.map(source => source.id), 'previous source IDs')
  unique(next.map(source => source.id), 'next source IDs')
  for (const source of [...previous, ...next]) packSourceSchema.parse(source)
  const changes = previous.flatMap(source => {
    const observed = next.find(candidate => candidate.id === source.id)
    if (!observed) return [{ sourceId: source.id, kind: 'missing' }]
    if (source.owner !== observed.owner || source.artifactId !== observed.artifactId || source.system !== observed.system) return [{ sourceId: source.id, kind: 'ownership-conflict' }]
    if (source.revision === observed.revision && source.contentHash !== observed.contentHash) return [{ sourceId: source.id, kind: 'revision-conflict' }]
    if (canonicalJson(source) !== canonicalJson(observed)) return [{ sourceId: source.id, kind: 'changed' }]
    return []
  })
  for (const source of next) if (!previous.some(candidate => candidate.id === source.id)) changes.push({ sourceId: source.id, kind: 'added' })
  return { reviewRequired: changes.length > 0, changes, action: 'proposal-only' as const }
}

export async function createBlueprintTemplate(input: unknown, options: { id: string; createdAt: string }): Promise<ProcessPack> {
  const pack = validateProcessPack(input)
  identifier.parse(options.id)
  timestamp.parse(options.createdAt)
  if (options.id === pack.id) throw new Error('Template requires a new pack identity.')
  const records = pack.extensions['x-pbc-automation-v1']
  if (!records?.length) throw new Error('Template extraction requires a supported automation record.')
  const templates: z.infer<typeof templateRecordSchema>[] = []
  for (const record of records) {
    const document: Record<string, unknown> = record.format === 'logic-apps-definition' ? structuredClone(record.definition) : {
      ...structuredClone(record.envelope), properties: { ...structuredClone(record.envelope.properties as Record<string, unknown>), definition: structuredClone(record.definition) },
    }
    const baselineHash = await portableHash(canonicalJson(document))
    const definitionPrefix = record.format === 'logic-apps-definition' ? '' : '/properties/definition'
    const parameters = pack.parameters.filter(parameter => parameter.sourceId === record.sourceId)
    for (const parameter of parameters) {
      if (!parameter.sourcePointer.startsWith('/')) throw new Error('Template parameter must address an existing source property.')
      const segments = parameter.sourcePointer.slice(1).split('/').map(segment => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
      let parent: Record<string, unknown> | unknown[] = document
      for (const segment of segments.slice(0, -1)) {
        if (unsafeKeys.has(segment) || !Object.hasOwn(parent, segment)) throw new Error('Template parameter pointer does not resolve.')
        const next = (parent as Record<string, unknown>)[segment]
        if (!next || typeof next !== 'object') throw new Error('Template parameter pointer crosses a scalar.')
        parent = next as Record<string, unknown>
      }
      const key = segments.at(-1)!
      if (unsafeKeys.has(key) || !Object.hasOwn(parent, key)) throw new Error('Template parameter pointer does not resolve.')
      const value = (parent as Record<string, unknown>)[key]
      const reference = { $pbcParameter: parameter.name }
      const declarationPath = `${definitionPrefix}/parameters/`
      if (parameter.sourcePointer.startsWith(declarationPath) && !parameter.sourcePointer.slice(declarationPath.length).includes('/') && value && typeof value === 'object' && !Array.isArray(value) && 'type' in value && typeof value.type === 'string') {
        (parent as Record<string, unknown>)[key] = { ...value, defaultValue: reference }
      } else {
        if (value !== '[redacted]') throw new Error('Template cannot replace an unredacted deterministic value.')
        ;(parent as Record<string, unknown>)[key] = reference
      }
    }
    templates.push({ schemaVersion: 'pbc.blueprint-template/v1', sourceId: record.sourceId, blueprintId: record.blueprintId, baselineHash, document, parameterNames: parameters.map(parameter => parameter.name), requiresBindingReview: true, executable: false })
  }
  return validateProcessPack({ ...pack, id: options.id, revision: 1, createdAt: options.createdAt, blueprints: pack.blueprints.map(blueprint => ({ ...blueprint, reviewStatus: 'draft' })), extensions: { ...pack.extensions, 'x-pbc-template-v1': templates } })
}

export interface AgenticProposalOptions {
  variantId: string
  expectedBaselineHash: string
  afterNodeId: string
  purpose: AdvisoryPurpose
  createdAt: string
}

export async function proposeAgenticVariant(input: Blueprint, options: AgenticProposalOptions) {
  assertPortableContent(input)
  if (!validateBlueprint(input).valid) throw new Error('Proposal requires a valid canonical blueprint.')
  identifier.parse(options.variantId)
  timestamp.parse(options.createdAt)
  z.enum(ADVISORY_PURPOSES).parse(options.purpose)
  const baselineHash = await portableHash(canonicalJson(input))
  if (baselineHash !== options.expectedBaselineHash) throw new Error('Proposal baseline changed; review the new source revision first.')
  if (options.variantId === input.id) throw new Error('Proposal requires a new variant identity.')
  const { agent, addedEdge, before, after } = planAdvisoryInsertion(input, {
    afterNodeId: options.afterNodeId, agentId: `${options.variantId}-advisory`, edgeId: `${options.variantId}-advisory-input`, purpose: options.purpose,
  })
  const variant: Blueprint = { ...structuredClone(input), id: options.variantId, version: 1, reviewStatus: 'draft', createdAt: options.createdAt, nodes: [...structuredClone(input.nodes), agent], edges: [...input.edges.map(edge => edge.id === before.id ? after : { ...edge }), addedEdge] }
  if (!validateBlueprint(variant).valid) throw new Error('Proposed variant violates canonical control invariants.')
  return {
    schemaVersion: 'pbc.agentic-proposal/v1' as const, baselineHash, variant,
    diff: { addedNodes: [agent], addedEdges: [addedEdge], changedEdges: [{ before, after }], unchangedNodeIds: input.nodes.map(node => node.id), retainedApprovalIds: input.nodes.filter(node => node.kind === 'approval').map(node => node.id), removedNodeIds: [] as string[] },
    bounds: { proposals: 1 as const, addedAgents: 1 as const, tools: 0 as const, requestedOutputCharacters: 4000 as const },
    reviewRequired: true as const, executable: false as const,
  }
}