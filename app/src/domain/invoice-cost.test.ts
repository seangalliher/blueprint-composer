import { it, expect } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { invoiceCosts, exampleRates } from './invoice-cost'
const b = getSeedBlueprints().find((x) => x.id === 'invoice-exception-triage')!
it('charges one shared allocation, counts each invoice once and prices only actual model visits', () => {
  const a = { ...exampleRates(), volumes: [1, 1, 1, 1, 1, 1], retries: 1 }
  const [m, x, y] = invoiceCosts(b, a)
  expect(m.credits).toBe(0)
  expect(x.credits).toBe(400)
  expect(y.credits).toBe(300)
  expect(x.fixed).toBe(250)
  expect(x.correct).toBeCloseTo(5.82)
  expect(x.cash).toBe(-254)
  expect(x.payback).toBeNull()
  expect(y.steps.reduce((s, v) => s + v.cost, y.fixed)).toBeCloseTo(y.total)
  expect(x.high - x.low).toBeCloseTo(1.6)
})
it('keeps overhead at zero volume and avoids false successful outcomes', () => {
  const a = { ...exampleRates(), volumes: [0, 0, 0, 0, 0, 0] }
  expect(invoiceCosts(b, a)[1]).toMatchObject({
    perCorrect: null,
    perException: null,
    quality: null,
    total: 250,
  })
  expect(invoiceCosts(b, { ...a, assistedQuality: 0, volumes: [10, 0, 0, 0, 0, 0] })[1].perCorrect).toBeNull()
  expect(() => invoiceCosts(b, { ...a, price: NaN })).toThrow()
  expect(() => invoiceCosts(b, { ...a, share: 101 })).toThrow()
})
it('separates one-off costs from recurring cash and keeps the earlier estimate intact', () => {
  const a = { ...exampleRates(), cash: 100 }
  const x = invoiceCosts(b, a)[1]
  expect(x.payback).toBeCloseTo(a.setup / x.cash)
  expect(x.firstYear).toBeCloseTo(12 * x.cash - a.setup)
  const next = invoiceCosts(b, { ...a, effective: '2030-01-01', price: 1 })
  expect(next[1].total).toBeGreaterThan(x.total)
  expect(invoiceCosts(b, a)[1]).toEqual(x)
})
