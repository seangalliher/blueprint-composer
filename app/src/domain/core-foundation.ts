import { sequenceAssignments } from './number-sequences.js'
import { structureReview } from './structure-review.js'
import { entityProfile } from './entity-intent.js'
import { ledgerEvidence } from './ledger-evidence.js'
import { z } from 'zod'

export const setup = [
  ['entity', 'Legal entity code', 'Legal entity'],
  ['country', 'Country', 'Legal entity'],
  ['organization', 'Operating unit', 'Legal entity'],
  ['currency', 'Accounting currency', 'Ledger'],
  ['calendar', 'Fiscal calendar', 'Ledger'],
  ['ledger', 'Chart of accounts', 'Ledger'],
  ['structures', 'Account structures', 'Ledger'],
  ['dimensions', 'Financial dimensions', 'Ledger'],
  ['companyLedger', 'Company ledger', 'Ledger'],
  ['procurement', 'Purchase order policy', 'Procurement'],
  ['payables', 'Payables controls', 'Accounts payable'],
  ['matching', 'Invoice matching policy', 'Accounts payable'],
  ['tolerance', 'Invoice tolerance policy', 'Accounts payable'],
] as const
export type Setting = (typeof setup)[number][0]
export const validId = (id: string) => z.guid().safeParse(id).success
const short = z.string().trim().max(160)
const optionalValues = z.partialRecord(
  z.enum([
    'entity',
    'companyLedger',
    'country',
    'organization',
    'payables',
    'procurement',
    'currency',
    'calendar',
    'ledger',
    'structures',
    'dimensions',
    'matching',
    'tolerance',
  ]),
  short.nullable(),
)
export const financeTemplate = z.strictObject({
  schema: z.literal('composer.finance.v1'),
  name: short.min(1),
  version: z.int().positive().max(999999),
  ledger: short.min(1),
  calendar: short.min(1),
  dimensions: short.min(1),
  structures: short.min(1),
})
export type FinanceTemplate = z.infer<typeof financeTemplate>
export const coreFoundation = z
  .strictObject({
    environmentId: z.union([z.guid(), z.literal('')]),
    entity: z.string().trim().max(24),
    mode: z.enum(['New company', 'Existing company']),
    companyLedger: short.optional(),
    sequences: sequenceAssignments.optional(),
    template: financeTemplate.optional(),
    organization: short.optional(),
    procurement: short.optional(),
    payables: short.optional(),
    structures: short,
    dimensions: short,
    matching: short,
    tolerance: short,
    ledgerImport: ledgerEvidence.optional(),
    profile: entityProfile.optional(),
    observation: z
      .strictObject({
        environmentId: z.guid(),
        entity: z.string().trim().min(1).max(24),
        date: z.iso
          .date()
          .refine((date) => date <= new Date().toISOString().slice(0, 10)),
        source: short.min(1),
        values: optionalValues,
        sequences: sequenceAssignments.optional(),
      })
      .optional(),
  })
  .refine(
    (c) =>
      (!c.profile || (c.mode === 'New company' && validId(c.environmentId) && !!c.entity)) &&
      (!c.ledgerImport || (c.ledgerImport.environmentId === c.environmentId &&
        c.ledgerImport.values.entity === c.entity && c.mode === 'Existing company')) &&
      (!c.observation ||
      (c.observation.environmentId === c.environmentId &&
        c.observation.entity === c.entity &&
        c.mode === 'Existing company')),
  )
export type CoreFoundation = z.infer<typeof coreFoundation>
export function emptyFoundation(entity: string): CoreFoundation {
  return {
    entity,
    environmentId: '',
    mode: 'New company',
    structures: '',
    dimensions: '',
    matching: '',
    tolerance: '',
  }
}
export function scopedObservation(companyEntity:string,core:CoreFoundation) {
  return core.entity===companyEntity && core.mode==='Existing company' && core.environmentId &&
    core.observation?.environmentId===core.environmentId && core.observation.entity===companyEntity
    ? core.observation : undefined
}

export function compareSetup(
  companyEntity: string,
  design: Record<'country' | 'currency' | 'calendar' | 'ledger', string>,
  core: CoreFoundation,
) {
  const recorded = scopedObservation(companyEntity,core)
  const imported: Partial<Record<Setting, string>> | undefined =
    core.mode === 'Existing company' && core.entity === companyEntity && core.environmentId &&
    core.ledgerImport?.environmentId === core.environmentId &&
    core.ledgerImport.values.entity === companyEntity ? core.ledgerImport.values : undefined
  const intended = { ...design, ...core }
  return setup.map(([key, label, group]) => {
    const target = intended[key]?.trim() ?? ''
    const entry = recorded?.values[key]
    const supplied = imported?.[key]
    const actual = entry?.trim() || supplied
    const conflict = supplied && (entry === null || (entry?.trim() && entry.trim() !== supplied))
    const status = conflict ? 'Conflicting sources' : !target
      ? 'No target'
      : entry === null
        ? 'Reported absent'
        : !actual
          ? 'Unknown'
          : (key === 'structures' ? structureReview(target, actual).matches : target === actual)
            ? supplied && !entry?.trim() ? 'Matches import' : 'Matches entry'
            : 'Different'
    return { key, label, group, target, actual, status, supplied }
  })
}
