import { z } from 'zod'
import { updateDesign, type Design } from './company-design.js'
import { emptyFoundation, financeTemplate, type FinanceTemplate } from './core-foundation'

const referenceChange = z.strictObject({
  before: z.string().trim().max(600),
  after: z.string().trim().min(1).max(160),
})
export const referencePreview = z.strictObject({
  company: z.uuid(),
  version: z.int().positive(),
  entity: z.string().trim().min(1).max(24),
  environmentId: z.guid(),
  calendar: referenceChange.optional(),
  ledger: referenceChange.optional(),
}).refine(input => input.calendar || input.ledger)

export type ReferenceMatches = {
  checked: number
  unresolved: number
  matches: { name: string; revision: number; before: string[]; after: string[] }[]
}

export const definitions = [
  ['ledger', 'Chart of accounts'],
  ['calendar', 'Fiscal calendar'],
  ['dimensions', 'Financial dimensions'],
  ['structures', 'Account structures'],
] as const

export function conflictingDefinitions(linked: {finance:FinanceTemplate}[]) {
  return definitions.filter(([key])=>new Set(linked.map(item=>item.finance[key])).size>1)
    .map(([,label])=>label)
}

export function financeValues(draft: Design) {
  return {
    ledger: draft.ledger.trim(),
    calendar: draft.calendar.trim(),
    dimensions: draft.core?.dimensions.trim() ?? '',
    structures: draft.core?.structures.trim() ?? '',
  }
}

export function reuseFinance(draft: Design, entity: string, input: FinanceTemplate): Design {
  const core = draft.core ?? emptyFoundation(entity)
  if (!entity || draft.environment !== 'Dynamics 365' || core.entity !== entity)
    throw Error('Check the destination company.')
  const template = financeTemplate.parse(input)
  const { ledger, calendar, structures, dimensions } = template
  return updateDesign(draft, { ledger, calendar, core: { ...core, dimensions, structures, template } })
}
