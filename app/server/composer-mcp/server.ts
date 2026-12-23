import { z } from 'zod'
import { ApiError } from '../errors.js'
import type { BlueprintStore } from '../store.js'
import { identifierSchema } from '../validation.js'

export const COMPOSER_MCP_PROTOCOL_VERSION = '2024-11-05'
export const COMPOSER_MCP_SERVER_INFO = {
  name: 'process-blueprint-composer',
  version: '0.2.0',
} as const

export const COMPOSER_MCP_ALLOWED_TOOLS = [
  'list_blueprints',
  'get_blueprint',
  'list_processes',
  'propose_blueprint_edit',
] as const

export type ComposerMcpToolName = (typeof COMPOSER_MCP_ALLOWED_TOOLS)[number]

const emptyArgsSchema = z.strictObject({})
const getBlueprintArgsSchema = z.strictObject({
  id: identifierSchema,
  version: z.number().int().positive().optional(),
})
const labelText = z.string().trim().min(1).max(240).regex(/^[^\p{Cc}]+$/u)
const laneText = z.string().trim().min(1).max(120).regex(/^[^\p{Cc}]+$/u)
const boundedText = z.string().trim().min(1).max(4000)
const proposeEditArgsSchema = z.strictObject({
  blueprintId: identifierSchema,
  expectedVersion: z.number().int().positive(),
  nodeId: identifierSchema,
  patch: z.strictObject({
    label: labelText.optional(),
    lane: laneText.optional(),
    description: boundedText.optional(),
    instructions: boundedText.optional(),
  }).refine(
    patch => patch.label !== undefined || patch.lane !== undefined || patch.description !== undefined || patch.instructions !== undefined,
    'At least one editable node field (label, lane, description, or instructions) must be supplied.',
  ),
  rationale: z.string().trim().min(1).max(500).regex(/^[^\p{Cc}]+$/u),
})

export const COMPOSER_MCP_TOOL_DEFINITIONS = [
  {
    name: 'list_blueprints',
    description: 'Read-only: list saved process blueprints (IDs, names, domains, versions, and review status). Never mutates data.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'get_blueprint',
    description: 'Read-only: read one saved blueprint (or exact historical revision) with its steps, edges, and evidence sources.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['id'],
      properties: {
        id: { type: 'string', description: 'Blueprint identifier.' },
        version: { type: 'integer', minimum: 1, description: 'Optional exact revision number.' },
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'list_processes',
    description: 'Read-only: list managed processes in the catalog (IDs, names, business areas, owners, blueprint links, and workflow counts).',
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'propose_blueprint_edit',
    description: 'Propose-only: stage a proposed edit to one blueprint step for a person to review and apply or reject in the Composer. Never modifies the saved blueprint directly.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['blueprintId', 'expectedVersion', 'nodeId', 'patch', 'rationale'],
      properties: {
        blueprintId: { type: 'string' },
        expectedVersion: { type: 'integer', minimum: 1 },
        nodeId: { type: 'string' },
        patch: {
          type: 'object',
          additionalProperties: false,
          properties: {
            label: { type: 'string' },
            lane: { type: 'string' },
            description: { type: 'string' },
            instructions: { type: 'string' },
          },
        },
        rationale: { type: 'string', description: 'Single-line explanation for the human reviewer.' },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
] as const

export interface JsonRpcResponse {
  readonly jsonrpc: '2.0'
  readonly id: string | number | null
  readonly result?: unknown
  readonly error?: { readonly code: number; readonly message: string }
}

function ok(id: string | number | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result }
}

function err(id: string | number | null, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

function toolResult(payload: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    structuredContent: payload,
    ...(isError ? { isError: true } : {}),
  }
}

/**
 * Propose-only Composer MCP JSON-RPC 2.0 server (#50, AD-0015 amendment).
 * Treats every agent input as untrusted, restricts execution to the strict 4-tool allowlist,
 * and never mutates saved blueprints, processes, or catalog records without explicit human review.
 */
export function handleComposerMcpMessage(store: BlueprintStore, message: unknown): JsonRpcResponse | null {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return err(null, -32600, 'Invalid JSON-RPC request object.')
  }
  const req = message as Record<string, unknown>
  if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
    return err(null, -32600, 'Expected JSON-RPC 2.0 request with string method.')
  }
  const hasId = 'id' in req
  if (!hasId) {
    // JSON-RPC notifications (e.g. `notifications/initialized`) require no response.
    return null
  }
  const rawId = req.id
  if (rawId !== null && typeof rawId !== 'string' && !(typeof rawId === 'number' && Number.isFinite(rawId))) {
    return err(null, -32600, 'JSON-RPC id must be a string, finite number, or null.')
  }
  const id: string | number | null = rawId
  const params = req.params && typeof req.params === 'object' && !Array.isArray(req.params)
    ? req.params as Record<string, unknown>
    : {}

  switch (req.method) {
    case 'initialize':
      return ok(id, {
        protocolVersion: COMPOSER_MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: COMPOSER_MCP_SERVER_INFO,
        instructions: 'Process Blueprint Composer MCP server is strictly read-only and propose-only. Agents may inspect blueprints/processes and stage edit proposals; a person must review and apply or reject every proposal.',
      })
    case 'ping':
      return ok(id, {})
    case 'tools/list':
      return ok(id, { tools: COMPOSER_MCP_TOOL_DEFINITIONS })
    case 'tools/call': {
      const name = typeof params.name === 'string' ? params.name : ''
      const args = params.arguments ?? {}
      if (!(COMPOSER_MCP_ALLOWED_TOOLS as readonly string[]).includes(name)) {
        return err(id, -32602, `Tool "${name.slice(0, 80)}" is not on the Composer MCP allowlist. Direct writes, SQL, and arbitrary URL fetches are refused.`)
      }
      if (args === null || typeof args !== 'object' || Array.isArray(args)) {
        return err(id, -32602, 'Tool arguments must be a JSON object.')
      }
      try {
        if (name === 'list_blueprints') {
          const parsed = emptyArgsSchema.safeParse(args)
          if (!parsed.success) return err(id, -32602, 'Invalid arguments for list_blueprints.')
          const blueprints = store.listBlueprints().map(bp => ({
            id: bp.id,
            name: bp.name,
            domain: bp.domain,
            version: bp.version,
            reviewStatus: bp.reviewStatus,
            generator: bp.generator,
            nodeCount: bp.nodes.length,
          }))
          return ok(id, toolResult({ blueprints }))
        }
        if (name === 'get_blueprint') {
          const parsed = getBlueprintArgsSchema.safeParse(args)
          if (!parsed.success) return err(id, -32602, 'Invalid arguments for get_blueprint.')
          const blueprint = parsed.data.version !== undefined
            ? store.getBlueprintRevision(parsed.data.id, parsed.data.version)?.snapshot
            : store.getBlueprint(parsed.data.id)
          if (!blueprint) return ok(id, toolResult({ error: 'Blueprint not found.' }, true))
          return ok(id, toolResult({ blueprint }))
        }
        if (name === 'list_processes') {
          const parsed = emptyArgsSchema.safeParse(args)
          if (!parsed.success) return err(id, -32602, 'Invalid arguments for list_processes.')
          const processes = store.listProcesses().map(proc => ({
            id: proc.id,
            version: proc.version,
            name: proc.name,
            businessArea: proc.businessArea,
            ownerRole: proc.ownerRole,
            blueprintId: proc.blueprintId,
            workflowCount: proc.workflows.length,
          }))
          return ok(id, toolResult({ processes }))
        }
        if (name === 'propose_blueprint_edit') {
          const parsed = proposeEditArgsSchema.safeParse(args)
          if (!parsed.success) {
            return err(id, -32602, `Invalid arguments for propose_blueprint_edit: ${parsed.error.issues[0]?.message ?? 'schema mismatch'}`)
          }
          const proposal = store.createMcpProposal({
            toolName: 'propose_blueprint_edit',
            blueprintId: parsed.data.blueprintId,
            expectedVersion: parsed.data.expectedVersion,
            nodeId: parsed.data.nodeId,
            patch: parsed.data.patch,
            rationale: parsed.data.rationale,
          })
          return ok(id, toolResult({
            proposal,
            applied: false,
            requiresHumanReview: true,
            note: 'Proposal recorded for human review. The saved blueprint has NOT been modified.',
          }))
        }
        return err(id, -32602, 'Unsupported tool.')
      } catch (error) {
        if (error instanceof ApiError) {
          return ok(id, toolResult({ code: error.code, error: error.message }, true))
        }
        return err(id, -32603, 'Internal error handling Composer MCP tool call.')
      }
    }
    default:
      return err(id, -32601, `Method "${req.method.slice(0, 80)}" is not supported by the Composer MCP server.`)
  }
}
