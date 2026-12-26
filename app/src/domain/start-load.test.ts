import { expect, it } from 'vitest'
import { DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS, projectBlueprintCreditOutcomes } from './credit-simulation'
import { getSeedBlueprints } from './seeds'
import { startLoad } from './start-load'

const base = projectBlueprintCreditOutcomes(getSeedBlueprints()[0], {
  ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS, monthlyCases: 500, creditPriceUsd: 0.01,
  workflowActionCreditsPerDeterministicStep: 0.503,
})
const inputs = { productive: '500', empty: '0', duplicates: '0', retries: '0', credits: '0.503' }

it('replaces the trigger exactly once on each weighted path', () => {
  const result = startLoad(base, undefined, inputs)
  expect(result.credits).toBeCloseTo(base.monthlyCredits, 2)
  expect(result.cost.state).toBe('known')
})

it('counts empty checks, duplicates and retries once without repeating downstream work', () => {
  const design = { kind:'schedule', caseKey:'Invoice', batch:'25', frequency:'Daily', zone:'UTC', checkpoint:'Last ID' } as const
  const scenario = { ...inputs, credits:'0.5', productive:'20', empty:'6', duplicates:'1', retries:'3', tools:'1.5', delay:'30' }
  const result = startLoad(base, design, scenario)
  expect(result).toMatchObject({attempts:30, triggerCredits:15, startCalls:45, delay:30, downstreamCalls:base.monthlyMcpToolCalls})
  expect(result.credits).toBeCloseTo(base.monthlyCredits - 251.5 + 15, 2)
  expect(() => startLoad(base, design, {...scenario, productive:'19'})).toThrow(/batch size/)
})

it('preserves unknown counts, rates and price separately from explicit zero', () => {
  expect(startLoad(base, undefined, {...inputs, retries:''}).attempts).toBeNull()
  expect(startLoad(base, undefined, {...inputs, credits:''}).credits).toBeNull()
  const noPrice = {...base, assumptions:{...base.assumptions, creditPriceUsd:null}}
  expect(startLoad(noPrice, undefined, {...inputs, credits:'0'})).toMatchObject({triggerCredits:0, startCalls:null, cost:{state:'unknown'}})
})

it.each(['-1','1.2','10000001','Infinity','0','501'])('rejects invalid productive count %s', productive => {
  expect(() => startLoad(base, undefined, {...inputs, productive})).toThrow()
})

it('rejects missing trigger evidence on a selected route', () => {
  const paths = {...base.paths, normal:{...base.paths.normal, steps:[]}}
  expect(() => startLoad({...base,paths}, undefined, inputs)).toThrow(/one trigger/)
})
