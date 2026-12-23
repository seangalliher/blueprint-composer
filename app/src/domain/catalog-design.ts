import { recipesByProcess } from './cookbook-index.js'

export interface CatalogItem {
  id: string
  name: string
  area: string
  group: string
  products: string
  scenarios: string[]
  activities?: string[][]
}

// Evidence, control and handoff are independent. No policy thresholds are assumed.
const profiles = {
  payable: ['Accounts payable lead','Invoice matching','supplier invoice lines, purchase orders and product receipts','Match quantities, prices and receipt references. Flag missing receipts, duplicate invoices and differences against the supplied tolerance policy','invoice discrepancies before posting'],
  dispute: ['Accounts payable manager','Dispute analysis','disputed lines, correspondence, receipts and credit notes','Trace each disputed amount to delivery evidence and identify unresolved differences','the dispute response before contacting the supplier'],
  buying: ['Procurement manager','Purchasing review','requisitions, vendor quotes and purchase agreements','Compare price, delivery date, contract terms and available budget','the proposed commitment before issuing an order'],
  supplier: ['Vendor management lead','Supplier due diligence','vendor identifiers, onboarding evidence and qualification records','Identify duplicates, expired evidence and missing independent checks','supplier eligibility before a master data change'],
  payments: ['Treasury controller','Payment controls','open balances, settlement proposals and payment holds','Reconcile due amounts, duplicates, blocked accounts and approval limits','payment exceptions before any release'],
  stock: ['Inventory controller','Stock reconciliation','count sheets, on-hand balances and movement history by site and lot','Reconcile physical and recorded quantities, including movements during the count','the variance explanation before adjustment'],
  freight: ['Transportation manager','Freight audit','carrier charge lines, shipment weights and rate agreements','Reconcile accessorial charges and contracted rates to shipped loads','unmatched freight charges before settlement'],
  logistics: ['Warehouse lead','Fulfillment review','warehouse work, reservations, shipment lines and location balances','Trace shortages, lot restrictions and delivery exceptions by shipment','the fulfillment plan before release'],
  production: ['Production planner','Production readiness','production orders, material availability, routes and resource calendars','Compare component demand and route capacity with the scheduled dates','capacity and material exceptions before release'],
  quality: ['Quality manager','Quality evidence','inspection results, lot traceability and quality orders','Compare results with the supplied specification and isolate missing inspections','the proposed lot disposition before release'],
  planning: ['Demand planner','Forecast analysis','forecast versions, actual demand, planned supply and lead times','Identify material deltas by item, site and period and explain the effect on shortages','the changes before adopting a new plan'],
  credit: ['Credit manager','Credit exposure','customer balances, open orders, limits and holds','Compare total exposure with approved limits and flag overdue balances','the evidence before a hold is lifted'],
  returns: ['Returns lead','Return reconciliation','return authorizations, original order lines and inspection results','Reconcile quantities and reasons to the original transaction and identify missing disposition evidence','the disposition before credit or replacement'],
  sales: ['Order management lead','Order review','sales lines, customer terms, reservations and delivery commitments','Compare ordered and fulfilled quantities, prices and promised dates by order line','the proposed correction before updating the order'],
  ledger: ['Financial controller','Ledger reconciliation','ledger entries, subledger balances and supporting vouchers','Reconcile debit and credit totals by period, entity and dimension and list unmatched entries','the reconciliation before posting or close'],
  asset: ['Fixed asset accountant','Asset lifecycle','asset books, acquisition evidence and depreciation schedules','Reconcile carrying values and dates against the applicable accounting policy','the proposed book treatment before posting'],
  project: ['Project controller','Project controls','project milestones, actual costs and budget revisions','Compare committed costs and progress with the approved baseline','scope or cost changes before updating the project'],
  people: ['HR process owner','Policy review','authorized request details, role requirements and applicable HR policies','List missing documentation and policy questions without rating or selecting people','the evidence before an HR decision'],
  service: ['Service manager','Service triage','case history, service commitments and resource availability','Identify unmet commitments and missing resolution evidence','the proposed response before customer contact'],
  product: ['Product owner','Product change review','product revisions, specifications and release dependencies','Trace affected versions and outstanding validation requirements','the proposed change before release'],
  quote: ['Sales manager','Quote analysis','opportunity details, quote lines and discount policies','Check margin assumptions, expiration dates and deviations from terms','exceptions before sending an offer'],
  admin: ['System owner','Change controls','change requests, affected roles and test evidence','Identify access conflicts, missing tests and rollback gaps','the change before deployment'],
  contract: ['Contract owner','Obligation review','agreement versions, milestones and obligation records','Compare commitments with recorded evidence and identify upcoming deadlines','the findings before accepting a commitment'],
  rental: ['Rental manager','Rental review','rental agreements, asset availability and inspection reports','Compare rental periods, usage and asset condition against agreed terms','the proposed charges before invoicing'],
} as const

type Family = keyof typeof profiles
const areas: Record<string,Family> = {
  'Source to pay':'buying','Order to cash':'sales','Plan to produce':'production','Inventory to deliver':'logistics',
  'Record to report':'ledger','Acquire to dispose':'asset','Forecast to plan':'planning','Project to profit':'project',
  'Hire to retire':'people','Service to deliver':'service','Contact to resolution':'service','Design to retire':'product',
  'Concept to market':'product','Prospect to quote':'quote','Administer to operate':'admin','Rent to return':'rental',
  'Contract to compliance':'contract','Collaborate to deliver':'project',
}
function family(item: CatalogItem): Family {
  const name = item.name.toLowerCase()
  if (item.area === 'Source to pay') {
    if (/dispute invoices/.test(name)) return 'dispute'
    if (/supplier invoices|vendor invoices/.test(name)) return 'payable'
    if (/payment|settle/.test(name)) return 'payments'
    if (/supplier|vendor/.test(name) && !/purchase|bid|contract/.test(name)) return 'supplier'
  }
  if (item.area === 'Inventory to deliver' && /freight/.test(name)) return 'freight'
  if (item.area === 'Inventory to deliver' && /count|stock|adjust|reconcile/.test(name)) return 'stock'
  if (item.area === 'Order to cash' && /credit hold|credit limit|credit management/.test(name)) return 'credit'
  if (item.area === 'Order to cash' && /return/.test(name)) return 'returns'
  if (item.area === 'Plan to produce' && /quality|inspection/.test(name)) return 'quality'
  return areas[item.area] ?? 'admin'
}

export function defaultScenario(item: CatalogItem) {
  return item.scenarios.findIndex(s => /Dynamics 365 (Finance|Supply Chain Management)\b/i.test(s))
}

export function recommend(item: CatalogItem, scenario = -1) {
  const [owner, baseAgent, baseEvidence, baseCheck, baseApproval] = profiles[family(item)]
  const scope = item.scenarios[scenario] ?? item.name
  const policy = /^(define|configure|set up|establish|develop)\b|policies|strategy/i.test(item.name)
  const analysis = !policy && family(item)!=='quality' && /^(analyze|analyse|monitor|measure|report|evaluate)\b/i.test(item.name)
  const agent = policy ? 'Policy and change review' : analysis ? 'Performance analysis' : baseAgent
  const evidence = policy ? 'current and proposed rules, affected teams and test results for ' + item.group :
    analysis ? 'source totals, reporting periods and comparison baselines for ' + item.group : baseEvidence
  const check = policy ? 'Compare the proposed changes with the current policy for ' + item.name + '. Identify conflicting requirements, missing tests and affected roles' :
    analysis ? 'Reconcile the figures for ' + item.name + ' to the reporting period and flag unsupported conclusions or missing segments' : baseCheck
  const approval = policy ? 'the change impact before adoption' : analysis ? 'the findings before distribution' : baseApproval
  const products = scenario < 0 ? item.products : scope
  const connectors = []
  if (/(?:^|; |Dynamics 365 )Finance(?:;|$|\b(?! and))|Supply Chain Management|finance and operations/i.test(products)) connectors.push('Fin & Ops Apps (Dynamics 365)')
  if (/Dynamics 365 (Sales|Customer Service|Field Service|Project Operations)\b|Dataverse|(?:^|; )(Sales|Customer Service|Field Service|Project Operations)(;|$)/i.test(products)) connectors.push('Microsoft Dataverse')
  if (/Business Central/i.test(products)) connectors.push('Dynamics 365 Business Central')
  const activities = item.activities?.[scenario] ?? []
  const steps = [
    'Identify the case and legal entity for ' + scope,
    'Gather ' + evidence + ' for the case',
    ...activities.slice(0,3).map(x => 'Check source evidence for “' + x + '”'),
    check,
  ]
  return { owner, agent, evidence, check, approval, scope, steps, connectors,
    recipes: scenario >= 0 && !connectors.includes('Fin & Ops Apps (Dynamics 365)') ? [] : recipesByProcess[item.id] ?? [] }
}
