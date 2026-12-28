export const measures = {
  cases: 'Invoices in each batch',
  monthly: 'Invoices using this check per month',
  baselineSeconds: 'Alternative · total seconds',
  pythonSeconds: 'Python · total seconds',
  baselineCredits: 'Alternative · total credits',
  pythonCredits: 'Python · total credits',
}
export type Batch = Record<keyof typeof measures, string>

// Compare thousandths before averaging so equal readings cancel exactly.
export function receiptBenchmark(batch: Batch, volume: number, price: number) {
  const count = Number(batch.cases)
  const monthly = Number(batch.monthly)
  if (!/^[1-9]\d{0,5}$/.test(batch.cases) || count < 2)
    return { problem: 'Use the same batch of at least two invoices for each approach.' }
  if (!/^(0|[1-9]\d{0,6})$/.test(batch.monthly) || monthly > volume)
    return { problem: 'Enter a monthly subset between 0 and ' + volume + ' invoices.' }
  const reading = (text: string) =>
    /^\d{1,9}(\.\d{1,3})?$/.test(text) ? Math.round(Number(text) * 1000) : NaN
  const before = reading(batch.baselineSeconds)
  const after = reading(batch.pythonSeconds)
  if (!(before > 0 && after > 0))
    return { problem: 'Enter positive total seconds with up to three decimal places.' }
  const seconds = (after - before) / (1000 * count)
  if (!batch.baselineCredits && !batch.pythonCredits) return { seconds }
  const used = reading(batch.pythonCredits)
  const prior = reading(batch.baselineCredits)
  if (!Number.isFinite(used - prior))
    return { problem: 'Enter both metered totals with up to three decimal places, or leave both blank.' }
  const credits = (used - prior) / (1000 * count)
  return { seconds, credits, cost: credits * monthly * price }
}
