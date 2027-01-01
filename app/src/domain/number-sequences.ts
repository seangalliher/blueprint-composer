import { z } from 'zod'

export const sequenceScopes = ['Company','Legal entity','Operating unit','Shared'] as const
const text = z.string().trim().min(1).max(100)
const assignment = z.strictObject({
  module: text,
  reference: text,
  scope: z.enum(sequenceScopes),
  unit: text.optional(),
  code: text,
}).refine(row => (row.scope === 'Operating unit') === !!row.unit)
export type Assignment = z.infer<typeof assignment>

function identity(row: Assignment) {
  return JSON.stringify([row.module.trim(), row.reference.trim(), row.scope, row.unit?.trim()])
}
function key(row: Assignment) {
  return identity(row).normalize('NFC').toUpperCase()
}
export const sequenceAssignments = z.array(assignment).max(100).refine(
  rows => new Set(rows.map(key)).size === rows.length,
)

export function assignmentReview(plan: Assignment[] = [], recorded: Assignment[] = []) {
  const byKey = new Map(recorded.map(row => [key(row),row]))
  const planned = new Set(plan.map(key))
  return [
    ...plan.map(row => {
      const entry = byKey.get(key(row))
      const status = !entry ? 'Not checked'
        : identity(entry) !== identity(row) ? 'Review spelling'
        : entry.code.trim() === row.code.trim() ? 'Matches entry' : 'Different'
      return {row, actual:entry?.code, status}
    }),
    ...recorded.filter(row => !planned.has(key(row))).map(row =>
      ({row,actual:row.code,status:'Recorded only'})),
  ]
}
