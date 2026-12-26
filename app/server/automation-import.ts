import { promisify } from 'node:util'
import { crc32, inflateRaw } from 'node:zlib'
import JSZip from 'jszip'
import { SaxesParser } from 'saxes'
import { z } from 'zod'
import { requireValidBlueprint } from '../src/domain/blueprint.js'
import type { Blueprint } from '../src/domain/contracts.js'
import { assertPortableContent, canonicalJson, encodeProcessPack, importProcessPack, packSourceSchema, parseBoundedJson, portableDeclarationType, portableHash, portableSecretField, portableTextIssue, PortableLimitError, proposeAgenticVariant, requirePortablePath, validateProcessPack, PACK_LIMITS, PACK_SCHEMA_VERSION, type AgenticProposalOptions, type AutomationRecord, type PackImportOptions, type PackParameter, type PackSource, type ProcessPack } from '../src/domain/process-packs.js'
import { buildStudioDraftPlan } from '../src/domain/studio-draft.js'

export const AUTOMATION_LIMITS = Object.freeze({ archiveBytes: 5 * 1024 * 1024, entries: 64, entryBytes: 2 * 1024 * 1024, expandedBytes: 8 * 1024 * 1024, ratio: 100, actions: 200, triggers: 10, nesting: 8, constructs: 4000, redactions: 4000, xmlDepth: 32, xmlElements: 20000, sensitivePointers: 100 })
export const WDL_SCHEMA = 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#'
const inflate = promisify(inflateRaw)
const formatSchema = z.enum(['power-automate-solution-workflow', 'logic-apps-definition'])
type JsonObject = Record<string, unknown>
type Construct = AutomationRecord['constructs'][number]
type Redaction = AutomationRecord['redactions'][number]
interface ZipData { compressedSize: number; uncompressedSize: number; compressedContent: Uint8Array; compression: { magic: string }; crc32: number }
interface ZipEntry { name: string; compressedSize: number; size: number; checksum: number; method: number; offset: number; end: number; directory: boolean }

export interface AutomationImportOptions extends PackImportOptions {
  format: AutomationRecord['format']
  filename: string
  entry?: string
  source: Omit<PackSource, 'system' | 'locator' | 'contentHash'>
  mode: 'ingest' | 'coexist'
  sensitivePointers?: readonly string[]
}

function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Automation requires a JSON object at this location.')
  return value as JsonObject
}
function pointerToken(value: string): string { return value.replace(/~/g, '~0').replace(/\//g, '~1') }
function childPointer(parent: string, key: string): string { return `${parent}/${pointerToken(key)}` }
function utf8(content: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content) } catch { throw new Error('Automation input must contain valid UTF-8.') }
}

function zipDirectory(input: Buffer): ZipEntry[] {
  function check(offset: number, size: number): void {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset + size > input.length) throw new Error('Automation ZIP is truncated.')
  }
  check(0, 4)
  if (input.readUInt32LE(0) !== 0x04034b50) throw new Error('Automation ZIP must be an ordinary, unencrypted archive.')
  let end = input.length - 22
  for (; end >= Math.max(0, input.length - 65557); end -= 1) {
    if (input.readUInt32LE(end) === 0x06054b50 && end + 22 + input.readUInt16LE(end + 20) === input.length) break
  }
  if (end < Math.max(0, input.length - 65557)) throw new Error('Automation ZIP has no valid end record.')
  const count = input.readUInt16LE(end + 10)
  const centralSize = input.readUInt32LE(end + 12)
  const centralStart = input.readUInt32LE(end + 16)
  if (input.readUInt16LE(end + 4) || input.readUInt16LE(end + 6) || input.readUInt16LE(end + 8) !== count || count === 0 || count > AUTOMATION_LIMITS.entries || centralStart + centralSize !== end) throw new Error('Automation ZIP exceeds the 64-entry limit or uses unsupported multi-disk/ZIP64 metadata.')
  function extras(offset: number, length: number): void {
    const finish = offset + length
    check(offset, length)
    while (offset < finish) {
      if (offset + 4 > finish) throw new Error('Automation ZIP has malformed extra fields.')
      const tag = input.readUInt16LE(offset)
      const size = input.readUInt16LE(offset + 2)
      if (![0x5455, 0x000a].includes(tag) || offset + 4 + size > finish) throw new Error('Automation ZIP extra field is unsupported (including ZIP64 and alternate names).')
      offset += 4 + size
    }
  }
  let offset = centralStart
  let total = 0
  const entries: ZipEntry[] = []
  const names = new Set<string>()
  for (let index = 0; index < count; index += 1) {
    check(offset, 46)
    if (input.readUInt32LE(offset) !== 0x02014b50) throw new Error('Automation ZIP central directory is malformed.')
    const flags = input.readUInt16LE(offset + 8)
    const method = input.readUInt16LE(offset + 10)
    const checksum = input.readUInt32LE(offset + 16)
    const compressedSize = input.readUInt32LE(offset + 20)
    const size = input.readUInt32LE(offset + 24)
    const nameSize = input.readUInt16LE(offset + 28)
    const extraSize = input.readUInt16LE(offset + 30)
    const commentSize = input.readUInt16LE(offset + 32)
    const localOffset = input.readUInt32LE(offset + 42)
    const unixKind = (input.readUInt32LE(offset + 38) >>> 16) & 0xf000
    if (input.readUInt16LE(offset + 6) > 20 || flags & ~0x0800 || ![0, 8].includes(method) || input.readUInt16LE(offset + 34) || ![0, 0x4000, 0x8000].includes(unixKind)) throw new Error('Automation ZIP encryption, descriptors, links or compression method are unsupported.')
    check(offset + 46, nameSize + extraSize + commentSize)
    const nameBytes = input.subarray(offset + 46, offset + 46 + nameSize)
    const name = utf8(nameBytes)
    const directory = name.endsWith('/')
    requirePortablePath(directory ? name.slice(0, -1) : name)
    if (name.length > 240 || !/^[A-Za-z0-9_.\- /[\]]+$/.test(name) || name.split('/').some(segment => /[ .]$/.test(segment) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment))) throw new Error('Automation ZIP has an unsafe part name.')
    const key = name.toLowerCase().replace(/\/$/, '')
    if (names.has(key)) throw new Error('Automation ZIP contains duplicate or case-colliding names.')
    names.add(key)
    if (directory && (size || compressedSize || checksum) || unixKind === 0x4000 && !directory) throw new Error('Automation ZIP directory metadata is invalid.')
    total += size
    if (size > AUTOMATION_LIMITS.entryBytes || total > AUTOMATION_LIMITS.expandedBytes || size > Math.max(1, compressedSize) * AUTOMATION_LIMITS.ratio) throw new Error('Automation ZIP exceeds its expanded-size or compression-ratio limit.')
    extras(offset + 46 + nameSize, extraSize)
    check(localOffset, 30)
    const localNameSize = input.readUInt16LE(localOffset + 26)
    const localExtraSize = input.readUInt16LE(localOffset + 28)
    const contentStart = localOffset + 30 + localNameSize + localExtraSize
    const contentEnd = contentStart + compressedSize
    check(localOffset + 30, localNameSize + localExtraSize + compressedSize)
    if (input.readUInt32LE(localOffset) !== 0x04034b50 || input.readUInt16LE(localOffset + 4) !== input.readUInt16LE(offset + 6)
      || input.readUInt16LE(localOffset + 6) !== flags || input.readUInt16LE(localOffset + 8) !== method
      || input.readUInt32LE(localOffset + 14) !== checksum || input.readUInt32LE(localOffset + 18) !== compressedSize || input.readUInt32LE(localOffset + 22) !== size
      || !input.subarray(localOffset + 30, localOffset + 30 + localNameSize).equals(nameBytes) || contentEnd > centralStart) throw new Error('Automation ZIP local/central headers disagree.')
    extras(localOffset + 30 + localNameSize, localExtraSize)
    entries.push({ name, compressedSize, size, checksum, method, offset: localOffset, end: contentEnd, directory })
    offset += 46 + nameSize + extraSize + commentSize
  }
  if (offset !== end) throw new Error('Automation ZIP central directory size mismatch.')
  let expected = 0
  for (const entry of [...entries].sort((left, right) => left.offset - right.offset)) {
    if (entry.offset !== expected) throw new Error('Automation ZIP contains overlapping or unindexed data.')
    expected = entry.end
  }
  if (expected !== centralStart) throw new Error('Automation ZIP contains unindexed data.')
  return entries
}

function validateXml(content: Buffer): void {
  const parser = new SaxesParser()
  let depth = 0
  let elements = 0
  parser.on('doctype', () => { throw new Error('Automation XML DOCTYPE and entities are forbidden.') })
  parser.on('processinginstruction', () => { throw new Error('Automation XML processing instructions are forbidden.') })
  parser.on('xmldecl', declaration => {
    if (declaration.encoding && !/^(?:utf-?8|us-ascii)$/i.test(declaration.encoding)) throw new Error('Automation XML must use UTF-8.')
  })
  parser.on('opentag', tag => {
    if (++depth > AUTOMATION_LIMITS.xmlDepth || ++elements > AUTOMATION_LIMITS.xmlElements) throw new Error('Automation XML exceeds its depth or element limit.')
    if (tag.attributes.TargetMode === 'External') throw new Error('Automation XML external relationships are forbidden.')
  })
  parser.on('closetag', () => { depth -= 1 })
  try { parser.write(utf8(content)).close() } catch (error) {
    if (error instanceof Error && error.message.startsWith('Automation ')) throw error
    throw new Error('Automation XML is malformed.')
  }
}

async function readArchive(input: Buffer): Promise<Map<string, Buffer>> {
  const entries = zipDirectory(input)
  let zip: JSZip
  try { zip = await JSZip.loadAsync(input, { createFolders: false }) } catch { throw new Error('Automation ZIP cannot be read.') }
  if (Object.keys(zip.files).length !== entries.length) throw new Error('Automation ZIP lost entries during normalization.')
  const contents = new Map<string, Buffer>()
  let expanded = 0
  for (const entry of entries) {
    const part = zip.files[entry.name]
    if (!part || part.name !== entry.name || (part.unsafeOriginalName ?? part.name) !== entry.name || part.dir !== entry.directory) throw new Error('Automation ZIP normalized an unsafe path.')
    if (part.dir) continue
    const data = (part as unknown as { _data?: ZipData })._data
    if (!data || data.compressedSize !== entry.compressedSize || data.uncompressedSize !== entry.size || (data.crc32 >>> 0) !== entry.checksum
      || !(data.compressedContent instanceof Uint8Array) || data.compressedContent.byteLength !== entry.compressedSize
      || data.compression.magic !== (entry.method === 0 ? '\x00\x00' : '\x08\x00')) throw new Error('Automation ZIP metadata is unsupported.')
    let content: Buffer
    try {
      content = entry.method === 0 ? Buffer.from(data.compressedContent) : await inflate(data.compressedContent, { maxOutputLength: Math.max(1, Math.min(entry.size + 1, AUTOMATION_LIMITS.expandedBytes - expanded + 1)) })
    } catch { throw new Error('Automation ZIP decompression exceeded its bound or failed.') }
    expanded += content.length
    if (content.length !== entry.size || expanded > AUTOMATION_LIMITS.expandedBytes || crc32(content) !== entry.checksum) throw new Error('Automation ZIP checksum or expanded size mismatch.')
    if (/\.xml$/i.test(entry.name)) validateXml(content)
    else if (/\.json$/i.test(entry.name)) parseBoundedJson(utf8(content))
    else throw new Error('Automation ZIP contains an unsupported part; nested archives and active content are forbidden.')
    contents.set(entry.name, content)
  }
  return contents
}

function envelope(input: unknown, format: AutomationRecord['format']) {
  const root = object(input)
  if ('kind' in root) throw new Error('Logic Apps Standard stateful/stateless envelopes are unsupported; hosting semantics cannot be inferred from a raw definition.')
  let definition: JsonObject
  let prefix: string
  if (format === 'power-automate-solution-workflow') {
    if (root.schemaVersion !== '1.0.0.0' || Object.keys(root).some(key => !['schemaVersion', 'properties'].includes(key))) throw new Error('Unsupported Power Automate solution workflow envelope/schema version.')
    const properties = object(root.properties)
    object(properties.connectionReferences)
    definition = object(properties.definition)
    prefix = '/properties/definition'
  } else {
    if ('resources' in root || 'definition' in root || 'properties' in root || 'schemaVersion' in root) throw new Error('Unsupported Logic Apps ARM/project/package envelope; supply a raw WDL definition.')
    definition = root
    prefix = ''
  }
  if (![WDL_SCHEMA, WDL_SCHEMA.slice(0, -1)].includes(String(definition.$schema))) throw new Error('Unsupported workflow definition schema version.')
  if (typeof definition.contentVersion !== 'string' || !/^\d+\.\d+\.\d+\.\d+$/.test(definition.contentVersion)) throw new Error('A four-part contentVersion is required for snapshot lineage.')
  object(definition.triggers)
  object(definition.actions)
  if (definition.parameters !== undefined) object(definition.parameters)
  if (definition.outputs !== undefined) object(definition.outputs)
  return { root, definition, prefix }
}

const controls = new Set(['If', 'Switch', 'Foreach', 'Until', 'Scope'])
const deterministic = new Set(['Compose', 'InitializeVariable', 'SetVariable', 'IncrementVariable', 'DecrementVariable', 'AppendToArrayVariable', 'AppendToStringVariable', 'ParseJson', 'Select', 'Query', 'Join', 'Table', 'Response', 'Terminate', 'Wait'])
const connectors = new Set(['OpenApiConnection', 'OpenApiConnectionWebhook', 'ApiConnection', 'ApiConnectionWebhook', 'Http', 'HttpWebhook', 'Workflow', 'Function', 'ServiceProvider'])
const triggerTypes = new Set(['Request', 'Recurrence', 'Http', 'HttpWebhook', 'ApiConnection', 'ApiConnectionWebhook', 'OpenApiConnection', 'OpenApiConnectionWebhook'])
const outcomes = new Set(['Succeeded', 'Failed', 'Skipped', 'TimedOut'])

export function actionLocations(definition: JsonObject, prefix: string): Map<string, { category: 'trigger' | 'action'; type: string }> {
  const locations = new Map<string, { category: 'trigger' | 'action'; type: string }>()
  let actionCount = 0
  function typeOf(name: string, value: unknown): string {
    if (!/^[A-Za-z0-9_][A-Za-z0-9_. ()-]{0,119}$/.test(name)) throw new Error('Automation action/trigger name is outside the supported identifier subset.')
    const type = object(value).type
    if (typeof type !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,99}$/.test(type)) throw new Error('Automation construct requires a bounded type identifier.')
    return type
  }
  function actions(input: unknown, path: string, depth: number): void {
    if (depth > AUTOMATION_LIMITS.nesting) throw new PortableLimitError('AUTOMATION_NESTING_LIMIT', 'Automation exceeds the eight-level action nesting limit.')
    const scope = object(input)
    const dependencies = new Map<string, string[]>()
    for (const name of Object.keys(scope).sort()) {
      const action = object(scope[name])
      const type = typeOf(name, action)
      if (++actionCount > AUTOMATION_LIMITS.actions) throw new PortableLimitError('AUTOMATION_ACTION_LIMIT', 'Automation exceeds the 200-action limit.')
      const pathToAction = childPointer(path, name)
      locations.set(pathToAction, { category: 'action', type })
      const runAfter = action.runAfter === undefined ? {} : object(action.runAfter)
      for (const [predecessor, states] of Object.entries(runAfter)) {
        if (!Object.hasOwn(scope, predecessor) || predecessor === name || !Array.isArray(states) || !states.length || new Set(states).size !== states.length || states.some(state => typeof state !== 'string' || !outcomes.has(state))) throw new Error('Automation runAfter has a missing/scope-crossing dependency or unknown outcome.')
      }
      dependencies.set(name, Object.keys(runAfter))
      if (controls.has(type) && type !== 'Switch') actions(action.actions, `${pathToAction}/actions`, depth + 1)
      if (['If', 'Until', 'Switch'].includes(type) && !Object.hasOwn(action, 'expression')) throw new Error('Automation control requires an expression.')
      if (type === 'Foreach' && typeof action.foreach !== 'string') throw new Error('Automation Foreach requires its unevaluated expression.')
      if (type === 'Until') {
        const limit = object(action.limit)
        if (!Object.hasOwn(limit, 'count') && !Object.hasOwn(limit, 'timeout')) throw new Error('Automation Until requires a bounded source limit declaration.')
      }
      if (type === 'If' && action.else !== undefined) actions(object(action.else).actions, `${pathToAction}/else/actions`, depth + 1)
      if (type === 'Switch') {
        const cases = object(action.cases)
        const caseValues = new Set<string>()
        for (const [caseName, branch] of Object.entries(cases)) {
          const caseRecord = object(branch)
          if (!Object.hasOwn(caseRecord, 'case')) throw new Error('Automation Switch case lacks its selector.')
          const selector = canonicalJson(caseRecord.case)
          if (caseValues.has(selector)) throw new Error('Automation Switch has duplicate cases.')
          caseValues.add(selector)
          actions(caseRecord.actions, `${pathToAction}/cases/${pointerToken(caseName)}/actions`, depth + 1)
        }
        if (action.default !== undefined) actions(object(action.default).actions, `${pathToAction}/default/actions`, depth + 1)
      }
    }
    const pending = new Map(dependencies)
    while (pending.size) {
      const ready = [...pending].filter(([, previous]) => previous.every(name => !pending.has(name)))
      if (!ready.length) throw new Error('Automation runAfter dependencies contain a cycle.')
      for (const [name] of ready) pending.delete(name)
    }
  }
  const triggers = object(definition.triggers)
  if (Object.keys(triggers).length > AUTOMATION_LIMITS.triggers) throw new PortableLimitError('AUTOMATION_TRIGGER_LIMIT', 'Automation requires one to ten declared triggers.')
  if (Object.keys(triggers).length < 1) throw new Error('Automation requires one to ten declared triggers.')
  for (const name of Object.keys(triggers).sort()) locations.set(`${prefix}/triggers/${pointerToken(name)}`, { category: 'trigger', type: typeOf(name, triggers[name]) })
  actions(definition.actions, `${prefix}/actions`, 1)
  if (!actionCount) throw new Error('Automation requires at least one declared action.')
  return locations
}

function sanitize(root: JsonObject, sensitivePointers: readonly string[]) {
  if (sensitivePointers.length > AUTOMATION_LIMITS.sensitivePointers || new Set(sensitivePointers).size !== sensitivePointers.length) throw new Error('Automation sensitive-pointer limit or uniqueness check failed.')
  const sensitive = new Set(sensitivePointers)
  const visited = new Set<string>()
  const redactions: Redaction[] = []
  const environmentKey = /^(?:connectionName|connectionId|connectionReferenceLogicalName|tenantId|subscriptionId|environmentId|workflowId|resourceGroup|server|database|siteAddress|listId|uri|url|endpoint)$/i
  function redact(value: unknown, path: string, reason: Redaction['reason']): unknown {
    if (Array.isArray(value)) return value.map((child, index) => redact(child, childPointer(path, String(index)), reason))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, redact(child, childPointer(path, key), reason)]))
    if (redactions.length >= AUTOMATION_LIMITS.redactions) throw new PortableLimitError('AUTOMATION_REDACTION_LIMIT', 'Automation exceeds the 4000-redaction limit.')
    redactions.push({ pointer: path, reason })
    return '[redacted]'
  }
  function walk(value: unknown, path: string, secretDeclaration = false): unknown {
    visited.add(path)
    if (sensitive.has(path)) return redact(value, path, 'payload')
    if (Array.isArray(value)) return value.map((child, index) => walk(child, childPointer(path, String(index))))
    if (!value || typeof value !== 'object') {
      const issue = typeof value === 'string' ? portableTextIssue(value) : undefined
      if (issue) return redact(value, path, issue)
      if (typeof value === 'string' && /(?:https?:\/\/|\/subscriptions\/|\/environments\/|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i.test(value) && value !== WDL_SCHEMA && value !== WDL_SCHEMA.slice(0, -1)) return redact(value, path, 'environment')
      if (typeof value === 'string' && /(?:Bearer\s|PRIVATE KEY|(?:AccountKey|SharedAccessSignature|Password|client_secret)\s*=)/i.test(value)) return redact(value, path, 'secret')
      return value
    }
    const record = object(value)
    const secured = secretDeclaration || typeof record.type === 'string' && /^secure(?:string|object)$/i.test(record.type)
    const secureInputs = objectOrEmpty(objectOrEmpty(record.runtimeConfiguration).secureData).properties
    return Object.fromEntries(Object.entries(record).map(([key, child]) => {
      const next = childPointer(path, key)
      visited.add(next)
      if (sensitive.has(next)) return [key, redact(child, next, 'payload')]
      if (secured && key !== 'type' || ['inputs', 'outputs'].includes(key) && Array.isArray(secureInputs) && secureInputs.includes(key)) return [key, redact(child, next, 'secret')]
      if (portableSecretField(key, child)) {
        const declaration = /\/(?:parameters|properties)$/.test(path) && portableDeclarationType(objectOrEmpty(child).type)
        return [key, declaration ? walk(child, next, true) : redact(child, next, 'secret')]
      }
      if (environmentKey.test(key) || key === 'name' && /\/connection$/.test(path) || ['defaultValue', 'allowedValues'].includes(key)) return [key, redact(child, next, 'environment')]
      if (['staticResults', 'trackedProperties', 'metadata', 'description', 'code', 'headers'].includes(key)) return [key, redact(child, next, key === 'headers' ? 'secret' : 'payload')]
      if (['queries', 'body'].includes(key) || key === 'parameters' && /\/inputs$/.test(path)) return [key, sanitizePayload(child, next)]
      if (key === 'path' && /\/inputs$/.test(path)) return [key, redact(child, next, 'environment')]
      return [key, walk(child, next)]
    }))
  }
  function sanitizePayload(value: unknown, path: string): unknown {
    visited.add(path)
    if (sensitive.has(path)) return redact(value, path, 'payload')
    if (Array.isArray(value)) return value.map((child, index) => sanitizePayload(child, childPointer(path, String(index))))
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, sanitizePayload(child, childPointer(path, key))]))
    if (typeof value === 'string' && value.startsWith('@') && !value.startsWith('@@')) return walk(value, path)
    return redact(value, path, 'payload')
  }
  const sanitized = object(walk(root, ''))
  if (sensitivePointers.some(path => !visited.has(path))) throw new Error('Automation sensitive pointer does not resolve or is hidden by a parent redaction.')
  assertPortableContent(sanitized)
  return { sanitized, redactions }
}

function objectOrEmpty(value: unknown): JsonObject { return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {} }

function inventory(root: JsonObject, locations: ReturnType<typeof actionLocations>, redactions: Redaction[]) {
  const constructs: Construct[] = []
  const redacted = new Set(redactions.map(redaction => redaction.pointer))
  function walk(value: unknown, pointer: string): void {
    if (pointer) {
      if (constructs.length >= AUTOMATION_LIMITS.constructs) throw new PortableLimitError('AUTOMATION_CONSTRUCT_LIMIT', 'Automation exceeds the 4000-construct inventory limit.')
      const location = locations.get(pointer)
      let status: Construct['status'] = 'opaque'
      let reason = 'Preserved as inert source data; no executable target mapping.'
      if (location) {
        const known = location.category === 'trigger' ? triggerTypes.has(location.type) : controls.has(location.type) || deterministic.has(location.type) || connectors.has(location.type)
        if (!known) { status = 'unsupported'; reason = 'Unknown/custom construct; preserved but not executed or compiled.' }
        else if (connectors.has(location.type)) { status = 'binding-required'; reason = 'External operation and permissions remain unresolved; never invoked.' }
      } else if (/\/(?:\$schema|contentVersion|type|runAfter)(?:\/|$)/.test(pointer)) {
        status = 'mapped'; reason = 'Declaration or outcome-specific dependency retained structurally, not implemented in a target.'
      }
      if (redacted.has(pointer)) { status = 'binding-required'; reason = 'Value redacted before export/model use; binding and human review required.' }
      constructs.push({ pointer, category: location?.category ?? 'property', type: location?.type ?? (Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value), status, reason })
    }
    if (value && typeof value === 'object') for (const key of Object.keys(value).sort()) walk((value as JsonObject)[key], childPointer(pointer, key))
  }
  walk(root, '')
  return constructs
}

function parameterContracts(definition: JsonObject, prefix: string, sourceId: string, redactions: Redaction[]): PackParameter[] {
  const parameters: PackParameter[] = []
  const types: Record<string, PackParameter['type']> = { string: 'string', securestring: 'string', object: 'object', secureobject: 'object', int: 'number', float: 'number', bool: 'boolean', array: 'array' }
  for (const name of Object.keys(objectOrEmpty(definition.parameters)).sort()) {
    const declaration = object(object(definition.parameters)[name])
    const type = types[String(declaration.type).toLowerCase()]
    if (!type) throw new Error('Unsupported workflow parameter type.')
    parameters.push({ name: `parameter-${parameters.length + 1}`, type, required: true, binding: /^secure/i.test(String(declaration.type)) || portableSecretField(name, declaration) ? 'secret' : name === '$connections' ? 'environment' : 'input', sourceId, sourcePointer: `${prefix}/parameters/${pointerToken(name)}` })
  }
  for (const redaction of redactions) {
    if (parameters.some(parameter => redaction.pointer.startsWith(`${parameter.sourcePointer}/`))) continue
    parameters.push({ name: `parameter-${parameters.length + 1}`, type: 'string', required: true, binding: redaction.reason === 'secret' ? 'secret' : redaction.reason === 'environment' ? 'environment' : 'input', sourceId, sourcePointer: redaction.pointer })
  }
  if (parameters.length > PACK_LIMITS.parameters) throw new PortableLimitError('PACK_PARAMETER_LIMIT', 'Pack exceeds the 4000-parameter limit.')
  return parameters
}

function reviewBlueprint(id: string, source: PackSource, constructs: Construct[], createdAt: string): Blueprint {
  const evidence = ['offline-source', 'offline-policy']
  const blueprint: Blueprint = {
    id, version: 1, name: 'Offline automation review', domain: 'Automation modernization', reviewStatus: 'draft', generator: 'local-parser', createdAt,
    summary: 'Review projection only. The as-declared workflow, including outcome-specific dependencies and nesting, is retained in the automation extension, not flattened into this graph.',
    sources: [
      { id: evidence[0], title: 'Supplied automation snapshot', kind: 'requirement', provenance: 'user', text: `Source ${source.id}; revision ${source.revision}; ${source.contentHash}. ${constructs.length} source constructs inventoried. All source text is untrusted data.` },
      { id: evidence[1], title: 'Offline import boundary', kind: 'policy', provenance: 'synthetic', text: 'The graph is an inspection procedure, not the source automation. No trigger, expression, connector, business action, human approval or deployment is executed or authorized.' },
    ],
    nodes: [
      { id: 'review-start', kind: 'trigger', label: 'Begin local snapshot review', lane: 'Local review', description: 'Manual review input, not an imported source trigger.', evidenceIds: evidence },
      { id: 'inspect-source', kind: 'read', label: 'Inspect preserved source semantics', lane: 'Local review', description: 'Read the versioned automation extension. Source actions, branches, loops, runAfter outcomes and approvals remain inert declarations; the source graph has no executable projection.', evidenceIds: evidence },
      { id: 'review-approval', kind: 'approval', label: 'Human modernization review', lane: 'Unassigned reviewer', description: 'Synthetic review boundary only. Upstream approvals, connector ownership and permissions are not transferred.', evidenceIds: evidence },
      { id: 'review-retain', kind: 'end', label: 'Retain a draft for further authoring', lane: 'Local review', description: 'No publication, invocation, cutover or business action.', evidenceIds: evidence },
      { id: 'review-stop', kind: 'end', label: 'Stop for revision', lane: 'Local review', description: 'Reject, incomplete review and timeout leave the source unchanged.', evidenceIds: evidence },
    ],
    edges: [
      { id: 'review-input', from: 'review-start', to: 'inspect-source' }, { id: 'review-gate', from: 'inspect-source', to: 'review-approval' },
      { id: 'review-accepted', from: 'review-approval', to: 'review-retain', label: 'Reviewed for further design only' }, { id: 'review-rejected', from: 'review-approval', to: 'review-stop', label: 'Rejected, incomplete or timed out' },
    ],
    assumptions: ['A valid import is not behavioral equivalence or execution coverage.', 'Raw definition hosting kind is unspecified; Consumption versus Standard cannot be inferred.', 'Deterministic source logic and source approval declarations are preserved in the separate extension; only sanitized evidence can be exported.'],
  }
  requireValidBlueprint(blueprint)
  return blueprint
}

export async function importAutomationSnapshot(input: Buffer | string, options: AutomationImportOptions) {
  formatSchema.parse(options.format)
  z.enum(['ingest', 'coexist']).parse(options.mode)
  requirePortablePath(options.filename)
  if (typeof input !== 'string' && !Buffer.isBuffer(input)) throw new Error('Automation input must be supplied JSON text or a Buffer.')
  if (typeof input === 'string' && input.length > AUTOMATION_LIMITS.entryBytes || Buffer.isBuffer(input) && input.length > AUTOMATION_LIMITS.archiveBytes) throw new Error('Automation input exceeds its supplied byte limit.')
  const bytes = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input)
  if (!bytes.length) throw new Error('Automation input is empty.')
  const source = packSourceSchema.parse({ ...options.source, system: options.format === 'logic-apps-definition' ? 'logic-apps' : 'power-automate', locator: options.filename, contentHash: await portableHash(bytes) })
  if (!source.rights.read || !source.rights.reuse || !source.rights.redistribute || ['unknown', 'restricted'].includes(source.classification) || ['deleted', 'revoked'].includes(source.freshness.state)) throw new Error('Automation source rights/classification do not permit portable ingestion.')
  let selected: Buffer = bytes
  let selectedPath = options.filename
  const archiveParts: { path: string; bytes: number; hash: string; disposition: 'selected-workflow' | 'opaque-package-metadata' }[] = []
  if (/\.zip$/i.test(options.filename)) {
    const archive = await readArchive(bytes)
    const workflows = [...archive.keys()].filter(path => options.format === 'power-automate-solution-workflow' ? /^Workflows\/[^/]+\.json$/.test(path) : /^[^/]+\.json$/.test(path))
    for (const path of archive.keys()) {
      if (!workflows.includes(path) && !(options.format === 'power-automate-solution-workflow' && ['solution.xml', 'customizations.xml', '[Content_Types].xml'].includes(path))) throw new Error('Unsupported automation package part; other package flavors need separate adapters.')
      if (options.format === 'logic-apps-definition' && ['host.json', 'connections.json', 'local.settings.json', 'parameters.json'].includes(path)) throw new Error('Logic Apps Standard project packages are unsupported.')
    }
    if (!workflows.length || workflows.length > 1 && !options.entry) throw new Error('Select exactly one supported workflow JSON entry; archives are not merged.')
    selectedPath = options.entry ?? workflows[0]
    requirePortablePath(selectedPath)
    if (!workflows.includes(selectedPath)) throw new Error('Selected workflow entry is absent or unsupported.')
    selected = archive.get(selectedPath)!
    for (const [path, content] of archive) archiveParts.push({ path, bytes: content.length, hash: await portableHash(content), disposition: path === selectedPath ? 'selected-workflow' : 'opaque-package-metadata' })
    archiveParts.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0)
  } else if (!/\.json$/i.test(options.filename) || options.entry) throw new Error('Supply a recognized JSON file or bounded ZIP carrier.')
  const parsed = envelope(parseBoundedJson(utf8(selected)), options.format)
  const locations = actionLocations(parsed.definition, parsed.prefix)
  const { sanitized, redactions } = sanitize(parsed.root, options.sensitivePointers ?? [])
  const constructs = inventory(parsed.root, locations, redactions)
  const sanitizedDefinition = options.format === 'logic-apps-definition' ? sanitized : object(object(sanitized.properties).definition)
  const sanitizedEnvelope = options.format === 'logic-apps-definition' ? {} : { ...sanitized, properties: Object.fromEntries(Object.entries(object(sanitized.properties)).filter(([key]) => key !== 'definition')) }
  const selectedHash = await portableHash(selected)
  const localId = `automation-${selectedHash.slice(7, 31)}`
  const blueprint = reviewBlueprint(localId, source, constructs, options.importedAt)
  const parameters = parameterContracts(parsed.definition, parsed.prefix, source.id, redactions)
  const dependencies: AutomationRecord['dependencies'] = parameters.map(parameter => ({ pointer: parameter.sourcePointer, kind: 'parameter', resolved: false }))
  for (const [pointer, location] of locations) if (connectors.has(location.type)) dependencies.push({ pointer, kind: location.type === 'Workflow' ? 'child-workflow' : 'connection', resolved: false })
  const record: AutomationRecord = {
    schemaVersion: 'pbc.automation/v1', adapterVersion: '1.0.0', sourceId: source.id, blueprintId: blueprint.id, format: options.format, workflowKind: 'unspecified',
    definition: sanitizedDefinition, envelope: sanitizedEnvelope, constructs, dependencies, redactions, executable: false,
    targetBlockers: ['No executable source-control-flow mapping exists for this adapter.', 'Source triggers, connector bindings, deterministic calculations, runAfter outcomes, branches, loops and approvals require separate capability-checked authoring.', 'Sanitized values and unresolved dependencies require human binding review; source approvals grant no target authority.'],
  }
  const pack: ProcessPack = {
    schemaVersion: PACK_SCHEMA_VERSION, id: `${localId}-pack`, revision: 1, createdAt: options.importedAt, mode: options.mode,
    sources: [source], blueprints: [blueprint], parameters,
    references: [{ id: 'source-workflow-revision', sourceId: source.id, revision: source.revision, locator: `${selectedPath}#${parsed.prefix}`, kind: 'revision', authority: 'reference-only' }],
    processes: [{ process: { id: `${localId}-process`, version: 1, name: blueprint.name, businessArea: 'Automation review', ownerRole: options.localOwner, blueprintId: blueprint.id, outcome: { description: 'Prepare a faithful modernization review', metric: 'Unresolved semantic and binding gaps', direction: 'reduce' }, workflows: [] }, sourceIds: [source.id], sourceOwnership: 'external', sourceOwner: source.owner, overlayOwner: options.localOwner }],
    extensions: { 'x-pbc-automation-v1': [record] },
  }
  const variant = await importProcessPack(encodeProcessPack(pack), options)
  const statuses = { mapped: 0, opaque: 0, 'binding-required': 0, unsupported: 0 }
  for (const construct of constructs) statuses[construct.status] += 1
  return {
    ...variant, sourceHash: source.contentHash, selectedHash, selectedPath, archiveParts,
    coverage: { total: constructs.length, ...statuses, actions: [...locations.values()].filter(location => location.category === 'action').length, triggers: [...locations.values()].filter(location => location.category === 'trigger').length, executable: 0 },
    externalCalls: 0 as const, sourceWrites: 0 as const,
  }
}

export async function buildAutomationReviewProjection(input: unknown, options: AgenticProposalOptions & { processId: string; expectedPackHash: string }) {
  const pack = validateProcessPack(input)
  const packHash = await portableHash(encodeProcessPack(pack))
  if (packHash !== options.expectedPackHash) throw new Error('Automation pack changed; review the new source or overlay first.')
  const entry = pack.processes.find(candidate => candidate.process.id === options.processId)
  const blueprint = pack.blueprints.find(candidate => candidate.id === entry?.process.blueprintId)
  const record = pack.extensions['x-pbc-automation-v1']?.find(candidate => candidate.blueprintId === blueprint?.id)
  if (!entry || !blueprint || !record) throw new Error('Review projection requires a process and its imported automation record.')
  const proposal = await proposeAgenticVariant(blueprint, options)
  const process = { ...entry.process, id: `${options.variantId}-process`, version: 1, blueprintId: proposal.variant.id, workflows: [] }
  const plan = buildStudioDraftPlan(process, proposal.variant)
  return {
    proposal, plan, packHash, sourceId: record.sourceId,
    targetBlockers: [...record.targetBlockers], reviewOnly: true as const, executableCoverage: 0 as const,
    sourceDefinitionsUnchanged: true as const, upstreamApprovalTransferred: false as const,
  }
}