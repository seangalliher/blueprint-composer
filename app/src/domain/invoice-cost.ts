import { z } from 'zod'
import type { Blueprint } from './contracts'
import type { Collection } from './collections'
import { modes, replayRoles, type Mode } from './invoice-redesign'
import { cases, replay, defaults } from './invoice-replay'

const amount = z.number().finite().min(0).max(1e8)
const percent = amount.max(100)
export const rateSchema = z
  .object({
    effective: z.string().date(),
    currency: z.enum(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'INR', 'JPY']),
    hourly: amount.max(100000),
    price: amount,
    credits: amount.max(100000),
    retries: amount.max(10),
    license: amount,
    share: percent,
    support: amount,
    setup: amount,
    precheck: amount.max(100000),
    cash: percent,
    rework: amount.max(10000),
    manualQuality: percent,
    assistedQuality: percent,
    preventionQuality: percent,
    volumes: z.array(amount.int().max(1e6)).length(cases.length),
  })
  .strict()
export type Rates = z.infer<typeof rateSchema>
export const exampleRates = (): Rates => ({
  effective: new Date().toISOString().slice(0, 10),
  currency: 'USD',
  hourly: 60,
  price: 0.01,
  credits: 50,
  retries: 0.1,
  license: 400,
  share: 25,
  support: 150,
  setup: 2400,
  precheck: 2,
  cash: 0,
  rework: 25,
  manualQuality: 95,
  assistedQuality: 97,
  preventionQuality: 98,
  volumes: [800, 100, 45, 30, 15, 10],
})

export function invoiceCosts(b: Blueprint, input: Rates, c?: Collection) {
  const a = rateSchema.parse(input)
  const r = replayRoles(b, c)
  if (!r) throw Error('Unsupported invoice structure')
  const agentId = r.agent.id
  const count = a.volumes.reduce((x, y) => x + y, 0)
  const exceptions = count - a.volumes[0]
  function calculate(mode: Mode) {
    const manual = mode === 'Manual'
    const quality = manual ? a.manualQuality : mode === 'Assisted' ? a.assistedQuality : a.preventionQuality
    const steps = new Map<string, { id: string; minutes: number; credits: number; cost: number }>()
    let minutes = 0,
      credits = 0,
      exceptionCost = 0
    function add(id: string, time: number, units: number, isException: boolean) {
      const step = steps.get(id) ?? { id, minutes: 0, credits: 0, cost: 0 }
      const cost = (time * a.hourly) / 60 + units * a.price
      if (isException) exceptionCost += cost
      minutes += time
      credits += units
      step.minutes += time
      step.credits += units
      step.cost += cost
      steps.set(id, step)
    }
    cases.forEach((scenario, index) => {
      const n = a.volumes[index]
      if (!n) return
      const frames = replay(b, mode, scenario, { ...defaults, agentCost: 0, preventMinutes: a.precheck }, c)
      let prev = 0
      for (const frame of frames) {
        add(
          frame.id,
          n * (frame.minutes - prev),
          !manual && frame.id === agentId ? n * a.credits * (1 + a.retries) : 0,
          index > 0,
        )
        prev = frame.minutes
      }
      add('rework', ((n * (100 - quality)) / 100) * a.rework, 0, index > 0)
    })
    const fixed = manual ? 0 : a.support + (a.license * a.share) / 100
    const spend = credits * a.price + fixed
    const total = (minutes * a.hourly) / 60 + spend
    const correct = (count * quality) / 100
    return {
      mode,
      steps: Array.from(steps.values()),
      hours: minutes / 60,
      credits,
      spend,
      total,
      fixed,
      correct,
      quality: count ? quality : null,
      perCorrect: correct ? total / correct : null,
      perException: exceptions ? exceptionCost / exceptions + fixed / count : null,
    }
  }
  const baseline = calculate('Manual')
  return modes.map((mode) => {
    const x = mode === 'Manual' ? baseline : calculate(mode)
    const hours = baseline.hours - x.hours
    const cash = (hours * a.hourly * a.cash) / 100 - x.spend
    const setup = mode === 'Manual' ? 0 : a.setup
    return {
      ...x,
      hoursReleased: hours,
      cash,
      setup,
      firstYear: cash * 12 - setup,
      payback: cash > 0 ? setup / cash : null,
      high: x.total + 0.2 * x.credits * a.price,
      low: x.total - 0.2 * x.credits * a.price,
    }
  })
}
