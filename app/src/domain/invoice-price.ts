export function invoicePolicy(id: string) {
  if (id === 'procure-to-pay-invoice-review-strict') return true
  if (id === 'procure-to-pay-invoice-review') return false
}

/** One USD invoice line. Prices are integer cents, quantity is a whole number. */
export function invoicePricePolicy(strict: boolean) {
  return simulatedPricePolicy(strict ? 100 : 200)
}

export function simulatedPricePolicy(basisPoints: number) {
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10000)
    throw Error('Expected a price tolerance between 0% and 100%.')
  const percent = basisPoints / 100
  const lineCents = 10_000
  return {
    percent,
    lineCents,
    needsBuyer(order: number, invoice: number, billed: number) {
      if (![order, invoice, billed].every((n) => Number.isSafeInteger(n) && n > 0)) {
        throw Error('Use whole units and positive prices in cents.')
      }
      const difference = BigInt(Math.abs(order - invoice))
      return (
        difference * 10000n > BigInt(order) * BigInt(basisPoints) || difference * BigInt(billed) > BigInt(lineCents)
      )
    },
  }
}
