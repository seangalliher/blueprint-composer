export function invoicePolicy(id: string) {
  if (id === 'procure-to-pay-invoice-review-strict') return true
  if (id === 'procure-to-pay-invoice-review') return false
}

/** One USD invoice line. Prices are integer cents, quantity is a whole number. */
export function invoicePricePolicy(strict: boolean) {
  const percent = strict ? 1 : 2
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
        difference * 100n > BigInt(order) * BigInt(percent) || difference * BigInt(billed) > BigInt(lineCents)
      )
    },
  }
}
