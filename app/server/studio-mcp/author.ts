import { isDeepStrictEqual } from 'node:util'
import { evaluateEnvironmentModelAvailability, type EnvironmentModelList } from '../../src/domain/environment-models.js'
import { studioWorkflowIdentity } from '../../src/domain/process-catalog.js'
import type { StudioDraftPlan } from '../../src/domain/studio-draft.js'
import { ApiError, DetailedApiError } from '../errors.js'
import type { StudioConnection } from './connection.js'
import { assertUsedToolsUnchanged, inlineResponseMode, unwrapMcpEnvelope, type ContractSnapshot } from './contract.js'
import { parseEnvironmentModelList, skillsModelListArguments } from './observe.js'
import type { ToolDescriptor } from './policy.js'
import {
  compileStudioWorkflowDefinition,
  reviewHandoffs,
  EMBEDDED_AGENT_NODE_BINDING,
  resolvePlanModelSeriesMap,
  SHARED_AGENT_NODE_OPERATION_ID,
  validateAgentNodeConnectionBinding,
  verifyWorkflowDefinitionReadback,
  type AgentNodeConnectionBinding,
  type CompiledWorkflowPayload,
  type ReadbackVerificationResult,
} from './workflow-compiler.js'

const USED_AUTHORING_TOOLS = ['discover_resources', 'manage_workflows'] as const

const guidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface WorkflowValidationFinding {
  readonly severity: 'error' | 'warning' | 'info'
  readonly code?: string
  readonly message: string
}

export interface StudioWorkflowValidationResult {
  readonly valid: boolean
  readonly environmentId: string
  readonly environmentName: string
  readonly displayName: string
  readonly ownedFieldsHash: string
  readonly findings: readonly WorkflowValidationFinding[]
  readonly handoffs: ReturnType<typeof reviewHandoffs>
  readonly payload: CompiledWorkflowPayload
}

export interface ServiceVerifiedDraft {
  readonly workflowId: string
  readonly environmentId: string
  readonly environmentName: string
  readonly url: string
  readonly name: string
  readonly revision: string
  readonly lifecycle: 'draft'
  readonly verification: 'service-verified'
  readonly ownedFieldsHash: string
  readonly verifiedAt: string
  readonly validationFindings: readonly WorkflowValidationFinding[]
}

export interface CreatedDraftReceipt {
  readonly workflowId: string
  readonly environmentId: string
  readonly url: string
  readonly revision: string
}

type DeploymentTarget = { signInKey: string; environmentId: string; blueprintId: string }
type ValidationOptions = {
  modelSeriesMap?: Readonly<Record<string, string>>
  environmentModels?: EnvironmentModelList
  signal?: AbortSignal
  deployment?: DeploymentTarget
}

export interface CreateDraftConfirmation {
  readonly deployment?: DeploymentTarget & { ownedFieldsHash: string }
  readonly confirmEnvironmentId: string
  readonly confirmDisplayName: string
  readonly modelSeriesMap?: Readonly<Record<string, string>>
  readonly environmentModels?: EnvironmentModelList
  /** Cancels the attempt if the caller disconnects before the remote write starts. */
  readonly signal?: AbortSignal
  /** Invoked inside the exclusive lock immediately before calling `create` with the verified binding and resolved model series map to recheck versions/capacity and retain the binding. */
  readonly beforeCreate?: (connectionBinding: AgentNodeConnectionBinding, modelSeriesMap?: Readonly<Record<string, string>>) => void
  /** Invoked inside the exclusive lock if and only if THIS call's `create` produced a new uncertain-write marker. */
  readonly onUncertainWrite?: (marker: { tool: string; at: string }) => void
  /** Invoked immediately after remote `create` succeeds and BEFORE readback, so the draft identity is retained even if readback fails. */
  readonly onCreated?: (receipt: CreatedDraftReceipt) => void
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

function normalizeSeverity(value: unknown): WorkflowValidationFinding['severity'] {
  const lower = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (lower === 'error' || lower === 'fatal' || lower === 'blocking') return 'error'
  if (lower === 'warning' || lower === 'warn') return 'warning'
  return 'info'
}

export function parseValidationFindings(json: unknown): { valid: boolean; findings: WorkflowValidationFinding[] } {
  const unwrapped = unwrapMcpEnvelope(json)
  if (unwrapped.failed) {
    const failedFindings: WorkflowValidationFinding[] = [{
      severity: 'error',
      ...(unwrapped.code ? { code: unwrapped.code.slice(0, 80) } : {}),
      message: (unwrapped.message ?? 'Copilot Studio validation failed.').slice(0, 400),
    }]
    const dataRoot = asRecord(unwrapped.payload)
    const rawDataFindings = Array.isArray(dataRoot?.findings) ? dataRoot.findings : []
    for (const entry of rawDataFindings) {
      if (failedFindings.length >= 50) break
      if (typeof entry === 'string' && entry.trim()) {
        failedFindings.push({ severity: 'error', message: entry.trim().slice(0, 400) })
      } else {
        const rec = asRecord(entry)
        const msg = pickString(rec, ['message', 'detail', 'description', 'reason'])
        if (msg) {
          const code = pickString(rec, ['code', 'id', 'rule'])
          failedFindings.push({ severity: normalizeSeverity(rec?.severity ?? 'error'), ...(code ? { code: code.slice(0, 80) } : {}), message: msg.slice(0, 400) })
        }
      }
    }
    return { valid: false, findings: failedFindings }
  }
  const root = asRecord(unwrapped.payload)
  if (!root) {
    throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio validation response was not a JSON object.')
  }
  const explicitValid = typeof root.valid === 'boolean'
    ? root.valid
    : typeof root.isValid === 'boolean'
      ? root.isValid
      : undefined
  if (explicitValid === undefined) {
    throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio validation response omitted its valid/isValid verdict.')
  }
  const fromErrorsArray = !Array.isArray(root.findings) && Array.isArray(root.errors)
  const rawFindings = Array.isArray(root.findings)
    ? root.findings
    : Array.isArray(root.errors)
      ? root.errors
      : Array.isArray(root.issues)
        ? root.issues
        : []
  const findings: WorkflowValidationFinding[] = []
  let hasBlockingFinding = false
  for (const entry of rawFindings) {
    if (typeof entry === 'string' && entry.trim()) {
      hasBlockingFinding = true
      if (findings.length < 50) findings.push({ severity: 'error', message: entry.trim().slice(0, 400) })
      continue
    }
    const record = asRecord(entry)
    if (!record) {
      hasBlockingFinding = true
      continue
    }
    const rawSeverity = record.severity ?? record.level
    const severity: WorkflowValidationFinding['severity'] = rawSeverity === undefined && fromErrorsArray
      ? 'error'
      : normalizeSeverity(rawSeverity)
    if (severity === 'error') hasBlockingFinding = true
    const message = pickString(record, ['message', 'detail', 'description', 'reason'])
    if (message && findings.length < 50) {
      const code = pickString(record, ['code', 'id', 'rule'])
      findings.push({
        severity,
        ...(code ? { code: code.slice(0, 80) } : {}),
        message: message.slice(0, 400),
      })
    }
  }
  return { valid: explicitValid && !hasBlockingFinding, findings }
}

function canonicalDraftUrl(environmentId: string, workflowId: string, candidateUrl?: string): string {
  if (candidateUrl) {
    const identity = studioWorkflowIdentity(candidateUrl)
    if (identity && identity.environmentId === environmentId.toLowerCase() && identity.workflowId === workflowId.toLowerCase()) {
      return `https://${new URL(candidateUrl).hostname}/environments/${identity.environmentId}/flows/${identity.workflowId}`
    }
  }
  if (!guidPattern.test(environmentId) || !guidPattern.test(workflowId)) {
    throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio did not return a canonical environment and workflow GUID.')
  }
  return `https://copilotstudio.microsoft.com/environments/${environmentId.toLowerCase()}/flows/${workflowId.toLowerCase()}`
}

const DEFAULT_AGENT_NODE_OPERATION_ID = SHARED_AGENT_NODE_OPERATION_ID

function matchesAgentNodeConnector(entry: Record<string, unknown>): boolean {
  const apiId = pickString(entry, ['apiId', 'connectorId', 'connectorName', 'apiName'])?.toLowerCase() ?? ''
  const displayName = pickString(entry, ['displayName', 'connectorDisplayName', 'name'])?.toLowerCase() ?? ''
  return apiId.includes('agentnode') || apiId.includes('agent-node') || apiId.includes('copilotstudioagent')
    || displayName.includes('agent node')
}

function isAgentNodeConnection(entry: Record<string, unknown>): boolean {
  if (!matchesAgentNodeConnector(entry)) return false
  const status = pickString(entry, ['status', 'state'])?.toLowerCase()
  return Boolean(status && ['connected', 'active', 'ready', 'valid'].includes(status))
}

function extractConnectionReferenceLogicalName(entry: Record<string, unknown>): string | undefined {
  const direct = pickString(entry, ['connectionReferenceLogicalName', 'connectionReferenceName', 'logicalName'])
  if (direct) return direct
  const refs = entry.connectionReferences
  if (Array.isArray(refs)) {
    for (const rawRef of refs) {
      const ref = asRecord(rawRef)
      const logical = pickString(ref, ['connectionReferenceLogicalName', 'logicalName', 'name'])
      if (logical) return logical
    }
  }
  return undefined
}

export function extractAgentNodeConnections(json: unknown): AgentNodeConnectionBinding[] {
  const unwrapped = unwrapMcpEnvelope(json)
  if (unwrapped.failed) return []
  const payload = unwrapped.payload
  const root = asRecord(payload)
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(root?.connections)
      ? root.connections
      : Array.isArray(root?.value)
        ? root.value
        : Array.isArray(root?.items)
          ? root.items
          : []
  const valid: AgentNodeConnectionBinding[] = []
  for (const raw of list) {
    const entry = asRecord(raw)
    if (!entry || !isAgentNodeConnection(entry)) continue
    const connectionName = pickString(entry, ['connectionName', 'name', 'connectionId', 'id'])
    const connectionId = pickString(entry, ['connectionId'])
    const connectionReferenceLogicalName = extractConnectionReferenceLogicalName(entry)
    const apiId = pickString(entry, ['apiId', 'connectorId'])
    const operationId = pickString(entry, ['operationId']) ?? DEFAULT_AGENT_NODE_OPERATION_ID
    if (!connectionName || !connectionReferenceLogicalName || !apiId) continue
    try {
      valid.push(validateAgentNodeConnectionBinding({
        connectionName,
        ...(connectionId && connectionId !== connectionName ? { connectionId } : {}),
        connectionReferenceLogicalName,
        apiId,
        operationId,
      }))
    } catch {
      continue
    }
  }
  valid.sort((left, right) =>
    left.connectionReferenceLogicalName.localeCompare(right.connectionReferenceLogicalName)
    || left.connectionName.localeCompare(right.connectionName),
  )
  return valid
}

/**
 * True when `discover_resources(action='list_connections')` returned a live Copilot Studio MCP 1.0.2
 * `{ status: 'succeeded', data: { environmentId, connections: [...] } }` response with NO explicit
 * Agent Node entry (so a broken/disconnected Agent Node connection is never bypassed by embedded fallback).
 */
function supportsEmbeddedAgentNodeBinding(json: unknown): boolean {
  const outer = asRecord(json)
  if (!outer || typeof outer.status !== 'string' || outer.status.toLowerCase() !== 'succeeded') return false
  const data = asRecord(outer.data)
  if (!data || typeof data.environmentId !== 'string' || !Array.isArray(data.connections)) return false
  return !data.connections.some(raw => {
    const entry = asRecord(raw)
    return Boolean(entry && matchesAgentNodeConnector(entry))
  })
}

export function extractAgentNodeConnection(json: unknown): AgentNodeConnectionBinding | undefined {
  return extractAgentNodeConnections(json)[0]
}

/**
 * Authors and reads back unpublished tool-free review drafts through the Copilot Studio MCP server (`manage_workflows`).
 * Enforces signed-in state, allowed non-production environment types, verified Agent Node connection binding,
 * read-only `validate` before `create`, exact-scope human confirmation, no automatic retry on uncertain writes,
 * and mandatory `get_definition` readback.
 */
export class StudioMcpWorkflowAuthor {
  constructor(
    private readonly connection: StudioConnection,
    private readonly loadContractBaseline: () => Promise<ContractSnapshot | undefined>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Enforces AD-0014 fail-closed contract drift checking against an approved probe snapshot before any online tool call. */
  private async assertContractApprovedUnlocked(): Promise<ToolDescriptor[]> {
    const baseline = await this.loadContractBaseline()
    if (!baseline) {
      throw new DetailedApiError(
        'STUDIO_CONTRACT_CHANGED',
        'No approved Copilot Studio contract snapshot exists. Run `npm run studio:probe --prefix app -- --sign-in --environment <env>` before authoring.',
      )
    }
    const liveOnlineTools = await this.connection.onlineToolDescriptors()
    assertUsedToolsUnchanged(baseline.onlineTools, liveOnlineTools, USED_AUTHORING_TOOLS)
    return liveOnlineTools
  }

  private async discoverAgentNodeConnectionsUnlocked(liveTools: readonly ToolDescriptor[], signal?: AbortSignal): Promise<AgentNodeConnectionBinding[]> {
    if (signal?.aborted) {
      throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Draft authoring was cancelled before connection discovery.')
    }
    const outcome = await this.connection.callOnlineTool(
      'discover_resources',
      { action: 'list_connections', parameters: {}, ...inlineResponseMode(liveTools, 'discover_resources') },
      { timeoutMs: 30_000, signal },
    )
    if (outcome.isError) {
      throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio could not list environment connections for the Agent Node connector.')
    }
    const bindings = extractAgentNodeConnections(outcome.json)
    if (bindings.length === 0) {
      if (supportsEmbeddedAgentNodeBinding(outcome.json)) {
        return [EMBEDDED_AGENT_NODE_BINDING]
      }
      throw new DetailedApiError(
        'STUDIO_CALL_FAILED',
        'No connected Agent Node connector and Dataverse connection reference exist in this environment; placeholders are refused.',
      )
    }
    return bindings
  }

  private async discoverAgentNodeConnectionUnlocked(liveTools: readonly ToolDescriptor[], signal?: AbortSignal): Promise<AgentNodeConnectionBinding> {
    const bindings = await this.discoverAgentNodeConnectionsUnlocked(liveTools, signal)
    return bindings[0]
  }

  private async requireReadyEnvironment(deployment?: DeploymentTarget) {
    const status = await this.connection.status()
    if (!status.signedIn) throw new DetailedApiError('STUDIO_SIGNIN_REQUIRED', 'Sign in to Copilot Studio before authoring.')
    if (!status.environment) throw new DetailedApiError('STUDIO_ENVIRONMENT_NOT_FOUND', 'Select a Copilot Studio environment before authoring.')
    if (status.environmentAllowed !== true) {
      throw new DetailedApiError('STUDIO_ENVIRONMENT_REFUSED', `Environment type ${status.environment.type ?? 'unknown'} is not allowed for authoring.`)
    }
    if (!status.ready) throw new DetailedApiError('STUDIO_MCP_UNAVAILABLE', 'The Copilot Studio MCP service tools are not ready.')
    if (deployment && (
      status.signInKey !== deployment.signInKey ||
      status.environment.id.toLowerCase() !== deployment.environmentId.toLowerCase() ||
      status.environment.canAuthor === false || status.environment.isDefault ||
      !['sandbox', 'developer'].includes(status.environment.type?.toLowerCase() ?? '')
    )) throw new DetailedApiError('INVALID_STUDIO_CONNECTION_REQUEST', 'The deployment target changed. Review the account and environment again.')
    return status.environment
  }

  private async validateDraftUnlocked(
    plan: StudioDraftPlan,
    options: ValidationOptions = {},
  ): Promise<StudioWorkflowValidationResult & { connectionBinding: AgentNodeConnectionBinding; resolvedEnvironmentModels?: EnvironmentModelList; resolvedModelSeriesMap: Readonly<Record<string, string>> }> {
    if (options.deployment && options.deployment.blueprintId !== plan.blueprintId)
      throw new DetailedApiError('VERSION_CONFLICT', 'Select the current blueprint again.')
    const environment = await this.requireReadyEnvironment(options.deployment)
    const liveTools = await this.assertContractApprovedUnlocked()

    // Check live environment model availability before remote validate/create so unavailable models never trigger a write (#46).
    let envModels = options.environmentModels
    if (envModels && envModels.environmentId.toLowerCase() !== environment.id.toLowerCase()) {
      throw new DetailedApiError(
        'STUDIO_ENVIRONMENT_MISMATCH',
        `Supplied environment model list belongs to ${envModels.environmentId}, but ${environment.id} is selected.`,
      )
    }
    const evaluatedAt = this.now().toISOString()
    if (!envModels) {
      const baseline = await this.loadContractBaseline()
      if (baseline?.onlineTools.some(t => t.name === 'get_copilot_studio_skills')) {
        assertUsedToolsUnchanged(baseline.onlineTools, liveTools, ['get_copilot_studio_skills'])
        const skillsOutcome = await this.connection.callOnlineTool(
          'get_copilot_studio_skills',
          skillsModelListArguments(liveTools),
          { timeoutMs: 30_000, signal: options.signal },
        )
        const unwrappedSkills = skillsOutcome.json !== undefined
          ? unwrapMcpEnvelope(skillsOutcome.json)
          : undefined
        if (!skillsOutcome.isError && unwrappedSkills && !unwrappedSkills.failed && unwrappedSkills.payload !== undefined) {
          envModels = parseEnvironmentModelList(environment.id, unwrappedSkills.payload, evaluatedAt)
        }
      }
    }
    const modelFindings: WorkflowValidationFinding[] = []
    if (envModels) {
      for (const agent of plan.agents) {
        if (!agent.model) continue
        const availability = evaluateEnvironmentModelAvailability(agent.model.id, envModels, {
          overrides: options.modelSeriesMap,
          asOf: evaluatedAt,
        })
        if (availability.status === 'unavailable') {
          modelFindings.push({ severity: 'error', code: 'model-unavailable-in-environment', message: `${agent.sourceNodeId}: ${availability.reason}` })
        } else if (availability.status === 'retiring-soon') {
          modelFindings.push({ severity: 'warning', code: 'model-retiring-soon', message: `${agent.sourceNodeId}: ${availability.warning}` })
        }
      }
    }

    const connectionBinding = await this.discoverAgentNodeConnectionUnlocked(liveTools, options.signal)
    const resolvedModelSeriesMap = resolvePlanModelSeriesMap(plan, {
      modelSeriesMap: options.modelSeriesMap,
      environmentModels: envModels,
      asOf: evaluatedAt,
    })
    const payload = compileStudioWorkflowDefinition(plan, connectionBinding, {
      modelSeriesMap: resolvedModelSeriesMap,
      environmentModels: envModels,
      asOf: evaluatedAt,
    })
    const handoffs = reviewHandoffs(plan, payload, resolvedModelSeriesMap)
    if (options.deployment) await this.requireReadyEnvironment(options.deployment)
    const outcome = await this.connection.callOnlineTool(
      'manage_workflows',
      {
        action: 'validate',
        parameters: {
          displayName: payload.displayName,
          connections: payload.connectionReferences,
          definition: payload.definition,
        },
      },
      { timeoutMs: 60_000, signal: options.signal },
    )
    if (outcome.isError) {
      throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio refused workflow validation.')
    }
    const parsed = parseValidationFindings(outcome.json)
    const findings = [...modelFindings, ...parsed.findings].slice(0, 50)
    const valid = parsed.valid && !modelFindings.some(item => item.severity === 'error')
    return {
      valid,
      environmentId: environment.id,
      environmentName: environment.name,
      displayName: payload.displayName,
      ownedFieldsHash: payload.ownedFieldsHash,
      handoffs,
      findings,
      payload,
      connectionBinding,
      resolvedModelSeriesMap,
      ...(envModels ? { resolvedEnvironmentModels: envModels } : {}),
    }
  }

  async validateDraft(
    plan: StudioDraftPlan,
    options: ValidationOptions = {},
  ): Promise<StudioWorkflowValidationResult> {
    return this.connection.runExclusive(() => this.validateDraftUnlocked(plan, options), options.signal)
  }

  async createDraft(plan: StudioDraftPlan, confirmation: CreateDraftConfirmation): Promise<ServiceVerifiedDraft> {
    return this.connection.runExclusive(async () => {
      if (confirmation.signal?.aborted) {
        throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Draft creation was cancelled before validation.')
      }
      const validation = await this.validateDraftUnlocked(plan, {
        deployment: confirmation.deployment,
        modelSeriesMap: confirmation.modelSeriesMap,
        environmentModels: confirmation.environmentModels,
        signal: confirmation.signal,
      })
      if (confirmation.confirmEnvironmentId.trim().toLowerCase() !== validation.environmentId.toLowerCase()
        || confirmation.confirmDisplayName !== validation.displayName
        || (confirmation.deployment && confirmation.deployment.ownedFieldsHash !== validation.ownedFieldsHash)) {
        throw new DetailedApiError('INVALID_STUDIO_CONNECTION_REQUEST', 'Exact-scope confirmation does not match the selected environment, draft name or reviewed definition.')
      }
      if (!validation.valid) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Draft validation reported blocking findings; creation was not attempted.')
      }

      // Re-verify active environment, then recheck cancellation and source versions immediately before synchronous write dispatch.
      const beforeCreate = await this.requireReadyEnvironment()
      if (confirmation.signal?.aborted) {
        throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Draft creation was cancelled before issuing the remote write.')
      }
      if (beforeCreate.id.toLowerCase() !== validation.environmentId.toLowerCase()) {
        throw new DetailedApiError('INVALID_STUDIO_CONNECTION_REQUEST', 'Selected environment changed before draft creation.')
      }
      await this.assertContractApprovedUnlocked()
      // Enforce prepaid Copilot Credit capacity inside the exclusive lock before any remote write (#45).
      const baseline = await this.loadContractBaseline()
      const liveTools = await this.connection.onlineToolDescriptors()
      if (baseline?.onlineTools.some(t => t.name === 'get_consumption')) {
        assertUsedToolsUnchanged(baseline.onlineTools, liveTools, ['get_consumption'])
        const capOutcome = await this.connection.callOnlineTool(
          'get_consumption',
          { action: 'environment_capacity', parameters: {} },
          { timeoutMs: 30_000, signal: confirmation.signal },
        )
        if (!capOutcome.isError && capOutcome.json !== undefined) {
          const unwrappedCap = unwrapMcpEnvelope(capOutcome.json)
          const cap = unwrappedCap.failed ? undefined : asRecord(unwrappedCap.payload)
          const rawStatus = pickString(cap, ['status'])?.toLowerCase()
          const available = typeof cap?.available === 'number' && Number.isFinite(cap.available)
            ? cap.available
            : typeof cap?.availableCredits === 'number' && Number.isFinite(cap.availableCredits)
              ? cap.availableCredits
              : typeof cap?.remaining === 'number' && Number.isFinite(cap.remaining)
                ? cap.remaining
                : null
          const payAsYouGo = typeof cap?.payGo === 'boolean'
            ? cap.payGo
            : typeof cap?.payAsYouGo === 'boolean'
              ? cap.payAsYouGo
              : typeof cap?.isPayAsYouGo === 'boolean'
                ? cap.isPayAsYouGo
                : typeof cap?.payg === 'boolean'
                  ? cap.payg
                  : null
          const prepaidExhausted = payAsYouGo !== true && (
            rawStatus === 'exhausted' || rawStatus === 'depleted' || (available !== null && available <= 0)
          )
          if (prepaidExhausted) {
            throw new DetailedApiError(
              'STUDIO_CAPACITY_EXHAUSTED',
              'Environment prepaid Copilot Credit capacity is exhausted and pay-as-you-go is not enabled.',
            )
          }
        }
      }
      if (confirmation.deployment) await this.requireReadyEnvironment(confirmation.deployment)
      confirmation.beforeCreate?.(validation.connectionBinding, validation.resolvedModelSeriesMap)
      if (confirmation.signal?.aborted) {
        throw new DetailedApiError('STUDIO_CALL_TIMEOUT', 'Draft creation was cancelled before issuing the remote write.')
      }

      const markerBeforeCreate = this.connection.uncertainWrite
      let createOutcome
      try {
        createOutcome = await this.connection.callOnlineTool(
          'manage_workflows',
          {
            action: 'create',
            parameters: {
              displayName: validation.payload.displayName,
              connections: validation.payload.connectionReferences,
              definition: validation.payload.definition,
            },
          },
          { timeoutMs: 90_000 },
        )
      } catch (error) {
        const markerAfterCreate = this.connection.uncertainWrite
        if (!markerBeforeCreate && markerAfterCreate && markerAfterCreate.tool === 'manage_workflows') {
          confirmation.onUncertainWrite?.(markerAfterCreate)
        }
        throw error
      }
      if (createOutcome.isError) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio did not create the workflow draft.')
      }
      const unwrappedCreate = unwrapMcpEnvelope(createOutcome.json)
      if (unwrappedCreate.failed) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', unwrappedCreate.message ?? 'Copilot Studio did not create the workflow draft.')
      }
      const created = asRecord(unwrappedCreate.payload)
      const workflowId = pickString(created, ['workflowId', 'id', 'flowId'])
      const revision = pickString(created, ['revision', 'etag', 'version']) ?? '1'
      const editUrl = pickString(created, ['editUrl', 'url', 'workflowUrl'])
      if (!workflowId) {
        throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio created a workflow but returned no durable workflow identifier.')
      }
      const url = canonicalDraftUrl(validation.environmentId, workflowId, editUrl)

      // Persist durable workflow identity before attempting readback so a readback failure can be resumed rather than duplicated.
      confirmation.onCreated?.({
        workflowId: workflowId.toLowerCase(),
        environmentId: validation.environmentId.toLowerCase(),
        url,
        revision,
      })

      // Mandatory readback: verify every owned field and confirm the retained binding remains active in the same environment.
      const readback = await this.readBackAndVerifyUnlocked(
        plan,
        workflowId,
        validation.environmentId,
        {
          modelSeriesMap: validation.resolvedModelSeriesMap,
          environmentModels: validation.resolvedEnvironmentModels,
          connectionBinding: validation.connectionBinding,
          verifyBindingActive: true,
        },
      )
      if (!readback.verification.matches) {
        throw new DetailedApiError(
          'STUDIO_CALL_FAILED',
          `Service readback drifted from compiled draft: ${readback.verification.driftReasons.join('; ')}`,
        )
      }

      return {
        workflowId: workflowId.toLowerCase(),
        environmentId: validation.environmentId.toLowerCase(),
        environmentName: validation.environmentName,
        url,
        name: validation.displayName,
        revision: readback.revision ?? revision,
        lifecycle: 'draft',
        verification: 'service-verified',
        ownedFieldsHash: validation.ownedFieldsHash,
        verifiedAt: this.now().toISOString(),
        validationFindings: validation.findings,
      }
    }, confirmation.signal)
  }

  private async readBackAndVerifyUnlocked(
    plan: StudioDraftPlan,
    workflowId: string,
    expectedEnvironmentId: string | undefined,
    options: { modelSeriesMap?: Readonly<Record<string, string>>; environmentModels?: EnvironmentModelList; connectionBinding: AgentNodeConnectionBinding; verifyBindingActive?: boolean; recoverySession?: string; signal?: AbortSignal },
  ): Promise<{ environmentId: string; environmentName: string; revision?: string; verification: ReadbackVerificationResult }> {
    const environment = await this.requireReadyEnvironment()
    if (expectedEnvironmentId && environment.id.toLowerCase() !== expectedEnvironmentId.toLowerCase()) {
      throw new DetailedApiError('STUDIO_ENVIRONMENT_REFUSED', 'Active Copilot Studio environment does not match the workflow environment.')
    }
    if (options.recoverySession) {
      const status = await this.connection.status(options.signal)
      if (status.signInKey !== options.recoverySession || environment.type?.toLowerCase() !== 'sandbox' ||
          environment.isDefault) throw new ApiError('VERSION_CONFLICT')
      await this.connection.clearReadCache(options.signal)
    }
    const liveTools = await this.assertContractApprovedUnlocked()
    if (options.verifyBindingActive) {
      const activeBindings = await this.discoverAgentNodeConnectionsUnlocked(liveTools, options.signal)
      if (!activeBindings.some(candidate => isDeepStrictEqual(candidate, options.connectionBinding))) {
        throw new DetailedApiError(
          'STUDIO_CALL_FAILED',
          'The retained Agent Node connection binding is no longer active in the selected environment.',
        )
      }
    }
    const outcome = await this.connection.callOnlineTool(
      'manage_workflows',
      {
        action: 'get_definition',
        parameters: { workflowId },
        ...inlineResponseMode(liveTools, 'manage_workflows'),
      },
      { timeoutMs: 60_000, signal: options.signal },
    )
    if (outcome.isError || outcome.json === undefined) {
      throw new DetailedApiError('STUDIO_CALL_FAILED', 'Copilot Studio could not read back the persisted workflow definition.')
    }
    const unwrappedReadback = unwrapMcpEnvelope(outcome.json)
    if (unwrappedReadback.failed) {
      throw new DetailedApiError('STUDIO_CALL_FAILED', unwrappedReadback.message ?? 'Copilot Studio could not read back the persisted workflow definition.')
    }
    const root = asRecord(unwrappedReadback.payload)
    const revision = pickString(root, ['revision', 'etag', 'version'])
    const verification = verifyWorkflowDefinitionReadback(plan, options.connectionBinding, outcome.json, {
      modelSeriesMap: options.modelSeriesMap,
      environmentModels: options.environmentModels,
    })
    return {
      environmentId: environment.id.toLowerCase(),
      environmentName: environment.name,
      ...(revision ? { revision } : {}),
      verification,
    }
  }

  async readBackAndVerify(
    plan: StudioDraftPlan,
    workflowId: string,
    options: { expectedEnvironmentId?: string; recoverySession?: string; connectionBinding: AgentNodeConnectionBinding; modelSeriesMap?: Readonly<Record<string, string>>; environmentModels?: EnvironmentModelList; signal?: AbortSignal },
  ): Promise<{ environmentId: string; environmentName: string; revision?: string; verification: ReadbackVerificationResult }> {
    return this.connection.runExclusive(
      () => this.readBackAndVerifyUnlocked(plan, workflowId, options.expectedEnvironmentId, {
        connectionBinding: options.connectionBinding,
        verifyBindingActive: true,
        recoverySession: options.recoverySession,
        modelSeriesMap: options.modelSeriesMap,
        environmentModels: options.environmentModels,
        signal: options.signal,
      }),
      options.signal,
    )
  }
}
