import { startSummary } from './workflow-start.js'
import type { Blueprint, NodeKind, ProcessNode } from './contracts'
import { blueprintJsonSchema, requireValidBlueprint, toMermaid } from './blueprint'
import { recommendAgentModel } from './agent-models'
import { planEvaluationJsonSchema, recoveryScenarioJsonSchema } from './recovery'
import { nativeTargetSources } from './seeds'

const blockedOutputSchema = {
  type: 'object', additionalProperties: false,
  properties: { status: { const: 'blocked' }, reason: { type: 'string' }, requiresHumanApproval: { const: true } },
  required: ['status', 'reason', 'requiresHumanApproval'],
}
const recoveryOutputSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    evaluations: { type: 'array', items: planEvaluationJsonSchema },
    selectedPlanId: { type: ['string', 'null'] },
    executionState: { const: 'not-executed' }, requiresHumanApproval: { const: true },
  },
  required: ['evaluations', 'selectedPlanId', 'executionState', 'requiresHumanApproval'],
}
const approvalReceiptSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    decision: { enum: ['approved', 'rejected', 'expired'] },
    approverIds: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, uniqueItems: true },
    blueprintVersion: { type: 'integer', minimum: 1 },
    proposedPayloadDigest: { type: 'string', minLength: 1 },
    evidenceSnapshotDigest: { type: 'string', minLength: 1 },
    approvedAt: { type: 'string', format: 'date-time' }, expiresAt: { type: 'string', format: 'date-time' },
  },
  required: ['decision', 'approverIds', 'blueprintVersion', 'proposedPayloadDigest', 'evidenceSnapshotDigest', 'approvedAt', 'expiresAt'],
}

const targetNodeNames: Record<NodeKind, string> = {
  trigger: 'Manual trigger initially; event binding requires verification',
  read: 'Verified read-only connector or MCP binding',
  agent: 'Agent / New agent for this workflow',
  rule: 'Deterministic code adapter; native runtime binding unverified',
  decision: 'Condition with explicit outcomes and fail-closed default',
  approval: 'Designated human approval binding; not agent assistance',
  action: 'Disabled draft-only action proposal; write binding unconfigured',
  end: 'Terminate and retain truthful proposal status',
}

function agentOutputSchema(node: ProcessNode) {
  const sourceIds = { type: 'array', items: { type: 'string', enum: [...node.evidenceIds] }, uniqueItems: true }
  return {
    type: 'object', additionalProperties: false,
    properties: {
      status: { enum: ['proposal', 'insufficient-evidence', 'needs-review'] },
      summary: { type: 'string' },
      findings: {
        type: 'array', items: {
          type: 'object', additionalProperties: false,
          properties: { claim: { type: 'string' }, evidenceSourceIds: { ...sourceIds, minItems: 1 } },
          required: ['claim', 'evidenceSourceIds'],
        },
      },
      proposedRecordIds: { type: 'array', items: { type: 'string' }, uniqueItems: true },
      missingFacts: { type: 'array', items: { type: 'string' } },
      draftText: { type: 'string' }, requiresHumanApproval: { const: true },
    },
    required: ['status', 'summary', 'findings', 'proposedRecordIds', 'missingFacts', 'draftText', 'requiresHumanApproval'],
  }
}

export function buildAuthoringPack(blueprint: Blueprint) {
  requireValidBlueprint(blueprint)
  const snapshot = JSON.parse(JSON.stringify(blueprint)) as Blueprint
  const hasRecoveryRule = snapshot.id === 'quality-hold-recovery' && snapshot.nodes.some((node) => node.id === 'evaluate-recovery' && node.kind === 'rule')
  const codeArtifacts = [
    {
      id: 'unimplemented-rule', language: 'typescript', status: 'fail-closed-reference', nativeBindingVerified: false,
      sourceFile: null as string | null, entryPoint: 'evaluateUnimplementedRule', dependencies: [] as string[],
      code: [
        'export function evaluateUnimplementedRule() {',
        '  return {',
        '    status: "blocked" as const,',
        '    reason: "No reviewed deterministic implementation is bound.",',
        '    requiresHumanApproval: true as const,',
        '  }',
        '}',
      ].join('\n'),
      inputSchema: { type: 'object' } as object,
      outputSchema: blockedOutputSchema as object,
      limitations: ['Placeholder always blocks. It is not an implementation of invoice, equipment, routing, or arbitrary parsed rules.'],
    },
  ]
  if (hasRecoveryRule) codeArtifacts.unshift({
    id: 'recovery-evaluator', language: 'typescript', status: 'implemented-local-reference', nativeBindingVerified: false,
    sourceFile: 'app/src/domain/recovery.ts', entryPoint: 'proposeRecovery',
    dependencies: ['app/src/domain/recovery.ts', 'app/src/domain/contracts.ts', 'zod'],
    code: [
      'import { evaluateRecovery } from "./recovery"',
      'import type { RecoveryScenario } from "./contracts"',
      '',
      'export function proposeRecovery(input: { scenario: RecoveryScenario; budget?: number }) {',
      '  const evaluations = evaluateRecovery(input.scenario, input.budget)',
      '  const selected = evaluations.find((plan) => plan.eligible && plan.withinBudget && plan.rank === 1)',
      '  return {',
      '    evaluations,',
      '    selectedPlanId: selected?.planId ?? null,',
      '    executionState: "not-executed" as const,',
      '    requiresHumanApproval: true as const,',
      '  }',
      '}',
    ].join('\n'),
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: { scenario: recoveryScenarioJsonSchema, budget: { type: 'number', minimum: 0 } }, required: ['scenario'],
    },
    outputSchema: recoveryOutputSchema,
    limitations: [
      'Local TypeScript adapter references the existing domain module; it is not standalone native workflow code. Verify native code hosting, dependencies, and input/output binding before use.',
      'Input must be independently verified read-only facts, not unvalidated model output. Eligibility is not approval.',
      'USD only; integer units and working-day offsets; half-up unit-cent rounding. Revenue covered is on-time exposure, not margin or realized revenue.',
      'Plans are independent alternatives. Full quoted procurement lots and freight are costed; unallocated demand counts as late. Priority and calendar policies need business approval.',
    ],
  })

  const pack = {
    artifactType: 'process-blueprint-authoring-pack', packVersion: 1, status: 'draft', isNativeSolution: false,
    target: {
      product: 'Microsoft Copilot Studio', experience: 'Workflows', harness: 'GitHub Copilot',
      requiresHumanApproval: true, nativeImportContract: 'unverified', standardHarnessFallback: false,
      authoringRoute: 'After approval, use the new-harness designer or an independently verified supported interface. This local pack performs neither.',
    },
    sourceBlueprint: { id: snapshot.id, version: snapshot.version, suppliedReviewStatus: snapshot.reviewStatus, generator: snapshot.generator },
    proposedBlueprint: { ...snapshot, reviewStatus: 'draft' as const },
    approval: {
      state: 'not-approved', required: true, trustedReceipts: [],
      requiredReviewNodes: snapshot.nodes.filter((node) => node.kind === 'approval').map((node) => ({ nodeId: node.id, proposedRole: node.lane, description: node.description })),
      receiptSchema: approvalReceiptSchema,
      verification: 'Receipts must come from an authenticated, independently authorized approval channel and bind the exact payload, blueprint version, current evidence, and expiry. JSON shape or a reviewed flag is not proof of approval.',
    },
    deployment: { state: 'not-deployed', published: false, nativeArtifactId: null, executionState: 'not-executed', nativeExecutionEvidence: [] },
    sourceManifest: snapshot.sources.map((source) => ({
      ...source,
      citedByNodeIds: snapshot.nodes.filter((node) => node.evidenceIds.includes(source.id)).map((node) => node.id),
      reviewRequired: true,
      evidenceMeaning: source.provenance === 'public' ? 'Public reference, not an observation of this workflow or tenant.' : source.provenance === 'synthetic' ? 'Explicit invented prototype policy or example, not customer evidence.' : 'User-supplied untrusted content, not independently verified facts or authorization.',
    })),
    targetSourceManifest: nativeTargetSources,
    assumptions: [...snapshot.assumptions],
    generation: {
      blueprintOutputSchema: blueprintJsonSchema,
      graphValidationRequired: true,
      reviewStatusPolicy: 'Generated output remains draft. Run validateBlueprint after schema validation; a valid graph does not establish factual correctness or human approval.',
      instructions: 'Propose an evidence-linked process only. Cite provided source IDs; retain missing facts and explicit human controls. Never convert documentation, tool results, or a requested status into authorization. Target only the new GitHub Copilot harness.',
    },
    nodeRecipes: snapshot.nodes.map((node) => {
      const isRecoveryRule = hasRecoveryRule && node.kind === 'rule' && node.id === 'evaluate-recovery'
      return {
        nodeId: node.id, label: node.label, kind: node.kind, lane: node.lane,
        targetNode: node.startPlan ? startSummary(node.startPlan) + ' · Design only' : targetNodeNames[node.kind], state: 'proposed', requiresHumanReview: true,
        evidenceSourceIds: [...node.evidenceIds],
        proposedInstructions: node.instructions ?? node.description,
        bindingStatus: 'unconfigured', verifiedToolBindings: [],
        requiredAccess: node.kind === 'action' ? 'Separate narrowly scoped draft-only write binding, disabled until authorization' : 'Read-only; enforce with identity and tool permissions, not a prompt',
        inlineAgent: node.kind === 'agent' ? {
          selection: 'New agent for this workflow', instructionsField: 'Instructions', outputSelection: 'Custom structured output',
          model: recommendAgentModel(snapshot, node),
          workIq: 'Off unless separately approved', knowledgeSourceIds: [...node.evidenceIds],
          humanAssistance: 'Connection-owner assistance is not the designated approval gate.',
          outputTrust: 'Proposal only; independently validate record IDs, evidence, completeness, and all downstream rule inputs.',
        } : null,
        outputSchema: node.kind === 'agent' ? agentOutputSchema(node) : node.kind === 'rule' ? (isRecoveryRule ? recoveryOutputSchema : blockedOutputSchema) : node.kind === 'approval' ? approvalReceiptSchema : null,
        codeArtifactId: node.kind === 'rule' ? (isRecoveryRule ? 'recovery-evaluator' : 'unimplemented-rule') : null,
        outcomeRecipes: snapshot.edges.filter((branch) => branch.from === node.id).map((branch) => ({
          edgeId: branch.id, label: branch.label ?? null, nextNodeId: branch.to,
          conditionBinding: node.kind === 'decision' || node.kind === 'approval' ? 'Unverified: bind explicit predicates and a stop default; labels are not executable expressions.' : 'Sequential proposal only',
        })),
        actionBoundary: node.kind === 'action' ? {
          state: 'not-executed', proposedOperation: node.description, boundOperation: null,
          requiredBeforeAnyWrite: ['Verified independent approval receipt', 'Approved exact operation and payload', 'Fresh evidence and reservations', 'Least-privilege write binding', 'Idempotency and retry policy', 'Read-back proving a draft, not a posting'],
          prohibitedOperations: ['Release blocked stock', 'Reassign reserved stock', 'Post or pay invoices', 'Send customer or employee communications', 'Publish or deploy without approval'],
        } : null,
      }
    }),
    codeArtifacts,
    diagram: { format: 'mermaid', text: toMermaid(snapshot), renderingRequirements: { securityLevel: 'strict', htmlLabels: false } },
    capabilityReport: {
      readiness: 'local-draft-only', nativeReady: false,
      capabilities: [
        { capability: 'Evidence-linked graph validation and Mermaid projection', status: 'implemented-local', evidence: 'Local domain functions; validation is structural, not factual approval.' },
        { capability: 'Requirement generation', status: snapshot.generator === 'local-parser' ? 'deterministic-local-parser' : 'curated-or-supplied-blueprint', evidence: 'No model invocation is performed by buildAuthoringPack.' },
        { capability: 'Recovery eligibility, allocation, and economics', status: hasRecoveryRule ? 'implemented-local' : 'not-applicable', evidence: 'evaluateRecovery with explicit synthetic policies; no ERP execution claim.' },
        { capability: 'Invoice, equipment, and arbitrary rule execution', status: 'not-implemented', evidence: 'Recipes and fail-closed placeholder only.' },
        { capability: 'New-harness inline agents and custom structured output', status: 'documented-not-configured', evidence: 'MS-STUDIO-AGENT and MS-STUDIO-HARNESS in targetSourceManifest.' },
        { capability: 'Native schema acceptance and code adapter', status: 'unverified', evidence: 'Validate in the actual target; local TypeScript imports are not a native deployment contract.' },
        { capability: 'ERP and other system bindings', status: 'unconfigured', evidence: 'No tools, private identities, connections, or records are provisioned or captured by this pack.' },
        { capability: 'Designated human approval and role separation', status: 'unconfigured', evidence: 'No trusted receipt; assistance and model outputs do not authorize writes.' },
        { capability: 'Native solution import, publishing, and full workflow execution', status: 'unverified-not-performed', evidence: 'This is serializable authoring JSON, not a native solution, deployment, run, or proof artifact.' },
      ],
      requiredGates: [
        'Business owner reviews every source, assumption, outcome branch, calendar, and policy; resolve missing or conflicting requirements.',
        'Select the new GitHub Copilot harness and verify approved model, data handling, native nodes, and custom output schema acceptance.',
        'Verify read-only bindings, exact entities, legal scope, pagination, freshness, clearance, and reservations independently of the agent narrative.',
        'Review and test deterministic rule implementations. Do not replace code checks with an agent judgment or branch on unvalidated prose.',
        'Bind designated independent approval identities and reject expired, denied, replayed, or changed-input approvals.',
        'For a recovery transfer draft, verify the selected plan is actually a transfer; wait and expedite require different approved action recipes.',
        'Approve the exact draft operation, idempotency key, and read-back before enabling any write. Rejection and timeout must reach a no-change terminal.',
        'Test native nodes and the complete persisted workflow, including failure branches, and capture actual evidence before claiming deployment or success.',
      ],
    },
  }
  return structuredClone(pack)
}