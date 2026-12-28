import { z } from 'zod'
import { parseBoundedJson } from './process-packs'

export const patterns = {
  standard: [
    [480, 720],
    [780, 1020],
  ],
  shorter: [
    [480, 720],
    [780, 900],
  ],
  late: [
    [600, 840],
    [900, 1140],
  ],
} as const
type Pattern = keyof typeof patterns
export const profiles = { standard: 'Day shift', shorter: 'Short day', late: 'Late shift' }
const schema = z.strictObject({
  format: z.literal('composer.shift-design/v1'),
  pattern: z.enum(['standard', 'shorter', 'late']),
  required: z.number().int().min(1).max(1440),
})
export type ShiftDesign = z.infer<typeof schema>
export const initialShift: ShiftDesign = {
  format: 'composer.shift-design/v1',
  pattern: 'standard',
  required: 450,
}
export function readShift(text: string) {
  if (text.length > 1024) throw Error('Unexpected shift file size')
  return schema.parse(parseBoundedJson(text))
}
export function exportShift(design: ShiftDesign) {
  return JSON.stringify(schema.parse(design))
}
export const trials = {
  repeat: 'Repeat the baseline scan',
  short: 'Shared working day shortened',
  moved: 'Shared hours moved later',
  override: 'Approved local exception',
  expired: 'Expired local exception',
  denied: 'Calendar access denied',
  partial: 'Second site could not be read',
  missing: 'Shared calendar not configured',
}
export type Trial = keyof typeof trials
export const sites = ['North Manufacturing · Assembly', 'West Manufacturing · Assembly'] as const
export function hours(pattern: Pattern) {
  const clock = (time: number) =>
    String(Math.floor(time / 60)).padStart(2, '0') + ':' + String(time % 60).padStart(2, '0')
  return patterns[pattern].map(([a, b]) => clock(a) + '–' + clock(b)).join(' and ')
}
const minutes = (p: Pattern) => patterns[p].reduce<number>((total, [a, b]) => total + b - a, 0)
export function compareCalendar(input: ShiftDesign, trial: Trial, localSite: number) {
  const design = schema.parse(input)
  if (!Object.hasOwn(trials, trial) || !Number.isInteger(localSite) || !sites[localSite])
    throw Error('Unknown simulation')
  const observed = '2026-06-15'
  const shared = trial === 'short' ? 'shorter' : trial === 'moved' ? 'late' : design.pattern
  const rows = sites.map((site, i) => {
    const local = (trial === 'override' || trial === 'expired') && i === localSite
    const expiry = local ? (trial === 'override' ? '2026-06-30' : '2026-06-14') : undefined
    const source = local ? 'Site exception' : 'Shared calendar'
    const missing = trial === 'missing'
    const denied = trial === 'denied' || (trial === 'partial' && i === 1)
    const pattern =
      denied || missing ? null : local ? (design.pattern === 'late' ? 'standard' : 'late') : shared
    const capacity = pattern === null ? null : minutes(pattern)
    const finding = missing
      ? 'Missing shared prerequisite'
      : denied
        ? 'Unknown · no access'
        : expiry
          ? expiry < observed
            ? 'Expired exception'
            : 'Approved site exception'
          : pattern === design.pattern
            ? 'Matches design'
            : 'Unapproved change'
    return {
      site,
      source,
      expiry,
      pattern,
      capacity,
      finding,
      observed: pattern ? observed : null,
      shortage: capacity === null ? null : Math.max(0, design.required - capacity),
    }
  })
  return { rows, observed, covered: rows.filter((r) => r.pattern).length, planned: minutes(design.pattern) }
}
