export type SampleDocumentShape =
  | 'numbered-sop'
  | 'bulleted-checklist'
  | 'mixed-approvals'
  | 'fenced-runbook'
  | 'markdown-table'
  | 'narrative-prose'

export type ExpectedStepKind = 'step' | 'decision' | 'approval'

export interface ExpectedBlueprintStep {
  readonly id: string
  readonly label: string
  readonly role: string
  readonly roleAliases?: readonly string[]
  /** System explicitly named in the source passage, or null when no system is named. */
  readonly system: string | null
  readonly kind: ExpectedStepKind
  /** Exact verbatim passage expected to appear in the linked evidence source text. */
  readonly sourcePassage: string
  /** Distinguishing domain keywords used to match extracted nodes across local and AI generators. */
  readonly keywords: readonly string[]
}

export interface ExtractionSampleDocument {
  readonly id: string
  readonly title: string
  readonly domain: string
  readonly shape: SampleDocumentShape
  readonly summary: string
  readonly text: string
  readonly expectedSteps: readonly ExpectedBlueprintStep[]
}

/**
 * Six fully synthetic, invented process documents covering distinct enterprise SOP shapes.
 * Zero customer data, zero private documents, and zero real person or organization names.
 */
export const EXTRACTION_SAMPLE_DOCUMENTS: readonly ExtractionSampleDocument[] = [
  {
    id: 'sample-vendor-bank-change',
    title: 'Vendor Bank Account Change Verification',
    domain: 'Source to pay',
    shape: 'numbered-sop',
    summary: 'Numbered SOP for validating vendor banking updates before updating Dynamics 365 Finance.',
    text: [
      '# Vendor Bank Account Change Verification (Synthetic SOP)',
      '',
      '1. AP Clerk logs the vendor bank-change request and attaches the signed banking letter in the AP intake queue.',
      '2. AP Clerk reads the current vendor master record and active bank account details in Dynamics 365 Finance.',
      '3. Treasury Analyst performs an out-of-band callback using the verified phone number on file.',
      '4. Decision: Confirm whether callback verification and routing number check both pass.',
      '5. Treasury Manager approves the bank account update before master data changes are allowed.',
      '6. AP Clerk prepares the draft vendor bank update in Dynamics 365 Finance and logs the audit ticket.',
    ].join('\n'),
    expectedSteps: [
      {
        id: 'vbc-1',
        label: 'Log vendor bank-change request',
        role: 'AP Clerk',
        system: 'AP intake queue',
        kind: 'step',
        sourcePassage: 'AP Clerk logs the vendor bank-change request and attaches the signed banking letter in the AP intake queue.',
        keywords: ['bank-change', 'banking', 'intake'],
      },
      {
        id: 'vbc-2',
        label: 'Read current vendor master record',
        role: 'AP Clerk',
        system: 'Dynamics 365 Finance',
        kind: 'step',
        sourcePassage: 'AP Clerk reads the current vendor master record and active bank account details in Dynamics 365 Finance.',
        keywords: ['vendor', 'master', 'bank', 'account'],
      },
      {
        id: 'vbc-3',
        label: 'Perform out-of-band callback verification',
        role: 'Treasury Analyst',
        system: null,
        kind: 'step',
        sourcePassage: 'Treasury Analyst performs an out-of-band callback using the verified phone number on file.',
        keywords: ['out-of-band', 'callback', 'phone'],
      },
      {
        id: 'vbc-4',
        label: 'Confirm callback and routing checks pass',
        role: 'Treasury Analyst',
        system: null,
        kind: 'decision',
        sourcePassage: 'Decision: Confirm whether callback verification and routing number check both pass.',
        keywords: ['callback', 'routing', 'pass'],
      },
      {
        id: 'vbc-5',
        label: 'Approve bank account update',
        role: 'Treasury Manager',
        system: null,
        kind: 'approval',
        sourcePassage: 'Treasury Manager approves the bank account update before master data changes are allowed.',
        keywords: ['approves', 'bank', 'account', 'update'],
      },
      {
        id: 'vbc-6',
        label: 'Prepare draft vendor bank update',
        role: 'AP Clerk',
        system: 'Dynamics 365 Finance',
        kind: 'step',
        sourcePassage: 'AP Clerk prepares the draft vendor bank update in Dynamics 365 Finance and logs the audit ticket.',
        keywords: ['draft', 'vendor', 'bank', 'audit'],
      },
    ],
  },
  {
    id: 'sample-cycle-count-variance',
    title: 'Warehouse Cycle Count Variance Review',
    domain: 'Inventory to deliver',
    shape: 'bulleted-checklist',
    summary: 'Bulleted checkbox SOP for reconciling physical warehouse count variances in Dynamics 365 SCM.',
    text: [
      'Warehouse Cycle Count Variance Checklist (Synthetic)',
      '',
      '- [ ] Warehouse Operator submits the handheld cycle count sheet for Zone B.',
      '- [ ] Inventory Controller compares counted quantity against on-hand stock in Dynamics 365 Supply Chain Management.',
      '- [ ] Decision: Check whether the absolute variance exceeds 2 percent or 500 USD.',
      '- [ ] Warehouse Supervisor conducts a blind recount when variance exceeds the threshold.',
      '- [ ] Finance Controller approves the inventory counting journal before posting.',
      '- [ ] Inventory Controller retains the counting journal draft and notifies planning.',
    ].join('\n'),
    expectedSteps: [
      {
        id: 'ccv-1',
        label: 'Submit handheld cycle count sheet',
        role: 'Warehouse Operator',
        system: null,
        kind: 'step',
        sourcePassage: 'Warehouse Operator submits the handheld cycle count sheet for Zone B.',
        keywords: ['handheld', 'cycle', 'count', 'zone'],
      },
      {
        id: 'ccv-2',
        label: 'Compare counted quantity against on-hand stock',
        role: 'Inventory Controller',
        system: 'Dynamics 365 Supply Chain Management',
        kind: 'step',
        sourcePassage: 'Inventory Controller compares counted quantity against on-hand stock in Dynamics 365 Supply Chain Management.',
        keywords: ['compares', 'counted', 'on-hand', 'stock'],
      },
      {
        id: 'ccv-3',
        label: 'Check whether variance exceeds threshold',
        role: 'Inventory Controller',
        system: null,
        kind: 'decision',
        sourcePassage: 'Decision: Check whether the absolute variance exceeds 2 percent or 500 USD.',
        keywords: ['variance', 'exceeds', 'percent'],
      },
      {
        id: 'ccv-4',
        label: 'Conduct blind recount',
        role: 'Warehouse Supervisor',
        system: null,
        kind: 'step',
        sourcePassage: 'Warehouse Supervisor conducts a blind recount when variance exceeds the threshold.',
        keywords: ['blind', 'recount', 'threshold'],
      },
      {
        id: 'ccv-5',
        label: 'Approve inventory counting journal',
        role: 'Finance Controller',
        system: null,
        kind: 'approval',
        sourcePassage: 'Finance Controller approves the inventory counting journal before posting.',
        keywords: ['approves', 'counting', 'journal'],
      },
      {
        id: 'ccv-6',
        label: 'Retain counting journal draft',
        role: 'Inventory Controller',
        system: null,
        kind: 'step',
        sourcePassage: 'Inventory Controller retains the counting journal draft and notifies planning.',
        keywords: ['retains', 'journal', 'notifies', 'planning'],
      },
    ],
  },
  {
    id: 'sample-emergency-expedite',
    title: 'Emergency Purchase Requisition Expedite',
    domain: 'Source to pay',
    shape: 'mixed-approvals',
    summary: 'Mixed Step-N format with budget decision and dual procurement and finance approvals.',
    text: [
      'Emergency Purchase Requisition Expedite Procedure (Synthetic)',
      '',
      'Step 1: Production Planner submits an urgent component requisition with line-stoppage justification.',
      'Step 2: Buyer verifies approved supplier pricing and freight lead time in Dynamics 365 Supply Chain Management.',
      'Step 3: Decision: Evaluate whether total expedite premium stays within the 10,000 USD plant contingency budget.',
      'Step 4: Procurement Manager approves supplier selection and expedited shipping terms.',
      'Step 5: Plant Finance Lead approves incremental freight spend above standard cost.',
      'Step 6: Buyer stages a draft purchase order revision and attaches both signed approvals.',
    ].join('\n'),
    expectedSteps: [
      {
        id: 'epe-1',
        label: 'Submit urgent component requisition',
        role: 'Production Planner',
        system: null,
        kind: 'step',
        sourcePassage: 'Production Planner submits an urgent component requisition with line-stoppage justification.',
        keywords: ['urgent', 'component', 'requisition', 'line-stoppage'],
      },
      {
        id: 'epe-2',
        label: 'Verify approved supplier pricing and freight lead time',
        role: 'Buyer',
        system: 'Dynamics 365 Supply Chain Management',
        kind: 'step',
        sourcePassage: 'Buyer verifies approved supplier pricing and freight lead time in Dynamics 365 Supply Chain Management.',
        keywords: ['supplier', 'pricing', 'freight', 'lead'],
      },
      {
        id: 'epe-3',
        label: 'Evaluate expedite premium against contingency budget',
        role: 'Buyer',
        system: null,
        kind: 'decision',
        sourcePassage: 'Decision: Evaluate whether total expedite premium stays within the 10,000 USD plant contingency budget.',
        keywords: ['expedite', 'premium', 'contingency', 'budget'],
      },
      {
        id: 'epe-4',
        label: 'Approve supplier selection and expedited shipping',
        role: 'Procurement Manager',
        system: null,
        kind: 'approval',
        sourcePassage: 'Procurement Manager approves supplier selection and expedited shipping terms.',
        keywords: ['procurement', 'approves', 'supplier', 'shipping'],
      },
      {
        id: 'epe-5',
        label: 'Approve incremental freight spend',
        role: 'Plant Finance Lead',
        system: null,
        kind: 'approval',
        sourcePassage: 'Plant Finance Lead approves incremental freight spend above standard cost.',
        keywords: ['finance', 'approves', 'incremental', 'freight'],
      },
      {
        id: 'epe-6',
        label: 'Stage draft purchase order revision',
        role: 'Buyer',
        system: null,
        kind: 'step',
        sourcePassage: 'Buyer stages a draft purchase order revision and attaches both signed approvals.',
        keywords: ['stages', 'draft', 'purchase', 'revision'],
      },
    ],
  },
  {
    id: 'sample-credit-hold-release',
    title: 'Customer Credit Hold Release Runbook',
    domain: 'Order to cash',
    shape: 'fenced-runbook',
    summary: 'Numbered operational runbook containing a fenced JSON example payload that must not be parsed as steps.',
    text: [
      'Customer Credit Hold Release Runbook (Synthetic)',
      '',
      '1. Order Desk flags the held sales order and captures customer account balance in Dynamics 365 Finance.',
      '2. Credit Analyst reviews overdue aging buckets and recent remittance receipts.',
      '',
      'Example hold summary notes (fenced reference block — must not become process steps):',
      '```text',
      '1. Fake fenced instruction that must not become a process step',
      '- Another fenced bullet that must be ignored by list parsing',
      '```',
      '',
      '3. Decision: Determine whether verified cash remittance reduces exposure below the credit limit.',
      '4. Credit Manager approves temporary credit-hold release for the single sales order.',
      '5. Order Desk records the approved release decision and notifies fulfillment.',
    ].join('\n'),
    expectedSteps: [
      {
        id: 'chr-1',
        label: 'Flag held sales order and capture balance',
        role: 'Order Desk',
        system: 'Dynamics 365 Finance',
        kind: 'step',
        sourcePassage: 'Order Desk flags the held sales order and captures customer account balance in Dynamics 365 Finance.',
        keywords: ['held', 'sales', 'order', 'balance'],
      },
      {
        id: 'chr-2',
        label: 'Review overdue aging buckets and remittances',
        role: 'Credit Analyst',
        system: null,
        kind: 'step',
        sourcePassage: 'Credit Analyst reviews overdue aging buckets and recent remittance receipts.',
        keywords: ['overdue', 'aging', 'remittance'],
      },
      {
        id: 'chr-3',
        label: 'Determine whether exposure is below credit limit',
        role: 'Credit Analyst',
        system: null,
        kind: 'decision',
        sourcePassage: 'Decision: Determine whether verified cash remittance reduces exposure below the credit limit.',
        keywords: ['exposure', 'credit', 'limit'],
      },
      {
        id: 'chr-4',
        label: 'Approve temporary credit-hold release',
        role: 'Credit Manager',
        system: null,
        kind: 'approval',
        sourcePassage: 'Credit Manager approves temporary credit-hold release for the single sales order.',
        keywords: ['approves', 'temporary', 'credit-hold', 'release'],
      },
      {
        id: 'chr-5',
        label: 'Record approved release decision',
        role: 'Order Desk',
        system: null,
        kind: 'step',
        sourcePassage: 'Order Desk records the approved release decision and notifies fulfillment.',
        keywords: ['records', 'release', 'notifies', 'fulfillment'],
      },
    ],
  },
  {
    id: 'sample-fixed-asset-retirement',
    title: 'Fixed Asset Retirement Specification Table',
    domain: 'Acquire to dispose',
    shape: 'markdown-table',
    summary: 'Tabular SOP written as a Markdown table with role, system, control, and action columns.',
    text: [
      '# Fixed Asset Retirement Table (Synthetic)',
      '',
      '| Step | Role | System | Action |',
      '| --- | --- | --- | --- |',
      '| 1 | Plant Engineer | Asset Registry | Submit equipment retirement request with serial tag and condition photos. |',
      '| 2 | Fixed Asset Accountant | Dynamics 365 Finance | Read net book value and remaining depreciation schedule. |',
      '| 3 | Fixed Asset Accountant | Dynamics 365 Finance | Decision: Check whether net book value exceeds 25,000 USD. |',
      '| 4 | Regional Controller | Approval Workflow | Approve asset disposal and write-off accounting entry. |',
      '| 5 | Fixed Asset Accountant | Dynamics 365 Finance | Prepare draft disposal-scrap journal and archive disposal certificate. |',
    ].join('\n'),
    expectedSteps: [
      {
        id: 'far-1',
        label: 'Submit equipment retirement request',
        role: 'Plant Engineer',
        system: 'Asset Registry',
        kind: 'step',
        sourcePassage: 'Submit equipment retirement request with serial tag and condition photos.',
        keywords: ['equipment', 'retirement', 'serial', 'photos'],
      },
      {
        id: 'far-2',
        label: 'Read net book value and depreciation schedule',
        role: 'Fixed Asset Accountant',
        system: 'Dynamics 365 Finance',
        kind: 'step',
        sourcePassage: 'Read net book value and remaining depreciation schedule.',
        keywords: ['book', 'value', 'depreciation'],
      },
      {
        id: 'far-3',
        label: 'Check whether net book value exceeds 25,000 USD',
        role: 'Fixed Asset Accountant',
        system: 'Dynamics 365 Finance',
        kind: 'decision',
        sourcePassage: 'Decision: Check whether net book value exceeds 25,000 USD.',
        keywords: ['book', 'value', 'exceeds', '25,000'],
      },
      {
        id: 'far-4',
        label: 'Approve asset disposal and write-off entry',
        role: 'Regional Controller',
        system: 'Approval Workflow',
        kind: 'approval',
        sourcePassage: 'Approve asset disposal and write-off accounting entry.',
        keywords: ['approve', 'disposal', 'write-off'],
      },
      {
        id: 'far-5',
        label: 'Prepare draft disposal-scrap journal',
        role: 'Fixed Asset Accountant',
        system: 'Dynamics 365 Finance',
        kind: 'step',
        sourcePassage: 'Prepare draft disposal-scrap journal and archive disposal certificate.',
        keywords: ['disposal-scrap', 'journal', 'certificate'],
      },
    ],
  },
  {
    id: 'sample-sales-return-disposition',
    title: 'Sales Return Quality Disposition Narrative',
    domain: 'Order to cash',
    shape: 'narrative-prose',
    summary: 'Paragraph-form narrative SOP without numbered or bulleted lists, benchmarking prose extraction.',
    text: [
      'Sales Return Quality Disposition Policy (Synthetic)',
      '',
      'When a returned shipment arrives at the receiving dock, the Receiving Clerk logs the return merchandise authorization in Dynamics 365 Supply Chain Management and places the goods in quarantine. Next, the Quality Inspector examines the returned batch and records defect findings against the original shipment lot. Based on the inspection report, the Quality Inspector decides whether the material can be restocked as salable inventory or must be routed to scrap. Before any credit memo is issued above 2,500 USD, the Customer Finance Manager must approve the credit valuation. Finally, the Billing Specialist prepares a draft customer credit note and archives the signed disposition record.',
    ].join('\n'),
    expectedSteps: [
      {
        id: 'srd-1',
        label: 'Log return merchandise authorization and quarantine goods',
        role: 'Receiving Clerk',
        system: 'Dynamics 365 Supply Chain Management',
        kind: 'step',
        sourcePassage: 'Receiving Clerk logs the return merchandise authorization in Dynamics 365 Supply Chain Management and places the goods in quarantine.',
        keywords: ['return', 'merchandise', 'authorization', 'quarantine'],
      },
      {
        id: 'srd-2',
        label: 'Examine returned batch and record defect findings',
        role: 'Quality Inspector',
        system: null,
        kind: 'step',
        sourcePassage: 'Quality Inspector examines the returned batch and records defect findings against the original shipment lot.',
        keywords: ['examines', 'returned', 'defect', 'findings'],
      },
      {
        id: 'srd-3',
        label: 'Decide restock vs scrap disposition',
        role: 'Quality Inspector',
        system: null,
        kind: 'decision',
        sourcePassage: 'Quality Inspector decides whether the material can be restocked as salable inventory or must be routed to scrap.',
        keywords: ['decide', 'restock', 'scrap'],
      },
      {
        id: 'srd-4',
        label: 'Approve credit valuation above 2,500 USD',
        role: 'Customer Finance Manager',
        system: null,
        kind: 'approval',
        sourcePassage: 'Customer Finance Manager must approve the credit valuation.',
        keywords: ['approve', 'credit', 'valuation'],
      },
      {
        id: 'srd-5',
        label: 'Prepare draft customer credit note',
        role: 'Billing Specialist',
        system: null,
        kind: 'step',
        sourcePassage: 'Billing Specialist prepares a draft customer credit note and archives the signed disposition record.',
        keywords: ['draft', 'credit', 'note', 'disposition'],
      },
    ],
  },
]
