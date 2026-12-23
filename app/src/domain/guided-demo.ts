import { z } from 'zod'
import { buildAuthoringPack } from './authoring'
import { requireValidBlueprint } from './blueprint'
import type { Blueprint, EvidenceSource } from './contracts'
import { createSampleOutcomeScorecard } from './outcome-visuals'
import { managedProcessSchema, type ManagedProcess } from './process-catalog'
import { buildStudioDraftPlan } from './studio-draft'

export const demoStages = [
  { id: 'catalog', label: 'Catalog', title: 'Start with a documented process', prompt: 'Find purchase-order preparation in the Dynamics 365 Business Process Catalog.', takeaway: 'A business process is the starting point, not a blank agent canvas.', next: 'Review requirements', notes: ['Start in Source to pay. The selected catalog scenario is a real published reference.', 'The tour uses purchase preparation because one request, one vendor and one line are easy to follow.'] },
  { id: 'requirements', label: 'Requirements', title: 'Turn the procedure into requirements', prompt: 'Review the procedure, the example request and the added control policy.', takeaway: 'Public procedure, example data and proposed controls remain distinct sources.', next: 'Build demo blueprint', notes: ['Microsoft Learn supplies the purchase-order procedure. Sample request data and approval controls are labeled separately.', 'Build demo blueprint reveals a prepared example. It does not call an AI model.'] },
  { id: 'blueprint', label: 'Blueprint', title: 'Inspect the blueprint and choose models', prompt: 'Select an agent step, inspect its sources, and try a different model.', takeaway: 'One canonical blueprint carries steps, ownership, source links and model choices.', next: 'Prepare review plan', notes: ['This is the same blueprint canvas and step inspector used in the workbench.', 'Changing a model updates only the demo blueprint. Existing workflows and saved records are untouched.'] },
  { id: 'workflow', label: 'Workflow', title: 'Prepare a Copilot Studio handoff', prompt: 'Inspect the generated review roles and the business controls still awaiting bindings.', takeaway: 'A compiled review plan is not a deployed business workflow.', next: 'Try a request', notes: ['The target is the new GitHub Copilot harness in Copilot Studio.', 'The existing compiler produces tool-free review roles. Business reads, approvals and writes remain separate configuration.'] },
  { id: 'simulation', label: 'Simulation', title: 'Follow one request from intake to read-back', prompt: 'Simulate a normal request, then repeat it or try a refusal path.', takeaway: 'Success, refusal and duplicate prevention need explicit, inspectable outcomes.', next: 'Compare outcomes', notes: ['This deterministic simulation creates in-memory example records only. It does not run the review draft or call ERP.', 'A repeat uses the same sample reference; missing information and rejected approval stop before creation.'] },
  { id: 'outcomes', label: 'Outcomes', title: 'Connect the process to business outcomes', prompt: 'Compare the illustrative baseline, target and case outcomes, then download the demo pack.', takeaway: 'Business value requires a reviewed baseline and measured case evidence.', next: 'Finish tour', notes: ['The scorecard is a separate ten-case synthetic example, not a measurement of the interactive simulation.', 'Point out both met and missed targets. No realized savings or ROI is claimed.'] },
] as const
export type DemoStageId = typeof demoStages[number]['id']

export const demoCatalog = {
  release: 'Business Process Catalog JUL 2026', scenarioId: '75.40.030.600',
  title: 'Create purchase orders in Dynamics 365 Supply Chain Management',
  hierarchy: ['Source to pay', 'Procure goods and services', 'Issue purchase orders'],
  systemProcesses: [
    { id: '75.40.030.600.100', label: 'Create purchase orders' },
    { id: '75.40.030.600.400', label: 'Add lines to a purchase order' },
  ],
  catalogUrl: 'https://aka.ms/BusinessProcessCatalog',
  procedureUrl: 'https://learn.microsoft.com/dynamics365/supply-chain/procurement/tasks/create-purchase-order',
  association: 'The Learn procedure is associated by title and hierarchy, not an explicit workbook link. The scenario description includes project-specific wording; this tour follows the general purchase-order procedure.',
} as const

export const demoRequestSchema = z.strictObject({
  reference: z.literal('DEMO-REQUEST-001'), company: z.literal('USMF'),
  vendor: z.string().regex(/^[A-Za-z0-9-]{1,30}$/), item: z.string().regex(/^[A-Za-z0-9-]{1,30}$/),
  quantity: z.number().int().min(1).max(10), unit: z.literal('ea'), color: z.literal('Black'), site: z.literal('2'), warehouse: z.literal('21'),
  externalCommunications: z.literal(false),
})
export type DemoRequest = z.infer<typeof demoRequestSchema>
export const defaultDemoRequest: DemoRequest = { reference: 'DEMO-REQUEST-001', company: 'USMF', vendor: 'US-101', item: 'T0004', quantity: 1, unit: 'ea', color: 'Black', site: '2', warehouse: '21', externalCommunications: false }

export function createGuidedDemo(requestInput: DemoRequest = defaultDemoRequest): { process: ManagedProcess; blueprint: Blueprint; request: DemoRequest } {
  const request = demoRequestSchema.parse(requestInput)
  const sources: EvidenceSource[] = [
    { id: 'demo-bpc', title: `Business Process Catalog: ${demoCatalog.scenarioId}`, kind: 'documentation', provenance: 'public', url: demoCatalog.catalogUrl,
      text: `${demoCatalog.release}. Source to pay > Procure goods and services > Issue purchase orders. Scenario ${demoCatalog.scenarioId}: ${demoCatalog.title}. Header and line references: ${demoCatalog.systemProcesses.map(entry => entry.id).join(', ')}. ${demoCatalog.association}` },
    { id: 'demo-procedure', title: 'Microsoft Learn: Create a purchase order', kind: 'documentation', provenance: 'public', url: demoCatalog.procedureUrl,
      text: 'Procedure summary: open All purchase orders, create a purchase-order header and choose a vendor. Review the vendor defaults. Add a line, choose the item and required dimensions, and enter quantity. Review the order totals calculated by Dynamics 365. The documented task can use the USMF demonstration company. This summary is not a tenant observation.' },
    { id: 'demo-request', title: 'Synthetic purchase request', kind: 'requirement', provenance: 'synthetic', text: `Invented request ${request.reference}: prepare ${request.quantity} ${request.unit} of item ${request.item} from vendor ${request.vendor} in ${request.company}, color ${request.color}, site ${request.site}, warehouse ${request.warehouse}. These are example identifiers, not verified master data. No price or order total is invented.` },
    { id: 'demo-controls', title: 'Synthetic demo control policy', kind: 'policy', provenance: 'synthetic',
      text: 'Proposed demo safeguards: validate required data, require a designated human approval before the proposed write, stop if rejected or incomplete, look up the case reference before any retry, and read the result back independently. Do not confirm, receive, invoice, post, publish or send communications. The tour only simulates these controls locally; it cannot grant authority or execute business actions.' },
  ]
  const blueprint: Blueprint = {
    id: 'demo-purchase-blueprint', name: 'Prepare a purchase order', domain: 'Dynamics 365 / Source to pay',
    summary: 'A prepared, source-linked example that takes one purchase request through review, a proposed order and independent verification.',
    version: 1, reviewStatus: 'draft', generator: 'curated', createdAt: '2026-09-13T00:00:00Z', sources,
    nodes: [
      { id: 'demo-start', label: 'Receive purchase request', kind: 'trigger', lane: 'Requester', description: 'Receive a single synthetic request. No live trigger is connected.', evidenceIds: ['demo-request'] },
      { id: 'demo-interpret', label: 'Interpret the request', kind: 'agent', lane: 'Procurement assistant', description: 'Extract the requested vendor, item, quantity and company; list missing facts for review.', instructions: 'Interpret the supplied request and return structured fields. Keep missing information explicit. Do not invent a vendor, item, price or approval.', evidenceIds: ['demo-request', 'demo-procedure', 'demo-controls'] },
      { id: 'demo-read', label: 'Check vendor and item', kind: 'read', lane: 'Dynamics 365', description: 'Proposed read-only lookup of vendor, item and required dimensions. The tour uses synthetic records.', evidenceIds: ['demo-procedure', 'demo-controls'] },
      { id: 'demo-validate', label: 'Validate required fields', kind: 'rule', lane: 'Process controls', description: 'Require the example company, vendor, item and a positive quantity. Missing data must stop creation.', evidenceIds: ['demo-controls'] },
      { id: 'demo-approval', label: 'Review purchase request', kind: 'approval', lane: 'Purchasing owner', description: 'Proposed human approval for the exact request. The tour decision is not real authorization.', evidenceIds: ['demo-controls'] },
      { id: 'demo-create', label: 'Prepare header and line', kind: 'action', lane: 'Dynamics 365', description: 'Non-executed proposal: create one purchase-order header and one line after approval and a duplicate check. Native calculations remain authoritative.', evidenceIds: ['demo-bpc', 'demo-procedure', 'demo-controls'] },
      { id: 'demo-verify', label: 'Verify the prepared order', kind: 'agent', lane: 'Independent reviewer', description: 'Reconcile the requested fields with independent read-back. State any missing order totals.', instructions: 'Compare the original request to an independent read-back of the header and line. Return a structured review and missing facts. Model output alone never proves a business result.', evidenceIds: ['demo-procedure', 'demo-controls'] },
      { id: 'demo-end', label: 'Ready for owner review', kind: 'end', lane: 'Purchasing owner', description: 'Proposed outcome only; no confirmation, dispatch or posting. Correctness and full totals still need review.', evidenceIds: ['demo-controls'] },
      { id: 'demo-stop', label: 'Stop without creating', kind: 'end', lane: 'Requester', description: 'Rejected or incomplete requests end without a proposed write.', evidenceIds: ['demo-controls'] },
    ],
    edges: [
      { id: 'demo-edge-1', from: 'demo-start', to: 'demo-interpret' }, { id: 'demo-edge-2', from: 'demo-interpret', to: 'demo-read' },
      { id: 'demo-edge-3', from: 'demo-read', to: 'demo-validate' }, { id: 'demo-edge-4', from: 'demo-validate', to: 'demo-approval' },
      { id: 'demo-edge-5', from: 'demo-approval', to: 'demo-create', label: 'Approved and complete' },
      { id: 'demo-edge-6', from: 'demo-approval', to: 'demo-stop', label: 'Rejected or incomplete' },
      { id: 'demo-edge-7', from: 'demo-create', to: 'demo-verify' }, { id: 'demo-edge-8', from: 'demo-verify', to: 'demo-end' },
    ],
    assumptions: [demoCatalog.association, 'Prepared demo content, not newly AI-generated or saved workspace data.', 'Approval and retry controls are synthetic proposed policies, not claims made by the catalog.', 'Tenant bindings, current master data, native model availability and order totals are unverified.'],
  }
  requireValidBlueprint(blueprint)
  const process = managedProcessSchema.parse({
    id: 'demo-purchase-process', version: 1, name: blueprint.name, businessArea: 'Source to pay', ownerRole: 'Purchasing owner', blueprintId: blueprint.id,
    outcome: { description: 'Prepare a complete, review-ready purchase order without duplicate creation.', metric: 'Time to a review-ready purchase order', direction: 'reduce' }, workflows: [],
  })
  return { process, blueprint, request }
}

export type DemoCase = 'normal' | 'missing' | 'rejected' | 'repeat'
export type DemoOrder = { id: 'DEMO-PO-001'; request: DemoRequest; headerCount: 1; lineCount: 1; provenance: 'synthetic' }
export type DemoRun = {
  kind: 'demo-simulation'; execution: 'SIMULATED'; case: DemoCase; state: 'prepared' | 'already-exists' | 'rejected' | 'blocked'
  createdRecords: 0 | 2; order: DemoOrder | null; externalCalls: 0; businessWrites: 0; fullTotals: null
  trace: { nodeId: string; state: 'passed' | 'stopped' | 'skipped'; detail: string }[]
}

export function simulateDemoRequest(input: DemoRequest, scenario: DemoCase, existing: DemoOrder | null = null): DemoRun {
  const request = demoRequestSchema.parse(input)
  const trace: DemoRun['trace'] = [{ nodeId: 'demo-interpret', state: 'passed', detail: `Synthetic request ${request.reference} interpreted. No model was called.` }]
  const result = (state: DemoRun['state'], createdRecords: DemoRun['createdRecords'], order: DemoOrder | null): DemoRun => ({ kind: 'demo-simulation', execution: 'SIMULATED', case: scenario, state, createdRecords, order, externalCalls: 0, businessWrites: 0, fullTotals: null, trace })
  if (scenario === 'missing') {
    trace.push({ nodeId: 'demo-read', state: 'stopped', detail: 'The missing-information example has no verified vendor. Stop before approval or creation.' }, { nodeId: 'demo-create', state: 'skipped', detail: 'No example records created.' })
    return result('blocked', 0, existing)
  }
  trace.push({ nodeId: 'demo-read', state: 'passed', detail: 'Synthetic vendor and item records match the example request.' }, { nodeId: 'demo-validate', state: 'passed', detail: 'Required fields and the bounded example quantity pass local checks.' })
  if (scenario === 'rejected') {
    trace.push({ nodeId: 'demo-approval', state: 'stopped', detail: 'The simulated purchasing owner rejected this request.' }, { nodeId: 'demo-create', state: 'skipped', detail: 'No example records created.' })
    return result('rejected', 0, existing)
  }
  trace.push({ nodeId: 'demo-approval', state: 'passed', detail: 'Approval is simulated for this example only; no business authority is granted.' })
  if (existing) {
    if (Object.keys(request).some(key => request[key as keyof DemoRequest] !== existing.request[key as keyof DemoRequest])) {
      trace.push({ nodeId: 'demo-create', state: 'stopped', detail: 'The case reference already exists with different fields. No blind retry or replacement.' })
      return result('blocked', 0, existing)
    }
    trace.push({ nodeId: 'demo-create', state: 'skipped', detail: 'The same synthetic reference already has one header and one line. No duplicate creation.' }, { nodeId: 'demo-verify', state: 'passed', detail: 'Local read-back finds the same complete example order.' })
    return result('already-exists', 0, structuredClone(existing))
  }
  if (scenario === 'repeat') {
    trace.push({ nodeId: 'demo-create', state: 'stopped', detail: 'No prior simulated order exists. Run the normal example before checking a repeat.' })
    return result('blocked', 0, null)
  }
  const order: DemoOrder = { id: 'DEMO-PO-001', request: structuredClone(request), headerCount: 1, lineCount: 1, provenance: 'synthetic' }
  trace.push({ nodeId: 'demo-create', state: 'passed', detail: 'One header and one line created in tour memory only.' }, { nodeId: 'demo-verify', state: 'passed', detail: 'Independent local read-back matches the request. Native totals remain unverified.' })
  return result('prepared', 2, order)
}

export function buildDemoHandoff(blueprint: Blueprint, process: ManagedProcess, request: DemoRequest, run: DemoRun | null) {
  return {
    kind: 'guided-demo-handoff', schemaVersion: 1, provenance: 'demonstration-only',
    guide: structuredClone(demoStages),
    catalog: structuredClone(demoCatalog), request: demoRequestSchema.parse(request), blueprint: structuredClone(blueprint),
    reviewPlan: buildStudioDraftPlan(process, blueprint), authoringPack: buildAuthoringPack(blueprint),
    simulation: run ? structuredClone(run) : null, illustrativeScorecard: createSampleOutcomeScorecard(),
    businessWrites: 0, externalCalls: 0, published: false, businessApproval: 'NOT_GRANTED',
    limits: 'Prepared sources and synthetic examples only. The review plan is not the simulated business process, a native import or a deployment. The ten-case scorecard is illustrative, not measurements from this tour.',
  }
}