import { trial, type Trial } from './skill-trial'
import { z } from 'zod'
import type { Blueprint } from './contracts'
import { skillNameFor, validateAgentSkill, withholds, safePlainText } from './business-skill.js'
const text = z.string().trim().min(1).max(1000)
const guidance = text.refine((t) => !withholds(t), 'Remove external links, code and unsafe markup.')
export const skillForm = z.strictObject({
  name: z
    .string()
    .max(64)
    .regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)+$/),
  title: guidance,
  when: guidance,
  exclude: guidance,
  inputs: guidance,
  outputs: guidance,
  objects: guidance,
  guardrails: guidance,
  instructions: z
    .string()
    .trim()
    .min(1)
    .max(15000)
    .refine((t) => !withholds(t)),
  example: guidance,
  source: text,
  quote: z.string().min(1).max(4000),
  owner: text,
  agent: z.string().max(200),
})
export type SkillForm = z.infer<typeof skillForm>
export const formats = ['SKILL.md', 'Cowork .skill', 'ERP Markdown', 'Dataverse ZIP'] as const
const downloads = [...formats, 'Process kit', 'Cookbook draft', 'Cowork plugin'] as const
export type Format = (typeof formats)[number]
export type SkillRecord = {
  form: SkillForm
  revision: number
  version: string
  hash: string
  process: string
  processVersion: number
  blueprint: string
  blueprintVersion: number
  reviewer: string | null
  tested: boolean
  trials?: Trial[]
  exports: { format: (typeof downloads)[number]; at: string }[]
}
export const skillScope = z.strictObject({
  process: text,
  processVersion: z.int().positive(),
  blueprint: text,
  blueprintVersion: z.int().positive(),
  previous: z.int().nonnegative(),
})
export const skillAction = z.discriminatedUnion('kind', [
  skillScope.extend({ kind: z.literal('trial'), hash:text, count:z.int().nonnegative().max(199), trial }),
  skillScope.extend({ kind: z.literal('draft'), form: skillForm }),
  skillScope.extend({ kind: z.literal('approve'), hash: text, reviewer: text, tested: z.literal(true) }),
  skillScope.extend({ kind: z.literal('export'), hash: text, format: z.enum(downloads) }),
])
export function proposeSkill(
  b: Blueprint,
  owner: string,
  source = b.sources.find((s) => s.kind === 'requirement') ?? b.sources[0],
): SkillForm {
  const title = safePlainText(b.name, 150)
  return {
    name: ('ops-' + skillNameFor(b)).slice(0, 64).replace(/-$/, ''),
    title,
    owner,
    agent: b.nodes.find((n) => n.kind === 'agent')?.id ?? '',
    source: source?.id ?? '',
    quote: source?.text.slice(0, 1000) ?? '',
    when: 'Review evidence for ' + title,
    exclude: 'Do not use for authorizing transactions.',
    inputs: 'Case identifier and supporting records',
    outputs: 'Findings, supporting references and open questions',
    objects: '',
    guardrails: 'Stop when evidence is missing. Require human review. Never write to a business system.',
    instructions: '',
    example: '',
  }
}
export function containsPassage(source: string | undefined, quote: string) {
  const normalize = (s: string) => s.replace(/\r\n?/g, '\n')
  return !!source && !!quote.trim() && normalize(source).includes(normalize(quote))
}
export function checkSource(b: Blueprint, f: SkillForm) {
  if (
    !f.quote.trim() ||
    !b.sources.some((s) => s.id === f.source && containsPassage(s.text, f.quote)) ||
    (f.agent && !b.nodes.some((n) => n.id === f.agent && n.kind === 'agent'))
  )
    throw Error('Invalid evidence or agent')
}
export function renderSkill(f: SkillForm, version: string) {
  const description = f.when + ' ' + f.exclude
  const body =
    [
      '## ' + f.title,
      '### Inputs',
      f.inputs,
      '### Business objects',
      f.objects,
      '### Procedure',
      f.instructions,
      '### Constraints',
      f.guardrails,
      '### Outputs',
      f.outputs,
      '### Worked example',
      f.example,
    ].join('\n\n') + '\n'
  const markdown = [
    '---',
    'name: ' + JSON.stringify(f.name),
    'description: ' + JSON.stringify(description),
    'metadata:',
    '  version: ' + JSON.stringify(version),
    '---',
    '',
    body,
  ].join('\n')
  if (!validateAgentSkill(markdown).valid) throw Error('Invalid skill format')
  return { body, markdown, description }
}
export const losses =
  'Files omit evidence quotes, owner and reviewer records, agent bindings and service permissions. Set access in the target. ERP also requires separate name and description fields. Dataverse activation is manual.'
export async function exportSkill(record: SkillRecord, format: Format) {
  if (!record.reviewer || !record.tested) throw Error('Review required')
  const { body, markdown } = renderSkill(record.form, record.version)
  const encode = (s: string) => new TextEncoder().encode(s)
  if (format === 'ERP Markdown' || format === 'SKILL.md')
    return {
      name: format === 'SKILL.md' ? format : record.form.name + '.md',
      bytes: encode(format === 'SKILL.md' ? markdown : body),
      mime: 'text/markdown',
    }
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  zip.file('SKILL.md', encode(markdown), { date: new Date('2026-01-01T00:00:00Z') })
  return {
    name: record.form.name + (format === 'Cowork .skill' ? '.skill' : '.zip'),
    bytes: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }),
    mime: 'application/zip',
  }
}
