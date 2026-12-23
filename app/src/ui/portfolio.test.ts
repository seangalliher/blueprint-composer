import { expect, it } from 'vitest'
import { initialProcessCatalog, managedProcessSchema } from '../domain/process-catalog'
import { invoiceRehearsal, organizationRecords, sampleOrganization, summarizeAreas } from './portfolio'

it('keeps starter records out of the real portfolio while preserving edits', () => {
  const { blueprints } = sampleOrganization()
  const seeds = initialProcessCatalog(blueprints)
  expect(organizationRecords(seeds, blueprints)).toEqual([])
  seeds[1].version++
  expect(organizationRecords(seeds, blueprints)).toEqual([seeds[1]])
})

it('builds independent Northwind records and counts coverage by process', () => {
  const { processes } = sampleOrganization()
  for (const p of processes) managedProcessSchema.parse(p)
  expect(summarizeAreas(processes).find(a => a.name === 'Source to pay')).toMatchObject({ workflows: 1, published: 1, uncovered: 1 })
  processes[1].workflows.length = 0
  expect(sampleOrganization().processes[1].workflows).toHaveLength(1)
})

it('distinguishes invoice scenarios', () => {
  expect(invoiceRehearsal(true, 10, 8).title).toContain('Duplicate')
  expect(invoiceRehearsal(false, 10, 8).detail).toContain('2 units')
  expect(invoiceRehearsal(false, 10, 10).title).toContain('matched')
  expect(invoiceRehearsal(false, 10, NaN).title).toContain('Check')
})
