import { z } from 'zod'
import { setup } from './core-foundation.js'
import { MAX_JSON_BYTES } from './generation-limits.js'
import type { CompanyView, Design, Requirement } from './company-design'

const identity = {
  name: z.string().trim().min(1).max(100),
  version: z.int().positive().max(999999),
}
const label = z.string().min(1).max(1000).refine(s => !!s.trim())
export const requirementSource = z.strictObject({ ...identity, label })
export const requirementFile = z.strictObject({
  schema: z.literal('composer.requirements.v1'),
  ...identity,
  rows: z.array(z.strictObject({
    label,
    kind: z.enum(['trigger', 'read', 'agent', 'rule', 'decision', 'approval', 'action', 'end']),
    setting: z.enum(setup.map(([key]) => key)),
    reason: z.string().trim().min(1).max(600),
  })).min(1).max(200),
})
export type RequirementFile = z.infer<typeof requirementFile>
export type Process = Pick<CompanyView['current']['processes'][number], 'id' | 'blueprint' | 'revision' | 'steps'>
export function matchesRequirements(steps: Pick<Process['steps'][number],'kind'|'label'>[], file:RequirementFile) {
  const seen=new Set<string>()
  return file.rows.every(row=>{
    const key=JSON.stringify([row.kind,row.label,row.setting])
    if (seen.has(key)) return false
    seen.add(key)
    return steps.filter(s=>s.kind===row.kind && s.label===row.label).length===1
  })
}

export const fileLimit = 2 * 1024 * 1024

export function fitsProposal(
  draft: Design,
  { company, fingerprint, version }: { company: string; fingerprint: string; version: number },
) {
  const body = JSON.stringify({ company, previous: version, fingerprint, draft, reviewed: false })
  return new TextEncoder().encode(body).length <= MAX_JSON_BYTES
}

export function templateFor(p: Process, links: Requirement[], name: string, version: number) {
  return requirementFile.safeParse({
    schema: 'composer.requirements.v1', name, version,
    rows: links.map(link => ({
      label: link.label,
      kind: link.process === p.id && link.blueprint === p.blueprint && link.revision === p.revision
        ? p.steps.find(s => s.id === link.step && s.label === link.label)?.kind
        : undefined,
      setting: link.setting,
      reason: link.reason,
    })),
  })
}

// Empty means unresolved. Null is an explicit decision to skip this row.
export type Choice = string | null
export function reviewTemplate(p: Process, file: RequirementFile, all: Requirement[], choices: Choice[]) {
  const additions: Requirement[] = []
  const rows = file.rows.map((row, i) => {
    const options = p.steps.filter(s => s.kind === row.kind)
    const matches = options.filter(s => s.label === row.label)
    const suggestion = matches.length === 1 ? matches[0].id : ''
    const choice = choices[i] === undefined ? suggestion : choices[i]
    const target = options.find(s => s.id === choice)
    const conflict = (r: Requirement) =>
      r.process === p.id && r.setting === row.setting && r.step === choice
    const problem = choice === null ? '' : !target
      ? !options.length ? 'No step of this type. Skip or revise the process.'
        : matches.length > 1 ? 'Multiple matches. Choose a step.' : 'Choose a step or skip.'
      : all.some(conflict) ? 'Already linked. Choose another step or skip.'
        : additions.some(conflict) ? 'Another row uses this setting on the same step.' : ''
    if (target && !problem) additions.push({
      process: p.id, blueprint: p.blueprint, revision: p.revision,
      step: target.id, label: target.label, setting: row.setting, reason: row.reason,
      source: { name: file.name, version: file.version, label: row.label },
    })
    return { row, choice, options, problem, suggested: !!suggestion && suggestion === choice }
  })
  const overLimit = all.length + additions.length > 200
  const ready = additions.length > 0 && !overLimit && !rows.some(r => r.problem)
  return { rows, overLimit, additions, ready }
}
