import { z } from 'zod'
import { setup } from './core-foundation'
import type { baselineReport } from './setup-baseline'

export type SetupFinding = NonNullable<ReturnType<typeof baselineReport>>[number]
export const followUpScope = z.strictObject({
  company: z.uuid(),
  baseline: z.int().positive(),
  setting: z.enum(setup.map(([key]) => key)),
})
export const actions = [
  'Assign review',
  'Temporary exception',
  'Propose amendment',
  'Plan remediation',
] as const
const text = (length: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(length)
    .refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value))
export const followUpInput = followUpScope
  .extend({
    approval: z.int().positive().optional(),
    version: z.int().positive(),
    fingerprint: z.string().length(64),
    previous: z.int().nonnegative(),
    action: z.enum(actions),
    owner: text(160),
    reason: text(600),
    until: z.iso.date().optional(),
    confirmed: z.literal(true),
  })
  .refine((input) => (input.action === 'Temporary exception') === (input.until !== undefined))
export type FollowUp = z.infer<typeof followUpInput> & { recorded: string; finding: string }
export function decisionState(
  entry: FollowUp,
  version: number,
  fingerprint: string,
  finding: string,
  today: string,
  approval?:number,
) {
  if (entry.approval !== approval || entry.version !== version || entry.fingerprint !== fingerprint || entry.finding !== finding)
    return 'Earlier review'
  if (entry.until) return entry.until < today ? 'Exception expired' : 'Temporary exception recorded'
  return entry.action
}
