import { exampleLine, rehearseInvoice } from './invoice-rehearsal'

export type SampleLine = typeof exampleLine
export const sampleLimit = 50

export const exampleBatch: SampleLine[] = [
  { ...exampleLine, invoice: '101.00' },
  exampleLine,
  { ...exampleLine, invoice: '102.00' },
  { ...exampleLine, invoice: '103.00' },
  { ...exampleLine, invoice: '101.00', ordered: '101', received: '101', billed: '101' },
  { ...exampleLine, received: '0' },
  { ...exampleLine, posted: '1' },
]

/** One independent synthetic invoice per line. Never infer effort from a route. */
export function compareBuyerLoad(lines: SampleLine[], minutes: string, rate: string) {
  if (!lines.length || lines.length > sampleLimit) return
  const duration = /^[1-9]\d{0,3}$/.test(minutes) ? Number(minutes) : undefined
  const hourly = /^\d{1,5}(?:\.\d{1,2})?$/.test(rate) ? Math.round(Number(rate) * 100) : undefined
  const cases = lines.map(line => {
    const { standard, strict } = rehearseInvoice(line)
    return { standard:standard?.route, strict:strict?.route }
  })
  if (cases.some(row => !row.standard || !row.strict)) return
  function estimate(count:number) {
    const time = duration === undefined ? undefined : count * duration
    const cents = time === undefined || hourly === undefined ? undefined : Math.round(time * hourly / 60)
    return { count, time, cents }
  }
  const reviews = (key:'standard'|'strict') => cases.filter(row => row[key] === 'Buyer - verify price').length
  const standard = reviews('standard')
  const strict = reviews('strict')
  return { cases, invalidRate:rate !== '' && hourly === undefined, standard:estimate(standard), strict:estimate(strict), extra:estimate(strict-standard) }
}
