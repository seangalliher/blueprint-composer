import { expect, it } from 'vitest'
import { attemptBudgets, cashRange, compareProcess, illustrative } from './process-comparison'

it('excludes prevented investigations before AI and keeps routine controls',()=>{
  const {options:[today,checks,assisted,both]}=compareProcess({...illustrative,prevent:100,check:0})
  expect(today.hours).toBe(200)
  expect(assisted.attempts).toBe(240)
  expect(both.attempts).toBe(0)
  expect(both.hours).toBe(checks.hours)
  expect(both.hours).toBe(100)
})

it('pays for review, fallback and extra labor even without cash realization',()=>{
  const {options:[today,,ai]}=compareProcess({...illustrative,success:0})
  expect(ai.manual).toBe(300)
  expect(ai.hours-today.hours).toBe(16)
  expect(ai.savings).toBe(-16*48-150-240*0.3)
})

it('distinguishes released capacity, incremental AI value and setup',()=>{
  const result=compareProcess(illustrative)
  expect(result.bestPlain.name).toBe('Today')
  expect(result.bestAI.released).toBeGreaterThan(0)
  expect(result.incremental).toBeLessThan(0)
  expect(result.payback).toBeNull()
  const high=compareProcess({...illustrative,cash:100,cases:10000})
  expect(high.bestPlain.name).toBe('Earlier checks')
  expect(high.incremental).toBeGreaterThan(0)
  expect(high.incremental).toBeCloseTo(12*(high.bestAI.savings-high.bestPlain.savings)-2400)
  expect(high.payback).toBeLessThan(12)
  expect(compareProcess({...illustrative,cash:100,cases:1}).incremental).toBeLessThan(0)
})

it('prices each attempted brief against the strongest alternative after overhead and setup',()=>{
  const a={...illustrative,cash:100}
  const budgets=attemptBudgets(a)
  expect(budgets.map(row=>row.attempts)).toEqual([240,144])
  expect(attemptBudgets({...a,price:500})).toEqual(budgets)
  for (const row of budgets) {
    expect(row.breakEven).toBeGreaterThan(0)
    const price=row.breakEven!
    const at=(price:number)=>{
      const {options,bestPlain}=compareProcess({...a,price})
      expect(bestPlain.name).toBe('Earlier checks')
      return options.find(o=>o.name===row.name)!.year-bestPlain.year
    }
    expect(at(price)).toBeCloseTo(0)
    expect(at(price+0.01)).toBeLessThan(0)
    expect(at(price-0.01)).toBeGreaterThan(0)
  }
  expect(attemptBudgets(illustrative)[0]).toMatchObject({monthly:-350,breakEven:null})
  expect(attemptBudgets({...a,prevent:100})[1]).toMatchObject({attempts:0,breakEven:null})
  expect(attemptBudgets({...illustrative,fixed:0,setup:0})[0].breakEven).toBe(0)
})

it('prices AI against both non-AI choices at each threshold',()=>{
  const start=Number(cashRange(illustrative).match(/(\d+)%/)?.[1])
  expect(start).toBeGreaterThan(0)
  expect(compareProcess({...illustrative,cash:start}).incremental).toBeGreaterThan(0)
  expect(compareProcess({...illustrative,cash:start-1}).incremental).toBeLessThanOrEqual(0)
  expect(cashRange({...illustrative,success:0})).toMatch(/never/)
  expect(cashRange({...illustrative,rate:0})).toMatch(/never/)
})

it.each([{cases:0},{cases:2.5},{share:101},{cash:-1},{price:Infinity},{work:NaN}])('refuses invalid assumptions %o',bad=>{
  expect(()=>compareProcess({...illustrative,...bad})).toThrow()
})
