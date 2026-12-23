import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { canonicalArtifactJson } from '../../src/domain/capabilities.js'
import { DetailedApiError } from '../errors.js'
import type { ToolDescriptor } from './policy.js'
import type { SkillsReading } from './skills.js'

export interface SnapshotTool extends ToolDescriptor {
  fingerprint: string
}

export interface ProbeCall {
  tool: string
  arguments: Record<string, unknown>
  outcome: 'ok' | 'tool-error' | 'skipped' | 'failed'
  reason?: string
  bytes?: number
  /** Type structure of the result with every value removed. */
  shape?: unknown
  /** Full text, kept only for contract-describing calls (skills and action descriptions). */
  text?: string
}

export interface ContractSnapshot {
  schemaVersion: 1
  capturedAt: string
  bridge: { version: string; protocol?: string }
  ring: string
  environment?: { type?: string }
  localTools: SnapshotTool[]
  onlineTools: SnapshotTool[]
  calls: ProbeCall[]
  /** Skills read through the MCP Skills extension. Static skill files are verified against the service's size and digest. */
  skills?: SkillsReading
  /** The error code when the skills could not be read at all. */
  skillsError?: string
  /** Guidance the bridge and the connected service supplied. Review it as authoring context, not as verified content. */
  instructions?: { bridge?: string; service?: string }
  /** Fingerprint over every tool, for a quick equality check between probes. */
  fingerprint: string
}

export function toolFingerprint(tool: ToolDescriptor): string {
  const body = canonicalArtifactJson({
    name: tool.name,
    description: tool.description ?? null,
    inputSchema: tool.inputSchema,
    outputSchema: tool.outputSchema ?? null,
    annotations: tool.annotations ?? null,
  })
  return createHash('sha256').update(body).digest('hex')
}

export function contractFingerprint(tools: readonly ToolDescriptor[]): string {
  const entries = tools.map(tool => [tool.name, toolFingerprint(tool)]).sort(([left], [right]) => String(left).localeCompare(String(right)))
  return createHash('sha256').update(canonicalArtifactJson(entries)).digest('hex')
}

export function snapshotTool(tool: ToolDescriptor): SnapshotTool {
  return { ...tool, fingerprint: toolFingerprint(tool) }
}

export interface ContractDifference {
  added: string[]
  removed: string[]
  changed: string[]
}

export function compareContracts(previous: readonly SnapshotTool[], live: readonly ToolDescriptor[]): ContractDifference {
  const before = new Map(previous.map(tool => [tool.name, tool.fingerprint]))
  const after = new Map(live.map(tool => [tool.name, toolFingerprint(tool)]))
  return {
    added: [...after.keys()].filter(name => !before.has(name)).sort(),
    removed: [...before.keys()].filter(name => !after.has(name)).sort(),
    changed: [...after].filter(([name, fingerprint]) => before.has(name) && before.get(name) !== fingerprint).map(([name]) => name).sort(),
  }
}

/** Fails closed when a tool this release depends on is missing or its contract changed. Unused tools are ignored. */
export function assertUsedToolsUnchanged(previous: readonly SnapshotTool[], live: readonly ToolDescriptor[], used: readonly string[]): void {
  const difference = compareContracts(previous, live)
  const drifted = used.filter(name => difference.changed.includes(name) || difference.removed.includes(name) || !previous.some(tool => tool.name === name))
  if (drifted.length) throw new DetailedApiError('STUDIO_CONTRACT_CHANGED', `Changed or unverified tools: ${drifted.join(', ')}.`)
}

/**
 * Requests `responseMode: 'inline'` when the live tool schema advertises it, so larger read
 * results (such as multi-agent workflow definitions) are returned inline rather than as an unread resource link.
 */
export function inlineResponseMode(liveTools: readonly ToolDescriptor[], toolName: string): { responseMode: 'inline' } | Record<string, never> {
  const tool = liveTools.find(item => item.name === toolName)
  const props = tool?.inputSchema && typeof tool.inputSchema.properties === 'object' && tool.inputSchema.properties !== null
    ? tool.inputSchema.properties as Record<string, unknown>
    : undefined
  const modeProp = props && typeof props.responseMode === 'object' && props.responseMode !== null
    ? props.responseMode as Record<string, unknown>
    : undefined
  if (modeProp && (!Array.isArray(modeProp.enum) || modeProp.enum.includes('inline'))) {
    return { responseMode: 'inline' }
  }
  return {}
}

/**
 * Unwraps the Copilot Studio MCP 1.0.2 `{ status, data, error }` response envelope while remaining
 * compatible with flat fixture payloads. Only `status === 'succeeded'` authorizes success; any
 * other envelope status (`failed`, `partial`, `unknown`, `notStarted`, `accepted`, `running`) fails closed.
 */
export function unwrapMcpEnvelope(json: unknown): { failed: boolean; payload: unknown; code?: string; message?: string } {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { failed: false, payload: json }
  const root = json as Record<string, unknown>
  if (typeof root.status === 'string' && ('data' in root || 'error' in root)) {
    const status = root.status.trim().toLowerCase()
    const errorObj = root.error && typeof root.error === 'object' && !Array.isArray(root.error)
      ? root.error as Record<string, unknown>
      : undefined
    const code = typeof errorObj?.code === 'string' && errorObj.code.trim() ? errorObj.code.trim() : undefined
    const message = typeof errorObj?.message === 'string' && errorObj.message.trim() ? errorObj.message.trim() : undefined
    if (status === 'succeeded' && root.data !== undefined && !errorObj) {
      return { failed: false, payload: root.data }
    }
    return {
      failed: true,
      payload: root.data,
      ...(code ? { code } : {}),
      message: message ?? `Copilot Studio returned non-succeeded envelope status "${root.status}".`,
    }
  }
  return { failed: false, payload: json }
}

/** Replaces every value with its type so a result's structure can be recorded without its content. */
export function shapeOf(value: unknown, depth = 4): unknown {
  if (Array.isArray(value)) return depth > 0 && value.length ? [shapeOf(value[0], depth - 1), `length ${value.length}`] : 'array'
  if (value !== null && typeof value === 'object') {
    if (depth <= 0) return 'object'
    return Object.fromEntries(Object.entries(value).slice(0, 40).map(([key, child]) => [key, shapeOf(child, depth - 1)]))
  }
  return value === null ? 'null' : typeof value
}

export async function saveSnapshot(directory: string, snapshot: ContractSnapshot): Promise<string> {
  await mkdir(directory, { recursive: true })
  const stamp = snapshot.capturedAt.replace(/[:.]/g, '-')
  const path = join(directory, `snapshot-${snapshot.bridge.version}-${stamp}.json`)
  await writeFile(path, `${JSON.stringify(snapshot, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
  return path
}

export async function loadLatestSnapshot(directory: string): Promise<ContractSnapshot | undefined> {
  let names: string[]
  try {
    names = (await readdir(directory)).filter(name => /^snapshot-.+\.json$/.test(name)).sort()
  } catch {
    return undefined
  }
  const latest = names.at(-1)
  if (!latest) return undefined
  const parsed = JSON.parse(await readFile(join(directory, latest), 'utf8')) as ContractSnapshot
  return parsed.schemaVersion === 1 ? parsed : undefined
}
