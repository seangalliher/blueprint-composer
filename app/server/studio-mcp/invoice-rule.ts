// Only fixed fields and operators enter the expression. No SOP or user text is interpolated.
const field = (key: string) => `json(triggerBody()?['caseDetails'])?['${key}']`
const ordered = field('ordered')
const received = field('received')
const billed = field('billed')
const po = field('poCents')
const price = field('invoiceCents')
const posted = field('posted')
const delta = `max(sub(${po},${price}),sub(${price},${po}))`
const valid = `and(equals(${field('currency')},'USD'),greater(${ordered},0),greater(${billed},0),greaterOrEquals(${received},0),greater(${po},0),greater(${price},0),greaterOrEquals(${posted},0))`
const quantity = `or(not(equals(${ordered},${billed})),not(equals(${received},${billed})))`
const variance = `or(greater(mul(${delta},100),mul(${po},2)),greater(mul(${delta},${billed}),10000))`
export const invoiceRoute = [
  `if(not(${valid}),'AP - check evidence',`,
  `if(greater(${posted},0),'AP - check prior posting',`,
  `if(${quantity},'Receiving - reconcile quantities',`,
  `if(${variance},'Buyer - verify price','AP - routine review'))))`,
].join('')
export const invoiceCondition = `@if(equals(${invoiceRoute},'AP - routine review'),0,1)`
