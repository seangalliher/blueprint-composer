import { industries, type Settings } from '../../skills/composer-invoice-samples/scripts/examples'

export const starterKeys = ['Manufacturing','Process manufacturing','Wholesale distribution'] as const
export type Starter = typeof starterKeys[number]

export const starters = {
  Manufacturing: {
    label:'Discrete manufacturing', template:'Manufacturing · Materials to invoice',
    invoice:'Invoice exception triage', collection:'vendor-invoice-exceptions',
    process:'Production purchase approval', role:'Production planner',
    demand:'Identify components for the production order',
    evidence:'Compare the bill of materials with available stock and the production order due date. List the missing components.',
    quote:'Check the component quote, budget and delivery date',
    approval:'Approve the component request',
    context:'A production order needs components. The planner checks the bill of materials and the buyer confirms delivery before assembly.',
    check:'Which production orders depend on this delivery? Check component availability with the production planner.',
    reference:'Plan to produce · Production order',
  },
  'Process manufacturing': {
    label:'Process manufacturing', template:'Process manufacturing · Ingredients to invoice',
    invoice:'Batch ingredient invoice review', collection:'batch-ingredient-invoices',
    process:'Batch ingredient purchase approval', role:'Batch planner',
    demand:'Calculate ingredient demand for the batch order',
    evidence:'Check the formula version, batch size and ingredient quantities. Confirm available released stock and the required date.',
    quote:'Check the ingredient quote, purchase units and lot requirements',
    approval:'Approve the ingredient request for the batch',
    context:'A batch planner checks formula requirements against released stock. The buyer verifies purchase units and lot details before requesting approval.',
    check:'Does the receipt cover the batch quantity? Check lot references and units separately from quality release.',
    reference:'Plan to produce · Formula and batch order',
  },
  'Wholesale distribution': {
    label:'Wholesale distribution', template:'Wholesale distribution · Replenishment to invoice',
    invoice:'Warehouse replenishment invoice review', collection:'distribution-replenishment-invoices',
    process:'Warehouse replenishment approval', role:'Inventory planner',
    demand:'Identify replenishment needs by warehouse',
    evidence:'Compare committed sales orders with available inventory and inbound supply at the receiving warehouse. Record the required arrival date.',
    quote:'Check supplier pack sizes, freight and the inbound delivery date',
    approval:'Approve the warehouse replenishment request',
    context:'An inventory planner checks warehouse stock against customer commitments. The buyer reviews case quantities and inbound delivery dates.',
    check:'Can the warehouse fill committed orders? Check inbound receipts and open quantities before promising delivery.',
    reference:'Inventory to deliver · Warehouse receiving',
  },
} as const

export function starterFor(collection?: string): Starter | undefined {
  return starterKeys.find(key=>starters[key].collection===collection)
}

export function starterSettings(industry: Starter): Settings {
  return { industry,specialty:Object.keys(industries[industry])[0],region:'US',scale:'Small',seed:1 }
}
