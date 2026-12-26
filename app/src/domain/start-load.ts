import type { BlueprintCreditOutcomeProjection } from './credit-simulation'
import { SIMULATION_PATHS } from './credit-simulation'
import { money, multiplyMoney, type CostValue } from './economics'
import type { WorkflowStart } from './workflow-start'

export type StartLoad = Partial<Record<'productive'|'empty'|'duplicates'|'retries'|'credits'|'tools'|'delay', string>>

function read(value: string | undefined, whole = false) {
  const raw = value?.trim()
  if (!raw) return null
  if (!/^[0-9]+(?:\.[0-9]{1,6})?$/.test(raw)) throw Error('Use nonnegative numbers with at most six decimal places.')
  const parsed = Number(raw)
  if (whole && !Number.isInteger(parsed)) throw Error('Enter whole numbers for monthly counts.')
  if (parsed > 10_000_000) throw Error('Use values up to 10,000,000.')
  return parsed
}

export function startLoad(base: BlueprintCreditOutcomeProjection, design: WorkflowStart | undefined, inputs: StartLoad) {
  const {monthlyCases,creditPriceUsd,outcomeMix} = base.assumptions
  const productive = read(inputs.productive,true)
  const empty = read(inputs.empty,true)
  const duplicates = read(inputs.duplicates,true)
  const retries = read(inputs.retries,true)
  const rate = read(inputs.credits)
  const tools = read(inputs.tools)
  const delay = read(inputs.delay)
  if (productive !== null && (productive < 1 || productive > monthlyCases))
    throw Error('Each productive start must admit at least one monthly case.')
  if (design?.kind === 'schedule' && design.batch && productive !== null && productive * Number(design.batch) < monthlyCases)
    throw Error('The designed batch size cannot cover these monthly cases with so few productive starts.')
  const attempts = productive === null || empty === null || duplicates === null || retries === null
    ? null : productive + empty + duplicates + retries
  const triggerCredits = attempts !== null && rate !== null ? attempts * rate : null
  const startCalls = attempts !== null && tools !== null ? attempts * tools : null
  let downstream = 0
  for (const {id} of SIMULATION_PATHS) {
    const path = base.paths[id]
    if (!outcomeMix[id]) continue
    const triggers = path.steps.filter(step => step.kind === 'trigger')
    if (triggers.length !== 1)
      throw Error('Each selected case path needs one trigger for a combined estimate.')
    downstream += Math.max(0, path.exactCredits - base.assumptions.workflowActionCreditsPerDeterministicStep) * outcomeMix[id] * monthlyCases
  }
  const credits = triggerCredits === null ? null : downstream + triggerCredits
  let cost: CostValue = {state:'unknown',reason:'Provide counts, credits per start and a unit price.'}
  if (credits !== null && creditPriceUsd !== null) {
    try {
      cost = {state:'known', value:multiplyMoney(money(creditPriceUsd,'USD'), [credits])}
    } catch {
      throw Error('The combined cost exceeds the supported range. Check the rates and counts.')
    }
  }
  return { attempts, triggerCredits, startCalls, credits, cost, delay, productive, empty, duplicates, retries,
    downstreamCalls:base.monthlyMcpToolCalls, monthlyCases, pricingDate:base.assumptions.pricingDate }
}
