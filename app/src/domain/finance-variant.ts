import { contract, contractFor, type Profile } from './finance-contract'
import { z } from 'zod'
import { parseBoundedJson } from './process-packs'
import { settings, type SettingKey } from './company-snapshot'

const actions = ['owner', 'exclude', 'parameter', 'shared', 'keep'] as const
export type Rule = (typeof actions)[number]
export type Rules = Record<SettingKey, Rule>
export type Values = Partial<Record<SettingKey, string>>
export const initialRules: Rules = { country: 'owner', currency: 'owner', calendar: 'owner', ledger: 'owner' }
const code = z.enum(['parameter', 'exclude', 'owner', 'keep'])
const reference = z.enum(actions)
const local = z
  .string()
  .min(1)
  .max(160)
  .refine((v) => v.trim() === v && !/[\p{Cc}\p{Cf}]/u.test(v))
const values = z.strictObject({
  country: z.string().regex(/^[A-Z]{2}$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  calendar: local,
  ledger: local,
})
const base = z.strictObject({
  lineage: z
    .array(z.string().regex(/^[a-f0-9]{24}$/))
    .min(1)
    .max(64)
    .refine((xs) => new Set(xs).size === xs.length),
  rules: z.strictObject({ country: code, currency: code, calendar: reference, ledger: reference }),
})
const portable = base.extend({ schema: z.literal('composer.finance.rules.v1') })
const privateFile = base.extend({ schema: z.literal('composer.private.variant.v1'), kept: values.partial() })
export const reasons = ['Managed locally', 'Different local policy', 'Set up separately'] as const
const exclusions = z.strictObject({
  country: z.enum(reasons).optional(), currency: z.enum(reasons).optional(),
  calendar: z.enum(reasons).optional(), ledger: z.enum(reasons).optional(),
})
export type Exclusions = z.infer<typeof exclusions>
const file = z.discriminatedUnion('schema', [portable, privateFile,
  base.extend({schema:z.literal('composer.finance.rules.v2'), contract, exclusions}),
  base.extend({schema:z.literal('composer.private.variant.v2'), contract, exclusions, kept:values.partial()}),
]).refine((row) =>
  settings.every(([k]) => {
    if ('contract' in row && (row.rules[k] === 'exclude') !== !!row.exclusions[k]) return false
    const retained = 'kept' in row && row.kept[k] !== undefined
    return (row.rules[k] === 'keep') === retained
  }),
)
export type Variant = z.infer<typeof file>

export function readVariant(raw: string) {
  if (new TextEncoder().encode(raw).length > 16384) return
  try {
    return file.safeParse(parseBoundedJson(raw)).data
  } catch {
    return
  }
}

export function forkVariant(parent: Variant | undefined, rules: Rules, retained: Values, share: boolean,
  profile: Profile = parent && 'contract' in parent ? parent.contract.profile : 'Company ledger',
  choices: Exclusions = parent && 'exclusions' in parent ? parent.exclusions : {}) {
  const exclusions = Object.fromEntries(settings.filter(([key]) => rules[key] === 'exclude' && choices[key])
    .map(([key]) => [key,choices[key]]))
  const scope = {contract: contractFor(profile), exclusions}
  const lineage = [...(parent?.lineage ?? []), crypto.randomUUID().replaceAll('-', '').slice(0, 24)]
  const kept: Values = {}
  const next = { ...rules }
  for (const [key] of settings) {
    if (rules[key] !== 'keep') continue
    if (share) next[key] = key === 'country' || key === 'currency' ? 'parameter' : 'shared'
    else kept[key] = retained[key]
  }
  return file.safeParse(
    share
      ? { schema: 'composer.finance.rules.v2', ...scope, lineage, rules: next }
      : { schema: 'composer.private.variant.v2', ...scope, lineage, rules: next, kept },
  ).data
}

// Only emit a patch for explicitly bound fields. A missing excluded field
// is the responsibility of the ordinary company design checks.
export function variantPatch(rules: Rules, retained: Values, bindings: Values) {
  const patch: Values = {}
  const missing: string[] = []
  for (const [key, label] of settings) {
    const rule = rules[key]
    if (rule === 'exclude') continue
    const value = rule === 'keep' ? retained[key] : bindings[key]?.trim()
    if (
      rule === 'owner' ||
      (rule === 'shared' && (key === 'country' || key === 'currency')) ||
      !value ||
      !values.shape[key].safeParse(value).success
    )
      missing.push(label)
    else patch[key] = value
  }
  return { missing, patch: missing.length ? undefined : patch }
}
