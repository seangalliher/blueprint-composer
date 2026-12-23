import { parseRequirementDocument } from './blueprint'
import type { Blueprint } from './contracts'
export const categories = ['Task', 'Rule', 'Approval'] as const
export type Passage = { action: string; role: string; kind: (typeof categories)[number]; quote: string }
export function initialPassages(b: Blueprint): Passage[] {
  return b.nodes
    .filter((n) => n.id.startsWith('step-'))
    .map((n) => ({
      action: n.label,
      role: n.lane === 'Unassigned' ? '' : n.lane,
      kind: 'Task',
      quote: b.sources.find((s) => s.id === n.evidenceIds[0])?.text ?? '',
    }))
}
function cell(value: string) {
  return value.replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/\s+/g, ' ').trim()
}
export function reconcileProcedure(title: string, source: string, rows: Passage[]) {
  if (!rows.length || rows.length > 200) throw Error('Choose between 1 and 200 steps.')
  const lines = [
    'Human interpretation of the procedure. Excerpts use normalized whitespace. Confirm all controls separately.',
    '',
    '| Step | Classification | Action | Role | Source excerpt |',
    '|---|---|---|---|---|',
  ]
  const original = source.replace(/\r\n?/g, '\n')
  for (const [i, r] of rows.entries()) {
    if (
      !categories.includes(r.kind) ||
      !r.action.trim() ||
      !r.role.trim() ||
      r.role.trim().toLowerCase() === 'unassigned'
    )
      throw Error('Complete action and role for step ' + (i + 1) + '.')
    if (!r.quote.trim() || !original.includes(r.quote.replace(/\r\n?/g, '\n')) || r.quote.length > 1200)
      throw Error('Select a source passage of up to 1,200 characters for step ' + (i + 1) + '.')
    lines.push(
      '| ' +
        (i + 1) +
        ' | ' +
        r.kind +
        ' | ' +
        cell(r.action) +
        ' | ' +
        cell(r.role) +
        ' | ' +
        cell(r.quote) +
        ' |',
    )
  }
  const text = lines.join('\n')
  const parsed = initialPassages(parseRequirementDocument(title, text))
  if (
    parsed.length !== rows.length ||
    rows.some((r, i) => r.action.trim() !== parsed[i].action || r.role.trim() !== parsed[i].role)
  )
    throw Error('Use short, plain wording for each action and role. No changes were saved.')
  return text
}
