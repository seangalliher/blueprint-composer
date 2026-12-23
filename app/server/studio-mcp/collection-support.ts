import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { unwrapMcpEnvelope, type ContractSnapshot } from './contract.js'
import type { ToolDescriptor } from './policy.js'

export const creationTools = ['manage_workflows', 'manage_agents', 'manage_processes'] as const
type Tool = (typeof creationTools)[number]
const schema = z.object({ actions: z.array(z.object({ action: z.string(), inputSchema: z.unknown() })) })
const definition = z.looseObject({
  properties: z.looseObject({ definition: z.looseObject({ type: z.literal('object') }) }),
  required: z.array(z.string()).refine((items) => items.includes('definition')),
})

function creation(value: unknown, single = false) {
  const envelope = unwrapMcpEnvelope(value)
  if (envelope.failed) return
  const result = schema.safeParse(envelope.payload)
  if (!result.success || (single && result.data.actions.length !== 1)) return
  const rows = result.data.actions.filter((a) => a.action === 'create')
  if (rows.length === 1 && definition.safeParse(rows[0].inputSchema).success) return rows[0].inputSchema
}

// Passive inventory only. No discovered string becomes a call or a UI label.
export function deliveryEvidence(tools: readonly ToolDescriptor[]) {
  const candidates = tools.map(({name,inputSchema}) => {
    const parsed = z.object({ properties: z.object({ action: z.object({ enum: z.array(z.string()) }) }) })
      .safeParse(inputSchema)
    return { name, actions: parsed.success ? parsed.data.properties.action.enum : [] }
  })
  function evidence(targets: string[]) {
    let seen = false
    for (const { name, actions } of candidates) {
      for (const target of targets) {
        const management = name === 'manage_' + target + 's' || name === 'manage_' + target
        if (management) seen = true
        for (const verb of ['create', 'install', 'deploy', 'publish']) {
          const operation = verb + '_' + target
          if (name === operation || actions.includes(operation) || (management && actions.includes(verb))) {
            return 'candidate'
          }
        }
      }
    }
    return seen ? 'management' : 'unseen'
  }
  return {
    app: evidence(['app', 'studio_app']),
    runtime: evidence(['managed_runtime', 'managed_runtime_app']),
    skill: evidence(['skill']),
    businessSkill: evidence(['business_skill']),
  }
}

export async function examineCreation(
  tool: Tool,
  tools: ToolDescriptor[],
  baseline: ContractSnapshot,
  describe: (tool: Tool) => Promise<unknown>,
) {
  const descriptors = tools.filter((t) => t.name === tool)
  if (!descriptors.length) return 'absent'
  const input = z
    .object({ properties: z.object({ action: z.object({ enum: z.array(z.string()) }) }) })
    .safeParse(descriptors[0].inputSchema)
  if (descriptors.length !== 1 || !input.success) return 'unverified'
  if (!input.data.properties.action.enum.includes('create')) return 'absent'
  const recorded: unknown[] = []
  for (const call of baseline.calls) {
    if (
      call.tool !== 'discover_resources' ||
      call.arguments.action !== 'describe_actions' ||
      call.outcome !== 'ok' ||
      !call.text
    )
      continue
    if (!z.object({ tool: z.literal(tool) }).safeParse(call.arguments.parameters).success) continue
    try {
      const previous = creation(JSON.parse(call.text))
      if (previous) recorded.push(previous)
    } catch {
      return 'unverified'
    }
  }
  if (recorded.length !== 1) return 'unverified'
  const current = creation(await describe(tool), true)
  return current && isDeepStrictEqual(current, recorded[0]) ? 'matched' : 'unverified'
}
