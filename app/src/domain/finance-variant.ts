import type { Design } from './company-design'
import { targetRequirement, type TargetRequirement, ancestry, exclusions, contract, contractFor, type ParentPolicy, type Profile } from './finance-contract'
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
  lineage: ancestry,
  rules: z.strictObject({ country: code, currency: code, calendar: reference, ledger: reference }),
})
const portable = base.extend({ schema: z.literal('composer.finance.rules.v1') })
const privateFile = base.extend({ schema: z.literal('composer.private.variant.v1'), kept: values.partial() })
export { reasons } from './finance-contract'
export type Exclusions = z.infer<typeof exclusions>
const file = z.discriminatedUnion('schema', [portable, privateFile,
  base.extend({schema:z.literal('composer.finance.rules.v3'), contract, exclusions, requiredTarget:targetRequirement}),
  base.extend({schema:z.literal('composer.private.variant.v3'), contract, exclusions, requiredTarget:targetRequirement, kept:values.partial()}),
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

export function requirementOf(file?:Variant) {
  return file && 'requiredTarget' in file ? file.requiredTarget : undefined
}

export function forkVariant(parent: Variant | undefined, rules: Rules, retained: Values, share: boolean,
  profile: Profile = parent && 'contract' in parent ? parent.contract.profile : 'Company ledger',
  choices: Exclusions = parent && 'exclusions' in parent ? parent.exclusions : {},
  requiredTarget:TargetRequirement|undefined = requirementOf(parent)) {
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
  if (requiredTarget) return file.safeParse({
    schema: share ? 'composer.finance.rules.v3' : 'composer.private.variant.v3',
    ...scope, requiredTarget, lineage, rules: next, ...(share ? {} : { kept }),
  }).data
  return file.safeParse(
    share
      ? { schema: 'composer.finance.rules.v2', ...scope, lineage, rules: next }
      : { schema: 'composer.private.variant.v2', ...scope, lineage, rules: next, kept },
  ).data
}

type Note = NonNullable<Design['variantSource']>

type Scoped = Extract<Variant,{contract:unknown}>
function parentDecisions(parent: Scoped): ParentPolicy {
  const simple = (key:SettingKey) => parent.exclusions[key] ??
    (parent.rules[key] === 'owner' ? 'Owner decision' as const : 'Local question' as const)
  const reference = (key:'calendar'|'ledger') => parent.rules[key] === 'shared' || parent.rules[key] === 'keep'
    ? 'Shared reference' as const : simple(key)
  return {profile:parent.contract.profile, country:simple('country'), currency:simple('currency'),
    calendar:reference('calendar'), ledger:reference('ledger')}
}

// Record the resolved decisions only. No target answers travel with the branch.
export function sourceNote(parent: Variant, rules: Rules, choices: Exclusions,
  patch: Values, draft: Values): Note | undefined {
  const bound = settings.filter(([key]) => patch[key] !== undefined).map(([key]) => key)
  const changed = bound.filter(key => draft[key] !== patch[key])
  const note = {
    ...('requiredTarget' in parent ? {requiredTarget:parent.requiredTarget} : {}),
    kind: 'kept' in parent ? 'Private variant' as const : 'Portable rules' as const,
    token: parent.lineage[parent.lineage.length-1],
    generation: parent.lineage.length,
    edited: [],
  }
  if (!('contract' in parent)) return changed.length ? {...note, fields:changed} : undefined
  if (!bound.length || settings.some(([key]) =>
    (rules[key] === 'exclude') !== !!choices[key] || (rules[key] === 'exclude') === bound.includes(key) ||
    rules[key] === 'owner')) return
  return {...note, profile:parent.contract.profile, fields:bound, reuse:{
    lineage:[...parent.lineage], parent:parentDecisions(parent),
    matched: bound.filter(key => draft[key] === patch[key]),
    shared: (['calendar','ledger'] as const).filter(key => rules[key] === 'shared' || rules[key] === 'keep'),
    exclusions: Object.fromEntries(settings.filter(([key]) => choices[key]).map(([key]) => [key,choices[key]])),
  }}
}

export function branchFromNote(note: Note) {
  const plan = note.reuse
  if (!plan || !note.profile) return
  const rules: Rules = {...initialRules}
  for (const [key] of settings) {
    rules[key] = plan.exclusions[key] ? 'exclude' :
      (key === 'calendar' || key === 'ledger') && plan.shared.includes(key) ? 'shared' : 'parameter'
  }
  const parent = file.safeParse({...(note.requiredTarget
    ? {schema:'composer.finance.rules.v3',requiredTarget:note.requiredTarget}
    : {schema:'composer.finance.rules.v2'}), rules, lineage:plan.lineage,
    exclusions:plan.exclusions, contract:contractFor(note.profile)}).data
  return parent && forkVariant(parent, rules, {}, true)
}

export type UpdateChoices = Partial<Record<SettingKey, 'local' | 'incoming'>>

export function reviewUpdate(note: Note, incoming: Variant, draft: Values, choices: UpdateChoices) {
  const plan = note.reuse
  if (!plan || !note.profile || !('contract' in incoming) || 'kept' in incoming ||
      incoming.lineage.length <= plan.lineage.length ||
      !plan.lineage.every((id,i) => id === incoming.lineage[i])) return

  const next = parentDecisions(incoming)
  const rules: Rules = {...initialRules}
  const why: Exclusions = {}
  const rows = settings.map(([key,label]) => {
    const before = plan.parent?.[key]
    const local = plan.exclusions[key] ?? ((key === 'calendar' || key === 'ledger') &&
      plan.shared.includes(key) ? 'Shared reference' : 'Local question')
    const proposed = next[key]
    const edited = note.edited.includes(key)
    const required = before !== proposed
    const choice = required ? choices[key] : 'local'
    const selected = choice === 'incoming' ? proposed : local
    if (selected === 'Local question') rules[key] = 'parameter'
    else if (selected === 'Shared reference') rules[key] = 'shared'
    else if (selected !== 'Owner decision') {
      rules[key] = 'exclude'
      why[key] = selected
    }
    return {key,label,before,local,proposed,required,edited,
      overlap:required && (edited || (before !== undefined && before !== local)),
      resolved:!!choice && selected !== 'Owner decision'}
  })
  const profile = note.profile === 'Invoice review' ? note.profile : next.profile
  const {patch,missing} = variantPatch(rules,{},draft)
  const merged = rows.every(row => row.resolved) && patch && sourceNote(incoming,rules,why,patch,draft)
  const result = merged ? {...merged,...(note.requiredTarget && !merged.requiredTarget
    ? {requiredTarget:note.requiredTarget} : {}),profile,edited:note.edited.filter(key => merged.fields.includes(key))} : undefined
  return {rows,profile,missing,result}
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
  return { missing, preview: { ...patch }, patch: missing.length ? undefined : patch }
}
