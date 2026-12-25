import { invoicePricePolicy } from './invoice-price'

export const exampleLine = {
  order: '100.00',
  invoice: '101.50',
  ordered: '1',
  received: '1',
  billed: '1',
  posted: '0',
}

function cents(value: string) {
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(value)) return 0
  const [whole, fraction = ''] = value.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function rehearseInvoice(line: typeof exampleLine) {
  const poCents = cents(line.order)
  const invoiceCents = cents(line.invoice)
  const units = (text: string) => (/^\d{1,6}$/.test(text) ? Number(text) : -1)
  const ordered = units(line.ordered)
  const received = units(line.received)
  const billed = units(line.billed)
  const posted = units(line.posted)
  const invalid = {
    order: !poCents,
    invoice: !invoiceCents,
    ordered: ordered < 1,
    received: received < 0,
    billed: billed < 1,
    posted: posted < 0,
  }
  if (Object.values(invalid).some(Boolean)) return { invalid }
  const input = {
    source: 'Synthetic invoice rehearsal',
    currency: 'USD',
    ordered,
    received,
    billed,
    poCents,
    invoiceCents,
    posted,
  }
  const difference = Math.abs(invoiceCents - poCents)
  const total = difference * billed
  function outcome(policy: ReturnType<typeof invoicePricePolicy>) {
    if (posted > 0)
      return {
        route: 'AP - check prior posting',
        reason: 'AP checks the prior posting first. It may relate to another invoice.',
      }
    if (ordered !== billed || received !== billed)
      return {
        route: 'Receiving - reconcile quantities',
        reason: 'Receiving reconciles the quantities before anyone checks prices.',
      }
    if (!policy.needsBuyer(poCents, invoiceCents, billed))
      return {
        route: 'AP - routine review',
        reason: 'AP continues routine review. Neither limit was exceeded.',
      }
    const percentage = difference * 100 > poCents * policy.percent
    const amount = total > policy.lineCents
    const why =
      percentage && amount
        ? 'both limits were exceeded'
        : amount
          ? 'the line difference exceeds $100'
          : 'the unit price difference exceeds ' + policy.percent + '%'
    return { route: 'Buyer - verify price', reason: 'The buyer checks the price because ' + why + '.' }
  }
  return { invalid, input, difference, total, standard: outcome(invoicePricePolicy(false)), strict: outcome(invoicePricePolicy(true)), outcome }
}
