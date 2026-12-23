import { z } from 'zod'

export const BPC_RELEASE = '2026-10' as const
export const BPC_RELEASE_LABEL = 'October 2026' as const
export const COWORK_COOKBOOK_URL = 'https://coworkcookbook.com/' as const

export interface BpcAreaDefinition {
  bpcRelease: typeof BPC_RELEASE
  bpcAreaId: string
  bpcAreaTitle: string
  bpcSequenceId?: string
  learnUrl: string
}

export const bpcMetadataSchema = z.strictObject({
  bpcGroup:z.string().trim().min(1).max(500).optional(),
  bpcProcess:z.string().trim().min(1).max(500).optional(),
  bpcScenario:z.string().trim().min(1).max(1000).optional(),
  bpcRelease: z.string().trim().min(1).max(40),
  bpcAreaId: z.string().trim().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  bpcAreaTitle: z.string().trim().min(1).max(160),
  bpcSequenceId: z.string().trim().min(1).max(40).regex(/^\d{2}\.\d{2}\.\d{3}\.\d{3}$/).optional(),
})

export type BpcMetadata = z.infer<typeof bpcMetadataSchema>

/**
 * Canonical 16 Level 1 End-to-End process areas in the October 2026 Dynamics 365 Business Process Catalog,
 * aligned with Cowork Cookbook (`taxonomy/business-processes.yaml`) slugs plus the October 2026 `rent-to-return` area.
 */
export const BPC_END_TO_END_AREAS: readonly BpcAreaDefinition[] = [
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'acquire-to-dispose',
    bpcAreaTitle: 'Acquire to dispose',
    bpcSequenceId: '10.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/acquire-to-dispose-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'case-to-resolution',
    bpcAreaTitle: 'Case to resolution',
    bpcSequenceId: '20.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/case-to-resolution-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'concept-to-market',
    bpcAreaTitle: 'Concept to market',
    bpcSequenceId: '30.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/concept-to-market-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'design-to-retire',
    bpcAreaTitle: 'Design to retire',
    bpcSequenceId: '40.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/design-to-retire-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'forecast-to-plan',
    bpcAreaTitle: 'Forecast to plan',
    bpcSequenceId: '50.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/forecast-to-plan-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'hire-to-retire',
    bpcAreaTitle: 'Hire to retire',
    bpcSequenceId: '55.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/hire-to-retire-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'inventory-to-deliver',
    bpcAreaTitle: 'Inventory to deliver',
    bpcSequenceId: '60.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/inventory-to-deliver-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'order-to-cash',
    bpcAreaTitle: 'Order to cash',
    bpcSequenceId: '65.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/order-to-cash-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'plan-to-produce',
    bpcAreaTitle: 'Plan to produce',
    bpcSequenceId: '70.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/plan-to-produce-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'source-to-pay',
    bpcAreaTitle: 'Source to pay',
    bpcSequenceId: '75.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/procure-to-pay-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'project-to-profit',
    bpcAreaTitle: 'Project to profit',
    bpcSequenceId: '80.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/project-to-profit-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'prospect-to-quote',
    bpcAreaTitle: 'Prospect to quote',
    bpcSequenceId: '85.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/prospect-to-quote-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'record-to-report',
    bpcAreaTitle: 'Record to report',
    bpcSequenceId: '90.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/record-to-report-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'service-to-deliver',
    bpcAreaTitle: 'Service to deliver',
    bpcSequenceId: '95.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/service-to-cash-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'administer-to-operate',
    bpcAreaTitle: 'Administer to operate',
    bpcSequenceId: '99.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/administer-to-operate-introduction',
  },
  {
    bpcRelease: BPC_RELEASE,
    bpcAreaId: 'rent-to-return',
    bpcAreaTitle: 'Rent to return',
    bpcSequenceId: '93.00.000.000',
    learnUrl: 'https://learn.microsoft.com/en-us/dynamics365/guidance/business-processes/rent-to-return-areas',
  },
] as const

const AREA_BY_ID = new Map(BPC_END_TO_END_AREAS.map(area => [area.bpcAreaId, area]))

export function findBpcArea(areaId: string): BpcAreaDefinition | undefined {
  return AREA_BY_ID.get(areaId)
}

export function bpcMetadataForArea(areaId: string): BpcMetadata {
  const area = AREA_BY_ID.get(areaId)
  if (!area) throw new Error(`Unknown Dynamics 365 BPC area: ${areaId}`)
  return {
    bpcRelease: area.bpcRelease,
    bpcAreaId: area.bpcAreaId,
    bpcAreaTitle: area.bpcAreaTitle,
    ...(area.bpcSequenceId ? { bpcSequenceId: area.bpcSequenceId } : {}),
  }
}
