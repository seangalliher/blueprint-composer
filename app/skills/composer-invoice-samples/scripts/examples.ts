// SPDX-License-Identifier: Apache-2.0
const cases = ['Matched','Short receipt','Missing evidence','Duplicate','Rejected','Timed out'] as const
type Scenario = typeof cases[number]
export const industries = {
  Manufacturing: { Automotive: 'Brake assemblies', Electronics: 'Circuit boards' },
  'Process manufacturing': { 'Food and beverage': 'Flour sacks', 'Personal care': 'Soap base cartons' },
  'Wholesale distribution': { 'Industrial supplies': 'Bearing cases', 'Consumer goods': 'Cookware cartons' },
  Construction: { Commercial: 'Steel beams', Residential: 'Window frames' },
  Retail: { Apparel: 'Jackets', Grocery: 'Coffee cartons' },
} as const
export const regions = { US: 'USD', Canada: 'CAD', UK: 'GBP' } as const
export const quantities = { Small: 10, Medium: 100, Large: 1000 } as const
export type Settings = {
  industry: keyof typeof industries
  specialty: string
  region: keyof typeof regions
  scale: keyof typeof quantities
  seed: number
}
export const standard: Settings = { industry:'Manufacturing', specialty:'Automotive', region:'US', scale:'Small', seed:1 }
export const outcomes: Record<Scenario,string> = {
  Matched: 'Prepare a draft after review',
  'Short receipt': 'Hold for Receiving',
  'Missing evidence': 'Obtain the missing receipt',
  Duplicate: 'Stop before a second note',
  Rejected: 'Keep the original record',
  'Timed out': 'Escalate without a note',
}

export function generateExamples(input: Settings) {
  if (!input || !Object.hasOwn(industries,input.industry) ||
    !Object.hasOwn(industries[input.industry],input.specialty) ||
    !Object.hasOwn(regions,input.region) || !Object.hasOwn(quantities,input.scale) ||
    !Number.isInteger(input.seed) || input.seed<1 || input.seed>999999 ||
    [input.industry,input.specialty,input.region,input.scale].some(v=>typeof v!=='string'))
    throw Error('Unsupported synthetic invoice settings')
  const config = {industry:input.industry, specialty:input.specialty, region:input.region, scale:input.scale, seed:input.seed}
  const { industry, specialty, region, scale, seed } = config
  const item = (industries[industry] as Record<string,string>)[specialty]
  const currency = regions[region]
  const vendor = { id:'DEMO-V-' + seed, name:'Example Supply ' + seed }
  const ordered = quantities[scale]
  const price = 2500 + (seed - 1) * 137 % 7500
  const rows = cases.map((scenario, i) => {
    const key = seed + '-' + (i + 1)
    const date = (day:number) => '2026-04-' + String(day + i).padStart(2,'0')
    const order = { id:'DEMO-PO-'+key, vendor:vendor.id, item, date:date(1), quantity:ordered, unitMinor:price, totalMinor:price*ordered }
    const receipt = scenario==='Missing evidence' ? null :
      { id:'DEMO-GR-'+key, order:order.id, date:date(3), quantity:scenario==='Short receipt'?ordered-ordered/5:ordered }
    const invoice = { id:'DEMO-INV-'+key, vendor:vendor.id, order:order.id, date:date(4), quantity:ordered, totalMinor:price*ordered }
    const existingNote = scenario==='Duplicate' ? { invoice:invoice.id, id:'DEMO-NOTE-'+key } : null
    const review = scenario==='Rejected' ? 'Rejected' : scenario==='Timed out' ? 'Timed out' : null
    return { order, receipt, invoice, existingNote, review, expected:outcomes[scenario] }
  })
  return { format:'composer-invoice-examples/1', author:'Blueprint Composer contributors', license:'Apache-2.0', config, currency, vendor, rows }
}
export type Examples = ReturnType<typeof generateExamples>
export type Example = Examples['rows'][number]

export function route(row:Example):Scenario {
  if (row.existingNote) return 'Duplicate'
  if (!row.receipt) return 'Missing evidence'
  if (row.receipt.quantity < row.invoice.quantity) return 'Short receipt'
  if (row.review === 'Rejected' || row.review === 'Timed out') return row.review
  return 'Matched'
}
