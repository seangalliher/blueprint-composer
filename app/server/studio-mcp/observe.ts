import { projectCurrentState } from './current-state.js'
import { inspectLinkedStart, requireWorkflowIdentity, type FinanceProposal } from './observed-start.js'
import { DetailedApiError } from '../errors.js'
import { AUTOMATION_LIMITS, importAutomationSnapshot, WDL_SCHEMA } from '../automation-import.js'
import { requireValidBlueprint } from '../../src/domain/blueprint.js'
import type { Blueprint } from '../../src/domain/contracts.js'
import { assertPortableContent, portableSecretField, portableTextIssue } from '../../src/domain/process-packs.js'
import { environmentModelListSchema, type EnvironmentModelEntry, type EnvironmentModelList, type EnvironmentModelPublicStatus } from '../../src/domain/environment-models.js'
import type { StudioDraftPlan } from '../../src/domain/studio-draft.js'
import type { StudioConnection } from './connection.js'
import { deliveryEvidence, examineCreation, inspectDeliveryInputs, type DescribeDelivery } from './collection-support.js'
import { compareContracts, assertUsedToolsUnchanged, inlineResponseMode, unwrapMcpEnvelope, type ContractSnapshot } from './contract.js'
import { agentSchemaName, type ToolDescriptor } from './policy.js'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { verifyWorkflowDefinitionReadback, type AgentNodeConnectionBinding } from './workflow-compiler.js'

/**
 * Selects the arguments for `get_copilot_studio_skills` matching the live tool's schema:
 * Copilot Studio MCP 1.0.2 serves `agent-authoring/models.json` via `{ name, path }`, while
 * legacy fixtures accept `{ skill: 'workflow-authoring' }`.
 */
export function skillsModelListArguments(liveTools: readonly ToolDescriptor[]): Record<string, unknown> {
  const skillsTool = liveTools.find(tool => tool.name === 'get_copilot_studio_skills')
  const props = skillsTool?.inputSchema && typeof skillsTool.inputSchema.properties === 'object' && skillsTool.inputSchema.properties !== null
    ? skillsTool.inputSchema.properties as Record<string, unknown>
    : undefined
  if (props && 'name' in props) {
    return { name: 'agent-authoring', path: 'models.json' }
  }
  return { skill: 'workflow-authoring' }
}

function workflowUsageActionName(liveTools: readonly ToolDescriptor[]): 'workflow_usage' | 'workflow_consumption' {
  const consumptionTool = liveTools.find(tool => tool.name === 'get_consumption')
  const props = consumptionTool?.inputSchema && typeof consumptionTool.inputSchema.properties === 'object' && consumptionTool.inputSchema.properties !== null
    ? consumptionTool.inputSchema.properties as Record<string, unknown>
    : undefined
  const actionSchema = props && typeof props.action === 'object' && props.action !== null
    ? props.action as Record<string, unknown>
    : undefined
  const enumValues = Array.isArray(actionSchema?.enum) ? actionSchema.enum : []
  if (enumValues.includes('workflow_usage')) return 'workflow_usage'
  return 'workflow_consumption'
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const MAX_CONSUMPTION_DAYS = 366
const MAX_INVENTORY_ITEMS = 100
const MAX_RUN_ITEMS = 50

export interface EnvironmentModelsResult {
  readonly status: 'live' | 'fallback'
  readonly environmentId: string
  readonly list?: EnvironmentModelList
  readonly reason?: string
  readonly checkedAt: string
}

function truncateUtf16Safe(value: string, maxUnits: number): string {
  if (value.length <= maxUnits) return value
  let end = maxUnits
  const lastCode = value.charCodeAt(end - 1)
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) end -= 1
  return value.slice(0, end)
}

function truncateEvidenceAtLineBoundary(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  const cut = text.lastIndexOf('\n', maxChars)
  if (cut > 0) return text.slice(0, cut)
  return truncateUtf16Safe(text, maxChars)
}
function normalizeModelPublicStatus(value: string | undefined): EnvironmentModelPublicStatus {
  const lowered = (value ?? '').trim().toLowerCase()
  if (!lowered) return 'unknown'
  if (lowered === 'production' || lowered === 'available' || lowered === 'ga' || lowered === 'general availability' || lowered === 'active') {
    return 'production'
  }
  if (lowered === 'retiring' || lowered === 'retiring-soon' || lowered === 'retiring soon' || lowered.includes('retiring')) {
    return 'retiring-soon'
  }
  if (lowered.includes('retired') || lowered === 'deprecated' || lowered === 'disabled' || lowered === 'unavailable') {
    return 'retired'
  }
  return 'unknown'
}

/**
 * Extracts a structured EnvironmentModelList from a Copilot Studio authoring guidance payload (#46).
 * Preserves authoritative empty `{ models: [] }` lists; returns undefined only when no parseable list structure exists.
 */
export function parseEnvironmentModelList(
  environmentId: string,
  payload: unknown,
  observedAt: string,
): EnvironmentModelList | undefined {
  // Unwrap Copilot Studio MCP 1.0.2 skill resource wrapper `{ uri, name, contentType, text: "<json>" }`.
  let sourcePayload: unknown = payload
  const outer = asRecord(payload)
  if (outer && typeof outer.text === 'string' && !Array.isArray(outer.models) && !Array.isArray(outer.options) && !asRecord(outer.modelList)) {
    try {
      sourcePayload = JSON.parse(outer.text)
    } catch {
      return undefined
    }
  }
  const root = asRecord(sourcePayload)
  const nestedContainer = asRecord(root?.modelList)
  let container: Record<string, unknown> | undefined
  let rawModels: unknown[] | undefined
  if (Array.isArray(sourcePayload)) {
    rawModels = sourcePayload
  } else if (Array.isArray(root?.models)) {
    container = root
    rawModels = root.models
  } else if (Array.isArray(root?.options)) {
    container = root
    rawModels = root.options
  } else if (Array.isArray(nestedContainer?.models)) {
    container = nestedContainer
    rawModels = nestedContainer.models
  } else if (Array.isArray(nestedContainer?.options)) {
    container = nestedContainer
    rawModels = nestedContainer.options
  }
  if (!rawModels) return undefined
  const models: EnvironmentModelEntry[] = []
  for (const item of rawModels.slice(0, 200)) {
    const rec = asRecord(item)
    const series = pickString(rec, ['series', 'modelSeries', 'id'])
    if (!rec || !series) continue
    const displayName = pickString(rec, ['displayName', 'name', 'label']) ?? series
    const provider = pickString(rec, ['provider', 'vendor']) ?? (series.toLowerCase() === 'auto' ? 'Microsoft' : 'Unknown')
    const publicStatus = normalizeModelPublicStatus(pickString(rec, ['publicStatus', 'status', 'lifecycle']))
    const modelType = pickString(rec, ['modelType', 'type'])
    const dataRetention = pickBoolean(rec, ['dataRetention', 'zeroDataRetention', 'requiresDataRetention'])
    const rawRetires = pickString(rec, ['retiresOn', 'retirementDate'])
    const retiresOn = rawRetires && DATE_PATTERN.test(rawRetires.slice(0, 10)) ? rawRetires.slice(0, 10) : undefined
    models.push({
      series: series.slice(0, 120),
      displayName: displayName.slice(0, 200),
      provider: provider.slice(0, 80),
      publicStatus,
      ...(modelType ? { modelType: modelType.slice(0, 80) } : {}),
      ...(dataRetention !== null ? { dataRetention } : {}),
      ...(retiresOn ? { retiresOn } : {}),
    })
  }
  if (rawModels.length > 0 && models.length === 0) return undefined
  const defaultSeries = pickString(container, ['defaultSeries', 'defaultModelSeries'])
    ?? pickString(root, ['defaultSeries', 'defaultModelSeries'])
    ?? 'Auto'
  const anthropicAllowed = pickBoolean(container, ['anthropicAllowed', 'allowAnthropic', 'anthropicEnabled'])
    ?? pickBoolean(root, ['anthropicAllowed', 'allowAnthropic', 'anthropicEnabled'])
    ?? true
  return environmentModelListSchema.parse({
    environmentId: environmentId.toLowerCase(),
    defaultSeries,
    anthropicAllowed,
    models,
    source: 'service',
    observedAt,
  })
}

export interface EnvironmentWorkflowItem {
  readonly workflowId: string
  readonly name: string
  readonly lifecycle: 'draft' | 'published' | 'unknown'
  readonly revision?: string
  readonly registered: boolean
}

export interface EnvironmentInventoryReport {
  readonly environmentId: string
  readonly environmentName: string
  readonly workflows: readonly EnvironmentWorkflowItem[]
  readonly unregisteredCount: number
  readonly skippedEntries: number
  readonly truncated: boolean
  readonly checkedAt: string
}

export interface WorkflowSearchReport {
  readonly environmentId: string
  readonly query: string
  readonly matches: readonly EnvironmentWorkflowItem[]
  /** True only when the service returned a non-truncated empty match set, settling that no matching draft exists. */
  readonly settledNotFound: boolean
  readonly skippedEntries: number
  readonly truncated: boolean
  readonly checkedAt: string
}

export interface UnrepresentedWorkflowConstruct {
  readonly pointer: string
  readonly kind: string
  readonly status: 'opaque' | 'binding-required' | 'unsupported'
  readonly reason: string
}

export interface StudioWorkflowImportResult {
  readonly status: 'imported-unverified'
  readonly persisted: false
  readonly executionClaim: 'NOT_INFERRED'
  readonly sourceWrites: 0
  readonly environmentId: string
  readonly environmentName: string
  readonly workflowId: string
  readonly displayName: string
  readonly revision?: string
  readonly blueprint: Blueprint
  readonly sanitizedDefinition: unknown
  readonly unrepresentedConstructs: readonly UnrepresentedWorkflowConstruct[]
  readonly redactionCount: number
  readonly coverage: {
    readonly total: number
    readonly mapped: number
    readonly opaque: number
    readonly bindingRequired: number
    readonly unsupported: number
    readonly actions: number
    readonly triggers: number
  }
  readonly importedAt: string
}

export interface WorkflowDriftReport {
  readonly workflowId: string
  readonly environmentId: string
  readonly status: 'aligned' | 'drifted' | 'missing'
  readonly revision?: string
  readonly lifecycle?: 'draft' | 'published' | 'unknown'
  readonly driftReasons: readonly string[]
  readonly checkedAt: string
}

export interface CreditCapacityReport {
  readonly status: 'known' | 'exhausted' | 'unknown'
  readonly environmentId: string
  readonly entitlementId?: string
  readonly available: number | null
  readonly entitled: number | null
  readonly used: number | null
  readonly payAsYouGo: boolean | null
  readonly unit?: string
  readonly checkedAt: string
}

export interface WorkflowConsumptionReport {
  readonly status: 'known' | 'unavailable'
  readonly workflowId: string
  readonly environmentId: string
  readonly startDate: string
  readonly endDate: string
  readonly creditsUsed: number | null
  readonly unit?: string
  readonly reportingCutoff?: string
  readonly note: string
  readonly checkedAt: string
}

export type ObservedRunStatus = 'succeeded' | 'failed' | 'cancelled' | 'running' | 'unknown'

export interface ObservedWorkflowRun {
  readonly runId: string
  readonly status: ObservedRunStatus
  readonly startedAt?: string
  readonly completedAt?: string
  readonly durationSeconds: number | null
}

export interface WorkflowRunsReport {
  readonly workflowId: string
  readonly environmentId: string
  readonly runs: readonly ObservedWorkflowRun[]
  readonly counts: {
    readonly total: number
    readonly succeeded: number
    readonly failed: number
    readonly cancelled: number
    readonly running: number
    readonly unknown: number
  }
  readonly skippedEntries: number
  readonly truncated: boolean
  readonly note: string
  readonly checkedAt: string
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function pickString(source: Record<string, unknown> | undefined, keys: readonly string[]): string | undefined {
  if (!source) return undefined
  for (const key of keys) {
    const value = source[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return undefined
}

function pickFiniteNumber(source: Record<string, unknown> | undefined, keys: readonly string[]): number | null {
  if (!source) return null
  for (const key of keys) {
    const value = source[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return null
}

function pickNonNegativeNumber(source: Record<string, unknown> | undefined, keys: readonly string[]): number | null {
  if (!source) return null
  for (const key of keys) {
    const value = source[key]
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
  }
  return null
}

function pickBoolean(source: Record<string, unknown> | undefined, keys: readonly string[]): boolean | null {
  if (!source) return null
  for (const key of keys) {
    const value = source[key]
    if (typeof value === 'boolean') return value
  }
  return null
}

/** Maps the service's workflow state (`Draft`, `Activated`) onto the lifecycle the catalog records. Anything else stays unknown. */
function normalizeLifecycle(value: string | undefined): 'draft' | 'published' | 'unknown' {
  const lower = value?.trim().toLowerCase() ?? ''
  if (['draft', 'unpublished', 'stopped', 'inactive'].includes(lower) || lower.includes('unpublish')) return 'draft'
  if (['published', 'active', 'activated', 'enabled', 'started'].includes(lower)) return 'published'
  return 'unknown'
}

/**
 * Credits the service reports for a workflow, or null when it reports none. The service marks whether a figure was
 * reported (`availability`) and may return a daily series instead of a total; a missing or unreported figure is never zero.
 */
function reportedCredits(root: Record<string, unknown> | undefined): number | null {
  const availability = pickString(root, ['availability'])?.toLowerCase()
  if (availability !== undefined && availability !== 'reported') return null
  const total = pickNonNegativeNumber(root, ['creditsUsed', 'totalCredits', 'used', 'consumed', 'total'])
  if (total !== null) return total
  const series = root?.dailyUsage
  if (availability !== 'reported' || !Array.isArray(series) || series.length === 0) return null
  const days = series.map(entry => pickNonNegativeNumber(asRecord(entry), ['credits']))
  return days.every((credits): credits is number => credits !== null) ? days.reduce((sum, credits) => sum + credits, 0) : null
}

function isWorkflowNotFoundOutcome(json: unknown, text: string): boolean {
  const root = asRecord(json)
  const nestedError = asRecord(root?.error)
  const code = (pickString(nestedError, ['code', 'errorCode']) ?? pickString(root, ['code', 'errorCode']))?.toLowerCase()
  const message = pickString(nestedError, ['message']) ?? text
  const messageMatches = /^(?:the\s+)?(?:workflow|flow)(?:\s+['"`]?[0-9a-f-]{36}['"`]?)?\s+(?:was\s+|is\s+)?not\s+found\.?$/i.test(message.trim())
  if (code) {
    if (code === 'workflow_not_found' || code === 'flow_not_found') return true
    if (code === 'not_found' || code === 'resource_not_found') return messageMatches
    return false
  }
  return messageMatches
}

function normalizeRunStatus(value: string | undefined): ObservedRunStatus {
  const lower = value?.toLowerCase() ?? ''
  if (['succeeded', 'success', 'completed'].includes(lower)) return 'succeeded'
  if (['failed', 'error', 'faulted', 'timedout', 'aborted'].includes(lower)) return 'failed'
  if (['cancelled', 'canceled', 'denied', 'skipped'].includes(lower)) return 'cancelled'
  if (['running', 'inprogress', 'waiting', 'queued'].includes(lower)) return 'running'
  return 'unknown'
}

export function validateUtcDateRange(startDate: string, endDate: string): void {
  if (!DATE_PATTERN.test(startDate) || !DATE_PATTERN.test(endDate)) {
    throw new DetailedApiError('INVALID_STUDIO_CONNECTION_REQUEST', 'Dates must use YYYY-MM-DD format.')
  }
  const startMs = Date.parse(`${startDate}T00:00:00Z`)
  const endMs = Date.parse(`${endDate}T00:00:00Z`)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)
    || new Date(startMs).toISOString().slice(0, 10) !== startDate
    || new Date(endMs).toISOString().slice(0, 10) !== endDate) {
    throw new DetailedApiError('INVALID_STUDIO_CONNECTION_REQUEST', 'Supply valid calendar UTC dates.')
  }
  if (endMs < startMs) {
    throw new DetailedApiError('INVALID_STUDIO_CONNECTION_REQUEST', 'endDate cannot precede startDate.')
  }
  const days = Math.round((endMs - startMs) / 86_400_000) + 1
  if (days > MAX_CONSUMPTION_DAYS) {
    throw new DetailedApiError('INVALID_STUDIO_CONNECTION_REQUEST', `Consumption date range cannot exceed ${MAX_CONSUMPTION_DAYS} days.`)
  }
}

/**
 * Read-only Copilot Studio MCP observer covering environment workflow inventory & drift (#44),
 * Copilot Credit capacity & measured workflow usage (#45), and bounded workflow run summaries (#78).
 * Enforces fail-closed AD-0014 contract checks and never reports missing measurements as zero.
 */
export class StudioMcpObserver {
  constructor(
    private readonly connection: StudioConnection,
    private readonly loadContractBaseline: () => Promise<ContractSnapshot | undefined>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async requireSignedInEnvironment(signal?: AbortSignal, expectedEnvironmentId?: string, expectedSignIn?: string) {
    const status = await this.connection.status(signal)
    if (expectedSignIn && (!status.signedIn || status.signInKey !== expectedSignIn))
      throw new DetailedApiError('STUDIO_ENVIRONMENT_MISMATCH', 'The Studio sign-in changed. Check the connection again.')
    // A caller that asks about one environment is told that it is not the one that is selected before it is told anything else about the
    // connection: it was shown an environment that is not the one in use now, whether that one is ready, has no tools online, or nobody is
    // signed in, so what the connection would say next is not an answer about the environment that it asked about.
    if (expectedEnvironmentId) {
      const selected = status.signedIn ? status.environment : undefined
      if (selected?.id.toLowerCase() !== expectedEnvironmentId.toLowerCase()) {
        throw new DetailedApiError(
          'STUDIO_ENVIRONMENT_MISMATCH',
          `Workflows were asked for in environment ${expectedEnvironmentId}, but ${selected ? `${selected.id} is selected` : 'none is selected'}, so nothing was read.`,
        )
      }
    }
    if (!status.signedIn) throw new DetailedApiError('STUDIO_SIGNIN_REQUIRED', 'Sign in to Copilot Studio first.')
    if (!status.environment) throw new DetailedApiError('STUDIO_ENVIRONMENT_NOT_FOUND', 'Select a Copilot Studio environment first.')
    if (!status.ready) throw new DetailedApiError('STUDIO_MCP_UNAVAILABLE', 'Copilot Studio MCP service tools are not ready.')
    return status.environment
  }

  private async assertToolsApproved(usedTools: readonly string[], signal?: AbortSignal): Promise<ToolDescriptor[]> {
    const baseline = await this.loadContractBaseline()
    if (!baseline) {
      throw new DetailedApiError(
        'STUDIO_CONTRACT_CHANGED',
        'No approved Copilot Studio contract snapshot exists. Run `npm run studio:probe --prefix app -- --sign-in --environment <env>` first.',
      )
    }
    const liveTools = await this.connection.onlineToolDescriptors(signal)
    assertUsedToolsUnchanged(baseline.onlineTools, liveTools, usedTools)
    return liveTools
  }

  inspectStart(workflowId:string,environmentId:string,signInKey:string,signal?:AbortSignal,proposal?:FinanceProposal) {
    return this.inspectDefinition((payload,env,id,at)=>inspectLinkedStart(payload,env,id,at,proposal),workflowId,environmentId,signInKey,signal)
  }

  inspectCurrentState(workflowId:string,environmentId:string,signInKey:string,signal?:AbortSignal) {
    return this.inspectDefinition(projectCurrentState,workflowId,environmentId,signInKey,signal)
  }

  private async inspectDefinition<T>(project:(payload:unknown,env:string,id:string,at:string)=>T,workflowId:string,environmentId:string,signInKey:string,signal?:AbortSignal) {
    return this.connection.runExclusive(async ()=>{
      await this.requireSignedInEnvironment(signal,environmentId,signInKey)
      const tools = await this.assertToolsApproved(['manage_workflows'],signal)
      await this.connection.clearReadCache(signal)
      const reply = await this.connection.callOnlineTool('manage_workflows',{
        action:'get_definition',parameters:{workflowId},...inlineResponseMode(tools,'manage_workflows'),
      },{timeoutMs:45_000,signal})
      await this.requireSignedInEnvironment(signal,environmentId,signInKey)
      const data = unwrapMcpEnvelope(reply.json)
      try {
        if (reply.isError || data.failed) throw Error()
        return project(data.payload,environmentId,workflowId,this.now().toISOString())
      } catch {
        throw new DetailedApiError('STUDIO_CALL_FAILED','Could not confirm the linked Studio definition.')
      }
    })
  }

  async listInventory(
    registeredWorkflowKeys: ReadonlySet<string>,
    optionsOrSignal?: AbortSignal | { expectedEnvironmentId?: string; expectedSignIn?: string; signal?: AbortSignal },
  ): Promise<EnvironmentInventoryReport> {
    const signal = optionsOrSignal instanceof AbortSignal ? optionsOrSignal : optionsOrSignal?.signal
    const expectedEnvironmentId = optionsOrSignal instanceof AbortSignal ? undefined : optionsOrSignal?.expectedEnvironmentId
    return this.connection.runExclusive(async () => {
      const expectedSignIn = optionsOrSignal instanceof AbortSignal ? undefined : optionsOrSignal?.expectedSignIn
      const environment = await this.requireSignedInEnvironment(signal, expectedEnvironmentId, expectedSignIn)
      const checkScope = async () => {
        if (!expectedSignIn) return
        const current = await this.connection.status(signal)
        if (!current.signedIn || !current.ready || current.signInKey !== expectedSignIn ||
            current.environment?.id.toLowerCase() !== expectedEnvironmentId?.toLowerCase())
          throw new DetailedApiError('STUDIO_ENVIRONMENT_MISMATCH', 'The Studio sign-in or environment changed. Check the connection again.')
      }
      const liveTools = await this.assertToolsApproved(['manage_workflows'])
      await checkScope()
      if (expectedSignIn) await this.connection.clearReadCache(signal)
      const outcome = await this.connection.callOnlineTool(
        'manage_workflows',
        { action: 'list', parameters: {}, ...inlineResponseMode(liveTools, 'manage_workflows') },
        { timeoutMs: 45_000, signal },
      )
      await checkScope()
      if (outcome.isError || outcome.json === undefined) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio could not list environment workflows.')
      }
      const unwrapped = unwrapMcpEnvelope(outcome.json)
      if (unwrapped.failed) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', unwrapped.message ?? 'Copilot Studio could not list environment workflows.')
      }
      const payload = unwrapped.payload
      const root = asRecord(payload)
      const items = Array.isArray(payload)
        ? payload
        : Array.isArray(root?.workflows)
          ? root.workflows
          : Array.isArray(root?.items)
            ? root.items
            : Array.isArray(root?.value)
              ? root.value
              : undefined
      if (!items) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio returned an unrecognized workflow inventory shape.')
      }
      const envKey = environment.id.toLowerCase()
      const normalizedRegistered = new Set([...registeredWorkflowKeys].map(key => key.toLowerCase()))
      const workflows: EnvironmentWorkflowItem[] = []
      let skippedEntries = 0
      for (const raw of items.slice(0, MAX_INVENTORY_ITEMS)) {
        const entry = asRecord(raw)
        const workflowId = pickString(entry, ['workflowId', 'id', 'flowId'])
        if (!entry || !workflowId) {
          skippedEntries += 1
          continue
        }
        const name = pickString(entry, ['displayName', 'name', 'title']) ?? workflowId
        const lifecycle = normalizeLifecycle(pickString(entry, ['lifecycle', 'state', 'status']))
        const revision = pickString(entry, ['revision', 'etag', 'version'])
        workflows.push({
          workflowId: workflowId.toLowerCase(),
          name: name.slice(0, 200),
          lifecycle,
          ...(revision ? { revision } : {}),
          registered: normalizedRegistered.has(`${envKey}/${workflowId.toLowerCase()}`),
        })
      }
      const truncated = Boolean(root?.truncated || root?.hasMore || root?.nextLink || items.length > MAX_INVENTORY_ITEMS || skippedEntries > 0)
      return {
        environmentId: envKey,
        environmentName: environment.name,
        workflows,
        unregisteredCount: workflows.filter(item => !item.registered).length,
        skippedEntries,
        truncated,
        checkedAt: this.now().toISOString(),
      }
    }, signal)
  }

  /**
   * Reads the live model list for the connected environment from `get_copilot_studio_skills` (#46).
   * Falls back cleanly to static offline catalog guidance when the service does not return a parseable list.
   */
  async readEnvironmentModels(signal?: AbortSignal, expectedEnvironmentId?: string, expectedSignIn?: string): Promise<EnvironmentModelsResult> {
    return this.connection.runExclusive(async () => {
      const environment = await this.requireSignedInEnvironment(signal,expectedEnvironmentId,expectedSignIn)
      const liveTools = await this.assertToolsApproved(['get_copilot_studio_skills'], signal)
      const checkedAt = this.now().toISOString()
      if (expectedSignIn) await this.connection.clearReadCache(signal)
      const outcome = await this.connection.callOnlineTool(
        'get_copilot_studio_skills',
        skillsModelListArguments(liveTools),
        { timeoutMs: 45_000, signal },
      )
      if (expectedSignIn || expectedEnvironmentId) await this.requireSignedInEnvironment(signal,expectedEnvironmentId,expectedSignIn)
      if (outcome.isError) {
        return {
          status: 'fallback',
          environmentId: environment.id.toLowerCase(),
          reason: 'Copilot Studio authoring guidance could not be read; falling back to static model catalog.',
          checkedAt,
        }
      }
      const unwrapped = unwrapMcpEnvelope(outcome.json)
      const list = unwrapped.failed ? undefined : parseEnvironmentModelList(environment.id, unwrapped.payload, checkedAt)
      if (!list) {
        return {
          status: 'fallback',
          environmentId: environment.id.toLowerCase(),
          reason: 'Authoring guidance response did not contain a structured environment model list; falling back to static model catalog.',
          checkedAt,
        }
      }
      return {
        status: 'live',
        environmentId: environment.id.toLowerCase(),
        list,
        checkedAt,
      }
    }, signal)
  }

  /**
   * Read-only display-name search (`manage_workflows` `search`) to settle whether a draft exists
   * after an interrupted creation without manual guesswork (#44).
   */
  async searchWorkflowsByDisplayName(
    displayName: string,
    registeredWorkflowKeys: ReadonlySet<string> = new Set(),
    signal?: AbortSignal,
  ): Promise<WorkflowSearchReport> {
    const query = displayName.trim()
    if (!query || query.length > 200) {
      throw new DetailedApiError('INVALID_STUDIO_CONNECTION_REQUEST', 'Workflow search query must be between 1 and 200 characters.')
    }
    return this.connection.runExclusive(async () => {
      const environment = await this.requireSignedInEnvironment()
      const liveTools = await this.assertToolsApproved(['manage_workflows'])
      const outcome = await this.connection.callOnlineTool(
        'manage_workflows',
        { action: 'search', parameters: { query }, ...inlineResponseMode(liveTools, 'manage_workflows') },
        { timeoutMs: 45_000, signal },
      )
      if (outcome.isError || outcome.json === undefined) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio could not search workflows by display name.')
      }
      const unwrapped = unwrapMcpEnvelope(outcome.json)
      if (unwrapped.failed) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', unwrapped.message ?? 'Copilot Studio could not search workflows by display name.')
      }
      const payload = unwrapped.payload
      const root = asRecord(payload)
      const items = Array.isArray(payload)
        ? payload
        : Array.isArray(root?.workflows)
          ? root.workflows
          : Array.isArray(root?.items)
            ? root.items
            : Array.isArray(root?.value)
              ? root.value
              : undefined
      if (!items) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio returned an unrecognized workflow search shape.')
      }
      const envKey = environment.id.toLowerCase()
      const normalizedRegistered = new Set([...registeredWorkflowKeys].map(key => key.toLowerCase()))
      const queryLower = query.toLowerCase()
      const matches: EnvironmentWorkflowItem[] = []
      let skippedEntries = 0
      for (const raw of items.slice(0, MAX_INVENTORY_ITEMS)) {
        const entry = asRecord(raw)
        const workflowId = pickString(entry, ['workflowId', 'id', 'flowId'])
        const name = pickString(entry, ['displayName', 'name', 'title'])
        if (!entry || !workflowId || !name) {
          skippedEntries += 1
          continue
        }
        if (!name.toLowerCase().includes(queryLower)) continue
        const lifecycle = normalizeLifecycle(pickString(entry, ['lifecycle', 'state', 'status']))
        const revision = pickString(entry, ['revision', 'etag', 'version'])
        matches.push({
          workflowId: workflowId.toLowerCase(),
          name: name.slice(0, 200),
          lifecycle,
          ...(revision ? { revision } : {}),
          registered: normalizedRegistered.has(`${envKey}/${workflowId.toLowerCase()}`),
        })
      }
      const truncated = Boolean(root?.truncated || root?.hasMore || root?.nextLink || items.length > MAX_INVENTORY_ITEMS || skippedEntries > 0)
      return {
        environmentId: envKey,
        query,
        matches,
        settledNotFound: !truncated && matches.length === 0,
        skippedEntries,
        truncated,
        checkedAt: this.now().toISOString(),
      }
    }, signal)
  }

  async collectionSupport(signal?: AbortSignal, target?: { environmentId:string; signInKey:string }) {
    return this.connection.runExclusive(async () => {
      const environment = await this.requireSignedInEnvironment(signal)
      const identity = async () => {
        const status = await this.connection.status(signal)
        if (!status.ready || !status.signedIn || !status.signInKey || status.environment?.id !== environment.id ||
          status.environment.type?.toLowerCase() !== 'sandbox') {
          throw new DetailedApiError('STUDIO_CALL_REFUSED', 'Select an authorized sandbox in Connections.')
        }
        return status.signInKey
      }
      const account = await identity()
      if (target && (target.signInKey !== account || target.environmentId.toLowerCase() !== environment.id.toLowerCase())) {
        throw new DetailedApiError('STUDIO_CALL_REFUSED', 'Refresh the selected sandbox and identity before checking dependencies.')
      }
      const baseline = await this.loadContractBaseline()
      if (!baseline) throw new DetailedApiError('STUDIO_CONTRACT_CHANGED', 'Verify the service contract first.')
      const tools = await this.connection.onlineToolDescriptors(signal)
      if ([baseline.onlineTools, tools].some(list => new Set(list.map(t => t.name)).size !== list.length)) {
        throw new DetailedApiError('STUDIO_CONTRACT_CHANGED', 'Review duplicate Studio tool names in Connections.')
      }
      const diff = compareContracts(baseline.onlineTools, tools)
      if (diff.changed.length || diff.added.length || diff.removed.length ||
        tools.filter(t => t.name === 'discover_resources').length !== 1) {
        throw new DetailedApiError('STUDIO_CONTRACT_CHANGED', 'Review the updated Studio contract in Connections.')
      }
      await this.connection.clearReadCache(signal)
      const sameAccount = async () => {
        if (account !== await identity()) throw new DetailedApiError('STUDIO_CALL_REFUSED', 'Studio account changed.')
      }
      const describe: DescribeDelivery = async (target, action) => {
        await sameAccount()
        const result = await this.connection.callOnlineTool('discover_resources', {
          action: 'describe_actions', parameters: { tool: target, actions: [action] },
          ...inlineResponseMode(tools, 'discover_resources'),
        }, { timeoutMs: 30_000, signal })
        await sameAccount()
        return result.isError ? undefined : result.json
      }
      const check = (tool: Parameters<typeof examineCreation>[0]) =>
        examineCreation(tool, tools, baseline, target => describe(target, 'create'))
      const workflow = await check('manage_workflows')
      const agent = await check('manage_agents')
      const process = await check('manage_processes')
      const inputs = await inspectDeliveryInputs(tools, describe)
      await sameAccount()
      return { environment: environment.name, checkedAt: this.now().toISOString(), workflow, agent, process,
        evidence: deliveryEvidence(tools), inputs }
    }, signal)
  }

  async readAgentReference(environment: string, agentId: string, account: string, signal?: AbortSignal) {
    return this.connection.runExclusive(async () => {
      const refuse = (): never => { throw new DetailedApiError('STUDIO_CALL_REFUSED', 'Could not verify the saved agent identity and revision in this sandbox.') }
      const check = async () => {
        const status = await this.connection.status(signal)
        if (!status.ready || !status.signedIn || status.signInKey !== account ||
            status.environment?.id.toLowerCase() !== environment || status.environment.type?.toLowerCase() !== 'sandbox') refuse()
      }
      await check()
      const tools = await this.assertToolsApproved(['discover_resources', 'manage_agents'], signal)
      const actions = asRecord(asRecord(tools.find(t => t.name === 'manage_agents')?.inputSchema.properties)?.action)?.enum
      if (!Array.isArray(actions) || !actions.includes('get_definition')) return refuse()
      await this.connection.clearReadCache(signal)
      const read = async (tool: string, action: string, parameters: Record<string, unknown>) => {
        await check()
        const result = await this.connection.callOnlineTool(tool, { action, parameters, ...inlineResponseMode(tools, tool) }, { signal, timeoutMs: 45000 })
        const response = unwrapMcpEnvelope(result.json)
        if (response.failed || result.isError) return refuse()
        return asRecord(response.payload) ?? refuse()
      }
      const list = (await read('discover_resources','describe_actions',{tool:'manage_agents',actions:['get_definition']})).actions
      const descriptor = Array.isArray(list) && list.length === 1 ? asRecord(list[0]) : undefined
      const props = asRecord(asRecord(descriptor?.inputSchema)?.properties)
      const views = asRecord(props?.view)?.enum
      if (descriptor?.action !== 'get_definition' || descriptor.readOnly !== true || descriptor.destructive !== false ||
          asRecord(props?.agentId)?.format !== 'uuid' || !Array.isArray(views) || !views.includes('outline')) return refuse()
      const data = await read('manage_agents','get_definition',{agentId,view:'outline'})
      await check()
      const outline = asRecord(data.outline)
      if (!outline || data.definition !== undefined || data.skillFiles !== undefined) return refuse()
      const parts = [data, outline, asRecord(outline.settings) ?? {}]
      const fields = (key: string) => parts.filter(p => Object.hasOwn(p,key)).map(p => p[key])
      const identity = (key: string, expected: string) => {
        const values = fields(key)
        return values.length && values.every(v => typeof v === 'string' && v.toLowerCase() === expected)
      }
      const names = fields('botSchemaName')
      const name = agentSchemaName.safeParse(names[0])
      const revision = z.string().min(1).max(500).regex(/\S/).safeParse(data.revision)
      if (!identity('environmentId',environment) || !identity('agentId',agentId) || !name.success ||
          !names.every(n => n === name.data) || !revision.success || !fields('revision').every(r => r === revision.data)) return refuse()
      return { agentId, schemaName: name.data,
        fingerprint: createHash('sha256').update(JSON.stringify([environment,agentId,name.data,revision.data])).digest('hex') }
    }, signal)
  }

  private async readProcess(action: 'get' | 'inspect', environmentId: string, agentId: string, signInKey: string, signal?: AbortSignal, includeAssetStates = false) {
    return this.connection.runExclusive(async () => {
      const refuse = (): never => { throw new DetailedApiError('STUDIO_CALL_REFUSED', 'Could not verify this process inspection in the selected sandbox.') }
      const session = async () => {
        await this.requireSignedInEnvironment(signal, environmentId)
        const status = await this.connection.status(signal)
        if (!status.ready || status.environment?.type?.toLowerCase() !== 'sandbox'
          || status.environment.id.toLowerCase() !== environmentId || !status.signInKey) return refuse()
        return status.signInKey
      }
      const account = await session()
      if (account !== signInKey) return refuse()
      const tools = await this.assertToolsApproved(['discover_resources', 'manage_processes'], signal)
      const schema = tools.find(tool => tool.name === 'manage_processes')?.inputSchema
      const actions = asRecord(asRecord(schema?.properties)?.action)?.enum
      if (!Array.isArray(actions) || !actions.includes(action)) return refuse()
      await this.connection.clearReadCache(signal)
      const read = async (name: string, action: string, parameters: Record<string, unknown>) => {
        if (account !== await session()) return refuse()
        const result = await this.connection.callOnlineTool(name, {
          action, parameters, ...inlineResponseMode(tools, name),
        }, { timeoutMs: 45_000, signal })
        const value = unwrapMcpEnvelope(result.json)
        if (result.isError || value.failed) return refuse()
        return asRecord(value.payload) ?? refuse()
      }
      const list = (await read('discover_resources', 'describe_actions', { tool: 'manage_processes', actions: [action] })).actions
      const descriptor = Array.isArray(list) && list.length === 1 ? asRecord(list[0]) : undefined
      const props = asRecord(asRecord(descriptor?.inputSchema)?.properties)
      if (descriptor?.action !== action || descriptor.readOnly !== true || descriptor.destructive !== false
        || asRecord(props?.agentId)?.format !== 'uuid') return refuse()
      if (action === 'get' ? asRecord(props?.includeAssetStates)?.type !== 'boolean'
        : asRecord(props?.windowDays)?.type !== 'integer' || asRecord(props?.runLimit)?.type !== 'integer') return refuse()
      const data = await read('manage_processes', action, action === 'get'
        ? { agentId, includeAssetStates } : { agentId, windowDays: 7, runLimit: 20 })
      if (account !== await session() || typeof data.environmentId !== 'string' || data.environmentId.toLowerCase() !== environmentId
        || typeof data.agentId !== 'string' || data.agentId.toLowerCase() !== agentId) return refuse()
      return data
    }, signal)
  }

  async readProcessDefinition(environmentId: string, agentId: string, signInKey: string, signal?: AbortSignal, includeAssetStates = false) {
    const { revision, definition, displayName, assets } = await this.readProcess('get', environmentId, agentId, signInKey, signal, includeAssetStates)
    return { revision, definition, displayName, ...(includeAssetStates ? { assets } : {}) }
  }

  async inspectProcess(environmentId: string, agentId: string, signInKey: string, signal?: AbortSignal) {
    const data = await this.readProcess('inspect', environmentId, agentId, signInKey, signal)
    const percent = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 100 ? value : null
    return {
      environmentId, agentId, checkedAt: this.now().toISOString(),
      complete: data.dataComplete === true && (!('incompleteReasons' in data)
        || (Array.isArray(data.incompleteReasons) && data.incompleteReasons.length === 0)),
      coverage: percent(data.evidenceCoveragePercent),
      withinTarget: percent(data.withinTimeTargetPercent),
    }
  }

  /** Inspect the selected sandbox's authoring contract without invoking manage_processes. */
  async checkProcessGuidance(environmentId: string, signal?: AbortSignal) {
    return this.connection.runExclusive(async () => {
      const environment = await this.requireSignedInEnvironment(signal, environmentId)
      const refuse = () => new DetailedApiError('STUDIO_CALL_REFUSED', 'The sandbox did not return usable process authoring guidance.')
      if (environment.type?.toLowerCase() !== 'sandbox') throw refuse()
      const tools = await this.assertToolsApproved(['discover_resources', 'manage_processes', 'get_copilot_studio_skills'], signal)
      const schema = tools.find(tool => tool.name === 'manage_processes')?.inputSchema
      const choices = asRecord(asRecord(schema?.properties)?.action)?.enum
      if (!Array.isArray(choices) || !choices.includes('create')) throw refuse()
      await this.connection.clearReadCache(signal)
      const read = async (name: string, args: Record<string, unknown>) => {
        const result = await this.connection.callOnlineTool(name, args, { timeoutMs: 45_000, signal })
        const value = unwrapMcpEnvelope(result.json)
        if (result.isError || value.failed) throw refuse()
        return asRecord(value.payload)
      }
      const file = await read('get_copilot_studio_skills', { name: 'process-operations', path: 'SKILL.md' })
      if (file?.name !== 'process-operations/SKILL.md' || typeof file.text !== 'string' || !file.text.trim()) throw refuse()
      const actions = (await read('discover_resources', {
        action: 'describe_actions', parameters: { tool: 'manage_processes', actions: ['create'] },
        ...inlineResponseMode(tools, 'discover_resources'),
      }))?.actions
      const create = Array.isArray(actions) && actions.length === 1 ? asRecord(actions[0]) : undefined
      const props = asRecord(asRecord(create?.inputSchema)?.properties)
      if (create?.action !== 'create' || !props?.definition || asRecord(props?.publish)?.type !== 'boolean') throw refuse()
      const baseline = await this.loadContractBaseline()
      if (!baseline || create.readOnly !== false || create.destructive !== false ||
          asRecord(props.displayName)?.type !== 'string' ||
          await examineCreation('manage_processes', tools, baseline, async () => ({ actions })) !== 'matched') return
      return { name: environment.name, mode: inlineResponseMode(tools, 'manage_processes') }
    }, signal)
  }

  async checkWorkflowDrift(
    workflowId: string,
    plan: StudioDraftPlan,
    expectedBinding: AgentNodeConnectionBinding,
    options: { expectedEnvironmentId?: string; modelSeriesMap?: Readonly<Record<string, string>>; signal?: AbortSignal; fresh?: boolean; requireIdentity?: boolean; reviewAccount?: string; candidateName?: string } = {},
  ): Promise<WorkflowDriftReport> {
    return this.connection.runExclusive(async () => {
      const environment = await this.requireSignedInEnvironment()
      if (options.expectedEnvironmentId && environment.id.toLowerCase() !== options.expectedEnvironmentId.toLowerCase()) {
        throw new DetailedApiError(
          'STUDIO_ENVIRONMENT_MISMATCH',
          `Workflow belongs to environment ${options.expectedEnvironmentId}, but ${environment.id} is selected.`,
        )
      }
      const liveTools = await this.assertToolsApproved(['manage_workflows'])
      const assertReview = async () => {
        if (!options.reviewAccount) return
        const s = await this.connection.status(options.signal)
        if (!s.ready || !s.signedIn || s.signInKey !== options.reviewAccount ||
            s.environment?.id.toLowerCase() !== options.expectedEnvironmentId ||
            s.environment?.type?.toLowerCase() !== 'sandbox' || s.environmentAllowed === false)
          throw new DetailedApiError('STUDIO_CALL_REFUSED', 'Recheck the selected Studio sandbox and sign-in.')
      }
      await assertReview()
      // A decision that depends on the answer asks for a fresh one. The bridge otherwise serves a cached definition for up to a minute.
      if (options.fresh) await this.connection.clearReadCache(options.signal)
      const outcome = await this.connection.callOnlineTool(
        'manage_workflows',
        { action: 'get_definition', parameters: { workflowId }, ...inlineResponseMode(liveTools, 'manage_workflows') },
        { timeoutMs: 45_000, signal: options.signal },
      )
      await assertReview()
      if (outcome.isError) {
        if (isWorkflowNotFoundOutcome(outcome.json, outcome.text)) {
          return {
            workflowId: workflowId.toLowerCase(),
            environmentId: environment.id.toLowerCase(),
            status: 'missing',
            driftReasons: ['Workflow was not found in the selected Copilot Studio environment.'],
            checkedAt: this.now().toISOString(),
          }
        }
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio could not read workflow definition for drift check.')
      }
      const unwrapped = unwrapMcpEnvelope(outcome.json)
      if (unwrapped.failed) {
        if (isWorkflowNotFoundOutcome(outcome.json, outcome.text)) {
          return {
            workflowId: workflowId.toLowerCase(),
            environmentId: environment.id.toLowerCase(),
            status: 'missing',
            driftReasons: ['Workflow was not found in the selected Copilot Studio environment.'],
            checkedAt: this.now().toISOString(),
          }
        }
        throw new DetailedApiError('STUDIO_CALL_FAILED', unwrapped.message ?? 'Copilot Studio could not read workflow definition for drift check.')
      }
      const root = asRecord(unwrapped.payload)
      const def = asRecord(root?.definition) ?? root
      if (!root || !def || (!asRecord(root.definition) && !asRecord(def.actions) && !asRecord(def.triggers))) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio returned an unreadable workflow definition envelope.')
      }
      const revision = pickString(root, ['revision', 'etag', 'version'])
      if (options.requireIdentity && (
        pickString(root, ['workflowId'])?.toLowerCase() !== workflowId.toLowerCase() ||
        pickString(root, ['environmentId'])?.toLowerCase() !== environment.id.toLowerCase()
      )) throw new DetailedApiError('STUDIO_CALL_REFUSED', 'Studio could not confirm the workflow and sandbox identities.')
      let lifecycle: WorkflowDriftReport['lifecycle']
      if (options.reviewAccount) {
        await this.connection.clearReadCache(options.signal)
        const result = await this.connection.callOnlineTool(
          'manage_workflows', { action: 'get_summary', parameters: { workflowId } },
          { timeoutMs: 30_000, signal: options.signal },
        )
        await assertReview()
        const summary = unwrapMcpEnvelope(result.json)
        const data = asRecord(summary.payload)
        const item = asRecord(data?.summary)
        for (const source of [data, item]) {
          if (!source) continue
          if ((source.workflowId !== undefined && String(source.workflowId).toLowerCase() !== workflowId.toLowerCase()) ||
              (source.environmentId !== undefined && String(source.environmentId).toLowerCase() !== environment.id.toLowerCase()))
            throw new DetailedApiError('STUDIO_CALL_REFUSED', 'The Studio summary identity changed.')
        }
        if (options.candidateName !== undefined) {
          const expected = options.candidateName.trim().toLowerCase()
          const names = [root.displayName, data?.displayName, item?.displayName].filter(s => s !== undefined)
          if (!names.length || names.some(s => typeof s !== 'string' || s.trim().toLowerCase() !== expected))
            throw new DetailedApiError('STUDIO_CALL_REFUSED', 'The candidate name could not be confirmed.')
        }
        lifecycle = !result.isError && !summary.failed && item ? normalizeLifecycle(pickString(item, ['state'])) : 'unknown'
      }
      const verification = verifyWorkflowDefinitionReadback(plan, expectedBinding, outcome.json, { modelSeriesMap: options.modelSeriesMap })
      return {
        workflowId: workflowId.toLowerCase(),
        environmentId: environment.id.toLowerCase(),
        status: verification.matches ? 'aligned' : 'drifted',
        ...(lifecycle ? { lifecycle } : {}),
        ...(revision ? { revision } : {}),
        driftReasons: verification.driftReasons,
        checkedAt: this.now().toISOString(),
      }
    }, options.signal)
  }

  /**
   * Read-only import of an existing Copilot Studio workflow via `manage_workflows` `get_definition` (#49).
   * Treats the returned definition as untrusted input, redacts secrets, builds an `imported-unverified`
   * inspection blueprint with source links and an explicit list of unrepresented constructs, and never writes
   * to Copilot Studio.
   */
  async importWorkflowBlueprint(
    workflowId: string,
    options: { expectedEnvironmentId: string; expectedSignIn: string; expectedRevision?: string; signal?: AbortSignal },
  ): Promise<StudioWorkflowImportResult> {
    return this.connection.runExclusive(async () => {
      const {signal,expectedEnvironmentId,expectedSignIn,expectedRevision} = options
      if (!expectedSignIn || !expectedEnvironmentId) throw new DetailedApiError('STUDIO_ENVIRONMENT_MISMATCH','Check your Studio connection and refresh the workflow list.')
      const verify = () => this.requireSignedInEnvironment(signal,expectedEnvironmentId,expectedSignIn)
      const environment = await verify()
      const liveTools = await this.assertToolsApproved(['manage_workflows'],signal)
      await this.connection.clearReadCache(signal)
      await verify()
      const outcome = await this.connection.callOnlineTool(
        'manage_workflows',
        { action: 'get_definition', parameters: { workflowId }, ...inlineResponseMode(liveTools, 'manage_workflows') },
        { timeoutMs: 45_000, signal: options.signal },
      )
      await verify()
      if (outcome.isError) {
        if (isWorkflowNotFoundOutcome(outcome.json, outcome.text)) {
          throw new DetailedApiError('NOT_FOUND', 'Workflow was not found in the selected Copilot Studio environment.')
        }
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio could not read the workflow definition for import.')
      }
      const unwrapped = unwrapMcpEnvelope(outcome.json)
      if (unwrapped.failed) {
        if (isWorkflowNotFoundOutcome(outcome.json, outcome.text)) {
          throw new DetailedApiError('NOT_FOUND', 'Workflow was not found in the selected Copilot Studio environment.')
        }
        throw new DetailedApiError('STUDIO_CALL_FAILED', unwrapped.message ?? 'Copilot Studio could not read the workflow definition for import.')
      }
      const root = asRecord(unwrapped.payload)
      try {
        requireWorkflowIdentity(root,environment.id,workflowId)
        if (expectedRevision !== undefined && expectedRevision !== pickString(root,['revision','etag','version'])) throw Error()
      } catch {
        throw new DetailedApiError('STUDIO_CALL_REFUSED','Could not confirm this workflow and its listed revision. Refresh the environment workflows before inspecting again.')
      }
      const rawDefinition = asRecord(root?.definition) ?? (asRecord(root?.actions) || asRecord(root?.triggers) ? root : undefined)
      if (!root || !rawDefinition || (!asRecord(rawDefinition.actions) && !asRecord(rawDefinition.triggers))) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio returned an unreadable workflow definition envelope.')
      }
      const normalizedDefinition: Record<string, unknown> = {
        $schema: typeof rawDefinition.$schema === 'string' ? rawDefinition.$schema : WDL_SCHEMA,
        contentVersion: typeof rawDefinition.contentVersion === 'string' ? rawDefinition.contentVersion : '1.0.0.0',
        ...rawDefinition,
      }
      const serialized = JSON.stringify(normalizedDefinition)
      if (Buffer.byteLength(serialized, 'utf8') > AUTOMATION_LIMITS.entryBytes) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio workflow definition exceeds the safe import size limit.')
      }
      const importedAt = this.now().toISOString()
      const revision = pickString(root, ['revision', 'etag', 'version'])
      const cleanedTitle = truncateUtf16Safe(
        (pickString(root, ['displayName', 'name', 'title']) ?? workflowId).replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim(),
        160,
      )
      const titleHadIssue = Boolean(cleanedTitle && portableTextIssue(cleanedTitle))
      const displayName = titleHadIssue || !cleanedTitle
        ? `Workflow ${workflowId.toLowerCase().slice(0, 8)} [redacted]`
        : cleanedTitle
      const expiresAt = new Date(Date.parse(importedAt) + 30 * 24 * 60 * 60 * 1000).toISOString()
      let snapshot
      try {
        snapshot = await importAutomationSnapshot(serialized, {
          format: 'logic-apps-definition',
          filename: 'copilot-studio-workflow.json',
          namespace: `studio-${workflowId.toLowerCase().slice(0, 8)}`,
          localOwner: 'Process owner (imported)',
          importedAt,
          existingIds: [],
          mode: 'ingest',
          source: {
            id: `studio-workflow-${workflowId.toLowerCase().slice(0, 12)}`,
            artifactId: workflowId.toLowerCase(),
            revision: revision ?? 'unversioned',
            owner: environment.name.slice(0, 120),
            classification: 'internal',
            rights: {
              read: true,
              reuse: true,
              redistribute: true,
              basis: 'Read-only Copilot Studio MCP get_definition inspection',
            },
            freshness: { state: 'current', observedAt: importedAt, expiresAt },
          },
        })
      } catch (error) {
        throw new DetailedApiError(
          'STUDIO_CALL_FAILED',
          `Workflow definition could not be safely imported as an inspection blueprint: ${error instanceof Error ? error.message : 'invalid definition'}`,
        )
      }
      const importedBlueprint = snapshot.pack.blueprints[0]
      const automationRecord = snapshot.pack.extensions['x-pbc-automation-v1']?.[0]
      if (!importedBlueprint || !automationRecord) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Workflow import did not produce an inspection blueprint.')
      }
      // Validate the structured sanitized definition directly, then format an evidence text view that preserves
      // every non-secret expression/action while annotating secret-named declaration objects (such as
      // `password: { type: 'String', defaultValue: '[redacted]' }` or nested schema properties `password: { type: 'string' }`)
      // so text-based portability scanners never misread `"password": {` as a raw secret assignment.
      assertPortableContent(automationRecord.definition)
      const annotateDeclarations = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(annotateDeclarations)
        if (!value || typeof value !== 'object') return value
        const out: Record<string, unknown> = {}
        for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
          const transformed = annotateDeclarations(child)
          if (portableSecretField(key, child) && child !== null && typeof child === 'object') {
            out[`${key} (declaration)`] = transformed
          } else {
            out[key] = transformed
          }
        }
        return out
      }
      const rawSanitizedJson = JSON.stringify(annotateDeclarations(automationRecord.definition), null, 2)
      const MAX_EVIDENCE_DEFINITION_CHARS = 40_000
      const definitionEvidenceText = rawSanitizedJson.length > MAX_EVIDENCE_DEFINITION_CHARS
        ? `${truncateEvidenceAtLineBoundary(rawSanitizedJson, MAX_EVIDENCE_DEFINITION_CHARS)}\n... [truncated for evidence display; full sanitized definition retained in sanitizedDefinition]`
        : rawSanitizedJson
      const definitionSourceId = 'sanitized-workflow-definition'
      const blueprint: Blueprint = {
        ...importedBlueprint,
        name: truncateUtf16Safe(`${displayName} (imported inspection)`, 200),
        reviewStatus: 'draft',
        sources: [
          ...importedBlueprint.sources,
          {
            id: definitionSourceId,
            title: truncateUtf16Safe(`Sanitized workflow definition (${displayName})`, 200),
            text: definitionEvidenceText,
            kind: 'documentation',
            provenance: 'user',
          },
        ],
        nodes: importedBlueprint.nodes.map(node => ({
          ...node,
          evidenceIds: node.evidenceIds.includes(definitionSourceId)
            ? node.evidenceIds
            : [...node.evidenceIds, definitionSourceId],
        })),
        assumptions: [
          'Imported read-only from Copilot Studio via get_definition as an unverified inspection blueprint. Nothing was written, published, or executed.',
          ...importedBlueprint.assumptions,
        ],
      }
      requireValidBlueprint(blueprint)
      assertPortableContent(blueprint)
      const unrepresentedConstructs: UnrepresentedWorkflowConstruct[] = automationRecord.constructs
        .filter((construct): construct is typeof construct & { status: 'opaque' | 'binding-required' | 'unsupported' } => construct.status !== 'mapped')
        .map(construct => ({
          pointer: construct.pointer,
          kind: `${construct.category}:${construct.type}`,
          status: construct.status,
          reason: construct.reason,
        }))
      await verify()
      return {
        status: 'imported-unverified',
        persisted: false,
        executionClaim: 'NOT_INFERRED',
        sourceWrites: 0,
        environmentId: environment.id.toLowerCase(),
        environmentName: environment.name,
        workflowId: workflowId.toLowerCase(),
        displayName,
        ...(revision ? { revision } : {}),
        blueprint,
        sanitizedDefinition: automationRecord.definition,
        unrepresentedConstructs,
        redactionCount: automationRecord.redactions.length + (titleHadIssue ? 1 : 0),
        coverage: {
          total: snapshot.coverage.total,
          mapped: snapshot.coverage.mapped,
          opaque: snapshot.coverage.opaque,
          bindingRequired: snapshot.coverage['binding-required'],
          unsupported: snapshot.coverage.unsupported,
          actions: snapshot.coverage.actions,
          triggers: snapshot.coverage.triggers,
        },
        importedAt,
      }
    }, options.signal)
  }

  async readEnvironmentCapacity(signal?: AbortSignal, expectedEnvironmentId?: string, expectedSignIn?: string): Promise<CreditCapacityReport> {
    return this.connection.runExclusive(async () => {
      const environment = await this.requireSignedInEnvironment(signal,expectedEnvironmentId,expectedSignIn)
      await this.assertToolsApproved(['get_consumption'], signal)
      if (expectedSignIn) await this.connection.clearReadCache(signal)
      const outcome = await this.connection.callOnlineTool(
        'get_consumption',
        { action: 'environment_capacity', parameters: {} },
        { timeoutMs: 45_000, signal },
      )
      if (expectedSignIn || expectedEnvironmentId) await this.requireSignedInEnvironment(signal,expectedEnvironmentId,expectedSignIn)
      if (outcome.isError || outcome.json === undefined) {
        return {
          status: 'unknown',
          environmentId: environment.id.toLowerCase(),
          available: null,
          entitled: null,
          used: null,
          payAsYouGo: null,
          checkedAt: this.now().toISOString(),
        }
      }
      const unwrapped = unwrapMcpEnvelope(outcome.json)
      const root = unwrapped.failed ? undefined : asRecord(unwrapped.payload)
      const available = pickFiniteNumber(root, ['available', 'availableCredits', 'remaining'])
      const entitled = pickNonNegativeNumber(root, ['entitled', 'entitledCredits', 'allocated'])
      const used = pickNonNegativeNumber(root, ['used', 'usedCredits', 'consumed'])
      const payAsYouGo = pickBoolean(root, ['payGo', 'payAsYouGo', 'isPayAsYouGo', 'payg'])
      const entitlementId = pickString(root, ['entitlementId', 'allocationId'])
      const unit = pickString(root, ['unit', 'currency'])
      const rawStatus = pickString(root, ['status'])?.toLowerCase()
      const exhausted = rawStatus === 'exhausted' || rawStatus === 'depleted'
        || (available !== null && available <= 0 && payAsYouGo !== true)
      const hasKnownNumbers = available !== null || entitled !== null || used !== null
      return {
        status: exhausted ? 'exhausted' : hasKnownNumbers ? 'known' : 'unknown',
        environmentId: environment.id.toLowerCase(),
        ...(entitlementId ? { entitlementId } : {}),
        available,
        entitled,
        used,
        payAsYouGo,
        ...(unit ? { unit } : {}),
        checkedAt: this.now().toISOString(),
      }
    }, signal)
  }

  async readWorkflowConsumption(
    workflowId: string,
    startDate: string,
    endDate: string,
    optionsOrSignal?: AbortSignal | { expectedEnvironmentId?: string; signal?: AbortSignal },
  ): Promise<WorkflowConsumptionReport> {
    const signal = optionsOrSignal instanceof AbortSignal ? optionsOrSignal : optionsOrSignal?.signal
    const expectedEnvironmentId = optionsOrSignal instanceof AbortSignal ? undefined : optionsOrSignal?.expectedEnvironmentId
    validateUtcDateRange(startDate, endDate)
    return this.connection.runExclusive(async () => {
      const environment = await this.requireSignedInEnvironment()
      if (expectedEnvironmentId && environment.id.toLowerCase() !== expectedEnvironmentId.toLowerCase()) {
        throw new DetailedApiError(
          'STUDIO_ENVIRONMENT_MISMATCH',
          `Workflow belongs to environment ${expectedEnvironmentId}, but ${environment.id} is selected.`,
        )
      }
      const liveTools = await this.assertToolsApproved(['get_consumption'])
      const outcome = await this.connection.callOnlineTool(
        'get_consumption',
        {
          action: workflowUsageActionName(liveTools),
          parameters: { workflowId, startDate, endDate },
        },
        { timeoutMs: 45_000, signal },
      )
      const note = 'Copilot Studio reports inline-agent consumption in aggregate with a reporting delay; missing figures are never zero.'
      if (outcome.isError || outcome.json === undefined) {
        return {
          status: 'unavailable',
          workflowId: workflowId.toLowerCase(),
          environmentId: environment.id.toLowerCase(),
          startDate,
          endDate,
          creditsUsed: null,
          note,
          checkedAt: this.now().toISOString(),
        }
      }
      const unwrapped = unwrapMcpEnvelope(outcome.json)
      const root = unwrapped.failed ? undefined : asRecord(unwrapped.payload)
      const creditsUsed = reportedCredits(root)
      const unit = pickString(root, ['unit'])
      const reportingCutoff = pickString(root, ['reportingCutoff', 'cutoffDate', 'asOf', 'lastUpdated'])
      return {
        status: creditsUsed !== null ? 'known' : 'unavailable',
        workflowId: workflowId.toLowerCase(),
        environmentId: environment.id.toLowerCase(),
        startDate,
        endDate,
        creditsUsed,
        ...(unit ? { unit } : {}),
        ...(reportingCutoff ? { reportingCutoff } : {}),
        note,
        checkedAt: this.now().toISOString(),
      }
    }, signal)
  }

  async listWorkflowRuns(
    workflowId: string,
    limit = 25,
    options: { signal?: AbortSignal; allowedWorkflowKeys?: ReadonlySet<string>; expectedSignIn?:string; expectedEnvironmentId?:string } = {},
  ): Promise<WorkflowRunsReport> {
    const bounded = Math.max(1, Math.min(MAX_RUN_ITEMS, Math.trunc(limit)))
    return this.connection.runExclusive(async () => {
      const environment = await this.requireSignedInEnvironment(options.signal,options.expectedEnvironmentId,options.expectedSignIn)
      const envKey = environment.id.toLowerCase()
      if (options.allowedWorkflowKeys) {
        const normalizedAllowed = new Set([...options.allowedWorkflowKeys].map(key => key.toLowerCase()))
        if (!normalizedAllowed.has(`${envKey}/${workflowId.toLowerCase()}`)) {
          throw new DetailedApiError('NOT_FOUND', 'Workflow is not a registered service-verified link in the selected environment.')
        }
      }
      const liveTools = await this.assertToolsApproved(['manage_workflows'],options.signal)
      if(options.expectedSignIn) await this.connection.clearReadCache(options.signal)
      const outcome = await this.connection.callOnlineTool(
        'manage_workflows',
        { action: 'list_runs', parameters: { workflowId, limit: bounded }, ...inlineResponseMode(liveTools, 'manage_workflows') },
        { timeoutMs: 45_000, signal: options.signal },
      )
      if(options.expectedSignIn) await this.requireSignedInEnvironment(options.signal,envKey,options.expectedSignIn)
      if (outcome.isError || outcome.json === undefined) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio could not list workflow runs.')
      }
      const unwrapped = unwrapMcpEnvelope(outcome.json)
      if (unwrapped.failed) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', unwrapped.message ?? 'Copilot Studio could not list workflow runs.')
      }
      const payload = unwrapped.payload
      const root = asRecord(payload)
      const items = Array.isArray(payload)
        ? payload
        : Array.isArray(root?.runs)
          ? root.runs
          : Array.isArray(root?.items)
            ? root.items
            : Array.isArray(root?.value)
              ? root.value
              : undefined
      if (!items) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio returned an unrecognized workflow runs shape.')
      }
      function confirmScope(record:ReturnType<typeof asRecord>) {
        if ((record?.environmentId!==undefined && String(record.environmentId).toLowerCase()!==envKey) ||
            (record?.workflowId!==undefined && String(record.workflowId).toLowerCase()!==workflowId.toLowerCase()))
          throw new DetailedApiError('STUDIO_CALL_FAILED','Unexpected workflow run scope.')
      }
      confirmScope(root)
      const runs: ObservedWorkflowRun[] = []
      const counts = { total: 0, succeeded: 0, failed: 0, cancelled: 0, running: 0, unknown: 0 }
      let skippedEntries = 0
      for (const raw of items.slice(0, bounded)) {
        const entry = asRecord(raw)
        confirmScope(entry)
        const runId = pickString(entry, ['runId', 'id', 'name'])
        if (!entry || !runId || runId.length>160 || (options.expectedSignIn && entry.runId!==runId)) {
          skippedEntries += 1
          continue
        }
        const status = normalizeRunStatus(pickString(entry, ['status', 'state', 'outcome']))
        const startedAt = pickString(entry, ['startedAt', 'startTime', 'createdTime'])
        const completedAt = pickString(entry, ['completedAt', 'endTime'])
        let durationSeconds: number | null = null
        if (startedAt && completedAt) {
          const startMs = Date.parse(startedAt)
          const endMs = Date.parse(completedAt)
          if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
            durationSeconds = Math.round((endMs - startMs) / 100) / 10
          }
        }
        runs.push({
          runId: runId.slice(0, 160),
          status,
          ...(startedAt ? { startedAt } : {}),
          ...(completedAt ? { completedAt } : {}),
          durationSeconds,
        })
        counts.total += 1
        counts[status] += 1
      }
      const truncated = Boolean(root?.truncated || root?.hasMore || root?.nextLink || items.length > bounded || skippedEntries > 0)
      return {
        workflowId: workflowId.toLowerCase(),
        environmentId: envKey,
        runs,
        counts,
        skippedEntries,
        truncated,
        note: 'Observed run metadata from Copilot Studio MCP only; business payload contents and realized ROI are not inferred.',
        checkedAt: this.now().toISOString(),
      }
    }, options.signal)
  }
}
