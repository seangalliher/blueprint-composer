import { expect, it } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { initialProcessCatalog } from './process-catalog'
import { invoiceTargets, initialTask, buildTask, copyText, rehearse, tools, recipe } from './invoice-handoff'
const b = getSeedBlueprints().find((t) => t.id === 'invoice-exception-triage')!
const p = initialProcessCatalog([b])[0]
const v = initialTask('invoice-evidence', p.ownerRole)
it('binds a read-only adaptation to an invoice step and preserves provenance', () => {
  const h = buildTask(v, p, b)
  expect(h.mode).toBe('manual-designer-handoff')
  expect(h.usd).toBe(0.5)
  expect(h.prompt).toContain('Do not change records')
  expect(copyText(h)).toContain(recipe.commit)
  expect(copyText(h)).toContain(recipe.changes)
  const edited = buildTask({ ...v, instructions: 'Check supplier ID', plugin: tools[1] }, p, b)
  expect(edited.prompt).toContain('Work IQ')
  expect(h.prompt).not.toContain('Check supplier ID')
  expect(rehearse(v, null).output[v.response]).toContain('Missing receipt')
})
it('rejects unrelated steps, disconnected review and ambiguous inputs', () => {
  expect(invoiceTargets(getSeedBlueprints()[0])).toEqual([])
  expect(() => buildTask({ ...v, invoice: 'trigger.company' }, p, b)).toThrow()
  expect(() => buildTask({ ...v, step: 'invoice-check' }, p, b)).toThrow()
  expect(() => buildTask(v, p, { ...b, edges: [] })).toThrow()
  expect(() => buildTask({ ...v, attempts: -1 }, p, b)).toThrow()
})
