import type { BpcMetadata } from './bpc-taxonomy'

export type NodeKind = 'trigger' | 'read' | 'agent' | 'rule' | 'decision' | 'approval' | 'action' | 'end'

export type AgentComplexity = 'auto' | 'low' | 'medium' | 'high'
export type AgentModelSelection =
  | { mode: 'recommended'; complexity: AgentComplexity }
  | { mode: 'selected'; complexity: AgentComplexity; modelId: string }

export interface EvidenceSource {
  structure?: import('./source-structure').SourceStructure
  id: string
  title: string
  text: string
  kind: 'documentation' | 'policy' | 'requirement'
  provenance: 'public' | 'synthetic' | 'user'
  url?: string
}

export interface ProcessNode {
  startPlan?: import('./workflow-start').WorkflowStart
  id: string
  label: string
  kind: NodeKind
  lane: string
  description: string
  evidenceIds: string[]
  instructions?: string
  agentModel?: AgentModelSelection
}

export type ProcessNodeEdits = Pick<ProcessNode, 'label' | 'description' | 'lane' | 'agentModel'>

export interface ProcessEdge {
  id: string
  from: string
  to: string
  label?: string
}

export interface Blueprint {
  id: string
  name: string
  domain: string
  summary: string
  version: number
  reviewStatus: 'draft' | 'reviewed'
  generator: 'curated' | 'local-parser' | 'copilot-studio' | 'copilot-host'
  sources: EvidenceSource[]
  nodes: ProcessNode[]
  edges: ProcessEdge[]
  assumptions: string[]
  createdAt: string
  bpc?: BpcMetadata
}

export interface DemandLine {
  id: string
  customer: string
  quantity: number
  unitRevenue: number
  priority: number
  dueDay: number
}

export interface RecoveryCandidate {
  id: string
  label: string
  mode: 'wait' | 'transfer' | 'expedite'
  quantity: number
  reservedQuantity: number
  arrivalDay: number
  unitCost: number
  baselineUnitCost: number
  freight: number
  cleared: boolean
  exclusionReason?: string
  cashTiming: string
}

export interface RecoveryScenario {
  id: string
  title: string
  companyLabel: string
  dataMode: 'synthetic' | 'captured'
  incident: { id: string; item: string; batch: string; heldQuantity: number; currency: string }
  budget: number
  demand: DemandLine[]
  candidates: RecoveryCandidate[]
  assumptions: string[]
}

export interface PlanEvaluation {
  planId: string
  label: string
  eligible: boolean
  withinBudget: boolean
  reasons: string[]
  allocatedQuantity: number
  onTimeQuantity: number
  coveredOrderIds: string[]
  orderValueCovered: number
  orderValueRemaining: number
  incrementalCost: number
  cashRequired: number
  lateQuantity: number
  rank: number | null
}

export interface ProofEvidence {
  id: string
  title: string
  kind: 'native-node-test' | 'captured-erp' | 'synthetic'
  observedAt: string
  workflowUrl?: string
  details: Record<string, string | number | boolean>
}

export interface GenerationRequest {
  name: string
  domain: string
  documents: EvidenceSource[]
}

export interface GenerationJob {
  id: string
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  stage: string
  request: GenerationRequest
  blueprint?: Blueprint
  error?: string
  createdAt: string
  updatedAt: string
}

export interface BootstrapData {
  origins?: Record<string,import('./lineage').Origin>
  blueprints: Blueprint[]
  scenario: RecoveryScenario
  nativeEvidence: ProofEvidence[]
  capabilities: {
    generatorReady: boolean
    mode: 'native-browser' | 'native-mcp' | 'not-configured'
    message: string
  }
}