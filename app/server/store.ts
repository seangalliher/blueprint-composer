import { currentRoute, endpoint, routeBook, routeChange, type RouteBook } from '../src/domain/process-handoffs.js'
import { baseline, baselineTarget, editHandoff, mapSummary, type BaselineTarget } from '../src/domain/workflow-baseline.js'
import type { CurrentState } from '../src/domain/current-state.js'
import { assetChange, assetList, directions, externalAgentCall, possibleTaskStep, validUse, type AssetList } from '../src/domain/existing-assets.js'
import { createHash, randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual, types } from 'node:util'
import { invoiceFinanceGap } from '../src/domain/invoice-readiness.js'
import { financeReceipt, ledgerSelection, sameFinanceTarget, type LedgerScope } from '../src/domain/ledger-check.js'
import {definitions, financeValues, referencePreview, type ReferenceMatches} from '../src/domain/finance-template.js'
import {followUpInput,followUpScope,type FollowUp} from '../src/domain/setup-follow-up.js'
import {baselineReport,baselineDecision,eligibleBaseline,type Register,type Approval} from '../src/domain/setup-baseline.js'
import { attempt, creationScope, ledgerInspection, type Attempt, type CreationScope } from '../src/domain/finance-creation.js'
import { directReceipt, registration, type Registration } from '../src/domain/erp-mcp.js'
import { checkReceipt,invoiceAttempt,type InvoiceAttempt,type CheckReceipt } from '../src/domain/invoice-check-receipt.js'
import { financeOrigin, financeRequest, financeStarter } from '../src/domain/core-finance-starter.js'
import {checkPriceRule,packs as companyPacks,proposal,assess,currentStep,issues as designIssues,type Proposal,type StudioComparison,type StudioObservation,type CompanyView} from '../src/domain/company-design.js'
import {change as stepChange,cadence as planCadence,planRows,type Plan} from '../src/domain/choices.js'
import { checkInvoiceDecision, InvoiceCaseError, SwitchCheckError } from './studio-mcp/invoice-replay.js'
import { compileStudioWorkflowDefinition, EMBEDDED_AGENT_NODE_BINDING } from './studio-mcp/workflow-compiler.js'
import { buildMappedStudioPlan, companyInvoicePlan, invoicePilot } from './studio-mcp/invoice-pilot.js'
import { compareSamples, type SampleReceipt, type SampleReview } from '../src/domain/company-examples.js'
import { readExamples } from '../src/domain/invoice-examples.js'
import { trialCase, trialInput, trialResult, trialSummary, type Trial } from '../src/domain/invoice-trial.js'
import { adoptionImpact } from '../src/domain/adoption-impact.js'
import { applies, clashTarget, ownerFlag } from '../src/domain/clash-follow-up.js'
import { missingOwner } from '../src/domain/control-changes.js'
import { invoiceDesignCheck } from '../src/domain/invoice-design-check.js'
import { coverChange, coverReport, coverage, roleKey } from '../src/domain/approval-cover.js'
import { approvalRoles, changeReviewer } from '../src/domain/approval-roles.js'
import { checkApprovals, sharedRevisionReview, type ImpactReport } from '../src/domain/approval-regression.js'
import { simulateTolerance, type SwitchFailure, type SwitchReport } from '../src/domain/invoice-simulation.js'
import { invoicePolicy } from '../src/domain/invoice-price.js'
import {skillImpact} from '../src/domain/skill-impact.js'
import {skillAction,checkSource,renderSkill,type SkillRecord} from '../src/domain/skill-record.js'
import {feedback, followup, journal, measure,type Improvement} from '../src/domain/improvements.js'
import {controlLoss, fork, replayRoles as invoiceRoles} from '../src/domain/invoice-redesign.js'
import { stepMapInput, validLinks, type MapView } from '../src/domain/step-map.js'
import { deploymentKey, sharedDisputes } from '../src/domain/shared-deployments.js'
import { groupCoverage } from '../src/domain/group-coverage.js'
import { assetLinks, indexLocalAssets } from '../src/domain/object-tree.js'
import { reportTimeline } from '../src/domain/report-timeline.js'
import { reportedDesign, reportedDesignRequest } from '../src/domain/reported-design.js'
import {rolloutRecord} from '../src/domain/enterprise-history.js'
import {aligned,grouped,peer,rolloutMarker,rolloutWaves,type Peer} from '../src/domain/operating-peers.js'
import {operatingRequest,periodScope,receiptScope,reconcileReceipt} from './operating-receipt.js'
import {spendingInput,spendingScope,type Statement} from '../src/domain/operating-spending.js'
import { caseMeasures, reportedChanges, goalReading, impactResult, covers, performanceInput,validPlan,type PerformancePlan, validTransition, operatingTargets, validMeasure, impactWarning, matchesReview, impactInput, sameSeries, start as periodStart, type SavedImpact } from '../src/domain/operating-impact.js'
import { operatingInput, fieldValue, type Report } from '../src/domain/operating-history.js'
import { reviewedRule } from '../src/domain/invoice-rule-file.js'
import { invoiceRuleRequest, planCommand, stepRoleKey, reportedRoles, sourceDesign, selectedBaseline, compareChanges, validValue, type ChangeView, type CompanyChange } from '../src/domain/company-change.js'
import { saveCollectionSummary, readCollectionSummary } from './structure-collections.js'
import type { EnterpriseIndex, EnterpriseSnapshot } from '../src/domain/enterprise-history.js'
import { ownershipProblem, responsibilityProblem, structure } from '../src/domain/ownership.js'
import { traceGoals } from '../src/domain/goal-trace.js'
import { homeGroup, groupChange, scopeMembers } from '../src/domain/home-scope.js'
import { enterpriseReports } from '../src/domain/enterprise-reports.js'
import { goalEvidence } from '../src/domain/goal-evidence.js'
import { reviewInput, assess as assessOutcome } from '../src/domain/outcome-review.js'
import { designKey, goalItems, type HistoricalReading, type GoalSnapshot } from '../src/domain/goal-history.js'
import {enterpriseDirection,type EnterpriseIndex as EnterpriseScope} from '../src/domain/enterprise-direction.js'
import { businessModel, type BusinessModel } from '../src/domain/business-model.js'
import { comparisonInput, savedComparison, validEstimates } from '../src/domain/saved-comparison.js'
import {strategy,current as currentStrategy} from '../src/domain/strategy.js'
import { designDifferences } from '../src/domain/design-differences.js'
import { controlChanges } from '../src/domain/control-changes.js'
import { type TemplateReview, applyTemplate, companyTemplate, templateDraft, type CompanyTemplate, companyLabel, companyChange, adoptionChange, type Directory, type Company, type Adoption } from '../src/domain/companies.js'
import { z } from 'zod'
import {replaySet,documentIndex} from '../src/domain/document-set.js'
import { parseRequirementDocument, validateBlueprint } from '../src/domain/blueprint.js'
import { buildStudioDraftHistory, compareArtifactReadback, createGenerationManifest, type GenerationSnapshot, type TargetScope } from '../src/domain/capabilities.js'
import type { Blueprint, GenerationJob, GenerationRequest } from '../src/domain/contracts.js'
import { canonicalDecisionJson, decisionContextSchema, evaluationConfigurationSchema, scenarioInstanceSchema, type DecisionContext, type EvaluationConfiguration, type ScenarioInstance } from '../src/domain/decision-lab.js'
import { outcomePlanHistorySchema, outcomePlanRevisionSchema, outcomePlanSaveSchema, type OutcomePlanRevision, type OutcomePlanSave } from '../src/domain/outcomes.js'
import { isolatedStateSchema, type IsolatedState } from '../src/domain/governance.js'
import { knownRevision } from '../src/domain/studio-evidence.js'
import { initialProcessCatalog, managedProcessSchema, workflowContextSchema, studioWorkflowIdentity, type ManagedProcess } from '../src/domain/process-catalog.js'
import { purchaseApproval } from './manufacturing.js'
import { adaptInvoiceStarter, creditExport, libraryPack, invoiceStarter } from '../src/domain/library-pack.js'
import { collectionKey } from '../src/domain/collections.js'
import { starters, type Starter } from '../src/domain/industry-starters.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { matchesRequirements, requirementFile } from '../src/domain/requirement-template.js'
import { confirmation, resolveSelection, type Plan as CopyPlan, type Receipt, type Binding } from '../src/domain/model-adoption.js'
import { readExample } from '../src/domain/company-example.js'
import { draftModel } from '../src/domain/company-manifest.js'
import { companyImport, readCompanyFile, companyFormat } from '../src/domain/company-file.js'
import { encodeProcessPack } from '../src/domain/process-packs.js'
import { templateLayers } from '../src/domain/template-layers.js'
import { originFor, type Origin } from '../src/domain/lineage.js'
import { importProcessPack, PortableLimitError, validateProcessPack, type ProcessPack } from '../src/domain/process-packs.js'
import { buildStudioDraftPlan, studioDraftReconcileRequestSchema, type StudioDraftJob, type StudioDraftPlan } from '../src/domain/studio-draft.js'
import { SqliteArtifactRepository } from './artifacts.js'
import { AgentInventoryService, SqliteAgentInventoryRepository, type AgentInventoryServiceOptions } from './agent-inventory.js'
import { CatalogReleaseService, SqliteCatalogReleaseRepository, type CatalogReleaseServiceOptions } from './catalog-release.js'
import { EvidenceError, EvidenceService, SqliteEvidenceRepository, type EvidenceServiceOptions } from './evidence.js'
import { GovernanceService, type GovernanceOptions } from './governance.js'
import { SqliteGovernanceRepository, SqliteIsolatedActionAdapter } from './governance-repository.js'
import { ApiError, DetailedApiError, type ErrorCode } from './errors.js'
import { provisioningOperationSchema, type ProvisioningOperation } from './provisioning/schemas.js'
import { blueprintSchema, hasUnsafeNarrative, identifierSchema } from './validation.js'

const revisionVersion = z.number().int().positive()
const revisionPageSchema = z.strictObject({
  limit: z.number().int().min(1).max(100).default(50),
  offset: z.number().int().min(0).max(100_000).default(0),
})
const revisionMetadataSchema = z.strictObject({
  id: z.string().min(1).max(200),
  version: revisionVersion,
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  hashAlgorithm: z.literal('sha256'),
  canonicalization: z.literal('sorted-json-v1'),
  parentVersion: revisionVersion.nullable(),
  revertedFromVersion: revisionVersion.nullable(),
  origin: z.enum(['seed', 'migration', 'create', 'edit', 'review', 'generation', 'native-link', 'revert']),
  recordedAt: z.iso.datetime(),
  authorIdentity: z.string().min(1).max(200).nullable(),
  changeReason: z.string().trim().min(1).max(500),
})
const revisionMigrationSchema = z.strictObject({
  schemaVersion: z.literal(1),
  appliedAt: z.iso.datetime(),
  backupFile: z.string().min(1).nullable(),
  historyPolicy: z.literal('current-snapshot-only'),
})
const revisionMigrationKey = 'revision-history-migration'

export const revertRequestSchema = z.strictObject({
  targetVersion: revisionVersion,
  expectedCurrentVersion: revisionVersion,
  changeReason: z.string().trim().min(1).max(500),
})
export type RevertRequest = z.infer<typeof revertRequestSchema>
export type RevisionMetadata = z.infer<typeof revisionMetadataSchema>
export type RevisionMigration = z.infer<typeof revisionMigrationSchema>
export interface Revision<Snapshot> extends RevisionMetadata {
  snapshot: Snapshot
}
function localBlueprint(b: Blueprint, blueprintId: string, createdAt: string): Blueprint {
  return {
    ...b,id:blueprintId,version:1,createdAt,reviewStatus:'draft',
    sources:[{id:'review',title:'Local review required',kind:'policy',provenance:'synthetic',text:'Confirm local policies and supply company evidence before use.'}],
    assumptions:['Review this company draft independently before use.'],
    nodes:b.nodes.map(node=>{
      const next = {...node,evidenceIds:['review']}
      delete next.agentModel
      return next
    }),
  }
}

export type BlueprintRevision = Revision<Blueprint>
export type ProcessRevision = Revision<ManagedProcess>
export interface RevisionHistory {
  id: string
  currentVersion: number
  firstAvailableVersion: number
  earlierHistory: 'unknown' | 'none'
  revisions: RevisionMetadata[]
  page: { limit: number; offset: number; total: number; hasMore: boolean }
}

type RevisionTable = 'blueprint_revisions' | 'process_revisions'
type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }

function canonicalJson(value: JsonValue): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

const processErrors = {
  invalid: 'Check the process details, intended outcome, and canonical Copilot Studio workflow links. Measurement fields and duplicate links are not accepted.',
  blueprint: 'Choose an existing blueprint for this process.',
  version: 'Use version 1 for a new process and a positive workflow blueprint version no later than the current blueprint.',
  verification: 'Workflow links must be user-linked. A link does not verify execution or publication.',
  conflict: 'This process has changed. Your edits are retained; reload the latest process before saving again.',
} as const

export class ProcessCatalogError extends Error {
  readonly status: number
  readonly code: 'VERSION_CONFLICT' | 'INVALID_REQUEST'

  constructor(reason: keyof typeof processErrors) {
    super(processErrors[reason])
    this.name = 'ProcessCatalogError'
    this.status = reason === 'conflict' ? 409 : 422
    this.code = reason === 'conflict' ? 'VERSION_CONFLICT' : 'INVALID_REQUEST'
  }
}

function workflowKey(url: string): string {
  const identity = studioWorkflowIdentity(url)!
  return `${identity.environmentId}/${identity.workflowId}`
}

export class PackImportError extends Error {
  readonly status: number
  constructor(readonly code: 'PACK_COLLISION' | 'PACK_REPLAY_CONFLICT' | 'INVALID_PACK') {
    super(`Pack import unavailable: ${code}.`)
    this.status = code === 'INVALID_PACK' ? 422 : 409
  }
}

export type StoredPackImport = Awaited<ReturnType<typeof importProcessPack>>

function allocatedPackIds(pack: ProcessPack): string[] {
  return [pack.id, ...pack.processes.map(entry => entry.process.id), ...pack.blueprints.flatMap(blueprint => [blueprint.id, ...blueprint.nodes.map(node => node.id), ...blueprint.edges.map(edge => edge.id), ...blueprint.sources.map(source => source.id)])]
}

interface JobRow {
  id: string
  status: GenerationJob['status']
  stage: string
  request: string
  blueprint: string | null
  error: string | null
  created_at: string
  updated_at: string
}

function compiledInvoiceDecision(plan:Parameters<typeof compileStudioWorkflowDefinition>[0]){
  const payload=compileStudioWorkflowDefinition(plan,EMBEDDED_AGENT_NODE_BINDING)
  const decisions=Object.values(payload.definition.actions).filter(a=>a.type==='If')
  if(decisions.length!==1 || !plan.decisions?.[0]?.sourceNodeId ||
      decisions[0].metadata.pbcSourceNodeId!==plan.decisions[0].sourceNodeId)
    throw new ApiError('VERSION_CONFLICT')
  return decisions[0]
}

type SavedReplay=NonNullable<ImpactReport['rows'][number]['replay']>
function replaySavedInvoice(plan:Parameters<typeof compiledInvoiceDecision>[0],percent:1|2):SavedReplay{
  try {
    const sample=simulateTolerance('2%','1%')
    if(!sample || sample.broken)return {result:'Check incomplete'}
    checkInvoiceDecision(compiledInvoiceDecision(plan),sample.rows,percent===1?'expected':'expectedBefore')
    return {result:'Matched',cases:sample.rows.length}
  } catch(error) {
    if(!(error instanceof InvoiceCaseError))return {result:'Check incomplete'}
    return {result:error.mismatch?'Route mismatch':'Check incomplete',example:error.example,expected:error.expected}
  }
}

export class BlueprintStore {
  private readonly database: DatabaseSync
  private closed = false
  private artifacts?: SqliteArtifactRepository
  private catalogReleases?: SqliteCatalogReleaseRepository
  private workspaceRepositories?: {
    governance: SqliteGovernanceRepository
    inventory: SqliteAgentInventoryRepository
    evidence: SqliteEvidenceRepository
  }

  constructor(dataDirectory: string, seeds: Blueprint[]) {
    mkdirSync(dataDirectory, { recursive: true, mode: 0o700 })
    const databasePath = join(dataDirectory, 'blueprints.sqlite')
    const preexisting = existsSync(databasePath)
    this.database = new DatabaseSync(databasePath)
    try {
      this.database.exec(`
        PRAGMA busy_timeout = 3000;
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;
        PRAGMA locking_mode = EXCLUSIVE;
        PRAGMA synchronous = FULL;
        CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS blueprints (
          id TEXT PRIMARY KEY,
          model TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS studio_comparisons(
          company TEXT NOT NULL, process TEXT NOT NULL, environment TEXT NOT NULL, workflow TEXT NOT NULL,
          binding TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(company,process,environment,workflow));
        CREATE TABLE IF NOT EXISTS studio_comparison_history(
          sequence INTEGER PRIMARY KEY, company TEXT NOT NULL, process TEXT NOT NULL,
          environment TEXT NOT NULL, workflow TEXT NOT NULL, binding TEXT NOT NULL,
          data TEXT NOT NULL, recorded TEXT, process_version INTEGER, blueprint_version INTEGER, service_version TEXT);
        CREATE INDEX IF NOT EXISTS studio_history_scope ON studio_comparison_history(company,process,environment,workflow,sequence);
        CREATE TABLE IF NOT EXISTS finance_ledger_attempts(host TEXT NOT NULL, code TEXT NOT NULL, environment TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(host,code), UNIQUE(environment,code));
        CREATE TABLE IF NOT EXISTS finance_creation_attempts(host TEXT NOT NULL, code TEXT NOT NULL, environment TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(host,code), UNIQUE(environment,code));
        CREATE TABLE IF NOT EXISTS invoice_check_attempts(url TEXT PRIMARY KEY, draft TEXT NOT NULL, evidence TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS company_invoice_checks(company TEXT NOT NULL, process TEXT NOT NULL, url TEXT PRIMARY KEY, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS initial_ledger_inspections(company TEXT PRIMARY KEY, binding TEXT NOT NULL, data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS direct_finance_checks(company TEXT NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(company,revision));
        CREATE TABLE IF NOT EXISTS finance_checks(company TEXT NOT NULL, revision INTEGER NOT NULL, workflow TEXT NOT NULL, run TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY(workflow,run));
        CREATE INDEX IF NOT EXISTS finance_checks_company ON finance_checks(company,revision);
        CREATE TABLE IF NOT EXISTS setup_baselines (
          company TEXT NOT NULL REFERENCES company_profiles(id), entity TEXT NOT NULL,
          environment TEXT NOT NULL, sequence INTEGER NOT NULL, record TEXT NOT NULL,
          PRIMARY KEY(company,entity,environment,sequence));
        CREATE TABLE IF NOT EXISTS setup_follow_ups (
          company TEXT NOT NULL REFERENCES company_profiles(id), baseline INTEGER NOT NULL,
          setting TEXT NOT NULL, sequence INTEGER NOT NULL, record TEXT NOT NULL,
          PRIMARY KEY(company,baseline,setting,sequence));
        CREATE TABLE IF NOT EXISTS company_designs(company TEXT NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(company,revision));
        CREATE TABLE IF NOT EXISTS execution_choices(process TEXT NOT NULL, blueprint TEXT NOT NULL, cadence TEXT NOT NULL, record TEXT NOT NULL, PRIMARY KEY(process,blueprint,cadence));
        CREATE TABLE IF NOT EXISTS business_skill_history(process TEXT NOT NULL,revision INTEGER NOT NULL,record TEXT NOT NULL,PRIMARY KEY(process,revision));
        CREATE TABLE IF NOT EXISTS step_maps (
          process TEXT NOT NULL, company TEXT NOT NULL, blueprint TEXT NOT NULL,
          source INTEGER NOT NULL, target INTEGER NOT NULL, revision INTEGER NOT NULL, record TEXT NOT NULL,
          PRIMARY KEY(process,company,blueprint,source,target,revision)
        );
        CREATE TABLE IF NOT EXISTS company_invoice_samples (
          company TEXT NOT NULL, seed INTEGER NOT NULL, receipt TEXT NOT NULL, pack TEXT NOT NULL,
          PRIMARY KEY(company,seed)
        );
        CREATE TABLE IF NOT EXISTS invoice_switch_failures (
          id INTEGER PRIMARY KEY, company TEXT NOT NULL, process TEXT NOT NULL, report TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS invoice_switch_reports (
          company TEXT NOT NULL, process TEXT NOT NULL, revision INTEGER NOT NULL, report TEXT NOT NULL,
          PRIMARY KEY(company,process,revision)
        );
        CREATE TABLE IF NOT EXISTS invoice_trials (
          id TEXT PRIMARY KEY, company TEXT NOT NULL, process TEXT NOT NULL, record TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS trial_history ON invoice_trials(company,process);
        CREATE TABLE IF NOT EXISTS invoice_journal (id TEXT PRIMARY KEY, record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS impact_spending(
          company TEXT NOT NULL REFERENCES company_profiles(id), process TEXT NOT NULL,
          review INTEGER NOT NULL, sequence INTEGER NOT NULL, recorded TEXT NOT NULL, record TEXT NOT NULL,
          PRIMARY KEY(company,process,review,sequence));
        CREATE TABLE IF NOT EXISTS performance_plans(
          company TEXT NOT NULL REFERENCES company_profiles(id), process TEXT NOT NULL,
          report INTEGER NOT NULL, day TEXT NOT NULL, recorded TEXT NOT NULL, record TEXT NOT NULL,
          PRIMARY KEY(company,process,report,day));
        CREATE TABLE IF NOT EXISTS operating_impacts(
          company TEXT NOT NULL REFERENCES company_profiles(id), process TEXT NOT NULL,
          sequence INTEGER NOT NULL, recorded TEXT NOT NULL, record TEXT NOT NULL,
          PRIMARY KEY(company,process,sequence));
        CREATE TABLE IF NOT EXISTS operating_reports (id INTEGER PRIMARY KEY, company TEXT NOT NULL REFERENCES company_profiles(id), record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS company_changes (id TEXT PRIMARY KEY, company TEXT NOT NULL REFERENCES company_profiles(id), record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS company_name_history (
          company TEXT NOT NULL REFERENCES company_profiles(id), version INTEGER NOT NULL,
          recorded TEXT NOT NULL, prior TEXT, label TEXT NOT NULL, PRIMARY KEY(company,version));
        CREATE TABLE IF NOT EXISTS ownership_history (version INTEGER PRIMARY KEY, effective TEXT NOT NULL, record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS ownership_processes (
          version INTEGER PRIMARY KEY REFERENCES ownership_history(version), record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS ownership_goals (
          version INTEGER NOT NULL REFERENCES ownership_history(version), company TEXT NOT NULL,
          revision INTEGER NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(version,company));
        CREATE TABLE IF NOT EXISTS ownership_collections (
          version INTEGER NOT NULL REFERENCES ownership_history(version), pin TEXT NOT NULL,
          record TEXT NOT NULL, PRIMARY KEY(version,pin));
        CREATE TABLE IF NOT EXISTS ownership_rollouts (
          version INTEGER NOT NULL REFERENCES ownership_history(version), pin TEXT NOT NULL,
          record TEXT NOT NULL, digest TEXT NOT NULL, PRIMARY KEY(version,pin));
        CREATE TABLE IF NOT EXISTS ownership_origin (
          version INTEGER PRIMARY KEY REFERENCES ownership_history(version), company TEXT NOT NULL, reason TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS ownership_metadata (
          version INTEGER PRIMARY KEY REFERENCES ownership_history(version), recorded TEXT NOT NULL, labels TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS process_handoffs (company TEXT PRIMARY KEY REFERENCES company_profiles(id), record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS existing_assets (id INTEGER PRIMARY KEY CHECK(id=1), record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS workflow_baselines (id TEXT PRIMARY KEY, company TEXT NOT NULL, process TEXT NOT NULL, workflow TEXT NOT NULL, record TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS workflow_baseline_lookup ON workflow_baselines(company,process,workflow);
        CREATE TABLE IF NOT EXISTS company_models (company TEXT NOT NULL, version INTEGER NOT NULL, record TEXT NOT NULL, PRIMARY KEY(company, version));
        CREATE TABLE IF NOT EXISTS company_model_metadata (
          company TEXT NOT NULL, version INTEGER NOT NULL, recorded TEXT NOT NULL, label TEXT NOT NULL,
          PRIMARY KEY(company,version), FOREIGN KEY(company,version) REFERENCES company_models(company,version));
        CREATE TABLE IF NOT EXISTS process_comparisons (
          company TEXT NOT NULL, process TEXT NOT NULL, record TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS comparisons_scope ON process_comparisons(company,process);
        CREATE TABLE IF NOT EXISTS approval_cover (
          sequence INTEGER PRIMARY KEY, company TEXT NOT NULL, process TEXT NOT NULL,
          blueprint TEXT NOT NULL, role TEXT NOT NULL, record TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS cover_scope ON approval_cover(company,process,blueprint,role);
        CREATE TABLE IF NOT EXISTS clash_follow_up (
          company TEXT NOT NULL, target TEXT NOT NULL, record TEXT NOT NULL,
          PRIMARY KEY(company,target)
        );
        CREATE TABLE IF NOT EXISTS process_strategy (id TEXT PRIMARY KEY, record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS company_profiles (id TEXT PRIMARY KEY, record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS company_templates (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS model_copies (
          id TEXT PRIMARY KEY, company TEXT NOT NULL REFERENCES company_profiles(id),
          source TEXT NOT NULL, root TEXT NOT NULL, record TEXT NOT NULL CHECK(json_valid(record)),
          content TEXT NOT NULL, UNIQUE(company,source,root)
        );
        CREATE TABLE IF NOT EXISTS company_adoptions (id TEXT PRIMARY KEY, company TEXT NOT NULL REFERENCES company_profiles(id), source TEXT NOT NULL, record TEXT NOT NULL, UNIQUE(company,source));
        CREATE TABLE IF NOT EXISTS process_catalog (
          id TEXT PRIMARY KEY,
          record TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS studio_drafts (
          id TEXT PRIMARY KEY,
          record TEXT NOT NULL,
          plan TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS studio_draft_bindings (
          job_id TEXT PRIMARY KEY,
          binding TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS studio_consumed_approvals (
          approval_hash TEXT PRIMARY KEY,
          operation TEXT NOT NULL,
          workflow_key TEXT NOT NULL,
          consumed_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS studio_grouping_intents (
          slot TEXT PRIMARY KEY NOT NULL,
          operation TEXT UNIQUE NOT NULL,
          scope TEXT NOT NULL,
          started_at TEXT NOT NULL,
          receipt TEXT,
          checked_at TEXT
        );
        CREATE TABLE IF NOT EXISTS studio_uncertain_test_starts (
          workflow_key TEXT PRIMARY KEY,
          at TEXT NOT NULL,
          reason TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS provisioning_operations (
          id TEXT PRIMARY KEY,
          started_at TEXT NOT NULL,
          record TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS agent_host_consent (
          workspace_id TEXT PRIMARY KEY,
          accepted INTEGER NOT NULL,
          acknowledged_disclosure INTEGER NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS mcp_proposals (
          id TEXT PRIMARY KEY,
          tool_name TEXT NOT NULL,
          blueprint_id TEXT NOT NULL,
          expected_version INTEGER NOT NULL,
          node_id TEXT NOT NULL,
          patch TEXT NOT NULL,
          rationale TEXT NOT NULL,
          status TEXT NOT NULL,
          created_at TEXT NOT NULL,
          decided_at TEXT,
          decision_note TEXT
        );
        CREATE TABLE IF NOT EXISTS jobs (
          id TEXT PRIMARY KEY,
          status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
          stage TEXT NOT NULL,
          request TEXT NOT NULL,
          blueprint TEXT,
          error TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status);
      `)
      const migration = this.database.prepare('SELECT value FROM metadata WHERE key = ?').get(revisionMigrationKey)
      if (migration) revisionMigrationSchema.parse(JSON.parse(migration.value as string))
      const backupFile = !migration && preexisting ? `blueprints.pre-revisions-${randomUUID()}.sqlite` : null
      if (backupFile) {
        this.database.prepare('VACUUM INTO ?').run(join(dataDirectory, backupFile))
        chmodSync(join(dataDirectory, backupFile), 0o600)
      }
      this.transaction(() => {
        if (!migration) this.migrateRevisions(backupFile)
        this.database.exec('CREATE TABLE IF NOT EXISTS decision_lab_bindings (context_key TEXT PRIMARY KEY, record TEXT NOT NULL CHECK (json_valid(record)))')
        this.database.exec(`
          CREATE TABLE IF NOT EXISTS outcome_plan_revisions (
            context_key TEXT NOT NULL, version INTEGER NOT NULL CHECK (version > 0),
            request_id TEXT NOT NULL UNIQUE, request_hash TEXT NOT NULL,
            record TEXT NOT NULL CHECK (json_valid(record)), PRIMARY KEY (context_key, version)
          );
          CREATE TRIGGER IF NOT EXISTS outcome_plans_no_update BEFORE UPDATE ON outcome_plan_revisions
          BEGIN SELECT RAISE(ABORT, 'Outcome plans are append-only'); END;
          CREATE TRIGGER IF NOT EXISTS outcome_plans_no_delete BEFORE DELETE ON outcome_plan_revisions
          BEGIN SELECT RAISE(ABORT, 'Outcome plans are append-only'); END;
        `)
        const installed = this.database.prepare('SELECT value FROM metadata WHERE key = ?').get('seeds-installed')
        const bpcInstalled = this.database.prepare('SELECT value FROM metadata WHERE key = ?').get('seeds-bpc-2026-10-v2')
        if (!installed || !bpcInstalled) {
          const insert = this.database.prepare('INSERT OR IGNORE INTO blueprints (id, model) VALUES (?, ?)')
          const update = this.database.prepare('UPDATE blueprints SET model = ? WHERE id = ?')
          for (const blueprint of seeds) {
            if (insert.run(blueprint.id, JSON.stringify(blueprint)).changes === 1) {
              this.appendRevision('blueprint_revisions', blueprint, 'seed', null, 'Installed blueprint seed')
            } else if (blueprint.bpc) {
              const existing = this.getBlueprint(blueprint.id)
              const backfilledBpc = existing
                ? !existing.bpc
                  ? blueprint.bpc
                  : existing.bpc.bpcRelease === blueprint.bpc.bpcRelease
                    && existing.bpc.bpcAreaId === blueprint.bpc.bpcAreaId
                    && !existing.bpc.bpcSequenceId
                    && blueprint.bpc.bpcSequenceId
                    ? { ...existing.bpc, bpcSequenceId: blueprint.bpc.bpcSequenceId }
                    : undefined
                : undefined
              if (existing && backfilledBpc) {
                const upgraded: Blueprint = { ...existing, version: existing.version + 1, bpc: backfilledBpc }
                update.run(JSON.stringify(upgraded), upgraded.id)
                this.appendRevision('blueprint_revisions', upgraded, 'migration', existing.version, 'Backfilled October 2026 BPC taxonomy metadata')
              }
            }
          }
          if (!installed) this.database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('seeds-installed', '1')
        }
        const catalogInstalled = this.database.prepare('SELECT value FROM metadata WHERE key = ?').get('process-catalog-seeds-installed')
        if (!catalogInstalled) {
          const insert = this.database.prepare('INSERT OR IGNORE INTO process_catalog (id, record) VALUES (?, ?)')
          for (const process of initialProcessCatalog(this.listBlueprints())) {
            if (insert.run(process.id, JSON.stringify(process)).changes === 1) {
              this.appendRevision('process_revisions', process, 'seed', null, 'Installed process seed')
            }
          }
          this.database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('process-catalog-seeds-installed', '1')
        } else if (!bpcInstalled) {
          const blueprintById = new Map(this.listBlueprints().map(bp => [bp.id, bp]))
          const updateProcess = this.database.prepare('UPDATE process_catalog SET record = ? WHERE id = ?')
          for (const process of this.listProcesses()) {
            const linked = blueprintById.get(process.blueprintId)
            const backfilledBpc = linked?.bpc
              ? !process.bpc
                ? linked.bpc
                : process.bpc.bpcRelease === linked.bpc.bpcRelease
                  && process.bpc.bpcAreaId === linked.bpc.bpcAreaId
                  && !process.bpc.bpcSequenceId
                  && linked.bpc.bpcSequenceId
                  ? { ...process.bpc, bpcSequenceId: linked.bpc.bpcSequenceId }
                  : undefined
              : undefined
            if (backfilledBpc) {
              const upgraded: ManagedProcess = { ...process, version: process.version + 1, bpc: backfilledBpc }
              updateProcess.run(JSON.stringify(upgraded), upgraded.id)
              this.appendRevision('process_revisions', upgraded, 'migration', process.version, 'Backfilled October 2026 BPC taxonomy metadata')
            }
          }
        }
        if (!bpcInstalled) {
          this.database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run('seeds-bpc-2026-10-v2', '1')
        }
        this.database.prepare(`
          UPDATE jobs SET status = 'failed', stage = 'Interrupted by restart', error = ?, blueprint = NULL, updated_at = ?
          WHERE status IN ('queued', 'running')
        `).run(new ApiError('GENERATION_INTERRUPTED').message, new Date().toISOString())
        const interrupted = this.database.prepare('SELECT id, record FROM studio_drafts').all()
        for (const row of interrupted) {
          const job = JSON.parse(row.record as string) as StudioDraftJob
          if (job.status === 'queued' || job.status === 'running') {
            this.updateStudioDraft(job.id, { status: 'failed', stage: 'Interrupted by restart', error: 'Authoring was interrupted. Inspect any retained draft URL before creating another workflow.' })
          }
        }
      })
    } catch (error) {
      this.database.close()
      throw error
    }
  }

  private transaction<Result>(operation: () => Result & (Extract<Result, PromiseLike<unknown>> extends never ? unknown : never)): Result {
    if (types.isAsyncFunction(operation)) throw new Error('Store transactions must be synchronous.')
    const savepoint = this.database.isTransaction ? `store_${randomUUID().replaceAll('-', '')}` : undefined
    this.database.exec(savepoint ? `SAVEPOINT ${savepoint}` : 'BEGIN IMMEDIATE')
    try {
      const result = operation()
      if (types.isPromise(result)) {
        void result.catch(() => undefined)
        throw new Error('Store transactions must be synchronous.')
      }
      if (result !== null && (typeof result === 'object' || typeof result === 'function') && 'then' in result && typeof result.then === 'function') {
        throw new Error('Store transactions must be synchronous.')
      }
      this.database.exec(savepoint ? `RELEASE SAVEPOINT ${savepoint}` : 'COMMIT')
      return result
    } catch (error) {
      if (savepoint) {
        this.database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`)
        this.database.exec(`RELEASE SAVEPOINT ${savepoint}`)
      } else {
        this.database.exec('ROLLBACK')
      }
      throw error
    }
  }

  private migrateRevisions(backupFile: string | null): void {
    for (const table of ['blueprint_revisions', 'process_revisions'] as const) {
      this.database.exec(`
        CREATE TABLE ${table} (
          id TEXT NOT NULL,
          version INTEGER NOT NULL CHECK (version > 0),
          snapshot TEXT NOT NULL CHECK (json_valid(snapshot)),
          metadata TEXT NOT NULL CHECK (json_valid(metadata)),
          parent_version INTEGER,
          reverted_from_version INTEGER,
          PRIMARY KEY (id, version),
          FOREIGN KEY (id, parent_version) REFERENCES ${table}(id, version),
          FOREIGN KEY (id, reverted_from_version) REFERENCES ${table}(id, version),
          CHECK (json_extract(snapshot, '$.id') IS id AND json_extract(snapshot, '$.version') IS version),
          CHECK (json_extract(metadata, '$.id') IS id AND json_extract(metadata, '$.version') IS version),
          CHECK (json_extract(metadata, '$.parentVersion') IS parent_version),
          CHECK (json_extract(metadata, '$.revertedFromVersion') IS reverted_from_version),
          CHECK (parent_version IS NULL OR parent_version = version - 1),
          CHECK (reverted_from_version IS NULL OR (parent_version IS NOT NULL AND reverted_from_version <= parent_version))
        );
        CREATE TRIGGER ${table}_no_update BEFORE UPDATE ON ${table}
          BEGIN SELECT RAISE(ABORT, 'Revision rows are append-only'); END;
        CREATE TRIGGER ${table}_no_delete BEFORE DELETE ON ${table}
          BEGIN SELECT RAISE(ABORT, 'Revision rows are append-only'); END;
        CREATE TRIGGER ${table}_no_replace BEFORE INSERT ON ${table}
          WHEN EXISTS (SELECT 1 FROM ${table} WHERE id = NEW.id AND version = NEW.version)
          BEGIN SELECT RAISE(ABORT, 'Revision rows are append-only'); END;
      `)
    }
    for (const row of this.database.prepare('SELECT id, model FROM blueprints').all()) {
      const blueprint = JSON.parse(row.model as string) as Blueprint
      if (blueprint.id !== row.id) throw new Error('Blueprint migration identity mismatch')
      this.appendRevision('blueprint_revisions', blueprint, 'migration', null, 'Retained current snapshot; earlier versions were not stored')
    }
    for (const row of this.database.prepare('SELECT id, record FROM process_catalog').all()) {
      const process = JSON.parse(row.record as string) as ManagedProcess
      if (process.id !== row.id) throw new Error('Process migration identity mismatch')
      this.appendRevision('process_revisions', process, 'migration', null, 'Retained current snapshot; earlier versions were not stored')
    }
    const migration: RevisionMigration = {
      schemaVersion: 1, appliedAt: new Date().toISOString(), backupFile, historyPolicy: 'current-snapshot-only',
    }
    this.database.prepare('INSERT INTO metadata (key, value) VALUES (?, ?)').run(revisionMigrationKey, JSON.stringify(migration))
  }

  private appendRevision(table: RevisionTable, value: Blueprint | ManagedProcess, origin: RevisionMetadata['origin'], parentVersion: number | null, changeReason: string, revertedFromVersion: number | null = null): void {
    const snapshot = JSON.stringify(value)
    const metadata = revisionMetadataSchema.parse({
      id: value.id, version: value.version,
      contentHash: createHash('sha256').update(canonicalJson(JSON.parse(snapshot) as JsonValue)).digest('hex'),
      hashAlgorithm: 'sha256', canonicalization: 'sorted-json-v1', parentVersion, revertedFromVersion,
      origin, recordedAt: new Date().toISOString(), authorIdentity: null, changeReason,
    })
    this.database.prepare(`
      INSERT INTO ${table} (id, version, snapshot, metadata, parent_version, reverted_from_version) VALUES (?, ?, ?, ?, ?, ?)
    `).run(value.id, value.version, snapshot, JSON.stringify(metadata), parentVersion, revertedFromVersion)
  }

  private listRevisions(table: RevisionTable, id: string, limit?: number, offset?: number): RevisionHistory | undefined {
    const page = revisionPageSchema.parse({ limit, offset })
    const summary = this.database.prepare(`SELECT MIN(version) AS firstAvailableVersion, MAX(version) AS currentVersion, COUNT(*) AS total FROM ${table} WHERE id = ?`).get(id)!
    if (summary.total === 0) return undefined
    const rows = this.database.prepare(`SELECT metadata FROM ${table} WHERE id = ? ORDER BY version LIMIT ? OFFSET ?`).all(id, page.limit, page.offset)
    const revisions = rows.map(row => revisionMetadataSchema.parse(JSON.parse(row.metadata as string)))
    const firstAvailableVersion = summary.firstAvailableVersion as number
    const total = summary.total as number
    return {
      id, currentVersion: summary.currentVersion as number, firstAvailableVersion,
      earlierHistory: firstAvailableVersion > 1 ? 'unknown' : 'none', revisions,
      page: { ...page, total, hasMore: page.offset + revisions.length < total },
    }
  }

  private getRevision<Snapshot>(table: RevisionTable, id: string, version: number): Revision<Snapshot> | undefined {
    if (!revisionVersion.safeParse(version).success) return undefined
    const row = this.database.prepare(`SELECT snapshot, metadata FROM ${table} WHERE id = ? AND version = ?`).get(id, version)
    return row ? { ...revisionMetadataSchema.parse(JSON.parse(row.metadata as string)), snapshot: JSON.parse(row.snapshot as string) as Snapshot } : undefined
  }

  getRevisionMigration(): RevisionMigration {
    const row = this.database.prepare('SELECT value FROM metadata WHERE key = ?').get(revisionMigrationKey)!
    return revisionMigrationSchema.parse(JSON.parse(row.value as string))
  }

  listBlueprintRevisions(id: string, limit?: number, offset?: number): RevisionHistory | undefined {
    return this.listRevisions('blueprint_revisions', id, limit, offset)
  }

  getBlueprintRevision(id: string, version: number): BlueprintRevision | undefined {
    return this.getRevision<Blueprint>('blueprint_revisions', id, version)
  }

  listProcessRevisions(id: string, limit?: number, offset?: number): RevisionHistory | undefined {
    return this.listRevisions('process_revisions', id, limit, offset)
  }

  getProcessRevision(id: string, version: number): ProcessRevision | undefined {
    return this.getRevision<ManagedProcess>('process_revisions', id, version)
  }

  blueprintOrigins(): Record<string,Origin> {
    if (!this.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pack_imports'").get()) return {}
    const entries: [string,Origin][] = []
    for (const row of this.database.prepare('SELECT record FROM pack_imports').iterate()) {
      const {pack,lineage} = JSON.parse(row.record as string) as StoredPackImport
      const origin = originFor(pack,lineage.hash)
      for (const b of pack.blueprints) entries.push([b.id,origin])
    }
    const origins = Object.fromEntries(entries)
    for (const a of this.directory().adoptions) {
      const origin = origins[a.baseId]
      if (origin) origins[a.blueprintId] = {...origin,restricted:true}
    }
    return origins
  }

  listBlueprints(): Blueprint[] {
    const rows = this.database.prepare('SELECT model FROM blueprints ORDER BY rowid').all()
    return rows.map((row) => JSON.parse(row.model as string) as Blueprint)
  }

  getBlueprint(id: string): Blueprint | undefined {
    const row = this.database.prepare('SELECT model FROM blueprints WHERE id = ?').get(id)
    return row ? JSON.parse(row.model as string) as Blueprint : undefined
  }

  ownership(asOf = '9999-12-31') {
    const row = this.database.prepare('SELECT record FROM ownership_history WHERE effective <= ? ORDER BY version DESC LIMIT 1').get(asOf)
    return row ? structure.parse(JSON.parse(row.record as string)) : null
  }

  enterpriseIndex():EnterpriseIndex {
    const revisions=this.database.prepare(`SELECT h.version,h.effective,m.recorded
      FROM ownership_history h LEFT JOIN ownership_metadata m ON h.version=m.version ORDER BY h.version`).all()
    const names=this.database.prepare(`SELECT n.company,n.version,n.recorded,n.prior,n.label FROM company_name_history n
      INNER JOIN company_profiles c ON c.id=n.company ORDER BY n.rowid`).all()
    return {
      revisions:revisions.map(r=>({version:Number(r.version),effective:String(r.effective),recorded:r.recorded===null?null:String(r.recorded)})),
      names:names.map(r=>({company:String(r.company),version:Number(r.version),recorded:String(r.recorded),
        prior:r.prior===null?null:String(r.prior),label:String(r.label)})),
    }
  }

  enterpriseSnapshot(version:number):EnterpriseSnapshot {
    const row=this.database.prepare(`SELECT h.record,m.labels FROM ownership_history h
      LEFT JOIN ownership_metadata m ON h.version=m.version WHERE h.version=?`).get(version)
    if (!row) throw new ProcessCatalogError('invalid')
    const saved=structure.parse(JSON.parse(String(row.record)))
    const names=row.labels===null?{}:z.record(z.uuid(),z.string()).parse(JSON.parse(String(row.labels)))
    const participants=new Set([...saved.edges.flatMap(e=>[e.owner,e.child]),
      ...(saved.responsibilities ?? []).flatMap(r=>[r.company,r.responsible])])
    const {companies,adoptions}=this.directory()
    const labels=Object.fromEntries(companies.filter(c=>participants.has(c.id))
      .map(c=>[c.id,names[c.id] ?? companyLabel(c)+' (current name)']))
    const relationshipsComplete=participants.size===Object.keys(labels).length
    const origin=saved.derivedFrom && relationshipsComplete ? this.structureOrigin(version,saved.derivedFrom,companies.map(c=>c.id)) : undefined
    const visible={...saved,labels,relationshipsComplete,...(origin ? {origin}:{}),
      edges:saved.edges.filter(e=>labels[e.child] && labels[e.owner]),
      responsibilities:saved.responsibilities?.filter(r=>labels[r.company] && labels[r.responsible])}
    const pins=this.database.prepare('SELECT record FROM ownership_processes WHERE version=?').get(version)
    if (!pins || row.labels===null) return visible
    const processes:NonNullable<EnterpriseSnapshot['processes']>={}
    for(const edge of visible.edges) {
      processes[edge.owner]={items:[],incomplete:false}
      processes[edge.child]={items:[],incomplete:false}
    }
    for(const duty of visible.responsibilities ?? []) {
      processes[duty.company]={items:[],incomplete:false}
      processes[duty.responsible]={items:[],incomplete:false}
    }
    const owned=new Map(adoptions.map(a=>[a.processId,a]))
    const hash=(value:unknown)=>createHash('sha256').update(canonicalJson(value as JsonValue)).digest('hex')
    const references=z.array(z.strictObject({company:z.uuid(),process:z.string(),blueprint:z.string(),
      version:z.number().int().nonnegative(),revision:z.number().int().nonnegative()})).parse(JSON.parse(String(pins.record)))
    const calendar=this.database.prepare('SELECT record,digest FROM ownership_rollouts WHERE version=? AND pin=?')
    const summaries = this.database.prepare('SELECT record FROM ownership_collections WHERE version=? AND pin=?')
    for(const pin of references) {
      const group=processes[pin.company]
      if (!group) continue
      const adoption=owned.get(pin.process)
      if (adoption?.companyId!==pin.company || adoption.blueprintId!==pin.blueprint) {
        group.incomplete=true
        continue
      }
      const p=this.getProcessRevision(pin.process,pin.version)
      const b=this.getBlueprintRevision(pin.blueprint,pin.revision)
      if(!p || !b || p.snapshot.id!==pin.process || p.snapshot.version!==pin.version ||
        p.snapshot.blueprintId!==pin.blueprint || b.snapshot.id!==pin.blueprint || b.snapshot.version!==pin.revision ||
        hash(p.snapshot)!==p.contentHash || hash(b.snapshot)!==b.contentHash) {
        group.incomplete=true
        continue
      }
      const process=p.snapshot
      const workflows=process.workflows.filter(w=>w.blueprintVersion===pin.revision).map(w=>{
        const verified=w.verification==='service-verified'
        const revision=verified && knownRevision(w.serviceRevision)
        return {id:hash(studioWorkflowIdentity(w.url) ?? w.url),name:w.name,
          stage:verified?w.lifecycle:'unknown',revision:revision?hash(revision):undefined}
      })
      const key=hash(pin)
      const record=calendar.get(version,key)
      let rollouts
      if(record && typeof record.record==='string' &&
        createHash('sha256').update(JSON.stringify([version,key,record.record])).digest('hex')===record.digest){
        try{rollouts=rolloutRecord.array().parse(JSON.parse(record.record))}
        catch{ /* Historical gaps never inherit current readings. */ }
      }
      group.items.push({id:process.id,name:process.name,area:process.businessArea,owner:process.ownerRole,
        ...(rollouts ? {rollouts} : {}),
        metric:process.outcome.metric,goal:process.outcome.description,version:pin.version,revision:pin.revision,
        agents:b.snapshot.nodes.filter(n=>n.kind==='agent').length,
        collection:readCollectionSummary(summaries.get(version,hash(pin))?.record,b.snapshot),
        assignments:b.snapshot.nodes.flatMap(n=>n.kind==='agent' || n.kind==='approval'
          ? [{key:hash(n.id),kind:n.kind,label:n.label,lane:n.lane}] : []),
        links:workflows.length,workflows})
    }
    const goals:NonNullable<EnterpriseSnapshot['goals']>={}
    const records=this.database.prepare(`SELECT g.company,g.revision,g.digest,m.record FROM ownership_goals g
      LEFT JOIN company_models m ON m.company=g.company AND m.version=g.revision WHERE g.version=?`).all(version)
    for(const row of records){
      const company=String(row.company)
      if(!Object.hasOwn(processes,company)) continue
      if(row.revision===0 && row.digest===hash(null)){
        goals[company]=null
        continue
      }
      if(typeof row.record!=='string') continue
      let raw:unknown
      try {raw=JSON.parse(row.record)} catch {continue}
      const model=businessModel.safeParse(raw).data
      if(!model || model.companyId!==company || model.version!==row.revision || hash(model)!==row.digest) continue
      const designs=this.goalDesigns(model,adoptions)
      const items=goalItems({model,designs})
      goals[company]={revision:model.version,rows:Array.from(items,([key,item])=>
        [hash(key),{...item,identity:item.identity && hash(item.identity)}])}
    }
    return {...visible,processes,goals}
  }

  private structureOrigin(version:number,source:number,directory:string[]){
    const row=this.database.prepare(`SELECT o.company,o.reason,h.record,m.labels FROM ownership_origin o
      JOIN ownership_history h ON h.version=? JOIN ownership_metadata m ON m.version=h.version
      WHERE o.version=?`).get(source,version)
    if(!row)return
    const prior=structure.parse(JSON.parse(String(row.record)))
    const ids=new Set(directory)
    if(prior.edges.some(e=>!ids.has(e.owner)||!ids.has(e.child)) ||
       prior.responsibilities?.some(r=>!ids.has(r.company)||!ids.has(r.responsible)))return
    const company=String(row.company)
    const name=z.record(z.uuid(),z.string()).parse(JSON.parse(String(row.labels)))[company]
    if(name && ids.has(company))return {company,name,reason:String(row.reason)}
  }

  saveOwnership(value: unknown) {
    const input = structure.extend({
      origin:z.strictObject({company:z.uuid(),reason:z.string().trim().max(240)}).optional(),
    }).safeParse(value)
    if (!input.success) throw new ProcessCatalogError('invalid')
    return this.transaction(() => {
      const {origin,...draft} = input.data
      const previous = this.ownership()
      if ((previous?.version ?? 0) !== draft.version || (previous && previous.effective > draft.effective))
        throw new ProcessCatalogError('conflict')
      const { companies,adoptions } = this.directory()
      if(draft.derivedFrom!==undefined){
        if(draft.derivedFrom>=draft.version)throw new ProcessCatalogError('invalid')
        const source=this.enterpriseSnapshot(draft.derivedFrom)
        if(!source.relationshipsComplete || (origin && !source.labels[origin.company]))
          throw new ProcessCatalogError('invalid')
      }else if(origin)throw new ProcessCatalogError('invalid')
      // An ownership-only update from an earlier client must preserve assignments.
      if (!draft.responsibilities && previous?.responsibilities) draft.responsibilities = previous.responsibilities
      const prior = new Map(previous?.responsibilities?.map(r => [r.id, r.company]))
      if (ownershipProblem(companies, draft.edges) ||
          responsibilityProblem(companies, draft.responsibilities ?? []) ||
          draft.responsibilities?.some(r => prior.has(r.id) && prior.get(r.id) !== r.company))
        throw new ProcessCatalogError('invalid')
      const saved = { ...draft, version: draft.version + 1 }
      this.database.prepare('INSERT INTO ownership_history VALUES (?,?,?)').run(saved.version, saved.effective, JSON.stringify(saved))
      const participants=new Set([...saved.edges.flatMap(e=>[e.owner,e.child]),
        ...(saved.responsibilities ?? []).flatMap(r=>[r.company,r.responsible])])
      const labels=Object.fromEntries(companies.filter(c=>participants.has(c.id)).map(c=>[c.id,companyLabel(c)]))
      const recorded=new Date().toISOString()
      this.database.prepare('INSERT INTO ownership_metadata VALUES (?,?,?)')
        .run(saved.version,recorded,JSON.stringify(labels))
      if(origin)this.database.prepare('INSERT INTO ownership_origin VALUES (?,?,?)')
        .run(saved.version,origin.company,origin.reason)
      const goalPin=this.database.prepare('INSERT INTO ownership_goals VALUES (?,?,?,?)')
      for(const id of participants){
        const model=this.companyModel(id)
        const digest=createHash('sha256').update(canonicalJson(model)).digest('hex')
        goalPin.run(saved.version,id,model?.version ?? 0,digest)
      }
      const pins=adoptions.filter(a=>participants.has(a.companyId)).map(a=>({
        company:a.companyId,process:a.processId,blueprint:a.blueprintId,
        version:this.getProcess(a.processId)?.version ?? 0,revision:this.getBlueprint(a.blueprintId)?.version ?? 0,
      }))
      this.database.prepare('INSERT INTO ownership_processes VALUES (?,?)').run(saved.version,JSON.stringify(pins))
      if (pins.length) {
        const origins = this.blueprintOrigins()
        const calendar=this.database.prepare('INSERT INTO ownership_rollouts VALUES (?,?,?,?)')
        const plans=this.database.prepare('SELECT record FROM performance_plans WHERE company=? AND process=? AND recorded<=?')
        const impacts=this.database.prepare('SELECT record FROM operating_impacts WHERE company=? AND process=? AND recorded<=?')
        const operating=this.database.prepare('SELECT record FROM operating_reports WHERE company=? ORDER BY id')
        const cache=new Map<string,Report[]>()
        const save = this.database.prepare('INSERT INTO ownership_collections VALUES (?,?,?)')
        for (const pin of pins) {
          const key = createHash('sha256').update(canonicalJson(pin)).digest('hex')
          save.run(saved.version,key,saveCollectionSummary(origins[pin.blueprint]?.collection))
          const scope=[pin.company,pin.process,recorded]
          const planned=plans.all(...scope).map(r=>JSON.parse(String(r.record)) as PerformancePlan)
          const summary=[]
          if(planned.length){
            if(!cache.has(pin.company))cache.set(pin.company,operating.all(pin.company)
              .map(r=>JSON.parse(String(r.record)) as Report).filter(r=>r.recorded<=recorded))
            const rows=impacts.all(...scope).map(r=>JSON.parse(String(r.record)) as SavedImpact)
            const waves=rolloutWaves(pin,recorded.slice(0,10),planned,rows,cache.get(pin.company)!)
            for(const entries of waves.values())for(const {plan,status,marker,latest} of entries){
              const result=latest && impactResult(latest).result
              const {days,minimumCases,ceilingPercent,targetMinutes,minimumMinutes,before}=plan.baseline
              function period({cases,eligible,minutes,reopened,through}:SavedImpact['after'],{version,revision}:Report){
                return {cases,eligible,minutes,reopened,through,version,revision}
              }
              summary.push(rolloutRecord.parse({
                evidence:{days,minimumCases,ceilingPercent,targetMinutes,minimumMinutes,before:period(before,plan.report)},
                site:plan.report.target,planned:plan.rollout,baseline:plan.selection.date,due:plan.followUp,status,
                reading:marker && latest ? {
                  evidence:{after:period(latest.after,latest.afterReport),decision:latest.decision,revisit:latest.revisit,
                    comparable:latest.comparable,issues:latest.issues},
                  adopted:marker.adopted,date:latest.selection.date,shift:marker.shift,
                  version:latest.afterReport.version,revision:latest.afterReport.revision,
                  outcome:result?.status??'Insufficient evidence',breach:result?.breach??false,
                }:null,
              }))
            }
          }
          const text=JSON.stringify(summary)
          const digest=createHash('sha256').update(JSON.stringify([saved.version,key,text])).digest('hex')
          calendar.run(saved.version,key,text,digest)
        }
      }
      return saved
    })
  }

  companyModel(id: string, revision?: number) {
    const row = revision === undefined
      ? this.database.prepare('SELECT record FROM company_models WHERE company=? ORDER BY version DESC LIMIT 1').get(id)
      : this.database.prepare('SELECT record FROM company_models WHERE company=? AND version=?').get(id, revision)
    return row ? businessModel.parse(JSON.parse(row.record as string)) : null
  }

  goalSnapshot(company:string,version:number):GoalSnapshot {
    const model=this.companyModel(company,version)
    const directory=this.directory()
    if (!model || model.version!==version || model.companyId!==company || !directory.companies.some(c=>c.id===company))
      throw new ProcessCatalogError('invalid')
    const meta=this.database.prepare('SELECT recorded,label FROM company_model_metadata WHERE company=? AND version=?')
      .get(company,version)
    const designs=this.goalDesigns(model,directory.adoptions)
    const readings=this.historicalReadings(model,designs)
    return {model,designs,readings,recorded:meta?String(meta.recorded):null,company:meta?String(meta.label):null}
  }

  private goalDesigns(model:BusinessModel,adoptions:Directory['adoptions']) {
    const owned=new Map(adoptions.filter(a=>a.companyId===model.companyId).map(a=>[a.processId,a.blueprintId]))
    const designs:GoalSnapshot['designs']={}
    const hash=(v:unknown)=>createHash('sha256').update(canonicalJson(v as JsonValue)).digest('hex')
    for(const c of model.capabilities) for(const link of c.processes) {
      const key=designKey(link)
      if(Object.hasOwn(designs,key)) continue
      designs[key]=null
      if(owned.get(link.processId)!==link.blueprintId) continue
      const p=this.getProcessRevision(link.processId,link.processVersion)
      const b=this.getBlueprintRevision(link.blueprintId,link.blueprintVersion)
      if(!p || !b || p.snapshot.id!==link.processId || p.snapshot.version!==link.processVersion ||
        p.snapshot.blueprintId!==link.blueprintId || b.snapshot.id!==link.blueprintId ||
        b.snapshot.version!==link.blueprintVersion || hash(p.snapshot)!==p.contentHash || hash(b.snapshot)!==b.contentHash)
        continue
      const process=p.snapshot
      designs[key]={
        name:process.name,area:process.businessArea,owner:process.ownerRole,
        workflows:process.workflows.map(w=>({id:hash(studioWorkflowIdentity(w.url) ?? w.url),
          name:w.name,lifecycle:w.lifecycle,version:w.blueprintVersion})),
        agents:b.snapshot.nodes.filter(n=>n.kind==='agent').map(n=>({id:n.id,label:n.label,lane:n.lane})),
      }
    }
    return designs
  }

  private historicalReadings(model:BusinessModel,designs:GoalSnapshot['designs']):HistoricalReading[] {
    const company=model.companyId
    const rows=this.database.prepare('SELECT record FROM operating_impacts WHERE company=? ORDER BY rowid DESC')
      .all(company).map(r=>JSON.parse(String(r.record)) as SavedImpact)
    const relevant=rows.filter(r=>r.goalSnapshot?.revision===model.version)
    if(!relevant.length)return []
    const series=grouped(rows,r=>r.process)
    const reports=grouped(this.database.prepare('SELECT record FROM operating_reports WHERE company=? ORDER BY id')
      .all(company).map(r=>JSON.parse(String(r.record)) as Report),r=>r.process)
    const version=(report:Report)=>'Process v'+report.version+' · Blueprint v'+report.revision
    const readings:HistoricalReading[]=[]
    for(const row of relevant) {
      const {beforeReport:before,afterReport:after,goalSnapshot:saved}=row
      if(!saved || before.company!==company || after.company!==company ||
        before.process!==row.process || after.process!==row.process) continue
      const anchor=row.performancePlan?before:after
      const target=operatingTargets(model,anchor).find(t=>t.result===saved.result)
      const link=row.baseline.goal
      if(!target || !link || link.company!==company || link.result!==target.result || link.revision!==model.version ||
        canonicalJson(target)!==canonicalJson(saved)) continue
      const design=designs[designKey({processId:row.process,processVersion:anchor.version,
        blueprintId:anchor.blueprint,blueprintVersion:anchor.revision})]
      if(!design)continue
      const warning=impactWarning(row,series.get(row.process)!,reports.get(row.process)??[],false)
      const reading=!warning && goalReading(row,target)
      const result=reading && impactResult(row).result
      const percent=link.measure==='reopened'
      readings.push({change:reportedChanges(row),rollout:rolloutMarker(row),result:target.result,process:design.name,number:row.previous+1,recorded:row.recorded,
        baseline:row.selection.compare,followUp:row.selection.date,days:row.baseline.days,
        before:version(before),after:version(after),decision:row.decision,revisit:row.revisit,
        warning:warning??null,comparison:reading && result?{
          from:percent?result.prior:result.from,to:reading.actual,percent,breach:reading.breach,
        }:null})
    }
    return readings
  }

  saveCompanyModel(value: unknown) {
    const input = businessModel.safeParse(value)
    if (!input.success) throw new ProcessCatalogError('invalid')
    const model = input.data
    return this.transaction(() => {
      const { companies, adoptions } = this.directory()
      const previous = this.companyModel(model.companyId)
      if ((previous?.version ?? 0) !== model.version ||
        !companies.some(c => c.id === model.companyId && c.version === model.companyVersion))
        throw new ProcessCatalogError('conflict')
      const owned = new Set(adoptions.filter(a => a.companyId === model.companyId).map(a => a.processId))
      for (const cap of model.capabilities) {
        for (const link of cap.processes) {
          if (!owned.has(link.processId)) throw new ProcessCatalogError('invalid')
          const p = this.getProcess(link.processId)
          if (!p || p.version !== link.processVersion || p.blueprintId !== link.blueprintId ||
            this.getBlueprint(p.blueprintId)?.version !== link.blueprintVersion)
            throw new ProcessCatalogError('conflict')
        }
      }
      const saved = { ...model, version: model.version + 1 }
      this.database.prepare('INSERT INTO company_models VALUES (?,?,?)').run(saved.companyId, saved.version, JSON.stringify(saved))
      this.database.prepare('INSERT INTO company_model_metadata VALUES (?,?,?,?)')
        .run(saved.companyId,saved.version,new Date().toISOString(),companyLabel(companies.find(c=>c.id===model.companyId)!))
      return saved
    })
  }

  private comparisonCompany(processId:string) {
    return this.directory().adoptions.find(a=>a.processId===processId)?.companyId??'shared'
  }

  comparisons(company:string, process:string) {
    if (!this.getProcess(process)||this.comparisonCompany(process)!==company)
      throw new ProcessCatalogError('conflict')
    return this.database.prepare(
      'SELECT record FROM process_comparisons WHERE company=? AND process=? ORDER BY rowid DESC'
    ).all(company,process).map(row=>savedComparison.parse(JSON.parse(row.record as string)))
  }

  saveComparison(value:unknown) {
    const parsed=comparisonInput.safeParse(value)
    if(!parsed.success||!validEstimates(parsed.data))throw new ProcessCatalogError('invalid')
    const input=parsed.data
    return this.transaction(()=>{
      const process=this.getProcess(input.processId)
      if(!process||process.version!==input.processVersion||
        this.comparisonCompany(process.id)!==input.companyId||process.blueprintId!==input.blueprintId||
        this.getBlueprint(process.blueprintId)?.version!==input.blueprintVersion)
        throw new ProcessCatalogError('conflict')
      const saved={...input,id:randomUUID(),savedAt:new Date().toISOString()}
      this.database.prepare('INSERT INTO process_comparisons (company,process,record) VALUES (?,?,?)')
        .run(input.companyId,input.processId,JSON.stringify(saved))
      return saved
    })
  }

  listStrategies() {
    return this.database.prepare('SELECT record FROM process_strategy').all().map(r=>strategy.parse(JSON.parse(r.record as string)))
  }

  saveStrategy(value:unknown) {
    const parsed=strategy.safeParse(value)
    if(!parsed.success) throw new ProcessCatalogError('invalid')
    const plan=parsed.data
    return this.transaction(()=>{
      const process=this.getProcess(plan.processId)
      const design=process && this.getBlueprint(process.blueprintId)
      const previous=this.database.prepare('SELECT record FROM process_strategy WHERE id=?').get(plan.processId)
      const version=previous?strategy.parse(JSON.parse(previous.record as string)).version:0
      if(!process || !design || !currentStrategy(plan,process,design) || version!==plan.version)throw new ProcessCatalogError('conflict')
      if(plan.assignments.some(a=>!design.nodes.some(n=>n.id===a.stepId)))throw new ProcessCatalogError('invalid')
      const saved={...plan,version:version+1}
      this.database.prepare('INSERT INTO process_strategy VALUES (?,?) ON CONFLICT(id) DO UPDATE SET record=excluded.record').run(plan.processId,JSON.stringify(saved))
      return saved
    })
  }

  directory(): Directory {
    const read = <T>(table:'company_profiles'|'company_adoptions') =>
      this.database.prepare('SELECT record FROM '+table+' ORDER BY rowid').all().map(row=>JSON.parse(row.record as string) as T)
    return { companies:read<Company>('company_profiles'), adoptions:read<Adoption>('company_adoptions') }
  }

  saveCompany(value:unknown) {
    const input = companyChange.parse(value)
    return this.transaction(()=>{
      const {companies} = this.directory()
      const old = companies.find(c=>c.id===input.id)
      if ((input.id && !old) || input.version!==(old?.version ?? 1) ||
          companies.some(c=>c.id!==input.id && companyLabel(c).toLowerCase()===companyLabel(input).toLowerCase())) throw new ProcessCatalogError('conflict')
      const saved = {...input, id:old?.id ?? randomUUID(), version:(old?.version ?? 0)+1}
      this.database.prepare('INSERT INTO company_profiles VALUES (?,?) ON CONFLICT(id) DO UPDATE SET record=excluded.record')
        .run(saved.id,JSON.stringify(saved))
      if (!old || companyLabel(old)!==companyLabel(saved))
        this.database.prepare('INSERT INTO company_name_history VALUES (?,?,?,?,?)')
          .run(saved.id,saved.version,new Date().toISOString(),old?companyLabel(old):null,companyLabel(saved))
      return saved
    })
  }

  companyTemplates(): CompanyTemplate[] {
    return this.database.prepare('SELECT record FROM company_templates ORDER BY rowid DESC').all()
      .map(row => companyTemplate.parse(JSON.parse(row.record as string)))
  }

  private sharedSource(item: CompanyTemplate['items'][number]) {
    const process = this.getProcess(item.processId)
    const blueprint = process && this.getBlueprint(process.blueprintId)
    if (!process || !blueprint || process.version !== item.processVersion ||
      blueprint.id !== item.blueprintId || blueprint.version !== item.blueprintVersion ||
      this.directory().adoptions.some(a => a.processId === process.id || a.blueprintId === blueprint.id))
      throw new ProcessCatalogError('conflict')
    if (item.requirements && !matchesRequirements(blueprint.nodes,item.requirements))
      throw new ProcessCatalogError('conflict')
    return process
  }

  saveCompanyTemplate(value: unknown) {
    const draft = templateDraft.parse(value)
    return this.transaction(() => {
      for (const item of draft.items) this.sharedSource(item)
      return this.insertTemplate({ ...draft, id: randomUUID() })
    })
  }

  private insertTemplate(template: CompanyTemplate) {
    this.database.prepare('INSERT INTO company_templates VALUES (?,?,?)')
      .run(template.id, template.name.toLowerCase(), JSON.stringify(template))
    return template
  }

  reviewCompanyTemplate(value: unknown): TemplateReview {
    const { id } = z.strictObject({ id:z.uuid() }).parse(value)
    const parent = this.companyTemplates().find(t => t.id === id)
    if (!parent) throw new ProcessCatalogError('conflict')
    const changes: TemplateReview['changes'] = []
    const {companies,adoptions}=this.directory()
    const labels=new Map(companies.map(c=>[c.id,companyLabel(c)]))
    const items = parent.items.map(item => {
      const old = this.getProcessRevision(item.processId, item.processVersion)?.snapshot
      const base = this.getBlueprintRevision(item.blueprintId, item.blueprintVersion)?.snapshot
      const p = this.getProcess(item.processId)
      const b = this.getBlueprint(item.blueprintId)
      if (!old || !base || !p || !b || old.blueprintId !== b.id || p.blueprintId !== b.id)
        throw new ProcessCatalogError('conflict')
      const next = { ...item, processVersion:p.version, blueprintVersion:b.version }
      this.sharedSource(next)
      if (isDeepStrictEqual(item, next)) return next
      const details = [
        'Process v' + old.version + ' → v' + p.version + ' · Blueprint v' + base.version + ' → v' + b.version,
      ]
      for (const [label, from, to] of [
        ['Name',old.name,p.name], ['Area',old.businessArea,p.businessArea], ['Owner',old.ownerRole,p.ownerRole],
        ['Outcome',old.outcome.description,p.outcome.description], ['Metric',old.outcome.metric,p.outcome.metric],
        ['Direction',old.outcome.direction,p.outcome.direction],
      ]) if (from !== to) details.push(label + ' · ' + from + ' → ' + to)
      const prior = new Map(base.nodes.map(n=>[n.id,n]))
      const added = b.nodes.filter(n=>!prior.has(n.id)).length
      const removed = prior.size + added - b.nodes.length
      const edited = b.nodes.filter(n=>prior.has(n.id) && !isDeepStrictEqual(prior.get(n.id), n)).length
      details.push(added || removed || edited ? 'Steps · ' + added + ' added, ' + removed + ' removed, ' + edited + ' edited' : 'No step edits')
      if (!isDeepStrictEqual(base.edges,b.edges)) details.push('Routing changed')
      const controls = controlChanges(base,b)
      for (const c of controls.slice(0,10)) {
        const fields = new Set(c.changes.map(change=>change.field === 'Owner'
          ? 'Owner ' + change.saved + ' → ' + change.proposed : change.field))
        details.push([c.label, [...fields].join(', '), c.warning].filter(Boolean).join(' · '))
      }
      if (controls.length > 10) details.push('Review ' + (controls.length - 10) + ' more control changes in the shared design.')
      const sharedSteps=new Set(designDifferences(base,b).changes.map(row=>row.step))
      const drafts=adoptions.filter(a=>a.template?.id===parent.id && a.sourceId===item.processId).map(a=>{
        const company=labels.get(a.companyId)
        const row={company:company ?? 'Company unavailable',reviewer:a.reviewer}
        if(!company || a.sourceVersion!==item.processVersion || a.baseId!==item.blueprintId ||
          a.baseVersion!==item.blueprintVersion || this.getProcess(a.processId)?.blueprintId!==a.blueprintId)return row
        // Compare with the first local copy. Adoption removes private evidence.
        // Only send counts to the template view, never private step contents.
        const initial=this.getBlueprintRevision(a.blueprintId,1)?.snapshot
        const local=this.getBlueprint(a.blueprintId)
        if(!initial || !local)return row
        const changed=new Set(designDifferences(initial,local).changes.map(diff=>diff.step))
        return {...row,comparison:{revision:local.version,changed:changed.size,
          overlap:[...changed].filter(step=>sharedSteps.has(step)).length}}
      })
      changes.push({ processId:p.id, name:p.name, details,drafts })
      return next
    })
    return { items, changes }
  }

  copyWithRequirements(value:unknown) {
    const input = companyTemplate.pick({id:true,name:true}).extend({
      processId:z.string().min(1).max(160), requirements:requirementFile.nullable(),
    }).parse(value)
    return this.transaction(()=>{
      const parent=this.companyTemplates().find(t=>t.id===input.id)
      const member=parent?.items.find(i=>i.processId===input.processId)
      if (!parent || !member || isDeepStrictEqual(member.requirements,input.requirements ?? undefined))
        throw new ProcessCatalogError('conflict')
      const copy={...member}
      if (input.requirements) {
        this.sharedSource({...member,requirements:input.requirements})
        copy.requirements=input.requirements
      } else delete copy.requirements
      return this.insertTemplate({...parent,id:randomUUID(),name:input.name,basedOn:parent.id,
        items:parent.items.map(item=>item===member ? copy : item)})
    })
  }

  copyWithFinance(value:unknown) {
    const input = companyTemplate.pick({name:true,id:true,finance:true}).parse(value)
    return this.transaction(()=>{
      const parent = this.companyTemplates().find(t=>t.id===input.id)
      if (!parent || isDeepStrictEqual(parent.finance,input.finance)) throw new ProcessCatalogError('conflict')
      for (const item of parent.items) this.sharedSource(item)
      return this.insertTemplate({id:randomUUID(),name:input.name,basedOn:parent.id,items:parent.items,
        ...(input.finance ? {finance:input.finance} : {})})
    })
  }

  reviseCompanyTemplate(value: unknown) {
    const draft = templateDraft.extend({ basedOn:z.uuid() }).parse(value)
    return this.transaction(() => {
      const review = this.reviewCompanyTemplate({ id:draft.basedOn })
      if (!review.changes.length || !isDeepStrictEqual(review.items,draft.items))
        throw new ProcessCatalogError('conflict')
      const finance = this.companyTemplates().find(t=>t.id===draft.basedOn)?.finance
      return this.insertTemplate({ ...draft, id:randomUUID(), ...(finance ? {finance} : {}) })
    })
  }

  applyCompanyTemplate(value: unknown) {
    const input = applyTemplate.parse(value)
    return this.transaction(() => {
      const template = this.companyTemplates().find(t => t.id === input.id)
      if (!template || template.items.some(item => item.required && !input.selected.includes(item.processId)))
        throw new ProcessCatalogError('conflict')
      const origins = this.blueprintOrigins()
      const selected = input.selected.map(id => {
        const item = template.items.find(i => i.processId === id)
        if (!item) throw new ProcessCatalogError('conflict')
        const process = this.sharedSource(item)
        if (process.ownerRole.trim().toLowerCase() === input.reviewer.toLowerCase())
          throw new ProcessCatalogError('conflict')
        return { item, process }
      })
      const layers = templateLayers(selected.map(({ process }) => ({
        name: process.name, blueprint: this.getBlueprint(process.blueprintId)!,
        collection: origins[process.blueprintId]?.collection,
      })))
      if (layers.problems.length) throw new ProcessCatalogError('conflict')
      return selected.map(({ item, process }) => {
        return this.adoptFromSource({
          processId: process.id, processVersion: item.processVersion, blueprintVersion: item.blueprintVersion,
          companyId: input.companyId, companyVersion: input.companyVersion,
          owner: process.ownerRole, reviewer: input.reviewer, today: '', changes: '',
          metric: process.outcome.metric, direction: process.outcome.direction, goal: process.outcome.description,
        }, { id: template.id, name: template.name })
      })
    })
  }

  adoptProcess(value:unknown) {
    return this.adoptFromSource(value)
  }

  private adoptFromSource(value: unknown, template?: Adoption['template']) {
    const input = adoptionChange.parse(value)
    return this.transaction(()=>{
      const {adoptions,companies} = this.directory()
      const p = this.getProcess(input.processId)
      const b = p && this.getBlueprint(p.blueprintId)
      const current = adoptions.find(a=>a.processId===input.processId)
      const company = companies.find(c=>c.id===input.companyId)
      if (!company || company.version!==input.companyVersion || !p || !b || p.version!==input.processVersion ||
        b.version!==input.blueprintVersion || (current && (current.companyId!==company.id || current.blueprintId!==b.id)) ||
        (!current && adoptions.some(a=>a.blueprintId===b.id || a.companyId===company.id && a.sourceId===p.id))) throw new ProcessCatalogError('conflict')
      const processId = current?.processId ?? 'company-'+randomUUID()
      const blueprintId = current?.blueprintId ?? 'local-'+randomUUID()
      const link:Adoption = {
        processId,blueprintId,companyId:company.id,sourceId:current?.sourceId ?? p.id,sourceVersion:current?.sourceVersion ?? p.version,
        baseId:current?.baseId ?? b.id,baseVersion:current?.baseVersion ?? b.version,
        reviewer:input.reviewer,today:input.today,changes:input.changes,
        ...(template || current?.template ? { template: template ?? current?.template } : {}),
      }
      if (!current) {
        const collection=this.blueprintOrigins()[b.id]?.collection
        if (collection && templateLayers([{name:p.name,blueprint:b,collection}]).problems.length)
          throw new ProcessCatalogError('conflict')
        const copy = localBlueprint(b, blueprintId, new Date().toISOString())
        if (!validateBlueprint(copy).valid) throw new ProcessCatalogError('blueprint')
        this.database.prepare('INSERT INTO blueprints VALUES (?,?)').run(copy.id,JSON.stringify(copy))
        this.appendRevision('blueprint_revisions',copy,'create',null,'Adopted shared design v'+b.version)
      }
      this.database.prepare('INSERT INTO company_adoptions VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET record=excluded.record')
        .run(processId,company.id,link.sourceId,JSON.stringify(link))
      return this.persistProcess(managedProcessSchema.parse({
        ...p,id:processId,blueprintId,version:current ? p.version : 1,workflows:current ? p.workflows : [],
        ownerRole:input.owner,outcome:{description:input.goal,metric:input.metric,direction:input.direction},
      }))
    })
  }

  listProcesses(): ManagedProcess[] {
    const rows = this.database.prepare('SELECT record FROM process_catalog ORDER BY rowid').all()
    return rows.map(row => JSON.parse(row.record as string) as ManagedProcess)
  }

  getProcess(id: string): ManagedProcess | undefined {
    const row = this.database.prepare('SELECT record FROM process_catalog WHERE id = ?').get(id)
    return row ? JSON.parse(row.record as string) as ManagedProcess : undefined
  }

  createWorkspaceServices(options: {
    governance: Omit<GovernanceOptions, 'repository'>
    inventory: Omit<AgentInventoryServiceOptions, 'repository'>
    evidence: Omit<EvidenceServiceOptions, 'repository'>
    isolatedAction?: { readIdentityId: string; writeIdentityId: string; state: IsolatedState }
  }) {
    if (options.isolatedAction && process.env.NODE_ENV !== 'test') throw new Error('Isolated action fixtures require NODE_ENV=test.')
    const repositories = this.workspaceRepositories ??= {
      governance: new SqliteGovernanceRepository(this.database),
      inventory: new SqliteAgentInventoryRepository(this.database),
      evidence: new SqliteEvidenceRepository(this.database),
    }
    let actionAdapter = options.governance.actionAdapter
    if (options.isolatedAction) {
      const fixture = options.isolatedAction
      const adapter = new SqliteIsolatedActionAdapter(this.database, { readIdentityId: fixture.readIdentityId, writeIdentityId: fixture.writeIdentityId }, options.governance.clock)
      adapter.seed(isolatedStateSchema.parse(fixture.state))
      actionAdapter = adapter
    }
    return {
      governance: new GovernanceService({ ...options.governance, actionAdapter, repository: repositories.governance }),
      inventory: new AgentInventoryService({ ...options.inventory, repository: repositories.inventory }),
      evidence: new EvidenceService({ ...options.evidence, repository: repositories.evidence }),
    }
  }

  createCatalogReleaseService(options: Omit<CatalogReleaseServiceOptions, 'repository'>): CatalogReleaseService {
    const repository = this.catalogReleases ??= new SqliteCatalogReleaseRepository(this.database)
    return new CatalogReleaseService({ ...options, repository })
  }

  getDecisionBinding(context: DecisionContext) {
    const key = JSON.stringify(decisionContextSchema.parse(context))
    const row = this.database.prepare('SELECT record FROM decision_lab_bindings WHERE context_key = ?').get(key)
    return row ? z.strictObject({ context: decisionContextSchema, configuration: evaluationConfigurationSchema, scenario: scenarioInstanceSchema }).parse(JSON.parse(row.record as string)) : undefined
  }

  saveDecisionBinding(context: DecisionContext, configuration: EvaluationConfiguration, scenario: ScenarioInstance): void {
    const record = { context: decisionContextSchema.parse(context), configuration: evaluationConfigurationSchema.parse(configuration), scenario: scenarioInstanceSchema.parse(scenario) }
    if (!isDeepStrictEqual(record.configuration.context, record.context) || !isDeepStrictEqual(record.scenario.context, record.context)) throw new ApiError('VERSION_CONFLICT')
    this.transaction(() => {
      const existing = this.getDecisionBinding(record.context)
      if (existing) {
        if (!isDeepStrictEqual(existing, record)) throw new ApiError('VERSION_CONFLICT')
        return
      }
      this.database.prepare('INSERT INTO decision_lab_bindings (context_key, record) VALUES (?, ?)').run(JSON.stringify(record.context), JSON.stringify(record))
    })
  }

  private outcomeContextKey(input: DecisionContext, requireCurrent = false): string {
    const context = decisionContextSchema.parse(input)
    if (context.workspaceId !== 'local' || context.variantId !== undefined) throw new EvidenceError('CONTEXT_MISMATCH')
    const process = this.getProcessRevision(context.processId, context.processRevision.version)
    const blueprint = this.getBlueprintRevision(context.blueprintRevision.blueprintId, context.blueprintRevision.version)
    const fingerprint = (value: unknown) => createHash('sha256').update(canonicalDecisionJson(value)).digest('hex')
    if (!process || !blueprint || process.snapshot.blueprintId !== blueprint.id
      || process.contentHash !== context.processRevision.contentHash || blueprint.contentHash !== context.blueprintRevision.contentHash
      || fingerprint(process.snapshot) !== process.contentHash || fingerprint(blueprint.snapshot) !== blueprint.contentHash
      || context.blueprintRevision.revisionId !== `revision-${fingerprint({ processId: process.id, processVersion: process.version, blueprintId: blueprint.id, version: blueprint.version })}`) {
      throw new EvidenceError('CONTEXT_MISMATCH')
    }
    if (requireCurrent && (this.getProcess(process.id)?.version !== process.version || this.getBlueprint(blueprint.id)?.version !== blueprint.version)) throw new EvidenceError('STALE_REVISION')
    return fingerprint(context)
  }

  private parseOutcomePlan(row: Record<string, unknown>, contextKey: string): OutcomePlanRevision {
    if (typeof row.record !== 'string') throw new EvidenceError('RECORD_HASH_MISMATCH')
    const record = outcomePlanRevisionSchema.parse(JSON.parse(row.record))
    const { recordHash, ...content } = record
    const fingerprint = (value: unknown) => createHash('sha256').update(canonicalDecisionJson(value)).digest('hex')
    if (row.version !== record.version || fingerprint(record.plan.context) !== contextKey
      || fingerprint(record.plan) !== record.planHash || fingerprint(content) !== recordHash) throw new EvidenceError('RECORD_HASH_MISMATCH')
    return record
  }

  listOutcomePlans(context: DecisionContext, limit = 10, offset = 0) {
    const key = this.outcomeContextKey(context)
    const page = z.strictObject({ limit: z.number().int().min(1).max(50), offset: z.number().int().min(0).max(100_000) }).parse({ limit, offset })
    const currentRow = this.database.prepare('SELECT version, record FROM outcome_plan_revisions WHERE context_key = ? ORDER BY version DESC LIMIT 1').get(key)
    const current = currentRow ? this.parseOutcomePlan(currentRow, key) : null
    const total = this.database.prepare('SELECT COUNT(*) AS total FROM outcome_plan_revisions WHERE context_key = ?').get(key)!.total as number
    if ((current?.version ?? 0) !== total) throw new EvidenceError('PLAN_HISTORY_INCOMPLETE')
    const revisions = this.database.prepare('SELECT version, record FROM outcome_plan_revisions WHERE context_key = ? ORDER BY version DESC LIMIT ? OFFSET ?')
      .all(key, page.limit, page.offset).map(row => this.parseOutcomePlan(row, key))
    return outcomePlanHistorySchema.parse({ context, currentVersion: current?.version ?? 0, current, revisions, page: { ...page, total, hasMore: page.offset + revisions.length < total } })
  }

  saveOutcomePlan(input: OutcomePlanSave) {
    const request = outcomePlanSaveSchema.parse(input)
    canonicalDecisionJson(request)
    const requestHash = createHash('sha256').update(canonicalDecisionJson(request)).digest('hex')
    return this.transaction(() => {
      const key = this.outcomeContextKey(request.plan.context)
      const prior = this.database.prepare('SELECT context_key, version, request_hash, record FROM outcome_plan_revisions WHERE request_id = ?').get(request.requestId)
      if (prior) {
        if (prior.context_key !== key || prior.request_hash !== requestHash) throw new EvidenceError('PLAN_REPLAY_CONFLICT')
        return { revision: this.parseOutcomePlan(prior, key), replayed: true }
      }
      this.outcomeContextKey(request.plan.context, true)
      const latest = this.listOutcomePlans(request.plan.context, 1).currentVersion
      if (request.expectedVersion !== latest) throw new EvidenceError('PLAN_VERSION_CONFLICT')
      if (latest >= 100_000) throw new EvidenceError('PLAN_VERSION_LIMIT')
      const record = {
        version: latest + 1, parentVersion: latest || null, recordedAt: new Date().toISOString(), changeReason: request.changeReason,
        authorIdentity: null, authority: 'local-draft' as const, plan: request.plan,
        planHash: createHash('sha256').update(canonicalDecisionJson(request.plan)).digest('hex'),
      }
      const revision = outcomePlanRevisionSchema.parse({ ...record, recordHash: createHash('sha256').update(canonicalDecisionJson(record)).digest('hex') })
      this.database.prepare('INSERT INTO outcome_plan_revisions (context_key, version, request_id, request_hash, record) VALUES (?, ?, ?, ?, ?)')
        .run(key, revision.version, request.requestId, requestHash, JSON.stringify(revision))
      return { revision, replayed: false }
    })
  }

  private initializePackImports(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS pack_imports (
        idempotency_key TEXT PRIMARY KEY, namespace TEXT NOT NULL UNIQUE,
        request_hash TEXT NOT NULL, record TEXT NOT NULL CHECK (json_valid(record))
      );
      CREATE TABLE IF NOT EXISTS pack_allocations (
        id TEXT PRIMARY KEY, import_key TEXT NOT NULL REFERENCES pack_imports(idempotency_key)
      );
    `)
    for (const table of ['pack_imports', 'pack_allocations']) {
      const key = table === 'pack_imports' ? 'idempotency_key' : 'id'
      this.database.exec(`
        CREATE TRIGGER IF NOT EXISTS ${table}_no_update BEFORE UPDATE ON ${table}
        BEGIN SELECT RAISE(ABORT, 'Pack lineage is immutable'); END;
        CREATE TRIGGER IF NOT EXISTS ${table}_no_delete BEFORE DELETE ON ${table}
        BEGIN SELECT RAISE(ABORT, 'Pack lineage is immutable'); END;
        CREATE TRIGGER IF NOT EXISTS ${table}_no_replace BEFORE INSERT ON ${table}
        WHEN EXISTS (SELECT 1 FROM ${table} WHERE ${key} = NEW.${key})
        BEGIN SELECT RAISE(ABORT, 'Pack lineage cannot be replaced'); END;
      `)
    }
  }

  private occupiedPackIds(): Set<string> {
    const ids = new Set(this.database.prepare('SELECT id FROM pack_allocations UNION SELECT id FROM process_revisions UNION SELECT id FROM blueprint_revisions').all().map(row => row.id as string))
    for (const row of this.database.prepare('SELECT snapshot FROM blueprint_revisions').all()) {
      const blueprint = JSON.parse(row.snapshot as string) as Blueprint
      for (const id of [...blueprint.nodes.map(node => node.id), ...blueprint.edges.map(edge => edge.id), ...blueprint.sources.map(source => source.id)]) ids.add(id)
    }
    return ids
  }

  private replayPack(idempotencyKey: string, requestHash: string): StoredPackImport | undefined {
    const row = this.database.prepare('SELECT request_hash, record FROM pack_imports WHERE idempotency_key = ?').get(idempotencyKey)
    if (!row) return undefined
    if (row.request_hash !== requestHash) throw new PackImportError('PACK_REPLAY_CONFLICT')
    const result = JSON.parse(row.record as string) as StoredPackImport
    validateProcessPack(result.pack)
    const owned = this.database.prepare('SELECT id FROM pack_allocations WHERE import_key = ? ORDER BY id').all(idempotencyKey).map(entry => entry.id as string)
    if (!isDeepStrictEqual(owned, allocatedPackIds(result.pack).sort())
      || result.pack.blueprints.some(blueprint => !isDeepStrictEqual(this.getBlueprintRevision(blueprint.id, 1)?.snapshot, blueprint))
      || result.pack.processes.some(entry => !isDeepStrictEqual(this.getProcessRevision(entry.process.id, 1)?.snapshot, entry.process))) throw new PackImportError('PACK_REPLAY_CONFLICT')
    return result
  }

  async importPack(content: string, options: { namespace: string; localOwner: string; idempotencyKey: string; requestHash: string }): Promise<{ result: StoredPackImport; replayed: boolean }> {
    return this.importWithDesigns(content, options)
  }

  async addManufacturingTemplate(industry: Starter = 'Manufacturing') {
    const invoice = getSeedBlueprints().find(b => b.id === 'invoice-exception-triage')!
    const profile = starters[industry]
    const pack = industry === 'Manufacturing' ? await invoiceStarter(invoice) :
      await adaptInvoiceStarter(invoice,{ title:profile.invoice, reviewer:'AP owner', metric:'Minutes per review' })
    if (industry !== 'Manufacturing') {
      const collection = pack.extensions[collectionKey]!
      collection.id = profile.collection
      collection.assets.process.purpose = profile.check
      collection.assets.skill.prompt += ' ' + profile.check
      pack.references[0].revision = 'Adapted invoice starter for ' + profile.label
    }
    const content = encodeProcessPack(industry === 'Manufacturing' ? pack :
      creditExport(pack,'Blueprint Composer contributors','Industry review guidance and collection identifier'))
    const namespace = 'mfg-' + randomUUID()
    const purchase = purchaseApproval(namespace + '-purchase', industry)
    let saved: CompanyTemplate | undefined
    await this.importWithDesigns(content, {
      namespace, localOwner: 'Accounts payable', idempotencyKey: namespace,
      requestHash: createHash('sha256').update(content).digest('hex'),
    }, imported => {
      const buying = this.saveStartingDesign(purchase)
      const billing = imported.pack.processes[0].process
      saved = this.saveCompanyTemplate({
        name: profile.template,
        items: [buying, billing].map(p => ({
          processId: p.id, processVersion: p.version, blueprintId: p.blueprintId, blueprintVersion: 1, required: true,
          ...(p.id===buying.id ? {requirements:{
            schema:'composer.requirements.v1', name:profile.process, version:1,
            rows:[
              {label:profile.demand,kind:'rule',setting:'organization',reason:'Identify the operating unit responsible for the request.'},
              {label:profile.approval,kind:'approval',setting:'procurement',reason:'Confirm who may approve the purchase under the company policy.'},
            ],
          }} : {}),
        })),
      })
    })
    if (!saved) throw new ProcessCatalogError('conflict')
    return saved
  }

  private async importWithDesigns(content: string,
    options: { namespace: string; localOwner: string; idempotencyKey: string; requestHash: string },
    afterImport?: (imported: StoredPackImport) => void) {
    identifierSchema.parse(options.idempotencyKey)
    z.string().regex(/^[a-f0-9]{64}$/).parse(options.requestHash)
    this.initializePackImports()
    const replay = this.transaction(() => this.replayPack(options.idempotencyKey, options.requestHash))
    if (replay) return { result: replay, replayed: true }
    const existingIds = this.transaction(() => [...this.occupiedPackIds()])
    let imported: StoredPackImport
    try {
      imported = await importProcessPack(content, { namespace: options.namespace, localOwner: options.localOwner, importedAt: new Date().toISOString(), existingIds, allowedClassifications: ['public', 'internal'] })
    } catch (error) {
      if (error instanceof PortableLimitError) throw error
      throw new PackImportError(error instanceof Error && error.message === 'Import ID collision; choose a new variant namespace.' ? 'PACK_COLLISION' : 'INVALID_PACK')
    }
    return this.transaction(()=>this.commitPack(imported,options,afterImport))
  }

  private commitPack(imported:StoredPackImport, options:{namespace:string;idempotencyKey:string;requestHash:string},
    afterImport?: (imported: StoredPackImport) => void) {
    for (const blueprint of imported.pack.blueprints) {
      if (!blueprintSchema.safeParse(blueprint).success || !validateBlueprint(blueprint).valid || hasUnsafeNarrative(blueprint) || blueprint.version !== 1 || blueprint.reviewStatus !== 'draft') throw new PackImportError('INVALID_PACK')
    }
    for (const entry of imported.pack.processes) {
      if (!managedProcessSchema.safeParse(entry.process).success || entry.process.version !== 1 || entry.process.workflows.length) throw new PackImportError('INVALID_PACK')
    }
    const replay = this.replayPack(options.idempotencyKey, options.requestHash)
    if (replay) return { result: replay, replayed: true }
    const occupied = this.occupiedPackIds()
    const allocated = allocatedPackIds(imported.pack)
    if (new Set(allocated).size !== allocated.length || allocated.some(id => occupied.has(id))
      || this.database.prepare('SELECT 1 FROM pack_imports WHERE namespace = ?').get(options.namespace)) throw new PackImportError('PACK_COLLISION')
    this.database.prepare('INSERT INTO pack_imports (idempotency_key, namespace, request_hash, record) VALUES (?, ?, ?, ?)')
      .run(options.idempotencyKey, options.namespace, options.requestHash, JSON.stringify(imported))
    for (const id of allocated) this.database.prepare('INSERT INTO pack_allocations (id, import_key) VALUES (?, ?)').run(id, options.idempotencyKey)
    for (const blueprint of imported.pack.blueprints) {
      this.database.prepare('INSERT INTO blueprints (id, model) VALUES (?, ?)').run(blueprint.id, JSON.stringify(blueprint))
      this.appendRevision('blueprint_revisions', blueprint, 'create', null, `Imported draft-only pack ${imported.pack.id}`)
    }
    for (const entry of imported.pack.processes) {
      this.database.prepare('INSERT INTO process_catalog (id, record) VALUES (?, ?)').run(entry.process.id, JSON.stringify(entry.process))
      this.appendRevision('process_revisions', entry.process, 'create', null, `Imported draft-only pack ${imported.pack.id}`)
    }
    afterImport?.(imported)
    return { result: imported, replayed: false }
  }

  modelCopies(){
    return this.database.prepare('SELECT record FROM model_copies ORDER BY rowid DESC').all()
      .map(row=>JSON.parse(row.record as string) as Receipt)
  }

  async originalExample(id:string){
    const row=this.database.prepare('SELECT content,record FROM model_copies WHERE id=?').get(z.uuid().parse(id))
    if(!row)throw new ProcessCatalogError('conflict')
    const content=row.content as string
    const receipt=JSON.parse(row.record as string) as Receipt
    if((await readExample(content)).digest!==receipt.example)throw new ProcessCatalogError('conflict')
    return {content}
  }

  private planModelCopy({input,example,scope}:Awaited<ReturnType<typeof resolveSelection>>):CopyPlan{
    const {companies,adoptions}=this.directory()
    const target=input.target
    const company='id' in target?companies.find(c=>c.id===target.id):undefined
    const name='name' in target?target.name:company?companyLabel(company):''
    const blocked:string[]=[]
    if('id' in target && company?.version!==target.version)blocked.push('Refresh the changed company before trying again.')
    if('name' in target && companies.some(c=>companyLabel(c).toLowerCase()===name.toLowerCase()))blocked.push('This company already exists. Select it or choose another name.')
    const previous=this.modelCopies().filter(c=>c.company===company?.id && c.source===example.source.model.source)
    if(previous.some(c=>c.digest!==example.source.digest))blocked.push('A different source revision already exists here. Compare it before adopting.')
    if(previous.some(c=>c.root===input.root))blocked.push('This selection already exists in this company.')
    const seen=new Set(previous.flatMap(c=>c.bindings.map(b=>b.object)))
    const reused=scope.items.filter(o=>seen.has(o.id)).map(o=>o.id)
    if(reused.length===scope.items.length)blocked.push('All selected objects are already mapped.')
    const local=adoptions.filter(a=>a.companyId===company?.id).map(a=>{
      const process=this.getProcess(a.processId)
      return {id:a.processId,name:process?.name,version:process?.version,blueprint:a.blueprintId,
        revision:this.getBlueprint(a.blueprintId)?.version}
    })
    const pack=example.source.sources[0]
    const matches=local.filter(p=>p.name?.trim().toLowerCase()===pack.pack.processes[0].process.name.trim().toLowerCase())
      .map(p=>p.name!)
    if(scope.process && (matches.length||previous.some(c=>c.process)))
      blocked.push('The invoice process already exists here. Open it to keep local changes.')
    const token=createHash('sha256').update(JSON.stringify({input,company,previous,local,scope})).digest('hex')
    const inputs=scope.items.some(o=>o.kind==='core')?pack.collection.assets.company.inputs:[]
    return {...scope,target:name,token,reused,blocked,matches,inputs}
  }

  async previewModel(value:unknown){
    const request=await resolveSelection(value)
    return this.transaction(()=>this.planModelCopy(request))
  }

  async adoptModel(value:unknown){
    const confirmed=confirmation.parse(value)
    const request=await resolveSelection(confirmed.selection)
    const {input,example,scope}=request
    const target=input.target
    const proposed='id' in target?target.id:randomUUID()
    const draft=scope.process?await draftModel(example.source,randomUUID(),proposed,'Company draft',input.owner):undefined
    if(draft)this.initializePackImports()
    return this.transaction(()=>{
      const plan=this.planModelCopy(request)
      if(plan.blocked.length || plan.token!==confirmed.token)throw new ProcessCatalogError('conflict')
      const company='id' in target?target.id:this.saveCompany({name:target.name,entity:'',version:1}).id
      const previous=this.modelCopies().filter(c=>c.company===company && c.source===example.source.model.source)
      const mapped=new Map(previous.flatMap(c=>c.bindings.map(b=>[b.object,b] as const)))
      const bindings:Binding[]=scope.items.map(o=>mapped.get(o.id)??{
        object:o.id,name:o.id==='summit'?plan.target:o.name,kind:o.kind,revision:1,
        local:o.id==='summit'?company:draft?.local.bindings.find(b=>b.object===o.id)?.local??'item-'+randomUUID(),
      })
      let saved:ManagedProcess|undefined
      if(draft){
        const imported=draft.drafts[0]
        const namespace=imported.pack.id.replace(/-pack$/,'')
        const result=this.commitPack(imported,{namespace,idempotencyKey:namespace,requestHash:plan.token})
        if(result.replayed)throw new ProcessCatalogError('conflict')
        const p=imported.pack.processes[0].process
        saved=this.adoptFromSource({
          processId:p.id,processVersion:p.version,blueprintVersion:1,companyId:company,companyVersion:'id' in target?target.version:1,
          owner:input.owner,reviewer:input.reviewer,today:'',changes:'',
          metric:p.outcome.metric,direction:p.outcome.direction,goal:p.outcome.description,
        })
        const slots=example.source.model.collections[0].slots
        bindings.find(b=>b.object===slots.process)!.local=saved.id
        bindings.find(b=>b.object===slots.workflow)!.local=saved.blueprintId
      }
      const receipt:Receipt={id:randomUUID(),company,root:input.root,source:example.source.model.source,
        revision:example.source.model.revision,digest:example.source.digest,example:example.digest,
        bindings,owner:input.owner,reviewer:input.reviewer,connector:input.connector,process:saved?.id}
      this.database.prepare('INSERT INTO model_copies VALUES (?,?,?,?,?,?)')
        .run(receipt.id,company,receipt.source,input.root,JSON.stringify(receipt),input.content)
      return receipt
    })
  }

  async exportCompanyFile(value:unknown) {
    const {id,author,changes} = z.strictObject({
      id:z.uuid(),author:z.string().trim().min(1).max(160),changes:z.string().trim().min(1).max(200),
    }).parse(value)
    const template = this.companyTemplates().find(t=>t.id===id)
    if (!template) throw new ProcessCatalogError('conflict')
    const origins = this.blueprintOrigins()
    const designs = await Promise.all(template.items.map(async item=>{
      const p = this.sharedSource(item)
      const b = this.getBlueprint(item.blueprintId)!
      let origin = origins[b.id]
      const seed = getSeedBlueprints().find(s=>s.id===b.id)
      if (!origin && seed) {
        const base = await libraryPack(seed,true)
        origin = originFor(base,'sha256:'+createHash('sha256').update(encodeProcessPack(base)).digest('hex'))
      }
      const pack = await libraryPack(b,false,origin,p.outcome)
      const process = pack.processes[0].process
      process.businessArea = p.businessArea
      process.name = p.name
      process.outcome = p.outcome
      return {required:item.required,requirements:item.requirements,pack:creditExport(pack,author,changes)}
    }))
    return readCompanyFile(JSON.stringify({format:companyFormat,name:template.name,designs,finance:template.finance}))
  }

  async importCompanyFile(value:unknown) {
    const {content,name,owners} = companyImport.parse(value)
    const file = readCompanyFile(content)
    if (owners.length !== file.designs.length) throw new ProcessCatalogError('conflict')
    this.initializePackImports()
    const existingIds = [...this.occupiedPackIds()]
    const drafts = await Promise.all(file.designs.map(async ({required,pack,requirements},i)=>{
      const namespace = 'ct-'+randomUUID()
      const text = encodeProcessPack(pack)
      const imported = await importProcessPack(text,{namespace,localOwner:owners[i],existingIds,
        importedAt:new Date().toISOString(),allowedClassifications:['public']})
      return {required,requirements,imported,namespace,requestHash:createHash('sha256').update(text).digest('hex')}
    }))
    return this.transaction(()=>{
      const items = drafts.map(({required,requirements,imported,namespace,requestHash})=>{
        const result = this.commitPack(imported,{namespace,idempotencyKey:namespace,requestHash})
        if (result.replayed) throw new ProcessCatalogError('conflict')
        const process = imported.pack.processes[0].process
        return {required,processId:process.id,blueprintId:process.blueprintId,processVersion:1,blueprintVersion:1,...(requirements ? {requirements} : {})}
      })
      return this.insertTemplate(companyTemplate.parse({id:randomUUID(),name,items,
        ...(file.finance ? {finance:file.finance} : {})}))
    })
  }

  revertBlueprint(id: string, value: unknown): Blueprint {
    const parsed = revertRequestSchema.safeParse(value)
    if (!parsed.success) throw new ApiError('INVALID_BLUEPRINT')
    const request = parsed.data
    return this.transaction(() => {
      const original = this.getBlueprint(id)
      if (!original) throw new ApiError('NOT_FOUND')
      if (original.version !== request.expectedCurrentVersion) throw new ApiError('VERSION_CONFLICT')
      const target = this.getBlueprintRevision(id, request.targetVersion)
      if (!target) throw new ApiError('NOT_FOUND')
      if (target.snapshot.createdAt !== original.createdAt || target.snapshot.generator !== original.generator || !isDeepStrictEqual(target.snapshot.sources, original.sources)) {
        throw new ApiError('IMMUTABLE_BLUEPRINT')
      }
      const saved: Blueprint = { ...target.snapshot, version: original.version + 1, reviewStatus: 'draft' }
      if (!validateBlueprint(saved).valid) throw new ApiError('INVALID_BLUEPRINT')
      this.database.prepare('UPDATE blueprints SET model = ? WHERE id = ?').run(JSON.stringify(saved), saved.id)
      this.appendRevision('blueprint_revisions', saved, 'revert', original.version, request.changeReason, target.version)
      return saved
    })
  }

  revertProcess(id: string, value: unknown): ManagedProcess {
    const parsed = revertRequestSchema.safeParse(value)
    if (!parsed.success) throw new ProcessCatalogError('invalid')
    const request = parsed.data
    return this.transaction(() => {
      const original = this.getProcess(id)
      if (!original) throw new ApiError('NOT_FOUND')
      if (original.version !== request.expectedCurrentVersion) throw new ProcessCatalogError('conflict')
      const target = this.getProcessRevision(id, request.targetVersion)
      if (!target) throw new ApiError('NOT_FOUND')
      const restored = managedProcessSchema.safeParse(target.snapshot)
      if (!restored.success) throw new ProcessCatalogError('invalid')
      const previousLinks = new Map((original.blueprintId === restored.data.blueprintId ? original.workflows : [])
        .map(workflow => [workflowKey(workflow.url), workflow]))
      const input: ManagedProcess = {
        ...restored.data, version: original.version,
        workflows: restored.data.workflows.map(workflow => isDeepStrictEqual(workflow, previousLinks.get(workflowKey(workflow.url)))
          ? workflow
          : { ...workflow, verification: 'user-linked', lifecycle: 'unknown' }),
      }
      return this.persistProcess(input, target.version, request.changeReason)
    })
  }

  private coverReports(company:string) {
    return this.database.prepare(`SELECT sequence,record FROM approval_cover WHERE sequence IN (
      SELECT MAX(sequence) FROM approval_cover WHERE company=? GROUP BY process,blueprint,role
    ) ORDER BY sequence`).all(company).map(row=>({
      ...coverReport.parse(JSON.parse(String(row.record))),sequence:Number(row.sequence),
    }))
  }

  reportApprovalCover(value:unknown) {
    const input=coverChange.parse(value)
    return this.transaction(()=>{
      const view=this.companyDesign(input.company)
      const p=view.current.processes.find(p=>p.id===input.process)
      const b=this.getBlueprint(input.blueprint)
      const step=b?.nodes.find(n=>n.id===input.step && n.kind==='approval')
      if(!p || !b || !step || missingOwner(step.lane) || view.current.company.version!==input.companyVersion ||
        p.version!==input.processVersion || p.blueprint!==b.id || b.version!==input.revision)
        throw new ApiError('VERSION_CONFLICT')
      const role=roleKey(step.lane)
      const last=coverage(view.coverReports,input.company,p.id,b.id).get(role)
      if(input.previous!==(last?.sequence ?? 0) || last?.away===input.away)
        throw new ApiError('VERSION_CONFLICT')
      const report=coverReport.parse({...input,role:step.lane,recorded:new Date().toISOString()})
      const row=this.database.prepare('INSERT INTO approval_cover(company,process,blueprint,role,record) VALUES (?,?,?,?,?)')
        .run(input.company,p.id,b.id,role,JSON.stringify(report))
      return {...report,sequence:Number(row.lastInsertRowid)}
    })
  }

  ownerFlags(view:CompanyView) {
    return this.database.prepare('SELECT record FROM clash_follow_up WHERE company=?')
      .all(view.current.company.id).map(row=>ownerFlag.parse(JSON.parse(String(row.record))))
      .filter(flag=>applies(flag,view))
  }

  flagClash(value:unknown) {
    const input=clashTarget.parse(value)
    return this.transaction(()=>{
      const view=this.companyDesign(input.company)
      const p=view.current.processes.find(p=>p.id===input.process)
      const b=this.getBlueprint(input.blueprint)
      if(!p || !b || p.version!==input.processVersion || p.blueprint!==b.id || b.version!==input.revision)
        throw new ApiError('VERSION_CONFLICT')
      let owner=p.owner
      if(input.policy){
        const rule=invoiceDesignCheck(view,input.company,p.id,b.version)
        if(input.absence || rule?.status!=='clash' || rule.saved.version!==input.policy || rule.step?.id!==input.step)
          throw new ApiError('VERSION_CONFLICT')
        owner=rule.saved.draft.owner
      }else if(!approvalRoles(b,coverage(view.coverReports,input.company,p.id,b.id)).conflicts
        .some(c=>c.approval.id===input.step && c.absence?.sequence===input.absence)){
        throw new ApiError('VERSION_CONFLICT')
      }
      if(missingOwner(owner))throw new ApiError('VERSION_CONFLICT')
      const flag=ownerFlag.parse({...input,owner,recorded:new Date().toISOString()})
      const key=JSON.stringify(input)
      this.database.prepare('INSERT INTO clash_follow_up VALUES (?,?,?) ON CONFLICT(company,target) DO NOTHING')
        .run(input.company,key,JSON.stringify(flag))
      const row=this.database.prepare('SELECT record FROM clash_follow_up WHERE company=? AND target=?').get(input.company,key)
      return ownerFlag.parse(JSON.parse(String(row!.record)))
    })
  }

  saveApprovalRole(value:unknown) {
    const version=z.int().positive()
    const input=z.strictObject({
      company:z.uuid(),companyVersion:version,process:identifierSchema,processVersion:version,
      blueprint:identifierSchema,revision:version,step:z.string().min(1).max(200),role:z.string().trim().min(1).max(200),absence:version.optional(),
    }).parse(value)
    return this.transaction(()=>{
      const directory=this.directory()
      const adoption=directory.adoptions.find(a=>a.processId===input.process)
      const p=this.getProcess(input.process)
      const design=this.getBlueprint(input.blueprint)
      const cover=coverage(this.coverReports(input.company),input.company,input.process,input.blueprint)
      if(!p || !design || !adoption || adoption.companyId!==input.company ||
        !directory.companies.some(c=>c.id===input.company && c.version===input.companyVersion) ||
        adoption.blueprintId!==design.id || p.blueprintId!==design.id ||
        p.version!==input.processVersion || design.version!==input.revision ||
        this.listProcesses().some(other=>other.id!==p.id && other.blueprintId===design.id) ||
        !approvalRoles(design,cover).conflicts.some(c=>c.approval.id===input.step && c.absence?.sequence===input.absence))
        throw new ApiError('VERSION_CONFLICT')
      const draft=changeReviewer(design,input.step,input.role,cover)
      if(!draft || !blueprintSchema.safeParse(draft).success || hasUnsafeNarrative(draft))
        throw new ApiError('INVALID_BLUEPRINT')
      return this.saveEditedBlueprint(draft)
    })
  }

  checkStudioDesign(processId:string) {
    const process=this.getProcess(processId)
    const design=process && this.getBlueprint(process.blueprintId)
    if(!design)throw new ApiError('VERSION_CONFLICT')
    const company=this.directory().adoptions.find(a=>a.processId===processId)?.companyId
    const roles=approvalRoles(design,company?coverage(this.coverReports(company),company,processId,design.id):undefined)
    if(roles.conflicts.length)throw new ApiError('STUDIO_APPROVAL_CONFLICT')
    if(roles.unknown)throw new ApiError('STUDIO_APPROVAL_UNKNOWN')
    this.checkCompanyPriceRule(processId)
  }

  checkCompanyPriceRule(processId:string) {
    const adoption = this.directory().adoptions.find(a=>a.processId===processId)
    if(!adoption || invoicePolicy(adoption.sourceId)===undefined) return
    const view = this.companyDesign(adoption.companyId)
    const process = view.current.processes.find(p=>p.id===processId)
    if(!process) throw new ApiError('VERSION_CONFLICT')
    const rule = checkPriceRule(process,view.history[0]?.draft ?? {})
    if(rule?.blocked) throw new DetailedApiError('INVALID_STUDIO_DRAFT',
      rule.message+' Review the linked invoice requirement in Company model → Business Core before creating a Studio draft.')
  }

  studioPlan(...args: Parameters<typeof buildStudioDraftPlan>) {
    const [process, blueprint, options] = args
    const adoption = this.directory().adoptions.find(a => a.processId === process.id)
    if (!adoption || invoicePolicy(adoption.sourceId) === undefined) return buildMappedStudioPlan(...args)
    return this.adoptedInvoicePlan(adoption,process,blueprint,options)
  }

  private adoptedInvoicePlan(adoption:Adoption,...args: Parameters<typeof buildStudioDraftPlan>) {
    const [process,blueprint,options]=args
    const source = this.getProcessRevision(adoption.sourceId, adoption.sourceVersion)?.snapshot
    const base = this.getBlueprintRevision(adoption.baseId, adoption.baseVersion)?.snapshot
    if (!source || !base || source.blueprintId !== base.id || adoption.blueprintId !== blueprint.id ||
        process.blueprintId !== blueprint.id || !isDeepStrictEqual(
          { ...blueprint, version: 1 }, localBlueprint(base, blueprint.id, blueprint.createdAt),
        )) throw new Error('Restore the adopted invoice steps before validating this policy.')
    return companyInvoicePlan(source, base, process, blueprint, options)
  }

  private companySampleHistory(company:string,seed?:number) {
    const saved:SampleReceipt[]=[]
    const unavailable:number[]=[]
    let previous:ReturnType<typeof readExamples>|undefined
    const positive=z.number().int().positive()
    const schema=z.object({
      company:z.literal(company),companyVersion:positive,process:z.string().min(1),processVersion:positive,
      blueprint:z.string().min(1),revision:positive,format:z.string(),config:z.unknown(),time:z.string().datetime(),
    }).strict()
    for(const row of this.database.prepare('SELECT seed,receipt,pack FROM company_invoice_samples WHERE company=? ORDER BY rowid DESC').iterate(company)){
      try {
        const receipt=schema.parse(JSON.parse(String(row.receipt)))
        const pack=readExamples(String(row.pack))
        if(row.seed!==pack.config.seed || receipt.format!==pack.format || !isDeepStrictEqual(receipt.config,pack.config) ||
          this.getProcessRevision(receipt.process,receipt.processVersion)?.snapshot.blueprintId!==receipt.blueprint ||
          !this.getBlueprintRevision(receipt.blueprint,receipt.revision)) throw Error('Inconsistent local sample')
        saved.push({...receipt,config:pack.config})
        if(row.seed===seed) previous=pack
      } catch {
        // A damaged entry still owns its seed. Never regenerate it from the receipt alone.
        unavailable.push(Number(row.seed))
      }
    }
    return {saved,unavailable,previous}
  }

  companyExamples(value:unknown):SampleReview {
    const positive=z.number().int().positive()
    const input=z.object({
      company:z.string(),process:z.string(),processVersion:positive,blueprint:z.string(),revision:positive,
      pack:z.string().max(64000),confirmCompanyVersion:positive.optional(),
    }).strict().parse(value)
    const pack=readExamples(input.pack)
    const seed=pack.config.seed
    return this.transaction(()=>{
      const {companies,adoptions}=this.directory()
      const company=companies.find(c=>c.id===input.company)
      const p=this.getProcess(input.process)
      const b=this.getBlueprint(input.blueprint)
      if(!company || !p || !b || p.version!==input.processVersion || p.blueprintId!==b.id ||
        b.version!==input.revision || !adoptions.some(a=>a.companyId===company.id && a.processId===p.id && a.blueprintId===b.id) ||
        (input.confirmCompanyVersion!==undefined && company.version!==input.confirmCompanyVersion))
        throw new ApiError('VERSION_CONFLICT')
      const collection=this.blueprintOrigins()[b.id]?.collection
      if(!invoiceRoles(b,collection)){
        const last=this.getBlueprintRevision(b.id,b.version)
        const parent=last?.parentVersion && this.getBlueprintRevision(b.id,last.parentVersion)
        if(!last?.changeReason.startsWith('Owner review recorded · Prevention · ') ||
          !parent || !invoiceRoles(parent.snapshot,collection)) throw new ApiError('VERSION_CONFLICT')
      }
      const {saved,unavailable,previous}=this.companySampleHistory(company.id,seed)
      const blocked=unavailable.includes(seed)
      const diff=compareSamples(pack,previous)
      let existing=saved.find(item=>item.config.seed===seed)
      if(input.confirmCompanyVersion!==undefined){
        if(blocked || (previous && JSON.stringify(previous)!==JSON.stringify(pack))) throw new ApiError('VERSION_CONFLICT')
        if(!existing){
          existing={company:company.id,companyVersion:company.version,process:p.id,processVersion:p.version,
            blueprint:b.id,revision:b.version,format:pack.format,config:pack.config,time:new Date().toISOString()}
          this.database.prepare('INSERT INTO company_invoice_samples (company,seed,receipt,pack) VALUES (?,?,?,?)')
            .run(company.id,seed,JSON.stringify(existing),JSON.stringify(pack))
          saved.unshift(existing)
        }
      }
      return {label:companyLabel(company),companyVersion:company.version,...diff,added:blocked?0:diff.added,saved,existing,unavailable}
    })
  }

  invoiceTrials(company:string,process:string):Trial[] {
    return this.database.prepare('SELECT record FROM invoice_trials WHERE company=? AND process=? ORDER BY rowid DESC')
      .all(company,process).map(row=>JSON.parse(String(row.record)) as Trial)
  }

  saveInvoiceTrial(value:unknown) {
    const input = trialInput.parse(value)
    return this.transaction(()=>{
      const view = this.companyDesign(input.company)
      const latest = view.history[0]
      const p = view.current.processes.find(p=>p.id===input.process)
      const record = this.getProcess(input.process)
      const adoption = this.directory().adoptions.find(a=>a.processId===input.process && a.companyId===input.company)
      const history = this.invoiceTrials(input.company,input.process)
      const original = history.find(item=>item.id===input.retry)
      if (!p?.priceRule || !record || !adoption || p.drift || latest?.version!==input.version ||
          latest.fingerprint!==view.fingerprint || input.fingerprint!==view.fingerprint ||
          (history[0]?.id ?? null)!==input.previous ||
          (input.retry && (!original || original.expected!==input.expected || original.scenario!==trialCase)))
        throw new ApiError('VERSION_CONFLICT')
      const price = checkPriceRule(p,latest.draft)
      const links = latest.draft.requirements?.filter(r=>r.process===p.id && r.setting==='tolerance')
      if (!price?.linked || !price.points || ![100,200].includes(price.points) || links?.length!==1 ||
          links[0].step!=='step-4' || !currentStep([p],links[0])) throw new ApiError('VERSION_CONFLICT')
      const plan = this.studioPlan(record,this.getBlueprint(p.blueprint)!,{includeDecisions:true})
      if (plan.decisions?.length!==1 || plan.decisions[0].sourceNodeId!==links[0].step ||
          plan.decisions[0].rule!==(p.priceRule===1?'invoice-line-strict-v1':'invoice-line-v1'))
        throw new ApiError('VERSION_CONFLICT')
      const result = trialResult(p.priceRule).route
      if (input.action==='Accept local result' && result!==input.expected) throw new ApiError('VERSION_CONFLICT')
      const trial:Trial = {...input,id:randomUUID(),time:new Date().toISOString(),scenario:trialCase,
        blueprint:p.blueprint,revision:p.revision,processVersion:p.version,step:links[0].step,
        source:adoption.sourceId,sourceVersion:adoption.sourceVersion,
        percent:p.priceRule,companyPercent:price.points/100,result}
      this.database.prepare('INSERT INTO invoice_trials (id,company,process,record) VALUES (?,?,?,?)')
        .run(trial.id,trial.company,trial.process,JSON.stringify(trial))
      return this.invoiceTrials(input.company,input.process)
    })
  }

  // Include both shared variants. Detect even an accidental side effect during
  // persistence, before the outer transaction commits. Never return peer records.
  private invoicePeers(company:string) {
    const {companies,adoptions}=this.directory()
    const latest=this.database.prepare('SELECT data FROM company_designs WHERE company=? ORDER BY revision DESC LIMIT 1')
    const run=simulateTolerance('1%','2%')!
    return adoptions.filter(a=>a.companyId!==company && invoicePolicy(a.sourceId)!==undefined)
      .sort((a,b)=>a.processId.localeCompare(b.processId)).map(link=>{
        const profile=companies.find(c=>c.id===link.companyId)
        const process=this.getProcess(link.processId)
        const blueprint=this.getBlueprint(link.blueprintId)
        const design=latest.get(link.companyId)?.data
        const label=profile?companyLabel(profile):'Unavailable company'
        const row={label,version:blueprint?.version}
        const snapshot={link,profile,process,blueprint,design}
        if (!profile || !process || !blueprint) return {snapshot,row}
        try {
          const rule=this.adoptedInvoicePlan(link,process,blueprint,{includeDecisions:true}).decisions?.[0]?.rule
          const percent=rule==='invoice-line-strict-v1'?1:rule==='invoice-line-v1'?2:undefined
          if (!run.broken && percent && percent===(invoicePolicy(link.sourceId)?1:2)) {
            const routes=run.rows.map(test=>percent===1?test.previous.route:test.next.route)
            const first=run.rows.findIndex(test=>test.title==='$101.50 invoice')
            return {snapshot,row:{...row,percent,route:routes[first]},routes}
          }
        } catch {
          // A customized peer is protected from edits even when its rule cannot be compiled.
        }
        return {snapshot,row}
      })
  }

  invoiceSwitchReports(company:string,process:string):SwitchReport[] {
    if(!this.directory().adoptions.some(a=>a.companyId===company && a.processId===process)) return []
    return this.database.prepare('SELECT report FROM invoice_switch_reports WHERE company=? AND process=? ORDER BY revision DESC')
      .all(company,process).map(row=>JSON.parse(String(row.report)) as SwitchReport)
  }

  invoiceSwitchFailures(company:string,process:string):SwitchFailure[] {
    if(!this.directory().adoptions.some(a=>a.companyId===company && a.processId===process))return []
    return this.database.prepare('SELECT report FROM invoice_switch_failures WHERE company=? AND process=? ORDER BY id DESC')
      .all(company,process).map(row=>JSON.parse(String(row.report)) as SwitchFailure)
  }

  alignInvoice(source:string, input:{company:string;version:number;fingerprint:string;process:string;percent:1|2}) {
    try {
      return this.commitInvoiceSwitch(source,input)
    } catch(error) {
      // The inner transaction has rolled back. No proposed revision exists.
      if(error instanceof SwitchCheckError){
        this.database.prepare('INSERT INTO invoice_switch_failures (company,process,report) VALUES (?,?,?)')
          .run(input.company,input.process,JSON.stringify(error.failure))
      }
      throw error
    }
  }

  private commitInvoiceSwitch(source:string,input:{company:string;version:number;fingerprint:string;process:string;percent:1|2}) {
    return this.transaction(()=>{
      const view = this.companyDesign(input.company)
      const latest = view.history[0]
      const local = view.current.processes.find(p=>p.id===input.process)
      const directory = this.directory()
      const link = directory.adoptions.find(a=>a.processId===input.process && a.companyId===input.company)
      const record = this.getProcess(input.process)
      const previous = record && this.getBlueprint(record.blueprintId)
      if (view.priceSwitchBlocks?.[input.process] || !latest || latest.version!==input.version || latest.fingerprint!==view.fingerprint ||
          view.fingerprint!==input.fingerprint || !local?.priceRule || local.drift || !link || link.template ||
          !record || !previous || record.workflows.length || this.listStudioDraftJobs(record.id,1).total ||
          this.listProcesses().some(p=>p.id!==record.id && p.blueprintId===record.blueprintId) ||
          latest.draft.requirements?.some(r=>!currentStep(view.current.processes,r)))
        throw new ApiError('VERSION_CONFLICT')
      const rule = checkPriceRule(local,latest.draft)
      if (!rule?.currentInvoiceStep || !rule.blocked || rule.points!==input.percent*100 || input.percent===local.priceRule)
        throw new ApiError('VERSION_CONFLICT')

      // Both sides must compile from the reviewed SOP. Never overwrite customized nodes.
      const prior=this.studioPlan(record,previous,{includeDecisions:true})
      const sample=simulateTolerance(local.priceRule+'%',input.percent+'%')
      if (!sample || sample.broken || prior.decisions?.[0]?.rule!==(local.priceRule===1?'invoice-line-strict-v1':'invoice-line-v1'))
        throw new ApiError('VERSION_CONFLICT')
      const protectedPeers=this.invoicePeers(input.company)
      const targetId = invoicePilot(source,undefined,undefined,input.percent===1).process.id
      if(directory.adoptions.some(a=>a.companyId===input.company && a.sourceId===targetId))
        throw new ApiError('VERSION_CONFLICT')
      const target = this.invoiceAlternative(source,local.priceRule===1,link.sourceVersion,link.baseVersion,
        this.getProcess(targetId)?.version ?? 0)
      if(target.process.id!==targetId) throw new ApiError('VERSION_CONFLICT')
      const revised = this.saveEditedBlueprint({
        ...localBlueprint(target.blueprint,previous.id,previous.createdAt),version:previous.version,
      })
      const next = {...link,sourceId:targetId,sourceVersion:target.process.version,
        baseId:target.blueprint.id,baseVersion:target.blueprint.version}
      this.database.prepare('UPDATE company_adoptions SET source=?, record=? WHERE id=? AND company=? AND source=?')
        .run(targetId,JSON.stringify(next),record.id,input.company,link.sourceId)
      const process = this.persistProcess({...record,name:target.process.name},null,
        'Invoice policy '+link.sourceId+' v'+link.sourceVersion+' to '+targetId+' v'+next.sourceVersion)
      const updatedPlan=this.studioPlan(process,revised,{includeDecisions:true})
      if (updatedPlan.decisions?.[0]?.rule!==(input.percent===1?'invoice-line-strict-v1':'invoice-line-v1'))
        throw new ApiError('VERSION_CONFLICT')
      // Exercise the emitted branches inside the transaction. A mismatch
      // rolls back the switch and cannot generate a passing history entry.
      for(const [plan,side] of [[prior,'expectedBefore'],[updatedPlan,'expected']] as const){
        try {
          checkInvoiceDecision(compiledInvoiceDecision(plan),sample.rows,side)
        } catch(error) {
          const test=error instanceof InvoiceCaseError ? error : undefined
          throw new SwitchCheckError({
            time:new Date().toISOString(),suite:'invoice-branches/1',
            design:latest.version,process:record.version,revision:previous.version,
            before:sample.source,proposed:sample.draft,side:side==='expectedBefore'?'Current':'Proposed',
            result:test?.mismatch?'Route mismatch':'Check incomplete',example:test?.example,expected:test?.expected,
          })
        }
      }
      const requirements = latest.draft.requirements!.map(r=>{
        if(r.process!==process.id) return r
        const step = revised.nodes.find(n=>n.id===r.step)
        if(!step || step.kind!==previous.nodes.find(n=>n.id===r.step)?.kind) throw new ApiError('VERSION_CONFLICT')
        return {...r,label:step.label,revision:revised.version}
      })
      const saved = this.saveCompanyDesign({company:input.company,previous:latest.version,reviewed:false,
        fingerprint:this.companyDesign(input.company).fingerprint,draft:{...latest.draft,requirements}})
      this.checkCompanyPriceRule(process.id)
      if (!isDeepStrictEqual(protectedPeers,this.invoicePeers(input.company))) throw new ApiError('VERSION_CONFLICT')
      const report:SwitchReport={
        suite:'invoice-tolerance/1',compiled:'invoice-branches/1',time:new Date().toISOString(),owner:record.ownerRole,blueprint:previous.id,
        before:{design:latest.version,process:record.version,revision:previous.version,percent:sample.source},
        after:{design:saved.history[0].version,process:process.version,revision:revised.version,percent:sample.draft},
        peers:protectedPeers.length,unverified:protectedPeers.filter(p=>!('route' in p.row)).length,
        rows:sample.rows,changed:sample.changed,
      }
      this.database.prepare('INSERT INTO invoice_switch_reports (company,process,revision,report) VALUES (?,?,?,?)')
        .run(input.company,process.id,revised.version,JSON.stringify(report))
      return {...saved,isolation:{process:process.id,cases:sample.rows.length,changed:sample.changed,peers:protectedPeers.map(p=>p.row)}}
    })
  }

  invoiceAlternative(source:string, strict:boolean, version:number, blueprintVersion:number, targetVersion:number) {
    return this.transaction(()=>{
      const current=invoicePilot(source,undefined,undefined,strict)
      const target=invoicePilot(source,undefined,undefined,!strict)
      const process=this.getProcess(current.process.id)
      const blueprint=this.getBlueprint(current.blueprint.id)
      const other=this.getProcess(target.process.id)
      const design=this.getBlueprint(target.blueprint.id)
      if(!process||!blueprint||process.version!==version||blueprint.version!==blueprintVersion||
        (other?.version??0)!==targetVersion||!!other!==!!design||
        this.directory().adoptions.some(a=>[current.process.id,target.process.id].includes(a.processId)))
        throw new ApiError('VERSION_CONFLICT')
      try {
        buildMappedStudioPlan(process,blueprint,{includeDecisions:true})
        if(other&&design)buildMappedStudioPlan(other,design,{includeDecisions:true})
      } catch {throw new ApiError('VERSION_CONFLICT')}
      if(other&&design)return {process:other,blueprint:design}
      const saved=this.saveEditedBlueprint(target.blueprint)
      return {process:this.saveProcess(target.process),blueprint:saved}
    })
  }

  workflowMapIndex(company:string) {
    if(!z.uuid().safeParse(company).success || !this.directory().companies.some(c=>c.id===company))
      throw new ProcessCatalogError('invalid')
    const latest=this.database.prepare(`
      SELECT process,workflow,record FROM workflow_baselines WHERE rowid IN
      (SELECT max(rowid) FROM workflow_baselines WHERE company=? GROUP BY process,workflow)
    `).iterate(company)
    return Array.from(latest,row=>{
      const {target,map}=baseline.parse(JSON.parse(String(row.record)))
      if(target.company!==company || target.process!==row.process || target.environmentId+'/'+target.workflowId!==row.workflow)
        throw new ProcessCatalogError('conflict')
      return mapSummary.parse({target,checkedAt:map.start.checkedAt,steps:map.steps.length})
    })
  }

  workflowBaselines(value:unknown, requireCurrent=false) {
    const parsed=baselineTarget.safeParse(value)
    if(!parsed.success)throw new ProcessCatalogError('invalid')
    const t=parsed.data
    const directory=this.directory()
    const p=this.getProcess(t.process)
    const key=t.environmentId+'/'+t.workflowId
    const link=p?.workflows.find(w=>workflowKey(w.url)===key)
    if(!p || !link || link.linkedAt!==t.linkedAt || p.version!==t.processVersion ||
      p.blueprintId!==t.blueprint || this.getBlueprint(t.blueprint)?.version!==t.blueprintVersion ||
      (requireCurrent && link.blueprintVersion!==t.blueprintVersion) ||
      !directory.companies.some(c=>c.id===t.company && c.version===t.companyVersion) ||
      !directory.adoptions.some(a=>a.processId===p.id && a.companyId===t.company && a.blueprintId===t.blueprint))
      throw new ProcessCatalogError('conflict')
    return this.database.prepare('SELECT record FROM workflow_baselines WHERE company=? AND process=? AND workflow=? ORDER BY rowid DESC')
      .all(t.company,t.process,key).map(row=>{
        const entry=baseline.parse(JSON.parse(String(row.record)))
        const saved=entry.target
        if(saved.company!==t.company || saved.process!==t.process || saved.blueprint!==t.blueprint ||
          saved.workflowId!==t.workflowId || saved.environmentId!==t.environmentId || saved.linkedAt!==t.linkedAt)
          throw new ProcessCatalogError('conflict')
        return entry
      })
  }

  saveWorkflowBaseline(target:BaselineTarget,map:CurrentState,previous:string|null) {
    return this.transaction(()=>{
      const history=this.workflowBaselines(target,true)
      if((history[0]?.id ?? null)!==previous || history.length>=10 ||
        target.environmentId!==map.environmentId || target.workflowId!==map.workflowId)throw new ProcessCatalogError('conflict')
      const row=baseline.parse({id:randomUUID(),savedAt:new Date().toISOString(),target,map})
      this.database.prepare('INSERT INTO workflow_baselines VALUES (?,?,?,?,?)')
        .run(row.id,target.company,target.process,target.environmentId+'/'+target.workflowId,JSON.stringify(row))
      return row
    })
  }

  reviewMapHandoff(input:unknown) {
    const parsed=editHandoff.safeParse(input)
    if(!parsed.success)throw new ProcessCatalogError('invalid')
    const {target,latest,revision,step,value}=parsed.data
    return this.transaction(()=>{
      const head=this.workflowBaselines(target,true)[0]
      if(!head || head.id!==latest || (head.review?.revision ?? 0)!==revision ||
        head.target.processVersion!==target.processVersion || head.target.blueprintVersion!==target.blueprintVersion ||
        head.target.companyVersion!==target.companyVersion || !head.map.steps.some(s=>s.id===step))
        throw new ProcessCatalogError('conflict')
      const items=(head.review?.items ?? []).filter(i=>i.step!==step)
      if(value)items.push({...value,step,recordedAt:new Date().toISOString()})
      else if(items.length===(head.review?.items.length ?? 0))throw new ProcessCatalogError('invalid')
      const updated=baseline.parse({...head,review:{revision:revision+1,items}})
      this.database.prepare('UPDATE workflow_baselines SET record=? WHERE id=? AND company=? AND process=? AND workflow=?')
        .run(JSON.stringify(updated),latest,target.company,target.process,target.environmentId+'/'+target.workflowId)
      return updated
    })
  }

  forgetWorkflowBaselines(target:BaselineTarget,latest:string,revision=0) {
    this.transaction(()=>{
      const head=this.workflowBaselines(target)[0]
      if(head?.id!==latest || (head.review?.revision ?? 0)!==revision)throw new ProcessCatalogError('conflict')
      this.database.prepare('DELETE FROM workflow_baselines WHERE company=? AND process=? AND workflow=?')
        .run(target.company,target.process,target.environmentId+'/'+target.workflowId)
    })
  }

  processHandoffs(company:string):RouteBook {
    if(!this.directory().companies.some(c=>c.id===company))throw new ProcessCatalogError('invalid')
    const row=this.database.prepare('SELECT record FROM process_handoffs WHERE company=?').get(company)
    const book=row?routeBook.parse(JSON.parse(row.record as string)):{company,revision:0,items:[]}
    if(book.company!==company)throw new ProcessCatalogError('invalid')
    return book
  }

  changeProcessHandoff(company:string,value:unknown):RouteBook {
    const parsed=routeChange.safeParse(value)
    if(!parsed.success)throw new ProcessCatalogError('invalid')
    const input=parsed.data
    return this.transaction(()=>{
      const book=this.processHandoffs(company)
      if(input.revision!==book.revision)throw new ProcessCatalogError('conflict')
      if(input.action==='remove'){
        const i=book.items.findIndex(item=>item.id===input.id)
        if(i<0)throw new ProcessCatalogError('conflict')
        book.items.splice(i,1)
      }else{
        const {record,replace}=input
        const {companies,adoptions}=this.directory()
        const org=companies.find(c=>c.id===company)
        const resolve=(id:string)=>{
          if(!adoptions.some(a=>a.companyId===company && a.processId===id))return
          const p=this.getProcess(id)
          return p && endpoint(p,this.getBlueprint(p.blueprintId))
        }
        const same=book.items.find(item=>item.from.process===record.from.process && item.to.process===record.to.process)
        if(!org || !currentRoute(record,org.version,resolve) || same?.id!==replace)
          throw new ProcessCatalogError('conflict')
        if(same)Object.assign(same,record)
        else book.items.push({...record,id:randomUUID()})
      }
      book.revision++
      if(!routeBook.safeParse(book).success)throw new ProcessCatalogError('invalid')
      this.database.prepare('INSERT OR REPLACE INTO process_handoffs VALUES (?,?)').run(company,JSON.stringify(book))
      return book
    })
  }

  existingAssets():AssetList {
    const row=this.database.prepare('SELECT record FROM existing_assets WHERE id=1').get()
    return row ? assetList.parse(JSON.parse(row.record as string)) : {revision:0,items:[]}
  }

  changeAsset(value:unknown):AssetList {
    const parsed=assetChange.safeParse(value)
    if(!parsed.success)throw new ProcessCatalogError('invalid')
    const input=parsed.data
    return this.transaction(()=>{
      const list=this.existingAssets()
      if(input.revision!==list.revision)throw new ProcessCatalogError('conflict')
      if(input.action==='add')list.items.push({...input.asset,id:randomUUID(),uses:[]})
      else {
        const item=list.items.find(i=>i.id===input.id)
        if(!item)throw new ProcessCatalogError('conflict')
        if(input.action==='forget') {
          if(item.uses.length)throw new ProcessCatalogError('conflict')
          list.items=list.items.filter(i=>i!==item)
        } else if(input.action==='task-step' || input.action==='agent-step') {
          const u=item.uses.find(a=>a.id===input.link)
          const agent=input.action==='agent-step'
          const field=agent?'agentStep':'taskStep'
          const eligible=agent?externalAgentCall:possibleTaskStep
          if(item.kind!==(agent?'Agent':'Cowork task') || u?.handoff?.direction!==(agent?'calls-agent':'starts-task'))
            throw new ProcessCatalogError('conflict')
          if(input.value){
            const p=this.getProcess(u.process)
            const w=p?.workflows[u.handoff.index]
            const identity=w && studioWorkflowIdentity(w.url)
            if(!identity || !validUse(u,this.directory().companies.find(c=>c.id===u.company),p,this.getBlueprint(u.blueprint)))
              throw new ProcessCatalogError('conflict')
            const head=this.workflowBaselines({...identity,linkedAt:w.linkedAt,company:u.company,companyVersion:u.companyVersion,
              process:u.process,processVersion:u.processVersion,blueprint:u.blueprint,blueprintVersion:u.blueprintVersion},true)[0]
            const pin=input.value
            if(!head || head.id!==pin.snapshot || head.target.companyVersion!==u.companyVersion ||
              head.target.processVersion!==u.processVersion || head.target.blueprintVersion!==u.blueprintVersion ||
              !head.map.steps.some(s=>s.id===pin.step && eligible(s.role)))throw new ProcessCatalogError('conflict')
            u[field]=pin
          }else delete u[field]
        } else if(input.action==='unlink') {
          if(!item.uses.some(u=>u.id===input.link))throw new ProcessCatalogError('conflict')
          item.uses=item.uses.filter(u=>u.id!==input.link)
        } else {
          const u=input.use
          const {companies,adoptions}=this.directory()
          const company=companies.find(c=>c.id===u.company)
          const prior=item.uses.find(a=>a.id===input.replace)
          const process=this.getProcess(u.process)
          const workflow=u.handoff && process?.workflows[u.handoff.index]
          if(u.handoff && (!workflow || !directions(item.kind,workflow).includes(u.handoff.direction)))
            throw new ProcessCatalogError('invalid')
          if(!adoptions.some(a=>a.companyId===u.company && a.processId===u.process) ||
            !validUse(u,company,process,this.getBlueprint(u.blueprint)) ||
            (input.replace && (prior?.process!==u.process || prior.company!==u.company)) ||
            item.uses.some(a=>a!==prior && a.company===u.company && a.process===u.process && a.step===u.step))
            throw new ProcessCatalogError('conflict')
          if(prior)item.uses[item.uses.indexOf(prior)]={...u,id:prior.id}
          else item.uses.push({...u,id:randomUUID()})
        }
      }
      list.revision++
      if(!assetList.safeParse(list).success)throw new ProcessCatalogError('invalid')
      this.database.prepare('INSERT OR REPLACE INTO existing_assets VALUES (1,?)').run(JSON.stringify(list))
      return list
    })
  }

  reviewWorkflowLink(value:unknown):ManagedProcess {
    const key=z.string().min(1).max(500)
    const version=z.number().int().positive()
    const parsed=z.strictObject({
      company:key,process:key,processVersion:version,blueprint:key,previous:version,current:version,
      url:key,step:key.nullable(),description:workflowContextSchema.omit({stepId:true}),
    }).safeParse(value)
    if (!parsed.success) throw new ProcessCatalogError('invalid')
    const request=parsed.data
    return this.transaction(()=>{
      const process=this.getProcess(request.process)
      const blueprint=this.getBlueprint(request.blueprint)
      const company=this.directory().adoptions.find(a=>a.processId===request.process)?.companyId ?? 'shared'
      if (!process || !blueprint || company!==request.company || process.version!==request.processVersion ||
          process.blueprintId!==blueprint.id || blueprint.version!==request.current || request.previous>=request.current)
        throw new ProcessCatalogError('conflict')
      const link=process.workflows.find(w=>w.url===request.url)
      if (!link || link.verification!=='user-linked' || link.blueprintVersion!==request.previous)
        throw new ProcessCatalogError('conflict')
      const context={...request.description,...(request.step ? {stepId:request.step} : {})}
      const workflows=process.workflows.map(w=>w!==link ? w : {
        name:w.name,url:w.url,linkedAt:w.linkedAt,verification:'user-linked' as const,
        lifecycle:'unknown' as const,blueprintVersion:blueprint.version,
        ...(Object.keys(context).length ? {context} : {}),
      })
      const reviewed=managedProcessSchema.safeParse({...process,workflows})
      if (!reviewed.success) throw new ProcessCatalogError('invalid')
      return this.persistProcess(reviewed.data,null,
        'Reviewed local workflow link from blueprint v'+request.previous+' to v'+request.current)
    })
  }

  saveProcess(value: unknown): ManagedProcess {
    const parsed = managedProcessSchema.safeParse(value)
    if (!parsed.success) throw new ProcessCatalogError('invalid')
    return this.transaction(() => this.persistProcess(parsed.data))
  }

  private persistProcess(input: ManagedProcess, revertedFromVersion: number | null = null, changeReason = 'Saved process revision'): ManagedProcess {
    if (this.directory().adoptions.some(a=>(a.processId===input.id)!==(a.blueprintId===input.blueprintId))) throw new ProcessCatalogError('conflict')
    const original = this.getProcess(input.id)
    if (original && original.version !== input.version) throw new ProcessCatalogError('conflict')
    if (!original && input.version !== 1) throw new ProcessCatalogError('version')
    const blueprint = this.getBlueprint(input.blueprintId)
    if (!blueprint) throw new ProcessCatalogError('blueprint')
    const previousLinks = new Map((original?.blueprintId === input.blueprintId ? original.workflows : [])
      .map(workflow => [workflowKey(workflow.url), workflow]))
    const now = new Date().toISOString()
    const saved: ManagedProcess = {
      ...input,
      version: original ? original.version + 1 : 1,
      workflows: input.workflows.map(workflow => {
        if (workflow.blueprintVersion > blueprint.version) throw new ProcessCatalogError('version')
        const previous = previousLinks.get(workflowKey(workflow.url))
        if (workflow.context && !isDeepStrictEqual(workflow, previous)) {
          if (workflow.verification !== 'user-linked' || previous && previous.verification !== 'user-linked') throw new ProcessCatalogError('verification')
          if (workflow.blueprintVersion !== blueprint.version) throw new ProcessCatalogError('version')
          const step = workflow.context.stepId
          if (step && !blueprint.nodes.some(n => n.id === step)) throw new ProcessCatalogError('invalid')
        }
        if (workflow.verification !== 'user-linked' && !isDeepStrictEqual(workflow, previous)) throw new ProcessCatalogError('verification')
        return { ...workflow, linkedAt: previous?.linkedAt ?? now }
      }),
    }
    this.database.prepare('INSERT INTO process_catalog (id, record) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET record = excluded.record')
      .run(saved.id, JSON.stringify(saved))
    for (const prior of original?.workflows ?? []) {
      const key=workflowKey(prior.url)
      if(original?.blueprintId!==saved.blueprintId || !saved.workflows.some(w=>workflowKey(w.url)===key))
        this.database.prepare('DELETE FROM workflow_baselines WHERE process=? AND workflow=?').run(saved.id,key)
    }
    this.appendRevision('process_revisions', saved, revertedFromVersion !== null ? 'revert' : original ? 'edit' : 'create', original?.version ?? null, changeReason, revertedFromVersion)
    return saved
  }

  studioPendingCount(): number {
    return this.database.prepare("SELECT COUNT(*) AS count FROM studio_drafts WHERE json_extract(record, '$.status') IN ('queued', 'running')").get()!.count as number
  }

  private artifactRepository(): SqliteArtifactRepository {
    return this.artifacts ??= new SqliteArtifactRepository(
      this.database, text => createHash('sha256').update(text).digest('hex'), this.studioPlan.bind(this),
    )
  }

  listStudioDraftJobs(processId: string, limit = 50, offset = 0) {
    z.number().int().min(1).max(1000).parse(limit)
    z.number().int().nonnegative().max(100_000).parse(offset)
    const rows = this.database.prepare("SELECT record FROM studio_drafts WHERE json_extract(record, '$.processId') = ? ORDER BY julianday(json_extract(record, '$.createdAt')) DESC, id LIMIT ? OFFSET ?").all(processId, limit + 1, offset)
    const total = Number(this.database.prepare("SELECT COUNT(*) AS total FROM studio_drafts WHERE json_extract(record, '$.processId') = ?").get(processId)!.total)
    return { jobs: rows.slice(0, limit).map(row => JSON.parse(row.record as string) as StudioDraftJob), total, hasMore: rows.length > limit, complete: offset === 0 && total <= limit }
  }

  getProcessHistory(processId: string, limit = 50, offset = 0) {
    if (!this.getProcess(processId)) throw new ApiError('NOT_FOUND')
    const page = this.listStudioDraftJobs(processId, limit, offset)
    const repository = this.artifactRepository()
    const artifacts = page.jobs.flatMap(job => { const artifact = repository.get(job.id); return artifact ? [artifact] : [] })
    return { processId, jobs: page.jobs, entries: buildStudioDraftHistory(page.jobs, artifacts), artifacts, page: { limit, offset, total: page.total, hasMore: page.hasMore }, executionClaim: 'NOT_INFERRED' as const }
  }

  createRetainedStudioDraft(
    snapshot: GenerationSnapshot,
    targetScope: TargetScope,
    options: { environmentModels?: import('../src/domain/environment-models.js').EnvironmentModelList; asOf?: string } = {},
  ): StudioDraftJob {
    const repository = this.artifactRepository()
    const hash = (text: string) => createHash('sha256').update(text).digest('hex')
    return this.transaction(() => {
      const job = this.createStudioDraft(snapshot.plan)
      const manifest = createGenerationManifest({
        ...snapshot, id: `manifest-${job.id}`, createdAt: job.createdAt, targetScope,
        compiler: { id: 'buildStudioDraftPlan', version: '1', contentHash: hash(buildStudioDraftPlan.toString()) },
        prompt: { id: 'submitted-review-instructions', version: '1', contentHash: hash(JSON.stringify(snapshot.plan.agents.map(agent => agent.instructions))) },
      }, hash, { compileInvoice: this.studioPlan.bind(this), environmentModels: options.environmentModels, asOf: options.asOf })
      repository.saveGeneration(job.id, manifest, snapshot)
      return job
    })
  }

  recordStudioDraftObservation(id: string): void {
    const repository = this.artifactRepository()
    const artifact = repository.get(id)
    if (!artifact?.artifactUrl) return
    repository.appendObservation(compareArtifactReadback(artifact.manifest, {
      id: `observation-${randomUUID()}`, artifactUrl: artifact.artifactUrl, checkedAt: new Date().toISOString(), configuration: 'configured',
    }, undefined, text => createHash('sha256').update(text).digest('hex')))
  }

  createStudioDraft(plan: StudioDraftPlan): StudioDraftJob {
    const now = new Date().toISOString()
    const job: StudioDraftJob = {
      id: `studio-${randomUUID()}`, processId: plan.processId, processVersion: plan.processVersion,
      blueprintId: plan.blueprintId, blueprintVersion: plan.blueprintVersion,
      status: 'queued', stage: 'Queued for native draft authoring', createdAt: now, updatedAt: now,
      sourceNodeIds: plan.agents.map(agent => agent.sourceNodeId), unconfiguredNodeIds: [...plan.unconfiguredNodeIds],
    }
    this.database.prepare('INSERT INTO studio_drafts (id, record, plan) VALUES (?, ?, ?)').run(job.id, JSON.stringify(job), JSON.stringify(plan))
    return job
  }

  getStudioDraft(id: string): StudioDraftJob | undefined {
    const row = this.database.prepare('SELECT record FROM studio_drafts WHERE id = ?').get(id)
    return row ? JSON.parse(row.record as string) as StudioDraftJob : undefined
  }

  interruptedCreation(id: string) {
    const job = this.getStudioDraft(id)
    if (!job || job.status !== 'failed' || job.workflowUrl || job.reconciliation) {
      throw new ApiError('STUDIO_RECONCILIATION_NOT_ALLOWED')
    }
    const artifact = this.artifactRepository().get(id)
    const plan = artifact?.snapshot.plan
    const target = artifact?.manifest.targetScope
    const binding = this.getStudioDraftBinding(id)
    if (!plan || !binding || !target || plan.processId !== job.processId ||
        plan.processVersion !== job.processVersion || plan.blueprintId !== job.blueprintId ||
        plan.blueprintVersion !== job.blueprintVersion) throw new ApiError('INVALID_STUDIO_DRAFT')
    return { plan, binding, target }
  }

  restoreVerifiedLink(id: string, workflowId: string, serviceRevision: string, ownedFieldsHash: string) {
    return this.transaction(() => {
      const { plan, target } = this.interruptedCreation(id)
      const job = this.getStudioDraft(id)!
      const artifact = this.artifactRepository().get(id)!
      const process = this.getProcess(job.processId)
      const blueprint = this.getBlueprint(job.blueprintId)
      const environment = target.environmentId?.toLowerCase()
      const url = 'https://copilotstudio.microsoft.com/environments/' + environment + '/flows/' + workflowId
      const occupied = (value: string) => {
        const identity = studioWorkflowIdentity(value)
        return identity?.environmentId === environment && identity?.workflowId === workflowId
      }
      if (!environment || !studioWorkflowIdentity(url) || artifact.artifactUrl || !process || !blueprint ||
          process.version !== job.processVersion || process.blueprintId !== job.blueprintId ||
          blueprint.version !== job.blueprintVersion || !isDeepStrictEqual(artifact.snapshot.process, process) ||
          !isDeepStrictEqual(artifact.snapshot.blueprint, blueprint) ||
          this.listProcesses().some(p => p.workflows.some(w => occupied(w.url))) ||
          this.database.prepare('SELECT artifact_url FROM generation_artifacts WHERE artifact_url IS NOT NULL')
            .all().some(row => occupied(String(row.artifact_url)))) throw new ApiError('VERSION_CONFLICT')
      const restoredAt = new Date().toISOString()
      this.rememberStudioDraftUrl(id, url)
      this.resumeStudioDraft(id)
      this.updateStudioDraft(id, { status: 'running', stage: 'Restoring a reviewed draft link' })
      const result = this.completeServiceVerifiedDraft({
        jobId: id, name: plan.name, url, serviceRevision, ownedFieldsHash, linkedAt: restoredAt,
      })
      const recovered: StudioDraftJob = {
        ...result.job, stage: 'Draft link restored after owner confirmation and Studio verification',
        recovery: {
          previousStage: job.stage, previousError: job.error,
          interruptedAt: job.updatedAt, restoredAt,
        },
      }
      this.database.prepare('UPDATE studio_drafts SET record = ? WHERE id = ?').run(JSON.stringify(recovered), id)
      return { process: result.process, job: recovered }
    })
  }

  getStudioDraftPlan(id: string): StudioDraftPlan | undefined {
    const row = this.database.prepare('SELECT plan FROM studio_drafts WHERE id = ?').get(id)
    return row ? JSON.parse(row.plan as string) as StudioDraftPlan : undefined
  }

  resumeStudioDraft(id: string): { job: StudioDraftJob; plan: StudioDraftPlan } {
    const current = this.getStudioDraft(id)
    const row = this.database.prepare('SELECT plan FROM studio_drafts WHERE id = ?').get(id)
    if (!current || current.status !== 'failed' || !current.workflowUrl || !row) throw new ProcessCatalogError('invalid')
    const { error: _error, ...retained } = current
    const job: StudioDraftJob = { ...retained, status: 'queued', stage: 'Queued for retained draft verification', updatedAt: new Date().toISOString() }
    this.database.prepare('UPDATE studio_drafts SET record = ? WHERE id = ?').run(JSON.stringify(job), id)
    return { job, plan: JSON.parse(row.plan as string) as StudioDraftPlan }
  }

  updateStudioDraft(id: string, update: Partial<Pick<StudioDraftJob, 'status' | 'stage' | 'workflowUrl' | 'workflowName' | 'error'>>): void {
    const current = this.getStudioDraft(id)
    if (!current || !['queued', 'running'].includes(current.status)) throw new ApiError('NOT_FOUND')
    this.database.prepare('UPDATE studio_drafts SET record = ? WHERE id = ?')
      .run(JSON.stringify({ ...current, ...update, updatedAt: new Date().toISOString() }), id)
  }

  /**
   * Records that a person checked Copilot Studio and found no draft left by a failed attempt. The job stays failed, the
   * record is set once and never changed, and nothing else about the job moves. A retained workflow URL is never excused.
   */
  reconcileStudioDraft(id: string, request: z.infer<typeof studioDraftReconcileRequestSchema>): StudioDraftJob {
    const checked = studioDraftReconcileRequestSchema.parse(request)
    return this.transaction(() => {
      const job = this.getStudioDraft(id)
      if (!job) throw new ApiError('NOT_FOUND')
      if (job.status !== 'failed' || job.workflowUrl || job.reconciliation) throw new ApiError('STUDIO_RECONCILIATION_NOT_ALLOWED')
      const reconciled: StudioDraftJob = { ...job, reconciliation: { outcome: checked.outcome, note: checked.note, reconciledAt: new Date().toISOString() } }
      this.database.prepare('UPDATE studio_drafts SET record = ? WHERE id = ?').run(JSON.stringify(reconciled), id)
      return reconciled
    })
  }

  rememberStudioDraftUrl(id: string, url: string): void {
    const current = this.getStudioDraft(id)
    if (!current || !studioWorkflowIdentity(url) || (current.workflowUrl && current.workflowUrl !== url)) throw new ProcessCatalogError('invalid')
    const repository = this.artifactRepository()
    this.transaction(() => {
      if (repository.get(id)) repository.retainArtifact(id, url)
      this.database.prepare('UPDATE studio_drafts SET record = ? WHERE id = ?')
        .run(JSON.stringify({ ...current, workflowUrl: url, updatedAt: new Date().toISOString() }), id)
    })
  }

  saveStudioDraftBinding(id: string, binding: {
    connectionName: string
    connectionReferenceLogicalName: string
    apiId: string
    operationId: string
    connectionId?: string
    embedded?: boolean
    modelSeriesMap?: Readonly<Record<string, string>>
  }): void {
    if (!this.getStudioDraft(id)) throw new ProcessCatalogError('invalid')
    this.database.prepare('INSERT INTO studio_draft_bindings (job_id, binding) VALUES (?, ?) ON CONFLICT(job_id) DO UPDATE SET binding = excluded.binding')
      .run(id, JSON.stringify(binding))
  }

  getStudioDraftBinding(id: string): {
    connectionName: string
    connectionReferenceLogicalName: string
    apiId: string
    operationId: string
    connectionId?: string
    embedded?: boolean
    modelSeriesMap?: Readonly<Record<string, string>>
  } | undefined {
    const row = this.database.prepare('SELECT binding FROM studio_draft_bindings WHERE job_id = ?').get(id)
    return row
      ? JSON.parse(row.binding as string) as {
          connectionName: string
          connectionReferenceLogicalName: string
          apiId: string
          operationId: string
          connectionId?: string
          embedded?: boolean
          modelSeriesMap?: Readonly<Record<string, string>>
        }
      : undefined
  }

  reserveGrouping(slot: string, operation: string, scope: string) {
    const result = this.database.prepare(
      'INSERT OR IGNORE INTO studio_grouping_intents (slot, operation, scope, started_at) VALUES (?, ?, ?, ?)',
    ).run(slot, operation, scope, new Date().toISOString())
    if (result.changes !== 1) throw new ApiError('STUDIO_WRITE_UNCERTAIN')
  }

  groupingIntent(slot: string) {
    const row = this.database.prepare(
      'SELECT operation, scope, started_at, receipt, checked_at FROM studio_grouping_intents WHERE slot = ?',
    ).get(slot)
    if (!row) return
    const digest = z.string().regex(/^[a-f0-9]{64}$/)
    return z.object({
      operation: digest, scope: digest, started_at: z.iso.datetime(),
      receipt: digest.nullable(), checked_at: z.iso.datetime().nullable(),
    }).parse(row)
  }

  resolveGrouping(slot: string, operation: string, scope: string, receipt: string) {
    const result = this.database.prepare(
      'UPDATE studio_grouping_intents SET receipt = ?, checked_at = ? WHERE slot = ? AND operation = ? AND scope = ? AND receipt IS NULL',
    ).run(receipt, new Date().toISOString(), slot, operation, scope)
    if (result.changes !== 1) throw new ApiError('VERSION_CONFLICT')
  }

  hasConsumedStudioApproval(approvalHash: string): boolean {
    const row = this.database.prepare('SELECT 1 FROM studio_consumed_approvals WHERE approval_hash = ?').get(approvalHash)
    return Boolean(row)
  }

  /** Spends the confirmation of a plan to create an environment, once, in the same record of spent approvals that the publish approvals use. */
  consumeProvisioningApproval(input: { approvalHash: string; operation: string; key: string; at: string }): void {
    this.transaction(() => {
      if (this.hasConsumedStudioApproval(input.approvalHash)) throw new Error('Approval has already been consumed.')
      this.database.prepare('INSERT INTO studio_consumed_approvals (approval_hash, operation, workflow_key, consumed_at) VALUES (?, ?, ?, ?)')
        .run(input.approvalHash, input.operation, input.key, input.at)
    })
  }

  saveProvisioningOperation(operation: ProvisioningOperation): void {
    const record = provisioningOperationSchema.parse(operation)
    this.database.prepare('INSERT OR REPLACE INTO provisioning_operations (id, started_at, record) VALUES (?, ?, ?)')
      .run(record.id, record.startedAt, JSON.stringify(record))
  }

  getProvisioningOperation(id: string): ProvisioningOperation | undefined {
    const row = this.database.prepare('SELECT record FROM provisioning_operations WHERE id = ?').get(id)
    return row ? provisioningOperationSchema.parse(JSON.parse(String(row.record))) : undefined
  }

  listProvisioningOperations(limit: number): ProvisioningOperation[] {
    const rows = this.database.prepare('SELECT record FROM provisioning_operations ORDER BY started_at DESC, id LIMIT ?').all(Math.max(1, Math.min(100, Math.trunc(limit))))
    return rows.map(row => provisioningOperationSchema.parse(JSON.parse(String(row.record))))
  }

  getStudioUncertainTestStart(workflowKey: string): { at: string; reason: string } | undefined {
    const row = this.database.prepare('SELECT at, reason FROM studio_uncertain_test_starts WHERE workflow_key = ?').get(workflowKey)
    return row ? { at: String(row.at), reason: String(row.reason) } : undefined
  }

  listStudioUncertainTestStarts(prefix: string): { workflowKey: string; at: string; reason: string }[] {
    const rows = this.database.prepare('SELECT workflow_key, at, reason FROM studio_uncertain_test_starts WHERE substr(workflow_key, 1, ?) = ? ORDER BY at, workflow_key').all(prefix.length, prefix)
    return rows.map(row => ({ workflowKey: String(row.workflow_key), at: String(row.at), reason: String(row.reason) }))
  }

  beginStudioApprovedTestStart(input: { approvalHash: string; operation: string; workflowKey: string; at: string; reason: string }): void {
    this.transaction(() => {
      if (this.hasConsumedStudioApproval(input.approvalHash)) {
        throw new Error('Approval has already been consumed.')
      }
      this.database.prepare('INSERT INTO studio_consumed_approvals (approval_hash, operation, workflow_key, consumed_at) VALUES (?, ?, ?, ?)')
        .run(input.approvalHash, input.operation, input.workflowKey, input.at)
      this.database.prepare('INSERT OR REPLACE INTO studio_uncertain_test_starts (workflow_key, at, reason) VALUES (?, ?, ?)')
        .run(input.workflowKey, input.at, input.reason)
    })
  }

  updateStudioUncertainTestStart(workflowKey: string, at: string, reason: string): void {
    this.database.prepare('INSERT OR REPLACE INTO studio_uncertain_test_starts (workflow_key, at, reason) VALUES (?, ?, ?)')
      .run(workflowKey, at, reason)
  }

  clearStudioUncertainTestStart(workflowKey: string): boolean {
    const result = this.database.prepare('DELETE FROM studio_uncertain_test_starts WHERE workflow_key = ?').run(workflowKey)
    return Number(result.changes) > 0
  }

  getAgentHostConsent(workspaceId: string): { disclosureVersion:number; workspaceId: string; accepted: boolean; acknowledgedDisclosure: boolean; updatedAt: string } | undefined {
    const row = this.database.prepare('SELECT workspace_id, accepted, acknowledged_disclosure, updated_at FROM agent_host_consent WHERE workspace_id = ?').get(workspaceId)
    if (!row) return undefined
    return {
      workspaceId: String(row.workspace_id),
      // Legacy acknowledgements were 1. Version 2 discloses one corrective turn.
      disclosureVersion:Number(row.acknowledged_disclosure),
      accepted: Number(row.accepted) === 1 && Number(row.acknowledged_disclosure)===2,
      acknowledgedDisclosure: Number(row.acknowledged_disclosure) === 2,
      updatedAt: String(row.updated_at),
    }
  }

  setAgentHostConsent(workspaceId: string, accepted: boolean, acknowledgedDisclosure: boolean): { workspaceId: string; accepted: boolean; acknowledgedDisclosure: boolean; updatedAt: string } {
    const updatedAt = new Date().toISOString()
    const effectiveAccepted = accepted && acknowledgedDisclosure
    this.database.prepare(
      'INSERT OR REPLACE INTO agent_host_consent (workspace_id, accepted, acknowledged_disclosure, updated_at) VALUES (?, ?, ?, ?)',
    ).run(workspaceId, effectiveAccepted ? 1 : 0, acknowledgedDisclosure ? 2 : 0, updatedAt)
    return { workspaceId, accepted: effectiveAccepted, acknowledgedDisclosure, updatedAt }
  }

  createMcpProposal(input: {
    toolName: string
    blueprintId: string
    expectedVersion: number
    nodeId: string
    patch: { label?: string; lane?: string; description?: string; instructions?: string }
    rationale: string
  }): {
    id: string
    toolName: string
    blueprintId: string
    expectedVersion: number
    nodeId: string
    patch: { label?: string; lane?: string; description?: string; instructions?: string }
    rationale: string
    status: 'pending' | 'applied' | 'rejected'
    createdAt: string
    decidedAt?: string
    decisionNote?: string
  } {
    return this.transaction(() => {
      const pendingRow = this.database.prepare("SELECT COUNT(*) AS count FROM mcp_proposals WHERE status = 'pending'").get()
      if (Number(pendingRow?.count ?? 0) >= 200) throw new ApiError('QUEUE_FULL')
      const current = this.getBlueprint(input.blueprintId)
      if (!current) throw new ApiError('NOT_FOUND')
      if (current.version !== input.expectedVersion) throw new ApiError('VERSION_CONFLICT')
      const nodeIndex = current.nodes.findIndex(node => node.id === input.nodeId)
      if (nodeIndex === -1) throw new ApiError('NOT_FOUND')
      const targetNode = current.nodes[nodeIndex]!
      if (input.patch.instructions !== undefined && targetNode.kind !== 'agent') {
        throw new ApiError('INVALID_BLUEPRINT')
      }
      const previewNode = { ...targetNode, ...input.patch }
      const previewBlueprint: Blueprint = {
        ...current,
        version: current.version + 1,
        reviewStatus: 'draft',
        nodes: current.nodes.map((node, idx) => (idx === nodeIndex ? previewNode : node)),
      }
      if (
        !blueprintSchema.safeParse(previewBlueprint).success
        || !validateBlueprint(previewBlueprint).valid
        || hasUnsafeNarrative(previewBlueprint)
        || hasUnsafeNarrative({ ...previewBlueprint, summary: input.rationale })
      ) {
        throw new ApiError('INVALID_BLUEPRINT')
      }
      const id = `prop-${randomUUID().slice(0, 12)}`
      const createdAt = new Date().toISOString()
      this.database.prepare(`
        INSERT INTO mcp_proposals (id, tool_name, blueprint_id, expected_version, node_id, patch, rationale, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
      `).run(id, input.toolName, input.blueprintId, input.expectedVersion, input.nodeId, JSON.stringify(input.patch), input.rationale, createdAt)
      // Bound retained decided history to the most recent 500 decided records.
      this.database.prepare(`
        DELETE FROM mcp_proposals
        WHERE status != 'pending' AND id NOT IN (
          SELECT id FROM mcp_proposals WHERE status != 'pending' ORDER BY decided_at DESC, id LIMIT 500
        )
      `).run()
      return {
        id,
        toolName: input.toolName,
        blueprintId: input.blueprintId,
        expectedVersion: input.expectedVersion,
        nodeId: input.nodeId,
        patch: input.patch,
        rationale: input.rationale,
        status: 'pending' as const,
        createdAt,
      }
    })
  }

  getMcpProposal(id: string) {
    const row = this.database.prepare('SELECT * FROM mcp_proposals WHERE id = ?').get(id)
    if (!row) return undefined
    return {
      id: String(row.id),
      toolName: String(row.tool_name),
      blueprintId: String(row.blueprint_id),
      expectedVersion: Number(row.expected_version),
      nodeId: String(row.node_id),
      patch: JSON.parse(String(row.patch)) as { label?: string; lane?: string; description?: string; instructions?: string },
      rationale: String(row.rationale),
      status: String(row.status) as 'pending' | 'applied' | 'rejected',
      createdAt: String(row.created_at),
      ...(row.decided_at ? { decidedAt: String(row.decided_at) } : {}),
      ...(row.decision_note ? { decisionNote: String(row.decision_note) } : {}),
    }
  }

  listMcpProposals(status?: 'pending' | 'applied' | 'rejected') {
    const rows = status
      ? this.database.prepare('SELECT * FROM mcp_proposals WHERE status = ? ORDER BY created_at DESC, id LIMIT 200').all(status)
      : this.database.prepare('SELECT * FROM mcp_proposals ORDER BY created_at DESC, id LIMIT 200').all()
    return rows.map(row => ({
      id: String(row.id),
      toolName: String(row.tool_name),
      blueprintId: String(row.blueprint_id),
      expectedVersion: Number(row.expected_version),
      nodeId: String(row.node_id),
      patch: JSON.parse(String(row.patch)) as { label?: string; lane?: string; description?: string; instructions?: string },
      rationale: String(row.rationale),
      status: String(row.status) as 'pending' | 'applied' | 'rejected',
      createdAt: String(row.created_at),
      ...(row.decided_at ? { decidedAt: String(row.decided_at) } : {}),
      ...(row.decision_note ? { decisionNote: String(row.decision_note) } : {}),
    }))
  }

  decideMcpProposal(id: string, decision: 'apply' | 'reject', note?: string): { proposal: NonNullable<ReturnType<BlueprintStore['getMcpProposal']>>; blueprint?: Blueprint } {
    return this.transaction(() => {
      const proposal = this.getMcpProposal(id)
      if (!proposal) throw new ApiError('NOT_FOUND')
      if (proposal.status !== 'pending') throw new ApiError('VERSION_CONFLICT')
      const decidedAt = new Date().toISOString()
      const cleanNote = note?.trim().slice(0, 500) || null
      if (decision === 'reject') {
        this.database.prepare('UPDATE mcp_proposals SET status = ?, decided_at = ?, decision_note = ? WHERE id = ?')
          .run('rejected', decidedAt, cleanNote, id)
        return { proposal: this.getMcpProposal(id)! }
      }
      const current = this.getBlueprint(proposal.blueprintId)
      if (!current) throw new ApiError('NOT_FOUND')
      if (current.version !== proposal.expectedVersion) throw new ApiError('VERSION_CONFLICT')
      const nodeIndex = current.nodes.findIndex(node => node.id === proposal.nodeId)
      if (nodeIndex === -1) throw new ApiError('NOT_FOUND')
      const targetNode = current.nodes[nodeIndex]!
      if (proposal.patch.instructions !== undefined && targetNode.kind !== 'agent') {
        throw new ApiError('INVALID_BLUEPRINT')
      }
      const updatedNode = { ...targetNode, ...proposal.patch }
      const nextBlueprint: Blueprint = {
        ...current,
        version: current.version + 1,
        reviewStatus: 'draft',
        nodes: current.nodes.map((node, idx) => (idx === nodeIndex ? updatedNode : node)),
      }
      if (!blueprintSchema.safeParse(nextBlueprint).success || !validateBlueprint(nextBlueprint).valid || hasUnsafeNarrative(nextBlueprint)) {
        throw new ApiError('INVALID_BLUEPRINT')
      }
      this.database.prepare('UPDATE blueprints SET model = ? WHERE id = ?').run(JSON.stringify(nextBlueprint), nextBlueprint.id)
      this.appendRevision('blueprint_revisions', nextBlueprint, 'edit', current.version, `Applied human-approved MCP proposal ${id} (proposed by ${proposal.toolName})`)
      this.database.prepare('UPDATE mcp_proposals SET status = ?, decided_at = ?, decision_note = ? WHERE id = ?')
        .run('applied', decidedAt, cleanNote, id)
      return { proposal: this.getMcpProposal(id)!, blueprint: nextBlueprint }
    })
  }

  completeStudioDraft(id: string, name: string, url: string): StudioDraftJob {
    return this.transaction(() => {
      const job = this.getStudioDraft(id)
      if (!job || job.status !== 'running' || job.workflowUrl !== url || !studioWorkflowIdentity(url)) throw new ProcessCatalogError('invalid')
      const original = this.getProcess(job.processId)
      const blueprint = this.getBlueprint(job.blueprintId)
      if (!original || original.version !== job.processVersion || original.blueprintId !== job.blueprintId || blueprint?.version !== job.blueprintVersion) throw new ProcessCatalogError('conflict')
      const now = new Date().toISOString()
      const saved = managedProcessSchema.parse({
        ...original, version: original.version + 1,
        workflows: [...original.workflows, { name, url, blueprintVersion: job.blueprintVersion, linkedAt: now, lifecycle: 'draft', verification: 'browser-verified' }],
      })
      this.database.prepare('UPDATE process_catalog SET record = ? WHERE id = ?').run(JSON.stringify(saved), saved.id)
      this.appendRevision('process_revisions', saved, 'native-link', original.version, `Linked verified draft from job ${job.id}`)
      this.updateStudioDraft(id, { status: 'succeeded', stage: 'Native review draft verified and linked to its business process', workflowName: name })
      return this.getStudioDraft(id)!
    })
  }

  completeServiceVerifiedDraft(input: {
    jobId: string
    name: string
    url: string
    serviceRevision: string
    ownedFieldsHash: string
    linkedAt?: string
  }): { job: StudioDraftJob; process: ManagedProcess } {
    if (!studioWorkflowIdentity(input.url)) throw new ProcessCatalogError('invalid')
    return this.transaction(() => {
      const job = this.getStudioDraft(input.jobId)
      if (!job || job.status !== 'running' || job.workflowUrl !== input.url) throw new ProcessCatalogError('invalid')
      const original = this.getProcess(job.processId)
      const blueprint = this.getBlueprint(job.blueprintId)
      // Allow linking even if process metadata advanced after remote creation, provided the process still owns
      // the same blueprint and the compiled blueprint revision exists.
      if (!original || original.blueprintId !== job.blueprintId || !blueprint || job.blueprintVersion > blueprint.version) {
        throw new ProcessCatalogError('conflict')
      }
      const linkedAt = input.linkedAt ?? new Date().toISOString()
      const saved = managedProcessSchema.parse({
        ...original,
        version: original.version + 1,
        workflows: [
          ...original.workflows,
          {
            name: input.name,
            url: input.url,
            blueprintVersion: job.blueprintVersion,
            linkedAt,
            lifecycle: 'draft',
            verification: 'service-verified',
            serviceRevision: input.serviceRevision,
            ownedFieldsHash: input.ownedFieldsHash,
          },
        ],
      })
      this.database.prepare('UPDATE process_catalog SET record = ? WHERE id = ?').run(JSON.stringify(saved), saved.id)
      this.appendRevision('process_revisions', saved, 'native-link', original.version, `Linked service-verified draft from job ${job.id} (rev ${input.serviceRevision})`)
      this.updateStudioDraft(job.id, { status: 'succeeded', stage: 'Service-verified draft read back and linked via Copilot Studio MCP', workflowName: input.name })
      return { job: this.getStudioDraft(job.id)!, process: saved }
    })
  }

  /** Records that a service-verified draft was published, with the revision the service reported afterwards. */
  markStudioWorkflowPublished(input: {
    processId: string
    environmentId: string
    workflowId: string
    serviceRevision: string
  }): ManagedProcess {
    return this.transaction(() => {
      const original = this.getProcess(input.processId)
      const environmentId = input.environmentId.toLowerCase()
      const workflowId = input.workflowId.toLowerCase()
      const matches = (link: ManagedProcess['workflows'][number]) => {
        const identity = studioWorkflowIdentity(link.url)
        return identity?.environmentId === environmentId && identity.workflowId === workflowId
      }
      const link = original?.workflows.find(matches)
      if (!original || !link || link.verification !== 'service-verified') throw new ProcessCatalogError('invalid')
      if (link.lifecycle === 'published' && link.serviceRevision === input.serviceRevision) return original
      const saved = managedProcessSchema.parse({
        ...original,
        version: original.version + 1,
        workflows: original.workflows.map(candidate => (
          matches(candidate) ? { ...candidate, lifecycle: 'published', serviceRevision: input.serviceRevision } : candidate
        )),
      })
      this.database.prepare('UPDATE process_catalog SET record = ? WHERE id = ?').run(JSON.stringify(saved), saved.id)
      this.appendRevision('process_revisions', saved, 'native-link', original.version, `Published service-verified workflow ${workflowId} (rev ${input.serviceRevision})`)
      return saved
    })
  }

  /**
   * Records the revision that a service-verified draft is at now, after the service was read again and the draft still matched what
   * Composer created. Nothing else about the link changes, and only a draft that is still at the revision that was named is touched,
   * so a second request that names the old revision is a conflict and not a second record.
   */
  recordStudioDraftRevision(input: {
    processId: string
    environmentId: string
    workflowId: string
    previousRevision: string
    serviceRevision: string
  }): ManagedProcess {
    return this.transaction(() => {
      const original = this.getProcess(input.processId)
      const environmentId = input.environmentId.toLowerCase()
      const workflowId = input.workflowId.toLowerCase()
      const matches = (link: ManagedProcess['workflows'][number]) => {
        const identity = studioWorkflowIdentity(link.url)
        return identity?.environmentId === environmentId && identity.workflowId === workflowId
      }
      const link = original?.workflows.find(matches)
      if (!original || !link || link.verification !== 'service-verified' || link.lifecycle !== 'draft') throw new ProcessCatalogError('invalid')
      if (link.serviceRevision !== input.previousRevision) throw new ProcessCatalogError('conflict')
      if (input.serviceRevision === input.previousRevision) return original
      const saved = managedProcessSchema.parse({
        ...original,
        version: original.version + 1,
        workflows: original.workflows.map(candidate => (
          matches(candidate) ? { ...candidate, serviceRevision: input.serviceRevision } : candidate
        )),
      })
      this.database.prepare('UPDATE process_catalog SET record = ? WHERE id = ?').run(JSON.stringify(saved), saved.id)
      this.appendRevision('process_revisions', saved, 'native-link', original.version, `Verified draft ${workflowId} again after it moved (rev ${input.previousRevision} to ${input.serviceRevision})`)
      return saved
    })
  }

  stepMap(id: string, from?: number, to?: number): MapView {
    const p = this.getProcess(id)
    if (!p) throw new ProcessCatalogError('invalid')
    const company = this.directory().adoptions.find(a => a.processId === id)?.companyId ?? ''
    const versions = this.database.prepare('SELECT version FROM blueprint_revisions WHERE id=? ORDER BY version DESC')
      .all(p.blueprintId).map(r => Number(r.version))
    const target = to ?? versions[0]
    const source = from ?? versions.find(v => v < target)
    if (!source || source >= target) throw new ProcessCatalogError('invalid')
    const before = this.getBlueprintRevision(p.blueprintId, source)?.snapshot
    const after = this.getBlueprintRevision(p.blueprintId, target)?.snapshot
    if (!before || !after) throw new ProcessCatalogError('invalid')
    const history = this.database.prepare(
      'SELECT record FROM step_maps WHERE process=? AND company=? AND blueprint=? AND source=? AND target=? ORDER BY revision DESC'
    ).all(id,company,p.blueprintId,source,target).map(r => JSON.parse(String(r.record)) as MapView['history'][number])
    return {processVersion:p.version,company,versions,before,after,history}
  }

  saveStepMap(id: string, value: unknown) {
    const parsed = stepMapInput.safeParse(value)
    if (!parsed.success) throw new ProcessCatalogError('invalid')
    const input = parsed.data
    return this.transaction(() => {
      const view = this.stepMap(id,input.from,input.to)
      if (view.company !== input.company || view.processVersion !== input.processVersion ||
          view.after.id !== input.blueprint || view.versions[0] !== input.to ||
          view.history.length !== input.previous) throw new ProcessCatalogError('conflict')
      if (!validLinks(view.before,view.after,input.links)) throw new ProcessCatalogError('invalid')
      this.database.prepare('INSERT INTO step_maps VALUES (?,?,?,?,?,?,?)').run(
        id,input.company,input.blueprint,input.from,input.to,input.previous+1,
        JSON.stringify({...input,recorded:new Date().toISOString()}))
      return this.stepMap(id,input.from,input.to)
    })
  }

  checkAdopters(source:string): ImpactReport {
    const {companies,adoptions} = this.directory()
    const selected = adoptions.filter(a=>a.sourceId===source)
    if (!selected.length) throw new ProcessCatalogError('conflict')
    const p = this.getProcess(source)
    const shared = p && this.getBlueprint(p.blueprintId)
    const assetRecords=this.existingAssets()
    const strict = invoicePolicy(source)
    const origins=this.blueprintOrigins()
    const lastDesign=this.database.prepare('SELECT data FROM company_designs WHERE company=? ORDER BY revision DESC LIMIT 1')
    const rows = selected.map(a=>{
      const company = companies.find(c=>c.id===a.companyId)
      const process = this.getProcess(a.processId)
      const adopted = this.getBlueprintRevision(a.baseId,a.baseVersion)?.snapshot
      const current = this.getBlueprint(a.blueprintId)
      const local = current && this.getBlueprintRevision(current.id,current.version)?.snapshot
      const review:string[] = []
      if (!shared || p?.version!==a.sourceVersion || shared.id!==a.baseId || shared.version!==a.baseVersion)
        review.push('Shared source changed or unavailable. Checks use the adopted revision.')
      if (!a.reviewer.trim() || a.reviewer.trim().toLowerCase()===process?.ownerRole.trim().toLowerCase())
        review.push('Confirm an independent reviewer.')
      const checks = company && process?.blueprintId===a.blueprintId && adopted && local
        ? checkApprovals(adopted, local) : undefined
      const originalLocal = this.getBlueprintRevision(a.blueprintId,1)?.snapshot
      const saved=lastDesign.get(a.companyId)
      const proposal=saved?JSON.parse(String(saved.data)) as Proposal:undefined
      const requirements=proposal?.draft.requirements
      let replay:SavedReplay|undefined=strict===undefined?undefined:{result:'Unavailable'}
      const pricePreview = ():ImpactReport['rows'][number]['price'] => {
        if(strict===undefined)return
        const design=proposal?.version
        const unavailable={design,blocked:true,message:'Cannot reproduce this local invoice rule. Review the adopted steps before comparing routes.'}
        if(!company || !local || !process || process.blueprintId!==a.blueprintId)return unavailable
        try {
          const plan=this.adoptedInvoicePlan(a,process,local,{includeDecisions:true})
          const rule=plan.decisions?.[0]?.rule
          const percent=rule==='invoice-line-strict-v1'?1:rule==='invoice-line-v1'?2:undefined
          if(!percent || percent!==(strict?1:2))return unavailable
          replay=replaySavedInvoice(plan,percent)
          const comparison=checkPriceRule({id:process.id,blueprint:local.id,revision:local.version,
            steps:local.nodes,priceRule:percent},proposal?.draft??{})
          if(!comparison?.linked)return {design,percent,blocked:false,message:'No linked company tolerance. Check the policy separately.'}
          if(!comparison.currentInvoiceStep)return {design,percent,blocked:true,
            message:'Check the link to the invoice decision. A single current tolerance link is required to compare routes.'}
          return {design,percent,blocked:comparison.blocked,message:comparison.message,
            linked:comparison.points===undefined?undefined:comparison.points/100}
        } catch {return unavailable}
      }
      const impact=company && process?.blueprintId===a.blueprintId && originalLocal && local
        ? adoptionImpact(originalLocal,local,process,requirements??[],origins[a.blueprintId]?.collection,
            {company,record:process,list:assetRecords}) : undefined
      const update = company && process?.blueprintId===a.blueprintId && adopted && local && shared && originalLocal
        ? sharedRevisionReview(adopted, shared, local, originalLocal) : undefined
      const sharedImpact = update && company && process && originalLocal && local && adopted && shared
        ? adoptionImpact(originalLocal,local,process,requirements??[],origins[a.blueprintId]?.collection,
            {company,record:process,list:assetRecords},{adopted,latest:shared}) : undefined
      const price=pricePreview()
      return {company:a.companyId, label:company ? companyLabel(company) : 'Unknown company',
        process:a.processId, adopted:a.baseVersion, local:local?.version, checks, review, update, impact,sharedImpact,price,replay}
    })
    return {source,name:p?.name ?? 'Unavailable source',latest:shared?.version,
      percent:strict===undefined ? undefined : strict ? 1 : 2,
      excluded:companies.filter(c=>!selected.some(a=>a.companyId===c.id)).length,rows}
  }

  groupCoverage(date: string) {
    const directory = this.directory()
    const localAssets = indexLocalAssets(this.existingAssets())
    const companies = new Map(directory.companies.map(c=>[c.id,c]))
    const origins = this.blueprintOrigins()
    const blueprints = new Map(this.listBlueprints().map(b => [b.id, b]))
    const adoptions = new Map(directory.adoptions.map(a => [a.processId,a]))
    const strategies = new Map(this.listStrategies().map(s=>[s.processId,s]))
    const entries = this.listProcesses().map(p => {
      const s = strategies.get(p.id)
      const b = blueprints.get(p.blueprintId)
      const collection = origins[p.blueprintId]?.collection
      const companyId=adoptions.get(p.id)?.companyId ?? 'shared'
      return { p,b,s,collection,name:p.name,valid:!!(s && b && currentStrategy(s,p,b)),companyId,
        existing:localAssets(p,b,companies.get(companyId)),
        links:collection ? assetLinks(collection) : [] }
    })
    const goals = new Map(directory.companies.map(c => [c.id, this.companyModel(c.id)]))
    const reports = this.database.prepare('SELECT record FROM operating_reports ORDER BY id').all()
      .map(r=>JSON.parse(String(r.record)) as Report)
    const plans = this.database.prepare('SELECT record FROM company_changes ORDER BY rowid DESC').all()
      .map(r=>JSON.parse(String(r.record)) as CompanyChange)
    const history = this.database.prepare('SELECT record FROM invoice_journal').all()
      .map(r=>JSON.parse(String(r.record)) as Improvement)
    const baselines = new Map<string,string>()
    const inputs = {directory,structure:this.ownership(),processes:entries.map(e=>e.p),
      blueprints:[...blueprints.values()],goals:[...strategies.values()]}
    for(const company of new Set(plans.map(p=>p.baseline.source))) {
      if(directory.companies.some(c=>c.id===company))
        baselines.set(company,this.changeBaseline(company,inputs).fingerprint)
    }
    return groupCoverage(directory,entries,goals,this.ownership(date)?.edges ?? [],reports,plans,history,date,baselines,
      (company,p)=>this.studioChecks(company,p))
  }

  private changeBaseline(company:string, inputs = {
    directory:this.directory(), structure:this.ownership(), processes:this.listProcesses(),
    blueprints:this.listBlueprints(), goals:this.listStrategies(),
  }) {
    const {directory,structure,processes,blueprints,goals}=inputs
    if (!directory.companies.some(c=>c.id===company)) throw new ProcessCatalogError('invalid')
    const row=this.database.prepare('SELECT data FROM company_designs WHERE company=? ORDER BY revision DESC LIMIT 1').get(company)
    const source=sourceDesign(company,directory,structure,row ? JSON.parse(String(row.data)) as Proposal : undefined,
      processes,blueprints,goals)
    return {source,fingerprint:createHash('sha256').update(JSON.stringify(source)).digest('hex')}
  }

  companyChanges(company:string):ChangeView {
    const baseline=this.changeBaseline(company)
    const plans=this.database.prepare('SELECT record FROM company_changes WHERE company=? ORDER BY rowid DESC').all(company)
      .map(r=>JSON.parse(String(r.record)) as CompanyChange)
    const reports=this.database.prepare('SELECT record FROM operating_reports WHERE company=? ORDER BY id').all(company)
      .map(r=>JSON.parse(String(r.record)) as Report)
    return {...baseline,plans,reports}
  }

  private confirmPlanImpact(company:string,plan:CompanyChange,reports:Report[]){
    const link=plan.impact
    if(!link)return
    if(link.company!==company)throw new ProcessCatalogError('conflict')
    const rows=this.operatingImpacts(company,link.process,new Date().toISOString().slice(0,10))
    const row=rows.find(r=>matchesReview(link,r))
    if(!row || impactWarning(row,rows,reports))throw new ProcessCatalogError('conflict')
  }

  exportInvoiceRule(company:string,value:unknown){
    const input=invoiceRuleRequest.safeParse(value)
    if(!input.success)throw new ProcessCatalogError('invalid')
    return this.transaction(()=>{
      const view=this.companyChanges(company)
      const plan=view.plans.find(p=>p.id===input.data.id)
      const rule=reviewedRule(input.data,view)
      if(!plan || !rule || input.data.fingerprint!==view.fingerprint)throw new ProcessCatalogError('conflict')
      this.confirmPlanImpact(company,plan,view.reports)
      return rule
    })
  }

  async checkOperatingReceipt(company:string,value:unknown){
    const parsed=operatingRequest.safeParse(value)
    if(!parsed.success)throw new ProcessCatalogError('invalid')
    const {process,review,recorded,cutoff,receipt}=parsed.data
    const resolve=()=>{
      if(cutoff!==new Date().toISOString().slice(0,10))throw new ProcessCatalogError('invalid')
      const rows=this.operatingImpacts(company,process,cutoff)
      const row=rows.find(r=>r.previous===review && r.recorded===recorded)
      if(!row || row.process!==process || row.beforeReport.company!==company ||
        row.afterReport.company!==company || row.selection.date>=cutoff ||
        impactWarning(row,rows,this.companyChanges(company).reports,false))throw new ProcessCatalogError('conflict')
      const {entry,before,after}=this.reportedRevisions(company,{...row.selection,cutoff})
      if(!before || !after || JSON.stringify(entry.before)!==JSON.stringify(row.beforeReport) ||
        JSON.stringify(entry.after)!==JSON.stringify(row.afterReport))throw new ProcessCatalogError('conflict')
      const window=(design:typeof before,end:string)=>periodScope(design,this.studioChecks(company,design.process),end,row.baseline.days)
      return {row,scope:receiptScope(row,window(before,row.selection.compare),window(after,row.selection.date))}
    }
    const {scope,row}=resolve()
    if(!receipt)return {scope}
    const result=await reconcileReceipt(scope,row,receipt)
    if(!result)throw new ProcessCatalogError('invalid')
    if(JSON.stringify(resolve())!==JSON.stringify({row,scope}))throw new ProcessCatalogError('conflict')
    return result
  }

  operatingPeers(company:string,value:unknown){
    const parsed=spendingScope.safeParse(value)
    if(!parsed.success || parsed.data.cutoff>new Date().toISOString().slice(0,10))
      throw new ProcessCatalogError('invalid')
    const {process,review,recorded,cutoff}=parsed.data
    const end=cutoff+'T24'
    const rows=this.database.prepare('SELECT record FROM operating_impacts WHERE recorded<? ORDER BY rowid DESC')
      .all(end).map(r=>JSON.parse(String(r.record)) as SavedImpact)
    const anchor=rows.find(r=>r.afterReport.company===company && r.process===process &&
      r.previous===review && r.recorded===recorded)
    if(!anchor)throw new ProcessCatalogError('conflict')
    const reports=this.database.prepare('SELECT record FROM operating_reports ORDER BY id').all()
      .map(r=>JSON.parse(String(r.record)) as Report).filter(r=>r.recorded<end)
    const names=new Map(this.directory().companies.map(c=>[c.id,c.name]))
    const key=(r:SavedImpact)=>JSON.stringify([r.afterReport.company,r.process])
    const series=grouped(rows,key)
    const sites=grouped(reports,r=>JSON.stringify([r.company,r.process]))
    const read=(r:SavedImpact)=>peer(r,names.get(r.afterReport.company)??'Unknown company',
      series.get(key(r))!,sites.get(key(r))??[])
    const selected=read(anchor)
    if(!selected)throw new ProcessCatalogError('conflict')
    const options:Peer[]=[]
    const relative:Peer[]=[]
    for(const r of rows){
      const calendar=aligned(anchor,r)
      const staggered=aligned(anchor,r,true)
      if((!calendar && !staggered) || (r.afterReport.company===company &&
        r.afterReport.target.normalize('NFKC').toLowerCase()===selected.target.normalize('NFKC').toLowerCase()))continue
      const option=read(r)
      if(option && calendar)options.push(option)
      if(option && staggered)relative.push(option)
    }
    return {selected,options,relative}
  }

  operatingSpending(company:string,value:unknown){
    const parsed=spendingScope.safeParse(value)
    if(!parsed.success || parsed.data.cutoff>new Date().toISOString().slice(0,10))
      throw new ProcessCatalogError('invalid')
    const {process,review,recorded,cutoff}=parsed.data
    const reviews=this.operatingImpacts(company,process,cutoff)
    const row=reviews.find(r=>r.previous===review && r.recorded===recorded)
    if(!row || row.beforeReport.company!==company || row.afterReport.company!==company ||
       row.process!==process) throw new ProcessCatalogError('conflict')
    const reports=this.companyChanges(company).reports.filter(r=>r.recorded.slice(0,10)<=cutoff)
    const superseded=reviews.some(r=>r.previous>review && sameSeries(r,row.selection) && r.selection.date===row.selection.date) ||
      !covers(row.beforeReport,row.selection.compare,row.baseline.days,reports) ||
      !covers(row.afterReport,row.selection.date,row.baseline.days,reports)
    const entries=this.database.prepare(`SELECT record FROM impact_spending WHERE company=? AND process=?
      AND review=? AND recorded<? ORDER BY sequence DESC`).all(company,process,review,cutoff+'T24')
      .map(r=>JSON.parse(String(r.record)) as Statement)
    return {entries,superseded,currency:row.performancePlan?.currency}
  }

  saveOperatingSpending(company:string,value:unknown){
    const parsed=spendingInput.safeParse(value)
    const saved=new Date().toISOString()
    if(!parsed.success || parsed.data.cutoff!==saved.slice(0,10))throw new ProcessCatalogError('invalid')
    const {process,review,recorded,cutoff,previous,before,after}=parsed.data
    return this.transaction(()=>{
      const scope={process,review,recorded,cutoff}
      const state=this.operatingSpending(company,scope)
      if(state.superseded || previous!==state.entries.length)throw new ProcessCatalogError('conflict')
      if((state.currency && before.currency!==state.currency) || before.currency!==after.currency ||
        (before.implementation!=null && Number(before.implementation)!==0) ||
        before.allocation.normalize('NFKC').toLowerCase()===after.allocation.normalize('NFKC').toLowerCase())
        throw new ProcessCatalogError('invalid')
      const entry:Statement={...parsed.data,saved}
      this.database.prepare('INSERT INTO impact_spending VALUES (?,?,?,?,?,?)')
        .run(company,process,review,previous,saved,JSON.stringify(entry))
      return {...state,entries:[entry,...state.entries]}
    })
  }

  performancePlans(company:string,process:string,cutoff:string):PerformancePlan[]{
    if(!this.companyChanges(company).reports.some(r=>r.process===process)) throw new ApiError('NOT_FOUND')
    return this.database.prepare(`SELECT record FROM performance_plans WHERE company=? AND process=?
      AND recorded<? ORDER BY rowid DESC`).all(company,process,cutoff+'T24')
      .map(r=>JSON.parse(String(r.record)) as PerformancePlan)
  }

  savePerformancePlan(company:string,value:unknown){
    const parsed=performanceInput.safeParse(value)
    const recorded=new Date().toISOString(),today=recorded.slice(0,10)
    if(!parsed.success || !validPlan(parsed.data,today)) throw new ProcessCatalogError('invalid')
    const input=parsed.data
    return this.transaction(()=>{
      const {process,selection,baseline}=input
      const report=this.reportedRevisions(company,selection).entry.after
      const {source,reports}=this.companyChanges(company)
      if(!report || report.process!==process || !covers(report,selection.date,baseline.days,reports) ||
          this.performancePlans(company,process,today).some(p=>p.report.previous===report.previous && p.selection.date===selection.date) ||
          this.operatingImpacts(company,process,today).some(r=>r.selection.before===report.previous && r.selection.compare===selection.date))
        throw new ProcessCatalogError('conflict')
      const link=baseline.goal
      const model=link?this.companyModel(company):null
      const goalSnapshot=link && operatingTargets(model,report).find(t=>t.result===link.result)
      if(link && (!goalSnapshot || model?.companyVersion!==source.version || link.company!==company ||
        goalSnapshot.revision!==link.revision || !validMeasure(goalSnapshot,link.measure))) throw new ProcessCatalogError('conflict')
      const plan:PerformancePlan={...input,id:randomUUID(),report,recorded,
        scope:{company:source.name,version:source.version,measures:caseMeasures},...(goalSnapshot?{goalSnapshot}:{})}
      this.database.prepare('INSERT INTO performance_plans VALUES (?,?,?,?,?,?)')
        .run(company,process,report.previous,selection.date,recorded,JSON.stringify(plan))
      return plan
    })
  }

  operatingImpacts(company:string,process:string,cutoff:string):SavedImpact[] {
    if(!this.companyChanges(company).reports.some(r=>r.process===process)) throw new ApiError('NOT_FOUND')
    return this.database.prepare(`SELECT record FROM operating_impacts WHERE company=? AND process=?
      AND recorded<? ORDER BY sequence DESC`).all(company,process,cutoff+'T24')
      .map(r=>JSON.parse(String(r.record)) as SavedImpact)
  }

  saveOperatingImpact(company:string,value:unknown) {
    const parsed=impactInput.safeParse(value)
    if(!parsed.success) throw new ProcessCatalogError('invalid')
    const input=parsed.data
    const {selection,process,previous,baseline}=input
    const {compare,date,cutoff}=selection
    const recorded=new Date().toISOString()
    if(!validTransition(input) || cutoff!==recorded.slice(0,10) || input.revisit<=cutoff || !compare ||
        periodStart(date,baseline.days)<=compare) throw new ProcessCatalogError('invalid')
    return this.transaction(()=>{
      const {entry}=this.reportedRevisions(company,selection)
      const {before,after}=entry
      const {reports}=this.companyChanges(company)
      if(!before || !after || before.process!==process || after.process!==process ||
          !covers(before,compare,baseline.days,reports) || !covers(after,date,baseline.days,reports))
        throw new ProcessCatalogError('conflict')
      const rows=this.operatingImpacts(company,process,cutoff)
      if(previous!==rows.length) throw new ProcessCatalogError('conflict')
      const performancePlan=this.performancePlans(company,process,cutoff).find(p=>
        p.report.previous===before.previous && p.selection.date===compare)
      if(performancePlan || input.plan){
        if(!performancePlan || !input.plan || performancePlan.id!==input.plan.id ||
            canonicalJson(performancePlan.baseline)!==canonicalJson(baseline) ||
            canonicalJson(performancePlan.report)!==canonicalJson(before) ||
            input.plan.adopted<=performancePlan.recorded.slice(0,10) ||
            input.plan.adopted>=periodStart(date,baseline.days) ||
            rows.some(r=>r.plan?.id===input.plan!.id && (r.plan.adopted!==input.plan!.adopted ||
              (r.selection.date!==date && Math.abs(Date.parse(r.selection.date)-Date.parse(date))<baseline.days*86400000))))
          throw new ProcessCatalogError('conflict')
      }
      const series=rows.filter(r=>sameSeries(r,selection))
      for(const row of series){
        if(canonicalJson(row.rolloutEvidence??null)!==canonicalJson(input.rolloutEvidence??null) ||
            canonicalJson(row.baseline)!==canonicalJson(baseline) ||
            (row.selection.date!==date && Math.abs(Date.parse(row.selection.date)-Date.parse(date))<baseline.days*86400000))
          throw new ProcessCatalogError('conflict')
      }
      const link=baseline.goal
      if(input.scopeConfirmed && (!link || link.measure==='context')) throw new ProcessCatalogError('invalid')
      const model=link ? this.companyModel(company,series.length||performancePlan?link.revision:undefined) : null
      const goalSnapshot=link && operatingTargets(model,performancePlan?before:after).find(t=>t.result===link.result)
      if(link && (!goalSnapshot || link.company!==company || goalSnapshot.revision!==link.revision ||
          !validMeasure(goalSnapshot,link.measure) ||
          (!performancePlan && !series.length && model?.companyVersion!==this.directory().companies.find(c=>c.id===company)?.version) ||
          (series.length && (!series[0].goalSnapshot || canonicalJson(goalSnapshot)!==canonicalJson(series[0].goalSnapshot)))))
        throw new ProcessCatalogError('conflict')
      const saved:SavedImpact={...input,...(performancePlan?{performancePlan}:{}),...(goalSnapshot?{goalSnapshot}:{}),beforeReport:before,afterReport:after,recorded}
      this.database.prepare('INSERT INTO operating_impacts VALUES (?,?,?,?,?)')
        .run(company,process,previous,recorded,JSON.stringify(saved))
      return [saved,...rows]
    })
  }

  reportedDesign(company:string,value:unknown) {
    const {before,after}=this.reportedRevisions(company,value)
    return reportedDesign(before,after)
  }

  private reportedRevisions(company:string,value:unknown) {
    const parsed=reportedDesignRequest.safeParse(value)
    if(!parsed.success || parsed.data.cutoff>new Date().toISOString().slice(0,10))throw new ProcessCatalogError('invalid')
    const {date,cutoff,compare,before,after}=parsed.data
    const reports=this.companyChanges(company).reports
    const entry=reportTimeline(company,reports,date,cutoff,compare).entries.find(row=>
      row.before?.previous===before && row.after?.previous===after)
    if(!entry)throw new ProcessCatalogError('conflict')
    const read=(r?:Report)=>{
      if(!r)return
      const p=this.getProcessRevision(r.process,r.version)
      const b=this.getBlueprintRevision(r.blueprint,r.revision)
      const hash=(v:unknown)=>createHash('sha256').update(canonicalJson(v as JsonValue)).digest('hex')
      if(r.company!==company || !p || !b || p.id!==r.process || b.id!==r.blueprint ||
        p.version!==r.version || b.version!==r.revision || p.snapshot.id!==p.id || b.snapshot.id!==b.id ||
        p.snapshot.version!==p.version || b.snapshot.version!==b.version || p.snapshot.blueprintId!==b.id ||
        p.snapshot.name!==r.name || p.snapshot.ownerRole.trim()!==r.owner ||
        !(Date.parse(p.recordedAt)<=Date.parse(r.recorded) && Date.parse(b.recordedAt)<=Date.parse(r.recorded)) ||
        hash(p.snapshot)!==p.contentHash || hash(b.snapshot)!==b.contentHash)throw new ProcessCatalogError('conflict')
      return {process:p.snapshot,blueprint:b.snapshot,processSaved:p.recordedAt,blueprintSaved:b.recordedAt}
    }
    return {entry,before:read(entry.before),after:read(entry.after)}
  }

  confirmManualWork(company: string, value: unknown) {
    const parsed = operatingInput.safeParse(value)
    const recorded = new Date().toISOString()
    if (!parsed.success || parsed.data.end > recorded.slice(0,10)) throw new ProcessCatalogError('invalid')
    const input = parsed.data
    return this.transaction(() => {
      const view = this.companyChanges(company)
      const p = view.source.processes.find(x => x.source === input.process)
      if (!p || view.fingerprint !== input.fingerprint || view.reports.length !== input.previous ||
          input.owner !== fieldValue(p, 'owner').trim()) throw new ProcessCatalogError('conflict')
      const report: Report = { ...input, company, recorded, name: p.name, version: p.version,
        blueprint: p.blueprint, revision: p.revision, reviewer: fieldValue(p, 'reviewer') }
      this.database.prepare('INSERT INTO operating_reports (company,record) VALUES (?,?)')
        .run(company, JSON.stringify(report))
      return this.companyChanges(company)
    })
  }

  private planOrigin(companyId:string, id:string, input:import('../src/domain/company-change.js').ReviewSource, step?:string) {
    const p=this.getProcess(id)
    const b=p && this.getBlueprint(p.blueprintId)
    const company=this.directory().companies.find(c=>c.id===companyId)
    if(!p || !b || !company) throw new ProcessCatalogError('conflict')
    const entry={p,b,companyId,name:company.name,valid:true,links:[]}
    const goals=traceGoals(company,this.companyModel(companyId),[entry]).get(id)
    const row=goalEvidence(entry,this.invoiceJournal(id),Date.now()).find(r=>
      r.reference===input.reference && r.stage===input.stage)
    const review=row?.reviews.findLast(r=>r.result===input.result && r.revision===input.revision)
    if(!row?.revisionCurrent || !goals || goals.revision!==input.revision ||
      !goals.paths.some(path=>path.result.id===input.result) || !review ||
      review.reference!==input.reference || review.previous!==input.previous ||
      review.decision!=='Explore a change') throw new ProcessCatalogError('conflict')
    if(step && (row.simulation || !row.identity || row.gaps.length || review.reasons.length || !review.aligned ||
      review.reading===null || !row.sample.trace.records.some(record=>record.events.some(event=>event.step===step))))
      throw new ProcessCatalogError('conflict')
    return {...input,recorded:review.recorded,simulation:row.simulation,
      contextual:row.simulation || !!row.gaps.length || !!review.reasons.length || review.reading===null}
  }

  changeCompanyPlan(company:string, value:unknown) {
    const parsed=planCommand.safeParse(value)
    if (!parsed.success) throw new ProcessCatalogError('invalid')
    const command=parsed.data
    return this.transaction(()=>{
      const {source,plans,fingerprint,reports}=this.companyChanges(company)
      const updated=new Date().toISOString()
      if (command.action!=='discard' && command.fingerprint!==fingerprint) throw new ProcessCatalogError('conflict')
      if (command.action==='history') {
        if (plans.length>=30 || reports.length!==command.reports) throw new ProcessCatalogError('conflict')
        const {selection,side}=command
        const pinned=this.reportedRevisions(company,selection)
        const report=pinned.entry[side]
        const past=pinned[side]
        const process=source.processes.find(p=>p.source===command.process)
        const current=process && this.getBlueprint(process.blueprint)
        if (!report || !past || !process || !current || process.source!==report.process ||
          process.blueprint!==report.blueprint || plans.some(p=>p.reported?.previous===report.previous))
          throw new ProcessCatalogError('conflict')
        const {edits,skipped}=reportedRoles(process,report,past.blueprint,current)
        if (!edits.length || edits.length>2000) throw new ProcessCatalogError('invalid')
        const {previous,recorded,version,revision,blueprint}=report
        const plan:CompanyChange={
          id:randomUUID(),name:command.name,version:1,updated,fingerprint,edits,
          baseline:selectedBaseline(source,[process.source]),
          copies:[{source:process.source,id:randomUUID(),version:process.version,blueprint,revision:process.revision}],
          reported:{previous,recorded,version,revision,blueprint,process:process.source,skipped,
            cutoff:selection.cutoff,date:side==='before'?selection.compare:selection.date},
        }
        this.database.prepare('INSERT INTO company_changes VALUES (?,?,?)').run(plan.id,company,JSON.stringify(plan))
      } else if (command.action==='copy') {
        if (plans.length>=30 || new Set(command.processes).size!==command.processes.length ||
          command.processes.some(id=>!source.processes.some(p=>p.source===id))) throw new ProcessCatalogError('invalid')
        const review=command.review
        if(review && (command.processes.length!==1 || plans.some(({origin})=>
          origin?.reference===review.reference && origin.previous===review.previous)))
          throw new ProcessCatalogError('conflict')
        const impact=command.impact
        if(impact){
          const target=source.processes.find(p=>p.source===impact.process)
          if(review || command.schedule || command.policy!=='inherit' || impact.company!==company ||
             !target || command.processes.length!==1 || command.processes[0]!==impact.process)
            throw new ProcessCatalogError('invalid')
          const cutoff=updated.slice(0,10)
          const rows=this.operatingImpacts(company,impact.process,cutoff)
          const row=rows.find(r=>matchesReview(impact,r))
          if(!row || impactWarning(row,rows,reports) || row.afterReport.blueprint!==target.blueprint ||
             plans.some(p=>matchesReview(p.impact,row)))throw new ProcessCatalogError('conflict')
          const {entry}=this.reportedRevisions(company,{...row.selection,cutoff})
          if(!entry.before || !entry.after || canonicalJson(entry.before)!==canonicalJson(row.beforeReport) ||
             canonicalJson(entry.after)!==canonicalJson(row.afterReport)) throw new ProcessCatalogError('conflict')
        }
        const {assignment}=command
        if(assignment && !review)throw new ProcessCatalogError('invalid')
        const origin=review && this.planOrigin(company,command.processes[0],review,assignment?.step)
        const baseline=selectedBaseline(source,command.processes)
        const next:CompanyChange={origin,impact,id:randomUUID(),name:command.name,schedule:command.schedule,baseline,version:1,updated,fingerprint,
          copies:baseline.processes.map(p=>({source:p.source,id:randomUUID(),version:p.version,blueprint:p.blueprint,revision:p.revision})),
          edits:command.policy==='inherit'?[]:baseline.fields.filter(f=>['policy','tolerance'].includes(f.key)&&f.value)
            .map(({key,value})=>({key,value}))}
        if(assignment){
          const p=baseline.processes[0]
          const key=stepRoleKey(p.source,p.blueprint,assignment.step)
          const role=p.fields.find(field=>field.key===key)
          if(!role || role.value===assignment.value)throw new ProcessCatalogError('invalid')
          next.edits.push({key,value:assignment.value})
        }
        this.database.prepare('INSERT INTO company_changes VALUES (?,?,?)').run(next.id,company,JSON.stringify(next))
      } else {
        const plan=plans.find(p=>p.id===command.id)
        if (!plan || plan.version!==command.version) throw new ProcessCatalogError('conflict')
        if (command.action==='discard') {
          this.database.prepare('DELETE FROM company_changes WHERE id=? AND company=?').run(plan.id,company)
        } else {
          const changed=plan.fingerprint!==fingerprint
          if (changed && (command.action==='review' || !command.rebaseOwner)) throw new ProcessCatalogError('conflict')
          const next:CompanyChange={...plan,version:plan.version+1,updated}
          if (command.action==='review') {
            this.confirmPlanImpact(company,plan,reports)
            next.reviewedBy=command.owner
          } else {
            const processes=plan.copies.map(c=>c.source)
            if(processes.some(id=>!source.processes.some(p=>p.source===id))) throw new ProcessCatalogError('conflict')
            const baseline=selectedBaseline(source,processes)
            const valid=new Map(compareChanges(baseline,baseline,[]).map(r=>[r.key,r]))
            if (new Set(command.edits.map(e=>e.key)).size!==command.edits.length ||
              command.edits.some(e=>{
                const field=valid.get(e.key)
                return !field || !validValue(field,e.value)
              })) throw new ProcessCatalogError('invalid')
            next.name=command.name
            next.edits=command.edits
            next.baseline=baseline
            next.fingerprint=fingerprint
            if (changed) next.rebaseOwner=command.rebaseOwner
            delete next.reviewedBy
          }
          this.database.prepare('UPDATE company_changes SET record=? WHERE company=? AND id=?').run(JSON.stringify(next),company,plan.id)
        }
      }
      return this.companyChanges(company)
    })
  }

  private comparisonKey(process:ManagedProcess, link:ManagedProcess['workflows'][number]) {
    return createHash('sha256').update(JSON.stringify([process.blueprintId,link.url,link.blueprintVersion,
      link.serviceRevision,link.linkedAt,link.lifecycle,link.verification])).digest('hex')
  }
  private studioBinding(company:string, id:string, environment:string, workflow:string) {
    const process=this.getProcess(id)
    if (!process || !this.directory().adoptions.some(a=>a.companyId===company && a.processId===id && a.blueprintId===process.blueprintId)) return
    const link=process.workflows.find(w=>{
      const target=studioWorkflowIdentity(w.url)
      return w.verification==='service-verified' && target?.environmentId===environment && target.workflowId===workflow
    })
    if (link) return {version:process.version,key:this.comparisonKey(process,link)}
  }

  recordStudioComparison(company:string, process:ManagedProcess, link:ManagedProcess['workflows'][number], check:StudioComparison, revision?:string) {
    this.transaction(()=>{
      const scope=[company,process.id,check.environment,check.workflow] as const
      const binding=this.studioBinding(...scope)
      if (!binding || process.id!==check.process || binding.version!==process.version ||
          binding.key!==this.comparisonKey(process,link)) throw new ApiError('VERSION_CONFLICT')
      // Preserve the one pre-history observation without inventing a save date or version.
      this.database.prepare(`INSERT INTO studio_comparison_history(company,process,environment,workflow,binding,data)
        SELECT company,process,environment,workflow,binding,data FROM studio_comparisons
        WHERE company=? AND process=? AND environment=? AND workflow=?
        AND NOT EXISTS(SELECT 1 FROM studio_comparison_history WHERE company=? AND process=? AND environment=? AND workflow=?)`)
        .run(...scope,...scope)
      const values=[...scope,binding.key,JSON.stringify(check)] as const
      this.database.prepare(`INSERT INTO studio_comparison_history(company,process,environment,workflow,binding,data,
        recorded,process_version,blueprint_version,service_version) VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .run(...values,new Date().toISOString(),process.version,link.blueprintVersion,
          revision && revision.length<=160 && check.status!=='missing' ? revision : null)
      this.database.prepare('INSERT OR REPLACE INTO studio_comparisons VALUES (?,?,?,?,?,?)').run(...values)
    })
  }

  studioHistory(company:string, id:string, environment:string, workflow:string):StudioObservation[] {
    const scope=[company,id,environment,workflow] as const
    const binding=this.studioBinding(...scope)
    if (!binding) throw new ApiError('NOT_FOUND')
    const filter='WHERE company=? AND process=? AND environment=? AND workflow=?'
    const rows=this.database.prepare('SELECT * FROM studio_comparison_history '+filter+' ORDER BY sequence DESC').all(...scope)
    if (!rows.length) rows.push(...this.database.prepare('SELECT 0 AS sequence,binding,data FROM studio_comparisons '+filter).all(...scope))
    return rows.map(row=>{
      const {checkedAt,status,lifecycle,revision}=JSON.parse(String(row.data)) as StudioComparison
      return {checkedAt,status,lifecycle,revision,sequence:Number(row.sequence),bindingCurrent:row.binding===binding.key,
        recorded:row.recorded ? String(row.recorded) : null,processVersion:Number(row.process_version)||null,
        blueprintVersion:Number(row.blueprint_version)||null,serviceVersion:row.service_version ? String(row.service_version) : null}
    })
  }
  private studioChecks(company:string, process:ManagedProcess):StudioComparison[] {
    if (!process.workflows.length) return []
    const select=this.database.prepare('SELECT binding,data FROM studio_comparisons WHERE company=? AND process=? AND environment=? AND workflow=?')
    return process.workflows.flatMap(link=>{
      const identity=studioWorkflowIdentity(link.url)
      if (!identity || link.verification!=='service-verified') return []
      const row=select.get(company,process.id,identity.environmentId,identity.workflowId)
      return row && row.binding===this.comparisonKey(process,link) ? [JSON.parse(String(row.data)) as StudioComparison] : []
    })
  }
  // Compare the proposed names without returning other companies' settings or observations.
  previewFinanceReferences(raw: unknown): ReferenceMatches {
    const request = referencePreview.safeParse(raw)
    if (!request.success) throw new ApiError('INVALID_BLUEPRINT')
    const input = request.data
    const { companies } = this.directory()
    const target = companies.find(c => c.id === input.company)
    if (!target || target.version !== input.version || target.entity !== input.entity)
      throw new ApiError('VERSION_CONFLICT')
    const latest = this.database.prepare('SELECT data FROM company_designs WHERE company=? ORDER BY revision DESC LIMIT 1')
    const report: ReferenceMatches = { checked: 0, unresolved: 0, matches: [] }
    for (const company of companies) {
      if (company.id === target.id) continue
      const row = latest.get(company.id)
      const revision = row && JSON.parse(String(row.data)) as Proposal
      if (revision?.draft.environment === 'Independent') continue
      const core = revision?.draft.core
      if (!revision || !company.entity || !core?.environmentId || core.entity !== company.entity) {
        report.unresolved++
        continue
      }
      if (core.environmentId.toLowerCase() !== input.environmentId.toLowerCase()) continue
      if (company.entity.toLowerCase() === target.entity.toLowerCase()) {
        report.unresolved++
        continue
      }
      const values = financeValues(revision.draft)
      const before: string[] = [], after: string[] = []
      let complete = true
      for (const [key, label] of definitions) {
        if (key !== 'ledger' && key !== 'calendar') continue
        const change = input[key]
        if (!change) continue
        const name = values[key].toLowerCase()
        if (!name) complete = false
        else {
          if (name === change.before.toLowerCase()) before.push(label)
          if (name === change.after.toLowerCase()) after.push(label)
        }
      }
      if (complete) report.checked++
      else report.unresolved++
      if (before.length || after.length)
        report.matches.push({ name: companyLabel(company), revision: revision.version, before, after })
    }
    return report
  }

  companyDesign(id:string):CompanyView {
    const d=this.directory()
    const company=d.companies.find(c=>c.id===id)
    if(!company)throw new ApiError('VERSION_CONFLICT')
    const studioChecks:StudioComparison[]=[]
    const observations:Record<string,number>={}
    const counts=new Map<string,number>()
    for(const row of this.database.prepare('SELECT record FROM invoice_journal').all()){
      const i=JSON.parse(String(row.record)) as Improvement
      if(i.company!==id||!i.later)continue
      const key=JSON.stringify([i.process,i.blueprint,i.after])
      counts.set(key,(counts.get(key)??0)+1)
    }
    const links=d.adoptions.filter(a=>a.companyId===id).map(a=>{
      const p=this.getProcess(a.processId),source=this.getProcess(a.sourceId)
      if(!p)throw new ApiError('VERSION_CONFLICT')
      studioChecks.push(...this.studioChecks(id,p))
      observations[p.id]=counts.get(JSON.stringify([p.id,p.blueprintId,this.getBlueprint(p.blueprintId)?.version]))??0
      return [a,p,source?.version,source?.blueprintId,this.getBlueprint(a.baseId)?.version,this.getBlueprint(p.blueprintId)?.version]
    })
    const history=this.database.prepare('SELECT data FROM company_designs WHERE company=? ORDER BY revision DESC LIMIT 30').all(id).map(r=>JSON.parse(String(r.data)) as Proposal)
    const latest=this.database.prepare('SELECT data FROM company_designs WHERE company=? ORDER BY revision DESC LIMIT 1')
    const saved=history[0]?.draft
    const target=saved?.environment==='Dynamics 365'&&company.entity&&saved.core?.entity===company.entity
      ?saved.core.environmentId.toLowerCase():''
    const peers:NonNullable<CompanyView['peers']>=[]
    const sharedFinance:NonNullable<CompanyView['sharedFinance']>=[]
    for(const c of d.companies){
      if(c.id===id||!c.entity)continue
      const sameCode=c.entity.toLowerCase()===company.entity.toLowerCase()
      if(!target&&!sameCode)continue
      const row=latest.get(c.id)
      const revision=row?JSON.parse(String(row.data)) as Proposal:undefined
      const draft=revision?.draft
      const core=draft?.environment==='Dynamics 365'?draft.core:undefined
      const environmentId=core&&core.entity===c.entity?core.environmentId:''
      if(sameCode)peers.push({name:companyLabel(c),environmentId})
      if(!target||sameCode||!revision||!draft||environmentId.toLowerCase()!==target)continue
      const mine=financeValues(saved),theirs=financeValues(draft)
      const labels=definitions.filter(([key])=>mine[key]&&mine[key].toLowerCase()===theirs[key].toLowerCase()).map(([,label])=>label)
      if(labels.length)sharedFinance.push({name:companyLabel(c),revision:revision.version,labels})
    }
    const match=company.entity?peers.length+1:0
    const current=assess(id,{pack:'Acquisition',environment:'Independent'},d,this.listProcesses(),this.listBlueprints(),this.blueprintOrigins())
    const priceSwitchBlocks:Record<string,string> = {}
    const invoices = current.processes.filter(p=>p.priceRule)
    for (const p of invoices) {
      const link = d.adoptions.find(a=>a.processId===p.id)!
      const reason = link.template ? 'This process belongs to a company template. Review the template before changing its policy.'
        : invoices.some(other=>other.priceRule!==p.priceRule) ? 'Both rules are already adopted. Review the other process in Business Core.'
        : this.listStudioDraftJobs(p.id,1).total ? 'This process has Studio draft history. Review it in Workflows before planning a replacement.'
        : undefined
      if (reason) priceSwitchBlocks[p.id]=reason
    }
    // Local rehearsal history belongs outside the design fingerprint. Saving a
    // sample must never invalidate a plan or turn it into deployment evidence.
    const {saved:verifiedSamples,unavailable}=this.companySampleHistory(id)
    const packs=verifiedSamples.map(({config,process,revision,time})=>({config,process,revision,time}))
    const byProcess=new Map<string,Trial[]>()
    for (const row of this.database.prepare('SELECT record FROM invoice_trials WHERE company=? ORDER BY rowid DESC').iterate(id)) {
      const trial=JSON.parse(String(row.record)) as Trial
      const series=byProcess.get(trial.process) ?? []
      series.push(trial)
      byProcess.set(trial.process,series)
    }
    const trials=Array.from(byProcess.values(),trialSummary)
    const templates = this.companyTemplates()
    const linkedRequirements = d.adoptions.flatMap(a=>{
      if (a.companyId!==id || !a.template) return []
      const t=templates.find(t=>t.id===a.template?.id)
      const item=t?.items.find(i=>i.processId===a.sourceId && i.processVersion===a.sourceVersion &&
        i.blueprintId===a.baseId && i.blueprintVersion===a.baseVersion)
      return t && item?.requirements ? [{process:a.processId,template:t.name,file:item.requirements}] : []
    })
    const linkedFinance = templates.flatMap(t=>{
      if (!t.finance) return []
      const processes = d.adoptions.filter(a=>a.companyId===id && a.template?.id===t.id)
        .map(a=>this.getProcess(a.processId)?.name ?? a.processId)
      return processes.length ? [{id:t.id,name:t.name,finance:t.finance,processes}] : []
    })
    const coverReports=this.coverReports(id)
    return {current,...(coverReports.length?{coverReports}:{}),...(linkedRequirements.length?{linkedRequirements}:{}),...(linkedFinance.length?{linkedFinance}:{}),...(studioChecks.length?{studioChecks}:{}),duplicate:match>1,peers,sharedFinance,history,observations,priceSwitchBlocks,rehearsals:{packs,trials,...(unavailable.length?{unavailable}:{})},fingerprint:createHash('sha256').update(JSON.stringify({company,links,observations,match,companyPacks,...(peers.length?{peers}:{})})).digest('hex')}
  }
  creationProfile(scope:CreationScope){
    const view=this.companyDesign(scope.id)
    if(!isDeepStrictEqual(ledgerSelection(view,true),scope) || view.duplicate ||
      view.history[0].draft.pack!=='Core Finance' || !view.history[0].draft.owner.trim())throw new ApiError('VERSION_CONFLICT')
    return view.history[0].draft.core?.profile
  }

  creationAttempt(scope:CreationScope,target:Registration,ledger=false) {
    const table=ledger?'finance_ledger_attempts':'finance_creation_attempts'
    const row=this.database.prepare('SELECT data FROM '+table+' WHERE (host=? OR environment=?) AND code=?')
      .get(target.host,scope.environment.toLowerCase(),scope.entity)
    if(!row)return
    const saved=attempt.parse(JSON.parse(String(row.data)))
    if(saved.host!==target.host || saved.tenant!==target.tenantId || saved.selection.id!==scope.id ||
      saved.selection.environment!==scope.environment)throw new ApiError('VERSION_CONFLICT')
    return saved
  }

  saveCreationAttempt(value:Attempt,ledger=false){
    const table=ledger?'finance_ledger_attempts':'finance_creation_attempts'
    const entry=attempt.parse(value)
    const {host,selection}=entry
    this.transaction(()=>{
      this.creationProfile(selection)
      const params=[host,selection.entity,selection.environment.toLowerCase()]
      if(entry.state==='pending'){
        if(ledger){
          const row=this.database.prepare('SELECT data FROM finance_creation_attempts WHERE host=? AND code=? AND environment=?').get(...params)
          const prior=row && attempt.parse(JSON.parse(String(row.data)))
          if(!prior || prior.state!=='confirmed' || prior.tenant!==entry.tenant ||
            !isDeepStrictEqual(prior.selection,selection))throw new ApiError('VERSION_CONFLICT')
        }
        this.database.prepare('INSERT INTO '+table+' VALUES (?,?,?,?)').run(...params,JSON.stringify(entry))
        return
      }
      const prior=entry.state==='confirmed'?'acknowledged':'pending'
      const saved=this.database.prepare('UPDATE '+table+' SET data=? WHERE host=? AND code=? AND environment=? AND data=?')
        .run(JSON.stringify(entry),...params,JSON.stringify({...entry,state:prior,failure:undefined,reconciledAt:undefined}))
      if(saved.changes!==1)throw new ApiError('VERSION_CONFLICT')
    })
  }

  private inspectionBinding(scope:CreationScope,target:Registration){
    const company=this.creationAttempt(scope,target)
    const ledger=this.creationAttempt(scope,target,true)
    if(company?.state!=='confirmed' || !isDeepStrictEqual(company.selection,scope) ||
      scope.environment.toLowerCase()!==target.environment.toLowerCase() || ledger?.state==='confirmed' ||
      (ledger && !isDeepStrictEqual(ledger.selection,scope)))return
    // Never store a second copy of the mapping. A new reservation or state change
    // retires the earlier inspection, even within the same design revision.
    return createHash('sha256').update(JSON.stringify([
      creationScope.parse(scope),registration.parse(target),company.started,ledger?.started,ledger?.state,
    ])).digest('hex')
  }

  recordLedgerInspection(scope:CreationScope,target:Registration,value:unknown) {
    const observation=ledgerInspection.parse(value)
    this.transaction(()=>{
      this.creationProfile(scope)
      const binding=this.inspectionBinding(scope,target)
      if(!binding)throw new ApiError('VERSION_CONFLICT')
      this.database.prepare('INSERT OR REPLACE INTO initial_ledger_inspections VALUES (?,?,?)')
        .run(scope.id,binding,JSON.stringify(observation))
    })
  }

  lastLedgerInspection(scope:CreationScope,target:Registration) {
    const binding=this.inspectionBinding(scope,target)
    if(!binding)return
    const row=this.database.prepare('SELECT data FROM initial_ledger_inspections WHERE company=? AND binding=?')
      .get(scope.id,binding)
    if(row)return ledgerInspection.parse(JSON.parse(String(row.data)))
  }

  recordDirectFinance(value:unknown) {
    const receipt=directReceipt.parse(value)
    const scope=receipt.selection
    this.transaction(()=>{
      if(!isDeepStrictEqual(scope,ledgerSelection(this.companyDesign(scope.id),true))) throw new ApiError('VERSION_CONFLICT')
      this.database.prepare('INSERT OR REPLACE INTO direct_finance_checks VALUES (?,?,?)')
        .run(scope.id,scope.version,JSON.stringify(receipt))
    })
  }

  beginInvoiceAttempt(receipt:CheckReceipt,expected:InvoiceAttempt['expected']){
    const draft=checkReceipt.parse(receipt)
    if(draft.run)throw new ApiError('VERSION_CONFLICT')
    const attempt=invoiceAttempt.parse({requested:new Date().toISOString(),expected})
    const inserted=this.database.prepare(`INSERT OR IGNORE INTO invoice_check_attempts
      SELECT url,data,? FROM company_invoice_checks WHERE company=? AND process=? AND url=? AND data=?`)
      .run(JSON.stringify(attempt),draft.company,draft.process,draft.url,JSON.stringify(draft))
    if(inserted.changes!==1)throw new ApiError('VERSION_CONFLICT')
    return (patch:Partial<Pick<InvoiceAttempt,'executionRequested'|'observed'|'routing'|'disabledAt'>>)=>{
      const next=invoiceAttempt.parse({...attempt,...patch})
      const updated=this.database.prepare('UPDATE invoice_check_attempts SET evidence=? WHERE url=? AND draft=? AND evidence=?')
        .run(JSON.stringify(next),draft.url,JSON.stringify(draft),JSON.stringify(attempt))
      if(updated.changes!==1)throw new ApiError('VERSION_CONFLICT')
      Object.assign(attempt,next)
    }
  }

  recordInvoiceCheck(value:CheckReceipt){
    const entry=checkReceipt.parse(value)
    if(!entry.run){
      this.database.prepare('INSERT INTO company_invoice_checks VALUES (?,?,?,?)')
        .run(entry.company,entry.process,entry.url,JSON.stringify(entry))
      return
    }
    const initial=checkReceipt.parse({...entry,run:undefined})
    const update=this.database.prepare('UPDATE company_invoice_checks SET data=? WHERE company=? AND process=? AND url=? AND data=?')
      .run(JSON.stringify(entry),entry.company,entry.process,entry.url,JSON.stringify(initial))
    if(update.changes!==1)throw new ApiError('VERSION_CONFLICT')
  }

  invoiceChecks(company:string){
    // Completed receipts replace the draft data, so only incomplete attempts join.
    // Older requests without confirmed shutdown still need operator attention.
    return this.database.prepare(`SELECT c.data,a.evidence FROM company_invoice_checks c
      LEFT JOIN invoice_check_attempts a ON c.url=a.url AND c.data=a.draft
      WHERE c.company=? AND (
        c.rowid IN (SELECT rowid FROM company_invoice_checks WHERE company=? ORDER BY rowid DESC LIMIT 50)
        OR (a.url IS NOT NULL AND json_extract(a.evidence,'$.disabledAt') IS NULL)
      ) ORDER BY c.rowid DESC`).all(company,company).map(row=>{
        const receipt=checkReceipt.parse(JSON.parse(String(row.data)))
        return row.evidence==null?receipt:{...receipt,attempt:invoiceAttempt.parse(JSON.parse(String(row.evidence)))}
      })
  }

  async invoiceBinding(input:{company:string;process:string;version:number;fingerprint:string;blueprintVersion:number},target:Registration){
    const seed=getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!
    const pack=await invoiceStarter(seed)
    const namespace='finance-invoice-v'+pack.revision
    const base=this.getBlueprint(namespace+'-blueprint-1')
    if(!base)throw new ApiError('VERSION_CONFLICT')
    const expected=await importProcessPack(encodeProcessPack(pack),{namespace,existingIds:[],localOwner:'Accounts payable',importedAt:base.createdAt})
    const view=this.companyDesign(input.company)
    const latest=view.history[0]
    const scope=ledgerSelection(view,true)
    const p=this.getProcess(input.process)
    const b=p && this.getBlueprint(p.blueprintId)
    const link=this.directory().adoptions.find(a=>a.companyId===input.company && a.processId===input.process)
    if(!scope || !scope.afterSetup || view.duplicate || scope.version!==input.version || input.fingerprint!==scope.fingerprint ||
      scope.environment.toLowerCase()!==target.environment.toLowerCase() || latest.draft.core?.mode!=='New company' ||
      !latest.draft.financeAreas?.includes('Source to pay') || !link || !p || !b || b.version!==input.blueprintVersion ||
      p.businessArea!=='Source to pay' || link.blueprintId!==b.id || link.baseId!==base.id ||
      link.sourceId!==expected.pack.processes[0].process.id || link.baseVersion!==1 || link.sourceVersion!==1 ||
      !isDeepStrictEqual(this.getBlueprint(base.id),expected.pack.blueprints[0]) ||
      !isDeepStrictEqual(this.getProcess(link.sourceId),expected.pack.processes[0].process) ||
      !isDeepStrictEqual(b,localBlueprint(base,b.id,b.createdAt)) ||
      !isDeepStrictEqual(this.blueprintOrigins()[b.id]?.collection,expected.pack.extensions[collectionKey]))
      throw new ApiError('VERSION_CONFLICT')
    const selection={...scope,afterSetup:true as const}
    const entity=this.creationAttempt(selection,target)
    const ledger=this.creationAttempt(selection,target,true)
    const check=this.latestDirectFinance(selection,target)
    const original=view.history.find(v=>v.version===entity?.selection.version)
    if(!entity || !ledger || !original || entity.state!=='confirmed' || ledger.state!=='confirmed' ||
      !isDeepStrictEqual(entity.selection,ledger.selection) ||
      !isDeepStrictEqual({...entity.selection,version:scope.version,fingerprint:scope.fingerprint},scope) ||
      original.fingerprint!==entity.selection.fingerprint ||
      !isDeepStrictEqual(original.draft.core?.profile,latest.draft.core.profile) ||
      !check || invoiceFinanceGap({company:entity,ledger,check},Date.now()))
      throw new ApiError('VERSION_CONFLICT')
    return {selection,target,checkedAt:check.checkedAt,process:p.id,blueprint:b.id,blueprintVersion:b.version}
  }

  latestDirectFinance(scope:LedgerScope,target:Registration) {
    if(!isDeepStrictEqual(scope,ledgerSelection(this.companyDesign(scope.id),true)))return
    const row=this.database.prepare('SELECT data FROM direct_finance_checks WHERE company=? AND revision=?').get(scope.id,scope.version)
    if(!row)return
    const receipt=directReceipt.parse(JSON.parse(String(row.data)))
    if(isDeepStrictEqual(receipt.selection,scope) && isDeepStrictEqual(receipt.target,target))return receipt
  }

  recordFinanceCheck(value:unknown) {
    const receipt = financeReceipt.parse(value)
    const scope = receipt.selection
    this.transaction(()=>{
      if (!isDeepStrictEqual(scope,ledgerSelection(this.companyDesign(scope.id),scope.afterSetup))) throw new ApiError('VERSION_CONFLICT')
      this.database.prepare('INSERT INTO finance_checks VALUES (?,?,?,?,?)').run(
        scope.id,scope.version,receipt.workflow,receipt.runId,JSON.stringify(receipt))
    })
  }

  financeHistory(scope:LedgerScope) {
    if (!isDeepStrictEqual(scope,ledgerSelection(this.companyDesign(scope.id),scope.afterSetup))) throw new ApiError('VERSION_CONFLICT')
    return this.database.prepare('SELECT data FROM finance_checks WHERE company=? AND revision<=? ORDER BY rowid DESC')
      .all(scope.id,scope.version).map(row=>financeReceipt.parse(JSON.parse(String(row.data))))
      .filter(receipt=>sameFinanceTarget(scope,receipt.selection))
  }

  latestFinanceCheck(scope:LedgerScope) {
    if (!isDeepStrictEqual(scope,ledgerSelection(this.companyDesign(scope.id),scope.afterSetup))) return
    const row = this.database.prepare(`SELECT data FROM finance_checks WHERE company=? AND revision=?
      AND COALESCE(json_extract(data,'$.selection.afterSetup'),0)=?
      AND COALESCE(json_extract(data,'$.selection.preflight'),0)=?
      ORDER BY rowid DESC LIMIT 1`)
      .get(scope.id,scope.version,scope.afterSetup ? 1 : 0,scope.preflight ? 1 : 0)
    if (!row) return
    const receipt = financeReceipt.parse(JSON.parse(String(row.data)))
    return isDeepStrictEqual(scope,receipt.selection) ? receipt : undefined
  }

  setupBaselines(company:string):Register {
    return this.baselineRegister(this.companyDesign(company))
  }

  private baselineRegister(view:CompanyView):Register {
    const company=view.current.company
    const draft=view.history[0]?.draft
    const core=draft?.core
    if(!core || draft.environment!=='Dynamics 365'||core.mode!=='Existing company'||
      !company.entity||core.entity!==company.entity||!core.environmentId)return {entries:[]}
    const entries=this.database.prepare(
      'SELECT record FROM setup_baselines WHERE company=? AND entity=? AND environment=? ORDER BY sequence DESC LIMIT 30'
    ).all(company.id,company.entity,core.environmentId.toLowerCase()).map(r=>JSON.parse(String(r.record)) as Approval)
    if(!entries.length)return {entries}
    const row=this.database.prepare('SELECT data FROM company_designs WHERE company=? AND revision=?')
      .get(company.id,entries[0].baseline)
    const active=row && JSON.parse(String(row.data)) as Proposal
    if(!active || !eligibleBaseline(company,draft,active))throw new ApiError('VERSION_CONFLICT')
    return {entries,active}
  }

  recordSetupBaseline(value:unknown) {
    const input=baselineDecision.parse(value)
    return this.transaction(()=>{
      const view=this.companyDesign(input.company)
      const latest=view.history[0]
      const base=view.history.find(r=>r.version===input.baseline)
      const prior=this.baselineRegister(view).entries[0]
      const recorded=new Date().toISOString()
      if(!base||!latest||!eligibleBaseline(view.current.company,latest.draft,base)||
         latest.version!==input.version||view.fingerprint!==input.fingerprint||
         base.fingerprint!==view.fingerprint||latest.fingerprint!==view.fingerprint||
         view.current.company.entity!==input.entity||
         latest.draft.core?.environmentId.toLowerCase()!==input.environment||
         designIssues(view.current,base.draft,view.duplicate,view.peers).length||
         input.previous!==(prior?prior.previous+1:0)||prior?.baseline===input.baseline||
         input.effective<base.date.slice(0,10)||input.effective>recorded.slice(0,10)||
         (prior && input.effective<prior.effective))throw new ApiError('VERSION_CONFLICT')
      this.database.prepare('INSERT INTO setup_baselines VALUES (?,?,?,?,?)')
        .run(input.company,input.entity,input.environment,input.previous+1,JSON.stringify({...input,recorded}))
      return this.baselineRegister(view)
    })
  }

  setupFollowUps(value:unknown):FollowUp[] {
    const {company,baseline}=followUpScope.omit({setting:true}).parse(value)
    const view=this.companyDesign(company)
    const {active}=this.baselineRegister(view)
    const base=active?.version===baseline?active:view.history.find(r=>r.version===baseline)
    if(!base || !baselineReport(view.current.company,view.history[0].draft,base))throw new ApiError('VERSION_CONFLICT')
    return this.database.prepare(
      `SELECT record FROM (
         SELECT record, sequence, ROW_NUMBER() OVER (PARTITION BY setting ORDER BY sequence DESC) AS position
         FROM setup_follow_ups WHERE company=? AND baseline=?
       ) WHERE position<=30 ORDER BY sequence DESC`
    ).all(company,baseline).map(row=>JSON.parse(String(row.record)) as FollowUp)
  }

  recordSetupFollowUp(value:unknown) {
    const input=followUpInput.parse(value)
    return this.transaction(()=>{
      const {company,baseline,setting,version,previous,fingerprint,until}=input
      const view=this.companyDesign(company)
      const latest=view.history[0]
      const {active,entries}=this.baselineRegister(view)
      const base=active??view.history.find(r=>r.version===baseline)
      if(base?.version!==baseline||input.approval!==(active?entries[0].previous+1:undefined))throw new ApiError('VERSION_CONFLICT')
      if(!base || !latest || latest.version!==version || view.fingerprint!==fingerprint)
        throw new ApiError('VERSION_CONFLICT')
      const row=baselineReport(view.current.company,latest.draft,base,entries[0]?.effective)?.find(r=>r.key===setting)
      const recorded=new Date().toISOString()
      if(!row || row.finding==='Matches baseline' ||
         (until && (row.finding!=='Possible drift' || until<recorded.slice(0,10) ||
          latest.fingerprint!==fingerprint || base.fingerprint!==fingerprint))) throw new ApiError('VERSION_CONFLICT')
      const last=this.database.prepare(
        'SELECT MAX(sequence) AS seq FROM setup_follow_ups WHERE company=? AND baseline=? AND setting=?'
      ).get(company,baseline,setting)
      if((last?.seq??0)!==previous)throw new ApiError('VERSION_CONFLICT')
      const entry:FollowUp={...input,recorded,finding:row.finding}
      this.database.prepare('INSERT INTO setup_follow_ups VALUES (?,?,?,?,?)')
        .run(company,baseline,setting,previous+1,JSON.stringify(entry))
      return entry
    })
  }

  startFinanceCompany(value:unknown,environmentId='') {
    const input=financeRequest.parse(value)
    return this.transaction(()=>{
      if(this.directory().companies.some(c=>c.entity.trim().toUpperCase()===input.entity))
        throw new ProcessCatalogError('conflict')
      const company=this.saveCompany({name:input.name,entity:input.entity,version:1})
      const draft=financeStarter(input,environmentId)
      this.writeCompanyDesign({company:company.id,previous:0,reviewed:false,
        fingerprint:this.companyDesign(company.id).fingerprint,draft},financeOrigin)
      return company
    })
  }

  saveCompanyDesign(value:unknown){
    return this.writeCompanyDesign(value)
  }

  private writeCompanyDesign(value:unknown,starter?:typeof financeOrigin){
    const input=proposal.parse(value)
    return this.transaction(()=>{
      const state=this.companyDesign(input.company)
      if((state.history[0]?.version??0)!==input.previous||state.fingerprint!==input.fingerprint)throw new ApiError('VERSION_CONFLICT')
      if(input.draft.core && (input.draft.environment!=='Dynamics 365' || input.draft.core.entity!==state.current.company.entity))throw new ApiError('VERSION_CONFLICT')
      if(input.draft.requirements?.some(link=>!currentStep(state.current.processes,link)))throw new ApiError('VERSION_CONFLICT')
      if(input.reviewed&&designIssues(state.current,input.draft,state.duplicate,state.peers).length)throw new ApiError('VERSION_CONFLICT')
      const origin=state.history[0]?.origin ?? starter
      const record:Proposal={...input,...(origin?{origin}:{}),version:input.previous+1,date:new Date().toISOString()}
      this.database.prepare('INSERT INTO company_designs VALUES (?,?,?)').run(input.company,record.version,JSON.stringify(record))
      return this.companyDesign(input.company)
    })
  }

  executionChoices(process:string,blueprint:unknown,mode:unknown):Plan|null {
    const cadence=planCadence.parse(mode)
    const row=this.database.prepare('SELECT record FROM execution_choices WHERE process=? AND blueprint=? AND cadence=?').get(process,z.string().parse(blueprint),cadence)
    return row ? JSON.parse(String(row.record)) as Plan : null
  }
  saveChoice(value:unknown) {
    const input=stepChange.parse(value)
    return this.transaction(()=>{
      const p=this.getProcess(input.process),b=this.getBlueprint(input.blueprint)
      const current=this.executionChoices(input.process,b?.id??input.blueprint,input.cadence)
      if(!p||!b||p.blueprintId!==b.id||p.version!==input.processVersion||b.version!==input.blueprintVersion||
        (current?.revision??0)!==input.previous)throw new ApiError('VERSION_CONFLICT')
      const choices=current?.blueprint===b.id?current.choices.filter(c=>c.node!==input.node):[]
      const c=input.choice
      if(c){
        const row=planRows(b,p.ownerRole,input.cadence).find(r=>r.node.id===input.node)
        if(!row||c.node!==input.node||!row.choices.some(m=>m.method===c.method&&!m.blocked)||
          (c.checked&&(row.missing||/^unassigned$/i.test(c.owner)||(!['Person','Rule','Workflow'].includes(c.method)&&!c.reference))))
          throw new ApiError('INVALID_BLUEPRINT')
        choices.push({...c,processVersion:p.version,blueprintVersion:b.version,kind:row.node.kind})
      }
      const plan:Plan={process:p.id,processVersion:p.version,blueprint:b.id,blueprintVersion:b.version,cadence:input.cadence,revision:input.previous+1,choices}
      this.database.prepare('INSERT OR REPLACE INTO execution_choices(process,blueprint,cadence,record) VALUES (?,?,?,?)').run(p.id,b.id,input.cadence,JSON.stringify(plan))
      return plan
    })
  }

  skills(process:string) {
    return this.database.prepare('SELECT record FROM business_skill_history WHERE process=? ORDER BY revision DESC').all(process).map(row=>JSON.parse(String(row.record)) as SkillRecord)
  }
  skillImpact(id:string) {
    const companies=new Map(this.directory().adoptions.map(a=>[a.processId,a.companyId]))
    const selected=this.skills(id)[0]
    if(!selected)return []
    const copies=this.listProcesses().flatMap(p=>{
      if(companies.get(p.id)!==companies.get(id))return []
      const [record,...past]=this.skills(p.id)
      if(!record||![record,...past].some(r=>r.form.name===selected.form.name))return []
      const {body}=renderSkill(record.form,record.version)
      const stale=p.version!==record.processVersion||p.blueprintId!==record.blueprint||
        this.getBlueprint(p.blueprintId)?.version!==record.blueprintVersion
      return [{id:p.id,process:p.name,company:companies.get(p.id)??null,name:record.form.name,
        digest:createHash('sha256').update(body).digest('hex'),stale,
        current:record.trials??[],previous:past.filter(r=>r.form.name===selected.form.name&&r.trials?.length).map(r=>({
          name:r.form.name,digest:createHash('sha256').update(renderSkill(r.form,r.version).body).digest('hex'),trials:r.trials??[]}))}]
    })
    return skillImpact(copies,id)
  }
  changeSkill(value:unknown) {
    const input=skillAction.parse(value)
    return this.transaction(()=>{
      const p=this.getProcess(input.process),b=this.getBlueprint(input.blueprint)
      const current=this.skills(input.process)[0]
      if(!p||!b||p.blueprintId!==b.id||p.version!==input.processVersion||b.version!==input.blueprintVersion||
        (current?.revision??0)!==input.previous)throw new ApiError('VERSION_CONFLICT')
      if(input.kind==='draft'){
        const revision=input.previous+1
        const data={process:p.id,processVersion:p.version,blueprint:b.id,blueprintVersion:b.version,form:input.form,version:'1.0.'+(revision-1),revision}
        try{checkSource(b,input.form);renderSkill(input.form,data.version)}catch{throw new ApiError('INVALID_BLUEPRINT')}
        const record:SkillRecord={...data,hash:createHash('sha256').update(JSON.stringify(data)).digest('hex'),reviewer:null,tested:false,exports:[]}
        this.database.prepare('INSERT INTO business_skill_history VALUES (?,?,?)').run(p.id,revision,JSON.stringify(record))
        return record
      }
      if(!current||current.hash!==input.hash||current.blueprint!==b.id||current.blueprintVersion!==b.version||current.processVersion!==p.version)throw new ApiError('VERSION_CONFLICT')
      if(input.kind==='trial'){
        const trials=current.trials??[]
        if(!current.reviewer||!current.tested||input.count!==trials.length||
           trials.some(t=>t.reference.toLowerCase()===input.trial.reference.toLowerCase())) throw new ApiError('VERSION_CONFLICT')
        current.trials=[...trials,input.trial]
      }else if(input.kind==='approve'){
        if(current.reviewer)throw new ApiError('VERSION_CONFLICT')
        current.reviewer=input.reviewer
        current.tested=true
      }else{
        if(!current.reviewer||!current.tested)throw new ApiError('VERSION_CONFLICT')
        current.exports.push({format:input.format,at:new Date().toISOString()})
      }
      this.database.prepare('UPDATE business_skill_history SET record=? WHERE process=? AND revision=?').run(JSON.stringify(current),p.id,current.revision)
      return current
    })
  }

  private homeSelection(input: unknown) {
    const parsed = z.strictObject({
      company: z.uuid(), process: z.string().min(1).max(500), blueprint: z.string().min(1).max(500),
    }).safeParse(input)
    if (!parsed.success) return null
    const {company, process, blueprint} = parsed.data
    const directory = this.directory()
    if (!directory.companies.some(c => c.id === company) ||
        !directory.adoptions.some(a => a.companyId === company && a.processId === process && a.blueprintId === blueprint) ||
        this.getProcess(process)?.blueprintId !== blueprint || !this.getBlueprint(blueprint)) return null
    return parsed.data
  }

  recentCompany() {
    const row=this.database.prepare("SELECT value FROM metadata WHERE key='recent-company'").get()
    const id=row?.value
    return typeof id==='string' && this.directory().companies.some(c=>c.id===id) ? id : null
  }

  recentDesign() {
    const row = this.database.prepare("SELECT value FROM metadata WHERE key='recent-design'").get()
    if (!row) return null
    let selection: unknown
    try { selection = JSON.parse(String(row.value)) } catch { return null }
    return this.homeSelection(selection)
  }

  rememberDesign(input: unknown) {
    if (input === null) {
      this.database.prepare("DELETE FROM metadata WHERE key IN ('recent-design','recent-company')").run()
      return null
    }
    // A company can be opened before its first process exists. Keep the previous
    // process shortcut separately, with the same adoption checks as before.
    const model = z.strictObject({company:z.uuid()}).safeParse(input)
    if (model.success) {
      const id=model.data.company
      if (!this.directory().companies.some(c=>c.id===id)) throw new ApiError('VERSION_CONFLICT')
      this.database.prepare("INSERT OR REPLACE INTO metadata (key,value) VALUES ('recent-company',?)").run(id)
      return model.data
    }
    const selection = this.homeSelection(input)
    if (!selection) throw new ApiError('VERSION_CONFLICT')
    this.database.prepare("INSERT OR REPLACE INTO metadata (key,value) VALUES ('recent-design',?),('recent-company',?)").run(JSON.stringify(selection),selection.company)
    return selection
  }

  enterpriseDirection() {
    const row=this.database.prepare("SELECT value FROM metadata WHERE key='enterprise-direction'").get()
    return row ? enterpriseDirection.parse(JSON.parse(String(row.value))) : null
  }

  enterpriseScope():EnterpriseScope {
    const latest=this.database.prepare('SELECT data FROM company_designs WHERE company=? ORDER BY revision DESC LIMIT 1')
    const companies=this.directory().companies.map(({id})=>{
      const row=latest.get(id)
      const design=row && JSON.parse(String(row.data)) as Proposal
      return {id,model:this.companyModel(id)??null,financeAreas:design?.draft.financeAreas??[]}
    })
    return {direction:this.enterpriseDirection(),companies}
  }

  saveEnterpriseDirection(value:unknown) {
    const input=enterpriseDirection.safeParse(value)
    if(!input.success)throw new ProcessCatalogError('invalid')
    return this.transaction(()=>{
      if((this.enterpriseDirection()?.version??0)!==input.data.version)throw new ApiError('VERSION_CONFLICT')
      const saved={...input.data,version:input.data.version+1}
      this.database.prepare("INSERT OR REPLACE INTO metadata (key,value) VALUES ('enterprise-direction',?)").run(JSON.stringify(saved))
      return saved
    })
  }

  homeGroups() {
    const row = this.database.prepare("SELECT value FROM metadata WHERE key='home-groups'").get()
    return row ? homeGroup.array().parse(JSON.parse(String(row.value))) : []
  }

  changeHomeGroup(value:unknown) {
    const input = groupChange.parse(value)
    return this.transaction(()=>{
      const groups = this.homeGroups()
      const prior = 'id' in input ? groups.find(g=>g.id===input.id) : undefined
      if ('id' in input && prior?.version!==input.version) throw new ApiError('VERSION_CONFLICT')
      const next = groups.filter(g=>g.id!==prior?.id)
      let saved
      if (!('remove' in input)) {
        const ids = new Set(this.directory().companies.map(c=>c.id))
        if (!input.members.every(id=>ids.has(id)) ||
            next.some(g=>g.name.toLowerCase()===input.name.toLowerCase())) throw new ApiError('VERSION_CONFLICT')
        saved = {id:prior?.id??randomUUID(),version:(prior?.version??0)+1,name:input.name,members:input.members}
        next.push(saved)
      }
      this.database.prepare("INSERT OR REPLACE INTO metadata (key,value) VALUES ('home-groups',?)").run(JSON.stringify(next))
      return {groups:next,saved}
    })
  }

  enterpriseInvoiceReports(days: 30 | 90 | 365, now = Date.now(), scope='enterprise') {
    const directory = this.directory()
    const members = scopeMembers(scope, directory.companies, this.homeGroups())
    if (!members.length && scope!=='enterprise') throw new ApiError('VERSION_CONFLICT')
    const allowed = new Set(members.map(c=>c.id))
    const since = now - days * 86400000
    const byProcess = new Map<string, Improvement[]>()
    for (const row of this.database.prepare('SELECT record FROM invoice_journal ORDER BY rowid DESC').all()) {
      const item = JSON.parse(String(row.record)) as Improvement
      if (!allowed.has(item.company) || item.action.kind !== 'Optimize') continue
      const items = byProcess.get(item.process) ?? []
      items.push(item)
      byProcess.set(item.process, items)
    }
    const sources = directory.adoptions.flatMap(({ companyId, processId, blueprintId }) => {
      if (!allowed.has(companyId)) return []
      const history = byProcess.get(processId)
      if (!history?.some(row => row.company === companyId && row.blueprint === blueprintId)) return []
      const p = this.getProcess(processId)
      if (!p || p.blueprintId !== blueprintId) return []
      const entry = { companyId, p, b: this.getBlueprint(blueprintId) }
      return [{ entry, journal: this.withInvoiceChecks(p, companyId, directory.adoptions, journal(history, companyId, p)) }]
    })
    const { reports, reportingCompanies, attentionCompanies, themes } = enterpriseReports(sources, since, now)
    return { since, now, reports, hasHistory: sources.some(s => s.journal.history.some(h => h.baseline?.trace.source === 'observed' || h.later?.trace.source === 'observed')), reportingCompanies, attentionCompanies, themes: themes.map(({ topic, companies }) => ({ topic, companies })) }
  }

  invoiceJournal(id:string) {
    const p=this.getProcess(id)
    const {adoptions}=this.directory()
    const company=adoptions.find(a=>a.processId===id&&a.blueprintId===p?.blueprintId)?.companyId
    if(!company||!p)throw new ApiError('VERSION_CONFLICT')
    const rows=this.database.prepare('SELECT record FROM invoice_journal ORDER BY rowid DESC').all()
    const result=journal(rows.map(row=>JSON.parse(String(row.record)) as Improvement),company,p)
    return this.withInvoiceChecks(p, company, adoptions, result)
  }

  private withInvoiceChecks(p: Parameters<typeof journal>[2], company: string, adoptions: ReturnType<BlueprintStore['directory']>['adoptions'], result: ReturnType<typeof journal>) {
    const id = p.id
    const checks=this.studioChecks(company,p)
    if (checks.length) result.studioChecks=checks
    // Project only disputes on this process's current targets. Never copy a peer's links or checks.
    const revision=this.getBlueprint(p.blueprintId)?.version
    const targets=new Set(p.workflows.flatMap(w=>{
      const ref=studioWorkflowIdentity(w.url)
      return ref && w.blueprintVersion===revision ? [deploymentKey(company,ref)] : []
    }))
    if (targets.size && revision!==undefined) {
      const peers=adoptions.flatMap(a=>{
        if (a.companyId!==company || a.processId===id) return []
        const process=this.getProcess(a.processId)
        if (!process || process.blueprintId!==a.blueprintId || !process.workflows.some(w=>{
          const ref=studioWorkflowIdentity(w.url)
          return ref && targets.has(deploymentKey(company,ref))
        })) return []
        const b=this.getBlueprint(a.blueprintId)
        return b ? [{company,process,revision:b.version,checks:this.studioChecks(company,process)}] : []
      })
      const disputes=sharedDisputes([{company,process:p,revision,checks},...peers])
      const local=[...disputes].filter(([key])=>targets.has(key))
      if (local.length) result.sharedDisputes=Object.fromEntries(local)
    }
    return result
  }

  compareInvoiceQuality(
    id: string,
    reference: string,
    stage: 'baseline' | 'later',
    selection: { previous: number; result: string; revision: number },
    verified: { case: string; status: string; verdict?: boolean | null }[],
  ) {
    const journal = this.invoiceJournal(id)
    const row = journal.history.find(x => x.id === reference)
    const review = row?.reviews?.[selection.previous]
    const company = this.directory().companies.find(c => c.id === row?.company)
    const p = this.getProcess(id)
    const b = p && this.getBlueprint(p.blueprintId)
    if (!p || !b || !company || !review || review.stage !== stage ||
      review.reference !== reference || review.revision !== selection.revision ||
      review.result !== selection.result || review.unit !== 'Correct cases (%)' ||
      review.reasons.length || !review.aligned) return
    const entry = { p, b, companyId: company.id, name: company.name, valid: true, links: [] }
    const trace = traceGoals(company, this.companyModel(company.id), [entry]).get(id)
    const path = trace?.paths.find(x => x.result.id === selection.result)
    if (!path || trace?.revision !== selection.revision) return
    const { target, baseline } = path.result
    if (target < 0 || target > 100 || baseline < 0 || baseline > 100) return
    const now = Date.now()
    const sample = goalEvidence(entry, journal, now)
      .find(x => x.reference === reference && x.stage === stage)
    if (!sample || assessOutcome(sample, review).reasons.length) return
    if (Date.parse(review.end) + 86400000 > now)
      return { pending: 'The reporting period is still open.' }
    const records = sample.sample.trace.records
    if (verified.length !== records.length || verified.some((v, i) =>
      v.case !== records[i].case || v.status !== 'matched' ||
      typeof v.verdict !== 'boolean' || v.verdict !== records[i].correct))
      return { pending: 'Resolve missing or disputed verdicts before comparing quality.' }
    const correct = verified.filter(v => v.verdict).length
    const percentage = correct / records.length * 100
    return { correct, count: records.length, percentage, baseline, target, gap: percentage - target }
  }

  reviewOutcome(id: string, value: unknown) {
    const parsed = reviewInput.safeParse(value)
    if (!parsed.success) throw new ProcessCatalogError('invalid')
    const input = parsed.data
    return this.transaction(() => {
      const journal = this.invoiceJournal(id)
      const row = journal.history.find(x => x.id === input.reference)
      const p = this.getProcess(id)
      const b = p && this.getBlueprint(p.blueprintId)
      const company = this.directory().companies.find(c => c.id === row?.company)
      if (!row || !p || !b || !company || (row.reviews?.length ?? 0) !== input.previous)
        throw new ApiError('VERSION_CONFLICT')
      const entry = { p, b, companyId: company.id, name: company.name, valid: true, links: [] }
      const trace = traceGoals(company, this.companyModel(company.id), [entry]).get(id)
      const path = trace?.paths.find(x => x.result.id === input.result)
      const sample = goalEvidence(entry, journal, Date.now())
        .find(x => x.reference === input.reference && x.stage === input.stage)
      if (!path || trace?.revision !== input.revision || !sample)
        throw new ApiError('VERSION_CONFLICT')
      const { metric, period, baseline, target } = path.result
      row.reviews ??= []
      row.reviews.push({
        ...input, ...assessOutcome(sample, input), recorded: new Date().toISOString(),
        target: { metric, period, baseline, target }, owner: path.objective.owner,
      })
      this.database.prepare('UPDATE invoice_journal SET record=? WHERE id=?').run(JSON.stringify(row), row.id)
      return this.invoiceJournal(id)
    })
  }

  recordFollowup(id:string,value:unknown) {
    const input=followup.parse(value)
    return this.transaction(()=>{
      const row=this.invoiceJournal(id).history.find(x=>x.id===input.reference)
      const p=this.getProcess(id)
      const b=p&&this.getBlueprint(p.blueprintId)
      const prior=b&&row&&this.getBlueprintRevision(b.id,row.before)?.snapshot
      if(!p||!b||!prior||!row||row.action.kind!=='Optimize'||!row.baseline||row.later||b.version!==row.after)throw new ApiError('VERSION_CONFLICT')
      try{
        row.later=measure(input.trace,row.company,p,prior,row.action.rates,this.blueprintOrigins()[b.id]?.collection,b,row.baseline)
      }catch{throw new ApiError('VERSION_CONFLICT')}
      this.database.prepare('UPDATE invoice_journal SET record=? WHERE id=?').run(JSON.stringify(row),row.id)
      return this.invoiceJournal(id)
    })
  }

  reviewInvoiceDesign(value: unknown) {
    const input=z.strictObject({
      processId:z.string(),processVersion:revisionVersion,blueprintId:z.string(),version:revisionVersion,
      owner:z.string().trim().min(1).max(500),reviewed:z.literal(true),choice:z.enum(['Prevention','Restore']),feedback:feedback.optional(),
    }).parse(value)
    return this.transaction(()=>{
      const p=this.getProcess(input.processId)
      const b=this.getBlueprint(input.blueprintId)
      if(!p||!b||p.ownerRole!==input.owner||p.version!==input.processVersion||p.blueprintId!==b.id||
        b.version!==input.version||this.listProcesses().some(other=>other.id!==p.id&&other.blueprintId===b.id))throw new ApiError('VERSION_CONFLICT')
      const c=this.blueprintOrigins()[b.id]?.collection
      let candidate:Blueprint
      const reverting=input.choice==='Restore'
      if(reverting){
        const last=this.getBlueprintRevision(b.id,b.version)
        const parent=last?.parentVersion&&this.getBlueprintRevision(b.id,last.parentVersion)
        if(!last?.changeReason.startsWith('Owner review recorded · Prevention · ')||!parent)throw new ApiError('VERSION_CONFLICT')
        candidate=parent.snapshot
        if(!validateBlueprint(candidate).valid)throw new ApiError('INVALID_BLUEPRINT')
      }else{
        if(!invoiceRoles(b,c))throw new ApiError('INVALID_BLUEPRINT')
        candidate=fork(b,'Prevention',c)
        if(controlLoss(b,candidate,c).length)throw new ApiError('INVALID_BLUEPRINT')
      }
      if(input.feedback){
        const action=input.feedback
        const company=this.directory().adoptions.find(a=>a.processId===p.id&&a.blueprintId===b.id)?.companyId
        if(reverting||!company)throw new ApiError('VERSION_CONFLICT')
        const row:Improvement={id:randomUUID(),company,process:p.id,revision:p.version,blueprint:b.id,before:b.version,after:b.version+1,owner:p.ownerRole,recorded:new Date().toISOString(),action}
        if(action.kind==='Optimize'){
          try{row.baseline=measure(action.trace,company,p,b,action.rates,c)}
          catch{throw new ApiError('VERSION_CONFLICT')}
        }else if(!this.invoiceJournal(p.id).patterns.some(x=>x.id===action.reference))throw new ApiError('VERSION_CONFLICT')
        this.database.prepare('INSERT INTO invoice_journal VALUES (?,?)').run(row.id,JSON.stringify(row))
      }
      const saved:Blueprint={...candidate,reviewStatus:'draft',version:b.version+1}
      this.database.prepare('UPDATE blueprints SET model = ? WHERE id = ?').run(JSON.stringify(saved),saved.id)
      this.appendRevision('blueprint_revisions',saved,reverting?'revert':'edit',b.version,
        ('Owner review recorded · '+input.choice+' · v'+b.version+' · '+p.id+' · '+p.ownerRole).slice(0,500),reverting?b.version-1:null)
      return saved
    })
  }

  saveStartingDesign({blueprint,process}:{blueprint:Blueprint;process:ManagedProcess}) {
    return this.transaction(()=>{
      if(blueprint.version!==1||blueprint.reviewStatus!=='draft'||process.blueprintId!==blueprint.id||process.id!==blueprint.id||
        process.workflows.length||this.getProcess(process.id)||this.getBlueprint(blueprint.id)||!validateBlueprint(blueprint).valid)throw new ApiError('INVALID_BLUEPRINT')
      this.database.prepare('INSERT INTO blueprints VALUES (?,?)').run(blueprint.id,JSON.stringify(blueprint))
      this.appendRevision('blueprint_revisions',blueprint,'create',null,blueprint.bpc?'Catalog design '+blueprint.bpc.bpcSequenceId:'Local procedure')
      return this.persistProcess(managedProcessSchema.parse(process))
    })
  }

  saveEditedBlueprint(input: Blueprint): Blueprint {
    if (!validateBlueprint(input).valid) throw new ApiError('INVALID_BLUEPRINT')
    return this.transaction(() => {
      const original = this.getBlueprint(input.id)
      if (!original) {
        if (input.generator !== 'local-parser') throw new ApiError('NOT_FOUND')
        if (input.version !== 1 || input.reviewStatus !== 'draft') throw new ApiError('INVALID_BLUEPRINT')
        const document = input.sources.find(source => source.id === 'requirement-document')
        if (!document) throw new ApiError('INVALID_BLUEPRINT')
        let parsed: Blueprint
        try {
          parsed = input.sources.some(s=>s.id===documentIndex)?replaySet(document.title,input.sources):parseRequirementDocument(document.title, document.text, document.structure)
        } catch {
          throw new ApiError('INVALID_BLUEPRINT')
        }
        if(input.sources.some(s=>s.id===documentIndex)&&!isDeepStrictEqual(parsed.sources,input.sources))throw new ApiError('INVALID_BLUEPRINT')
        if (parsed.sources.some(source => !isDeepStrictEqual(source, input.sources.find(candidate => candidate.id === source.id)))) {
          throw new ApiError('INVALID_BLUEPRINT')
        }
        const saved: Blueprint = { ...input, createdAt: new Date().toISOString() }
        this.database.prepare('INSERT INTO blueprints (id, model) VALUES (?, ?)').run(saved.id, JSON.stringify(saved))
        this.appendRevision('blueprint_revisions', saved, 'create', null, 'Created local parser draft')
        return saved
      }
      if (original.version !== input.version) throw new ApiError('VERSION_CONFLICT')
      if (input.createdAt !== original.createdAt || input.generator !== original.generator || !isDeepStrictEqual(input.sources, original.sources)) {
        throw new ApiError('IMMUTABLE_BLUEPRINT')
      }
      const contentChanged = !isDeepStrictEqual({ ...input, reviewStatus: original.reviewStatus }, original)
      const saved: Blueprint = { ...input, version: original.version + 1, reviewStatus: contentChanged ? 'draft' : input.reviewStatus }
      this.database.prepare('UPDATE blueprints SET model = ? WHERE id = ?').run(JSON.stringify(saved), saved.id)
      this.appendRevision('blueprint_revisions', saved, !contentChanged && saved.reviewStatus !== original.reviewStatus ? 'review' : 'edit', original.version, 'Saved blueprint revision')
      return saved
    })
  }

  createJob(request: GenerationRequest): GenerationJob {
    const now = new Date().toISOString()
    const job: GenerationJob = {
      id: `job-${randomUUID()}`,
      status: 'queued',
      stage: 'Queued',
      request,
      createdAt: now,
      updatedAt: now,
    }
    this.database.prepare(`
      INSERT INTO jobs (id, status, stage, request, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    `).run(job.id, job.status, job.stage, JSON.stringify(request), now, now)
    return job
  }

  getJob(id: string): GenerationJob | undefined {
    const row = this.database.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as JobRow | undefined
    if (!row) return undefined
    return {
      id: row.id,
      status: row.status,
      stage: row.stage,
      request: JSON.parse(row.request) as GenerationRequest,
      ...(row.blueprint ? { blueprint: JSON.parse(row.blueprint) as Blueprint } : {}),
      ...(row.error ? { error: row.error } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  pendingCount(): number {
    const row = this.database.prepare("SELECT COUNT(*) AS count FROM jobs WHERE status IN ('queued', 'running')").get()
    return Number(row?.count ?? 0)
  }

  startJob(id: string): void {
    const result = this.database.prepare(`
      UPDATE jobs SET status = 'running', stage = 'Starting native generator', updated_at = ? WHERE id = ? AND status = 'queued'
    `).run(new Date().toISOString(), id)
    if (result.changes !== 1) throw new ApiError('GENERATION_INTERRUPTED')
  }

  updateStage(id: string, stage: string): void {
    this.database.prepare("UPDATE jobs SET stage = ?, updated_at = ? WHERE id = ? AND status = 'running'")
      .run(stage, new Date().toISOString(), id)
  }

  failJob(id: string, code: ErrorCode): void {
    this.database.prepare(`
      UPDATE jobs SET status = 'failed', stage = 'Failed', error = ?, blueprint = NULL, updated_at = ?
      WHERE id = ? AND status IN ('queued', 'running')
    `).run(new ApiError(code).message, new Date().toISOString(), id)
  }

  completeJob(id: string, blueprint: Blueprint): void {
    if (!validateBlueprint(blueprint).valid) throw new ApiError('INVALID_BLUEPRINT')
    this.transaction(() => {
      const result = this.database.prepare(`
        UPDATE jobs SET status = 'succeeded', stage = 'Completed', blueprint = ?, error = NULL, updated_at = ?
        WHERE id = ? AND status = 'running'
      `).run(JSON.stringify(blueprint), new Date().toISOString(), id)
      if (result.changes !== 1) throw new ApiError('GENERATION_INTERRUPTED')
      this.database.prepare('INSERT INTO blueprints (id, model) VALUES (?, ?)').run(blueprint.id, JSON.stringify(blueprint))
      this.appendRevision('blueprint_revisions', blueprint, 'generation', null, `Generated blueprint from job ${id}`)
    })
  }

  saveHostGeneratedBlueprint(blueprint: Blueprint): Blueprint {
    if (blueprint.generator !== 'copilot-host' || blueprint.reviewStatus !== 'draft' || blueprint.version !== 1 || !validateBlueprint(blueprint).valid) {
      throw new ApiError('INVALID_BLUEPRINT')
    }
    this.transaction(() => {
      this.database.prepare('INSERT INTO blueprints (id, model) VALUES (?, ?)').run(blueprint.id, JSON.stringify(blueprint))
      this.appendRevision('blueprint_revisions', blueprint, 'generation', null, 'Generated blueprint from Copilot agent host')
    })
    return blueprint
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.database.close()
  }
}
