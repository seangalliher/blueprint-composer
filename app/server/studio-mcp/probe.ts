import { BRIDGE_TOOLS, probeGrants, StudioPolicy, type ToolDescriptor } from './policy.js'
import { DetailedApiError } from '../errors.js'
import { snapshotTool, contractFingerprint, saveSnapshot, shapeOf, type ContractSnapshot, type ProbeCall } from './contract.js'
import type { EnvironmentSummary, StudioConnection } from './connection.js'
import type { SkillsReading } from './skills.js'

const MAX_PROBE_CALLS = 40
const MAX_CAPTURED_TEXT = 200_000
/** The service accepts at most eight action names in one `describe_actions` request. */
const DESCRIBE_BATCH_SIZE = 8
const localToolNames: ReadonlySet<string> = new Set(Object.values(BRIDGE_TOOLS))
/** Documented Copilot Studio authoring guidance files captured when advertised by `get_copilot_studio_skills({})`. */
const CAPTURED_SKILL_TARGETS: ReadonlyMap<string, { readonly name: string; readonly path: string }> = new Map([
  ['agent-authoring/models.json', { name: 'agent-authoring', path: 'models.json' }],
  ['process-operations/SKILL.md', { name: 'process-operations', path: 'SKILL.md' }],
  ['workflow-authoring/SKILL.md', { name: 'workflow-authoring', path: 'SKILL.md' }],
  ['workflow-authoring/schema.json', { name: 'workflow-authoring', path: 'schema.json' }],
  ['workflow-authoring/resources/examples/agent-inline.json', { name: 'workflow-authoring', path: 'resources/examples/agent-inline.json' }],
  ['workflow-authoring/resources/requests/ai-nodes.json', { name: 'workflow-authoring', path: 'resources/requests/ai-nodes.json' }],
  ['workflow-authoring/resources/examples/control-flow.json', { name: 'workflow-authoring', path: 'resources/examples/control-flow.json' }],
])

export interface ProbeOptions {
  connection: StudioConnection
  /** Directory for snapshots. Keep it git-ignored. */
  directory: string
  /** Open the sign-in prompt when not signed in. Without it the probe stops and says so. */
  signIn?: boolean
  /** Exact environment identifier or unique name. Without it the probe lists environments and stops. */
  environment?: string
  signal?: AbortSignal
  log?: (line: string) => void
  now?: () => Date
  /** Pause between attempts to list the online tools after selection. Replaceable for tests. */
  wait?: (milliseconds: number) => Promise<void>
}

export type ProbeResult =
  | { stage: 'needs-sign-in' }
  | { stage: 'needs-environment'; environments: EnvironmentSummary[] }
  | { stage: 'complete'; path: string; snapshot: ContractSnapshot }

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function actionNames(tool: ToolDescriptor): string[] {
  return strings(record(record(tool.inputSchema.properties)?.action)?.enum)
}

/** True for the tool that serves `describe_actions`. It needs a target tool and action names, so it is never called bare. */
function describesActions(tool: ToolDescriptor): boolean {
  return actionNames(tool).includes('describe_actions')
}

/**
 * `describe_actions` returns the exact parameter schema and side-effect class of the actions it is asked about, and it
 * accepts only a few at a time. Asking for every action each online tool advertises puts the whole action contract in the
 * snapshot without calling any of those actions.
 */
export function describeActionArguments(tools: readonly ToolDescriptor[]): Record<string, unknown>[] {
  const requests: Record<string, unknown>[] = []
  for (const tool of tools) {
    const names = actionNames(tool).filter(name => name !== 'describe_actions')
    for (let start = 0; start < names.length; start += DESCRIBE_BATCH_SIZE) {
      requests.push({ action: 'describe_actions', parameters: { tool: tool.name, actions: names.slice(start, start + DESCRIBE_BATCH_SIZE) } })
    }
  }
  return requests
}

/** Derives arguments only for the simplest read shapes. Anything else is skipped and reported, never guessed. */
export function probeArguments(tool: ToolDescriptor): Record<string, unknown>[] | string {
  const properties = record(tool.inputSchema.properties) ?? {}
  const required = strings(tool.inputSchema.required)
  if (describesActions(tool)) return 'describe_actions needs a target tool and action names'
  if (!required.length) return [{}]
  const [only] = required
  if (required.length === 1 && only) {
    const values = strings(record(properties[only])?.enum)
    if (values.length > 0 && values.length <= 10) return values.map(value => ({ [only]: value }))
  }
  return `required parameters cannot be derived: ${required.join(', ')}`
}

function keepsText(tool: ToolDescriptor, args: Record<string, unknown>): boolean {
  return tool.name === 'get_copilot_studio_skills' || args.action === 'describe_actions'
}

export async function runProbe(options: ProbeOptions): Promise<ProbeResult> {
  const log = options.log ?? (() => undefined)
  const { connection } = options
  let status = await connection.status()
  if (!status.signedIn) {
    if (!options.signIn) return { stage: 'needs-sign-in' }
    log('Opening the Microsoft sign-in prompt. Complete it in your browser.')
    status = await connection.connect(options.signal)
  }
  if (!status.environment) {
    if (!options.environment) return { stage: 'needs-environment', environments: await connection.listEnvironments() }
    log('Selecting the requested environment.')
    status = await connection.selectEnvironment(options.environment)
  }
  const session = await connection.requireReady()
  const wait = options.wait ?? ((milliseconds: number) => new Promise<void>(resolveWait => setTimeout(resolveWait, milliseconds)))
  let tools = await session.refreshTools()
  // The service tool list can arrive a moment after selection completes.
  for (let attempt = 0; attempt < 5 && !tools.some(tool => !localToolNames.has(tool.name)); attempt += 1) {
    await wait(1000)
    tools = await session.refreshTools()
  }
  const online = tools.filter(tool => !localToolNames.has(tool.name))
  const local = tools.filter(tool => localToolNames.has(tool.name))
  if (!online.length) throw new DetailedApiError('STUDIO_CONTRACT_CHANGED', 'The service listed no online tools after selection.')

  const calls: ProbeCall[] = []
  const probePolicy = new StudioPolicy(probeGrants)
  // Reserve room for the static skill manifest before large action lists exhaust the probe budget.
  const priority = (t: ToolDescriptor) => t.name === 'get_copilot_studio_skills' ? 0 : 1
  for (const tool of [...online].sort((a, b) => priority(a) - priority(b))) {
    if (options.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Contract probe was cancelled.')
    const sets = describesActions(tool) ? describeActionArguments(online) : probeArguments(tool)
    if (typeof sets === 'string') {
      calls.push({ tool: tool.name, arguments: {}, outcome: 'skipped', reason: sets })
      continue
    }
    for (const [index, args] of sets.entries()) {
      if (options.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Contract probe was cancelled.')
      if (calls.length >= MAX_PROBE_CALLS) {
        calls.push({ tool: tool.name, arguments: {}, outcome: 'skipped', reason: `the probe call limit of ${MAX_PROBE_CALLS} was reached; ${sets.length - index} request(s) were not made` })
        break
      }
      // Enforce the read-only probe policy independently of the session's own grants (for example, authoringGrants).
      const decision = probePolicy.decide(tool.name, tool, args)
      if (!decision.allowed || decision.sideEffect !== 'read') {
        calls.push({ tool: tool.name, arguments: args, outcome: 'skipped', reason: 'not a permitted read for the probe' })
        continue
      }
      try {
        const outcome = await session.call(tool.name, args, { timeoutMs: 60_000, signal: options.signal })
        calls.push({
          tool: tool.name, arguments: args, outcome: outcome.isError ? 'tool-error' : 'ok', bytes: outcome.text.length,
          shape: outcome.json !== undefined ? shapeOf(outcome.json) : 'text',
          ...(keepsText(tool, args) ? { text: outcome.text.slice(0, MAX_CAPTURED_TEXT) } : {}),
        })
        // When `get_copilot_studio_skills({})` returns a manifest of documented skill files, read allowlisted specs using static arguments only.
        if (tool.name === 'get_copilot_studio_skills' && Object.keys(args).length === 0 && !outcome.isError && Array.isArray(outcome.json)) {
          const seenSkillPaths = new Set<string>()
          for (const entry of outcome.json) {
            if (options.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Contract probe was cancelled.')
            if (calls.length >= MAX_PROBE_CALLS) break
            const rec = record(entry)
            const entryName = typeof rec?.name === 'string' ? rec.name : undefined
            if (!entryName || seenSkillPaths.has(entryName)) continue
            const target = CAPTURED_SKILL_TARGETS.get(entryName)
            if (!target) continue
            seenSkillPaths.add(entryName)
            const subArgs = { name: target.name, path: target.path }
            const subDecision = probePolicy.decide(tool.name, tool, subArgs)
            if (!subDecision.allowed || subDecision.sideEffect !== 'read') continue
            try {
              const subOutcome = await session.call(tool.name, subArgs, { timeoutMs: 60_000, signal: options.signal })
              calls.push({
                tool: tool.name, arguments: subArgs, outcome: subOutcome.isError ? 'tool-error' : 'ok', bytes: subOutcome.text.length,
                shape: subOutcome.json !== undefined ? shapeOf(subOutcome.json) : 'text',
                text: subOutcome.text.slice(0, MAX_CAPTURED_TEXT),
              })
            } catch (subError) {
              if (options.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Contract probe was cancelled.')
              const code = subError instanceof DetailedApiError ? subError.code : 'STUDIO_CALL_FAILED'
              calls.push({ tool: tool.name, arguments: subArgs, outcome: 'failed', reason: code })
            }
          }
        }
      } catch (error) {
        if (options.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Contract probe was cancelled.')
        const code = error instanceof DetailedApiError ? error.code : 'STUDIO_CALL_FAILED'
        const refused = code === 'STUDIO_CALL_REFUSED'
        calls.push({ tool: tool.name, arguments: args, outcome: refused ? 'skipped' : 'failed', reason: refused ? 'not a permitted read for the probe' : code })
      }
    }
  }

  if (options.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Contract probe was cancelled.')
  let skills: SkillsReading | undefined
  let skillsError: string | undefined
  try {
    skills = await session.readSkills({ signal: options.signal, keepUnverifiedText: true })
    if (!skills.supported) log('The service does not advertise the MCP Skills extension; its authoring guidance is not captured.')
    else if (skills.skills.length === 0) log('The service advertises the MCP Skills extension but listed no skills for this environment. The legacy skill reader tool, if listed, may carry them.')
  } catch (error) {
    if (options.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Contract probe was cancelled.')
    skillsError = error instanceof DetailedApiError ? error.code : 'STUDIO_CALL_FAILED'
  }
  if (options.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Contract probe was cancelled.')
  // The status call refreshes the guidance the service attached after the environment was selected.
  await connection.status()
  if (options.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Contract probe was cancelled.')
  const bridgeInstructions = session.instructions
  const serviceInstructions = connection.serviceInstructions

  const snapshot: ContractSnapshot = {
    schemaVersion: 1,
    capturedAt: (options.now?.() ?? new Date()).toISOString(),
    bridge: { version: status.bridgeVersion, ...(session.protocolVersion ? { protocol: session.protocolVersion } : {}) },
    ring: status.ring,
    ...(status.environment?.type ? { environment: { type: status.environment.type } } : {}),
    localTools: local.map(snapshotTool),
    onlineTools: online.map(snapshotTool),
    calls,
    ...(skills ? { skills } : {}),
    ...(skillsError ? { skillsError } : {}),
    ...(bridgeInstructions || serviceInstructions ? { instructions: { ...(bridgeInstructions ? { bridge: bridgeInstructions } : {}), ...(serviceInstructions ? { service: serviceInstructions } : {}) } } : {}),
    fingerprint: contractFingerprint(tools),
  }
  if (options.signal?.aborted) throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Contract probe was cancelled.')
  return { stage: 'complete', path: await saveSnapshot(options.directory, snapshot), snapshot }
}
