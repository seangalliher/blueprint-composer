import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { unwrapMcpEnvelope, type ContractSnapshot } from './contract.js'
import type { ToolDescriptor } from './policy.js'

export const creationTools = ['manage_workflows', 'manage_agents', 'manage_processes'] as const
type Tool = (typeof creationTools)[number]
const schema = z.object({ actions: z.array(z.object({ action: z.string(), inputSchema: z.unknown() })) })
const fieldName = z.string().min(1).refine(value => value.trim() === value)
const definition = z.looseObject({
  type: z.literal('object').optional(),
  properties: z.looseObject({ definition: z.looseObject({ type: z.literal('object') }) }),
  required: z.array(fieldName).refine((items) => items.includes('definition')),
}).refine(({ required, properties }) =>
  new Set(required).size === required.length && required.every(key => Object.hasOwn(properties, key)),
)

function creation(value: unknown, single = false) {
  const envelope = unwrapMcpEnvelope(value)
  if (envelope.failed) return
  const result = schema.safeParse(envelope.payload)
  if (!result.success || (single && result.data.actions.length !== 1)) return
  const rows = result.data.actions.filter((a) => a.action === 'create')
  if (rows.length === 1 && definition.safeParse(rows[0].inputSchema).success) return rows[0].inputSchema
}

const operations = ['create', 'install', 'deploy', 'publish'] as const
const surfaces = {
  app: ['manage_apps', 'manage_studio_apps'],
  runtime: ['manage_managed_runtimes', 'manage_managed_runtime_apps'],
  skill: ['manage_skills'],
  businessSkill: ['manage_business_skills'],
} as const
type Artifact = keyof typeof surfaces
type Surface = (typeof surfaces)[Artifact][number]
type Operation = typeof operations[number]
export type DescribeDelivery = (target: Tool | Surface, action: Operation) => Promise<unknown>
const description = z.object({
  type: z.literal('object').optional(),
  properties: z.record(z.string(), z.object({ type: z.string().optional() })),
  required: z.array(fieldName).min(1),
})
function inputs(response: unknown, action: Operation) {
  const envelope = unwrapMcpEnvelope(response)
  const rows = schema.safeParse(envelope.payload)
  if (envelope.failed || !rows.success || rows.data.actions.length !== 1) return
  const row = rows.data.actions[0]
  if (row.action !== action) return
  const shape = description.safeParse(row.inputSchema)
  if (!shape.success) return
  const { properties, required } = shape.data
  if (new Set(required).size !== required.length || required.some(k => !Object.hasOwn(properties, k))) return
  return {
    action,
    required: required.length,
    definition: required.includes('definition') && properties.definition.type === 'object',
    reference: ['id','appId','skillId','businessSkillId','runtimeId'].some(
      k => required.includes(k) && properties[k].type === 'string',
    ),
  }
}

// Use literals from this module for every describe request. Never invoke a candidate.
export async function inspectDeliveryInputs(
  tools: readonly ToolDescriptor[],
  describe: (surface: Surface, action: Operation) => Promise<unknown>,
) {
  const result: Partial<Record<Artifact, ReturnType<typeof inputs>>> = {}
  for (const key of Object.keys(surfaces) as Artifact[]) {
    const matches = surfaces[key].flatMap(surface =>
      tools.filter(t => t.name === surface).map(t => ({ surface, descriptor: t.inputSchema })),
    )
    if (matches.length !== 1) continue
    const { surface, descriptor } = matches[0]
    const parsed = actionsSchema.safeParse(descriptor)
    if (!parsed.success) continue
    const verbs = parsed.data.properties.action.enum
    const action = operations.find(v => verbs.includes(v))
    if (!action) continue
    const summary = inputs(await describe(surface, action), action)
    if (summary) result[key] = summary
  }
  return result
}

const actionNames = z.array(fieldName).min(1)
  .refine(items => new Set(items).size === items.length)
const actionsSchema = z.object({ properties: z.object({ action: z.object({
  type: z.literal('string').optional(), enum: actionNames,
}) }) })
// Passive inventory only. No discovered string becomes a call or a UI label.
export function deliveryEvidence(tools: readonly ToolDescriptor[]) {
  const candidates = tools.map(({name,inputSchema}) => {
    const parsed = actionsSchema.safeParse(inputSchema)
    return { name, actions: parsed.success ? parsed.data.properties.action.enum : [] }
  })
  function evidence(targets: string[]) {
    let seen = false
    for (const { name, actions } of candidates) {
      for (const target of targets) {
        const management = name === 'manage_' + target + 's' || name === 'manage_' + target
        if (management) seen = true
        for (const verb of operations) {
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
  const input = actionsSchema.safeParse(descriptors[0].inputSchema)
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
