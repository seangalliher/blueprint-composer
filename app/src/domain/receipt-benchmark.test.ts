import { expect, it } from 'vitest'
import { receiptBenchmark } from './receipt-benchmark'

const batch = { cases: '10', monthly: '200', baselineSeconds: '25.5', pythonSeconds: '30',
  baselineCredits: '10.001', pythonCredits: '0.001' }

it('separates elapsed time from monthly usage impact in either direction', () => {
  expect(receiptBenchmark(batch, 1000, 0.5)).toEqual({ seconds: 0.45, credits: -1, cost: -100 })
  expect(receiptBenchmark({ ...batch, baselineCredits: '0' }, 200, 0)).toEqual({ seconds: 0.45, credits: 0.0001, cost: 0 })
  expect(receiptBenchmark({ ...batch, baselineCredits: '', pythonCredits: '' }, 200, 1)).toEqual({ seconds: 0.45 })
})

it('withholds projections for partial readings or incompatible volumes', () => {
  for (const patch of [{ baselineCredits: '' }, { pythonCredits: ' ' }, { pythonCredits: '-1' },
    { baselineSeconds: '0' }, { pythonSeconds: 'NaN' }, { cases: '1' }, { cases: '1e2' },
    { monthly: '201' }, { monthly: '' }, { monthly: '2.5' }, { pythonCredits: '1.0001' }])
    expect(receiptBenchmark({ ...batch, ...patch }, 200, 1).problem).toBeTruthy()
})
