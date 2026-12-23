import { z } from 'zod'

export const agentSchemaName = z.string().max(200).regex(/^[a-zA-Z_][a-zA-Z0-9_.-]*$/)
const reference = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('Workflow'), id: z.guid() }),
  z.strictObject({ kind: z.literal('Agent'), schemaName: agentSchemaName }),
])
const draftCall = z.strictObject({
  action: z.literal('create'),
  responseMode: z.literal('inline').optional(),
  parameters: z.strictObject({
    publish: z.literal(false),
    displayName: z.string().min(1).max(30),
    definition: z.strictObject({
      schemaVersion: z.literal('1.0'),
      name: z.string().min(1).max(100),
      goal: z.string().min(1).max(2000),
      assets: z.array(reference).min(1).max(10).refine(items => items.some(item => item.kind === 'Workflow')),
      steps: z.array(z.strictObject({
        id: z.string().regex(/^step-[1-9][0-9]?$/),
        label: z.string().min(1).max(120),
        mode: z.enum(['manual', 'assisted', 'automated']),
        assets: z.array(reference).min(1).max(10).optional(),
      })).min(1).max(30),
    }),
  }),
})

/**
 * What a call can do. `session` calls occupy or change the bridge's connection state (sign-in, environment
 * selection, discovery) and are serialized with each other, because the bridge rejects overlapping ones.
 * `connection-write`, `authoring-write`, `publish`, `run` and `delete` are durable cloud effects.
 */
export type SideEffect = 'read' | 'session' | 'connection-write' | 'authoring-write' | 'publish' | 'run' | 'delete'

export interface ToolDescriptor {
  name: string
  description?: string
  inputSchema: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  annotations?: Record<string, unknown>
}

/** Local tools of the pinned bridge (verified against @microsoft/copilot-studio-mcp 1.0.4). */
export const BRIDGE_TOOLS = {
  status: 'copilot_studio_status',
  connect: 'copilot_studio_connect',
  listEnvironments: 'copilot_studio_list_environments',
  selectEnvironment: 'copilot_studio_select_environment',
  disconnect: 'copilot_studio_disconnect',
  clearReadCache: 'copilot_studio_clear_read_cache',
  prepareConnection: 'copilot_studio_prepare_connection',
  setupConnection: 'copilot_studio_setup_connection',
  connectionSetupStatus: 'copilot_studio_connection_setup_status',
} as const

const bridgeSideEffects: ReadonlyMap<string, SideEffect> = new Map<string, SideEffect>([
  [BRIDGE_TOOLS.status, 'read'],
  [BRIDGE_TOOLS.listEnvironments, 'session'],
  [BRIDGE_TOOLS.connectionSetupStatus, 'read'],
  [BRIDGE_TOOLS.prepareConnection, 'read'],
  [BRIDGE_TOOLS.clearReadCache, 'session'],
  [BRIDGE_TOOLS.connect, 'session'],
  [BRIDGE_TOOLS.selectEnvironment, 'session'],
  [BRIDGE_TOOLS.disconnect, 'session'],
  [BRIDGE_TOOLS.setupConnection, 'connection-write'],
])

/** No grant can enable these in this release. Connection setup creates real Power Platform records. */
const neverGranted: ReadonlySet<string> = new Set([BRIDGE_TOOLS.setupConnection])

/** Access is granted by tool name only. A tool's own annotations, such as readOnlyHint, never grant access. */
export type Grant =
  | { readonly tool: string; readonly sideEffect: SideEffect }
  | { readonly tool: string; readonly actions: readonly string[]; readonly sideEffect: SideEffect }
  | { readonly skills: 'read' }

export type Decision =
  | { readonly allowed: true; readonly sideEffect: SideEffect }
  | { readonly allowed: false; readonly reason: string }

/** Grants for the human-driven sign-in and environment selection flow. Add a grant only when code uses it. */
export const connectionGrants: readonly Grant[] = [
  { tool: BRIDGE_TOOLS.status, sideEffect: 'read' },
  { tool: BRIDGE_TOOLS.listEnvironments, sideEffect: 'session' },
  { tool: BRIDGE_TOOLS.connect, sideEffect: 'session' },
  { tool: BRIDGE_TOOLS.selectEnvironment, sideEffect: 'session' },
  { tool: BRIDGE_TOOLS.disconnect, sideEffect: 'session' },
]

/**
 * The read-only probe additionally reads the service's verified skills and calls a short, named list of
 * documented read operations. `describe_actions` is served by `discover_resources`; the management tools have no such
 * action. Any other service tool is listed in the snapshot but never called.
 */
export const probeGrants: readonly Grant[] = [
  ...connectionGrants,
  { skills: 'read' },
  { tool: 'discover_resources', actions: ['describe_actions'], sideEffect: 'read' },
  { tool: 'get_copilot_studio_skills', sideEffect: 'read' },
  { tool: 'get_consumption', sideEffect: 'read' },
]

/**
 * Grants for unpublished draft authoring and readback over Copilot Studio MCP (AD-0014 amendment, 2026-11-07).
 * Includes only read-only discovery/validation/readback plus non-destructive unpublished draft `create`.
 * Destructive actions (`delete`, `publish`, `set_enabled`, `test`, `update`) and connection setup stay denied.
 */
export const processAgentOutline: Grant = {
  tool: 'manage_agents', actions: ['get_definition'], sideEffect: 'read',
}

export const reviewedProcessDraft: Grant = {
  tool: 'manage_processes', actions: ['create'], sideEffect: 'authoring-write',
}

export const authoringGrants: readonly Grant[] = [
  ...connectionGrants,
  { skills: 'read' },
  { tool: 'get_copilot_studio_skills', sideEffect: 'read' },
  { tool: 'discover_resources', actions: ['list_connections', 'describe_actions'], sideEffect: 'read' },
  { tool: 'get_consumption', actions: ['environment_capacity', 'workflow_usage', 'workflow_consumption'], sideEffect: 'read' },
  { tool: 'manage_processes', actions: ['inspect', 'get'], sideEffect: 'read' },
  { tool: 'manage_workflows', actions: ['validate', 'list', 'search', 'get_definition', 'get_summary', 'list_runs', 'get_run', 'list_run_actions', 'inspect_run'], sideEffect: 'read' },
  { tool: 'manage_workflows', actions: ['create'], sideEffect: 'authoring-write' },
]

/**
 * Opt-in grants for publishing one draft after a person confirms it (AD-0014 amendment, #106). The additions to
 * `authoringGrants` are `manage_workflows` `publish`, which the live service documents as publishing the persisted
 * workflow and requesting enablement, and the bridge's local `copilot_studio_clear_read_cache`, which the publish path
 * calls before every safety-critical read because the bridge caches reads for up to a minute. Nothing here runs a
 * workflow, deletes one or changes its enablement afterwards. Only `StudioMcpPublisher` calls `publish`, and only with a
 * verified single-use exact-scope approval.
 */
export const approvedPublishGrants: readonly Grant[] = [
  ...authoringGrants,
  { tool: BRIDGE_TOOLS.clearReadCache, sideEffect: 'session' },
  { tool: 'manage_workflows', actions: ['publish'], sideEffect: 'publish' },
]

/**
 * Opt-in grants for service-side test execution (AD-0014 amendment, #47).
 * Never included in default authoringGrants; requires explicit exact-scope approval enforcement in StudioMcpEvaluator.
 */
export const approvedTestExecutionGrants: readonly Grant[] = [
  ...authoringGrants,
  { tool: 'manage_workflows', actions: ['test'], sideEffect: 'run' },
]

export class StudioPolicy {
  private readonly grants: readonly Grant[]
  readonly allowsSkills: boolean

  constructor(grants: readonly Grant[]) {
    for (const grant of grants) {
      if (!('tool' in grant)) continue
      if (neverGranted.has(grant.tool)) throw new Error(`${grant.tool} cannot be granted in this release.`)
      const known = bridgeSideEffects.get(grant.tool)
      if (known && known !== grant.sideEffect) throw new Error(`${grant.tool} is a ${known} tool and cannot be granted as ${grant.sideEffect}.`)
    }
    this.grants = grants
    this.allowsSkills = grants.some(grant => 'skills' in grant)
  }

  decide(name: string, descriptor: ToolDescriptor | undefined, args: Readonly<Record<string, unknown>>): Decision {
    if (name === 'manage_agents' && args.action === 'get_definition' &&
        !z.strictObject({ action: z.literal('get_definition'), responseMode: z.literal('inline').optional(),
          parameters: z.strictObject({ agentId: z.guid(), view: z.literal('outline') }) }).safeParse(args).success)
      return { allowed: false, reason: 'Only a saved agent outline may be read.' }
    if (name === 'manage_processes' && args.action === 'create') {
      if (!draftCall.safeParse(args).success) {
        return { allowed: false, reason: 'Only an explicitly unpublished process draft is permitted.' }
      }
    }
    if (name === 'manage_workflows' && args.action === 'set_enabled'
      && (args.parameters as { enabled?: unknown } | undefined)?.enabled !== false) {
      return { allowed: false, reason: 'Only deactivation is permitted.' }
    }
    if (!descriptor) return { allowed: false, reason: `"${name}" is not in the current tool list.` }
    if (neverGranted.has(name)) return { allowed: false, reason: `"${name}" is disabled in this release.` }
    // A signed-in session is reused and never replaced implicitly. From bridge 1.0.4, sign-in can replace one (`reauthenticate`,
    // which the bridge marks destructive), and no grant here lets a call do that.
    if (name === BRIDGE_TOOLS.connect && args.reauthenticate !== undefined && args.reauthenticate !== false) {
      return { allowed: false, reason: `"${name}" may not replace an existing sign-in.` }
    }
    for (const grant of this.grants) {
      if (!('tool' in grant) || grant.tool !== name) continue
      if (!('actions' in grant)) return { allowed: true, sideEffect: grant.sideEffect }
      const action = args.action
      if (typeof action === 'string' && grant.actions.includes(action)) return { allowed: true, sideEffect: grant.sideEffect }
    }
    return { allowed: false, reason: `"${name}" is not permitted for this operation.` }
  }
}
