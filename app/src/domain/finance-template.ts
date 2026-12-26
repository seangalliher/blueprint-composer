import type { Design } from './company-design'
import { emptyFoundation, financeTemplate, type FinanceTemplate } from './core-foundation'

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
  return { ...draft, ledger, calendar, core: { ...core, dimensions, structures, template } }
}
