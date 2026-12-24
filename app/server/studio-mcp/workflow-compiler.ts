import { invoiceExpressions } from './invoice-rule.js'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { canonicalArtifactJson } from '../../src/domain/capabilities.js'
import {
  canonicalSeriesKey,
  CATALOG_MODEL_TO_SERIES,
  evaluateEnvironmentModelAvailability,
  type EnvironmentModelList,
} from '../../src/domain/environment-models.js'
import { studioReviewOutputSchema, type StudioDraftPlan } from '../../src/domain/studio-draft.js'
import { validateStudioDraftPlan } from '../studio-author.js'
import { unwrapMcpEnvelope } from './contract.js'

/**
 * Single source of truth for static catalog-ID to Copilot Studio environment model series mapping.
 * Callers may supply a live environment mapping to override or extend these.
 */
export const DEFAULT_MODEL_SERIES_MAP: Readonly<Record<string, string>> = CATALOG_MODEL_TO_SERIES

export const SHARED_AGENT_NODE_API_ID = '/providers/Microsoft.PowerApps/apis/shared_agentnode'
export const SHARED_AGENT_NODE_OPERATION_ID = 'InvokeDefinition'

export interface AgentNodeConnectionBinding {
  readonly connectionName: string
  readonly connectionReferenceLogicalName: string
  readonly apiId: string
  readonly operationId: string
  /** Optional Power Platform connection ID when distinct from the definition-local `connectionName` key. */
  readonly connectionId?: string
  /** True when using Copilot Studio's embedded `shared_agentnode` compiler metadata binding (per workflow-authoring SKILL.md). */
  readonly embedded?: boolean
}

/** The binding the live service accepts when an environment lists no Agent Node connection of its own. */
export const EMBEDDED_AGENT_NODE_BINDING: AgentNodeConnectionBinding = {
  connectionName: 'shared_agentnode',
  connectionReferenceLogicalName: 'shared_agentnode',
  apiId: SHARED_AGENT_NODE_API_ID,
  operationId: SHARED_AGENT_NODE_OPERATION_ID,
  embedded: true,
}

export interface CompiledInlineBotDefinition {
  readonly $kind: 'BotDefinition'
  readonly components: readonly []
  readonly connectionReferences: readonly []
  readonly entity: {
    readonly $kind: 'BotEntity'
    readonly schemaName: string
    readonly language: 1033
    readonly accessControlPolicy: 'Any'
    readonly authenticationMode: 'Integrated'
    readonly authenticationTrigger: 'Always'
    readonly configuration: {
      readonly $kind: 'BotConfiguration'
      readonly recognizer: { readonly $kind: 'CLICopilotRecognizer' }
      readonly agentSettings: {
        readonly $kind: 'AgentSettings'
        readonly instructions: {
          readonly $kind: 'Instructions'
          readonly segments: readonly []
        }
        readonly model: {
          readonly $kind: 'ModelSettings'
          readonly series: string
        }
        readonly output: {
          readonly $kind: 'StructuredAgentOutput'
          readonly schema: string
        }
      }
    }
  }
}

export interface CompiledAgentAction {
  readonly type: 'OpenApiConnection'
  readonly runAfter: Readonly<Record<string, readonly string[]>>
  readonly metadata: {
    readonly description: string
    readonly nodeId: string
    readonly pbcProcessId: string
    readonly pbcProcessVersion: number
    readonly pbcBlueprintId: string
    readonly pbcBlueprintVersion: number
    readonly pbcSourceNodeId: string
  }
  readonly inputs: {
    readonly host: {
      readonly connectionName: string
      readonly operationId: string
      readonly apiId: string
    }
    readonly parameters: {
      readonly 'body/definition': CompiledInlineBotDefinition
      readonly 'body/message': string
    }
  }
}

export interface CompiledComposeBranchNote {
  readonly type: 'Compose'
  readonly runAfter: Readonly<Record<string, readonly ['Succeeded']>>
  readonly metadata: { readonly nodeId: string }
  readonly inputs: string
}

export interface CompiledDecisionAction {
  readonly type: 'If'
  readonly runAfter: Readonly<Record<string, readonly ['Succeeded']>>
  readonly metadata: {
    readonly description: string
    readonly nodeId: string
    readonly pbcProcessId: string
    readonly pbcProcessVersion: number
    readonly pbcBlueprintId: string
    readonly pbcBlueprintVersion: number
    readonly pbcSourceNodeId: string
    readonly pbcDecisionLabel: string
    readonly pbcTrueBranchLabel: string
    readonly pbcFalseBranchLabel: string
  }
  readonly expression: {
    readonly and: readonly [
      | { readonly equals: readonly [string, number] }
      | { readonly greater: readonly [string, number] },
    ]
  }
  readonly actions: Readonly<Record<string, CompiledComposeBranchNote>>
  readonly else: {
    readonly actions: Readonly<Record<string, CompiledComposeBranchNote>>
  }
}

export type CompiledWorkflowAction = CompiledAgentAction | CompiledDecisionAction

export interface CompiledConnectionReference {
  readonly api: { readonly name: string }
  readonly connection: { readonly connectionReferenceLogicalName: string }
  readonly runtimeSource: 'embedded'
  readonly connectionName?: string
}

export interface CompiledWorkflowPayload {
  readonly displayName: string
  readonly description: string
  readonly connectionReferences: Readonly<Record<string, CompiledConnectionReference>>
  readonly definition: {
    readonly $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#'
    readonly contentVersion: '1.0.0.0'
    readonly parameters: {
      readonly $authentication: { readonly defaultValue: Readonly<Record<string, never>>; readonly type: 'SecureObject' }
      readonly $connections: { readonly defaultValue: Readonly<Record<string, never>>; readonly type: 'Object' }
    }
    readonly triggers: {
      readonly manual: {
        readonly type: 'Request'
        readonly kind: 'Button'
        readonly inputs: {
          readonly schema: {
            readonly type: 'object'
            readonly properties: {
              readonly caseDetails: { readonly type: 'string'; readonly title: string }
            }
            readonly required: readonly ['caseDetails']
          }
        }
      }
    }
    readonly actions: Readonly<Record<string, CompiledWorkflowAction>>
    readonly outputs: Readonly<Record<string, never>>
  }
  readonly ownedFieldsHash: string
}

export interface ReadbackVerificationResult {
  readonly matches: boolean
  readonly driftReasons: readonly string[]
  readonly ownedFieldsHash: string
}

function sanitizeActionKey(index: number, sourceNodeId: string, prefix = 'step'): string {
  const slug = sourceNodeId.replace(/[^a-zA-Z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 48)
  return `${prefix}_${index + 1}_${slug || (prefix === 'cond' ? 'decision' : 'agent')}`
}

function sanitizeBotSchemaName(actionKey: string): string {
  const cleaned = actionKey.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 48)
  return `workflow_pbc_${cleaned || 'agent'}`
}

function apiShortName(apiId: string): string {
  const trimmed = apiId.trim().replace(/\/+$/, '')
  const segment = trimmed.split('/').pop()
  return segment && segment.length > 0 ? segment : 'shared_agentnode'
}

function resolveModelSeries(
  modelId: string,
  options: { modelSeriesMap?: Readonly<Record<string, string>>; environmentModels?: EnvironmentModelList; asOf?: string } = {},
): string {
  if (options.environmentModels) {
    const availability = evaluateEnvironmentModelAvailability(modelId, options.environmentModels, {
      overrides: options.modelSeriesMap,
      asOf: options.asOf,
    })
    if ((availability.status === 'available' || availability.status === 'retiring-soon') && availability.series) {
      return availability.series
    }
  }
  return options.modelSeriesMap?.[modelId] ?? DEFAULT_MODEL_SERIES_MAP[modelId] ?? modelId
}

/** Resolves the exact model-series map used to compile a plan so resumed verification and drift checks retain identical fingerprints. */
export function resolvePlanModelSeriesMap(
  plan: StudioDraftPlan,
  options: { modelSeriesMap?: Readonly<Record<string, string>>; environmentModels?: EnvironmentModelList; asOf?: string } = {},
): Readonly<Record<string, string>> {
  const resolved: Record<string, string> = {}
  for (const agent of plan.agents) {
    if (!agent.model) continue
    resolved[agent.model.id] = resolveModelSeries(agent.model.id, options)
  }
  return resolved
}

/**
 * Escapes Logic Apps Workflow Definition Language expression syntax (`@{...}` interpolation and leading `@...`)
 * in untrusted plan-derived text so process documentation is always preserved as literal text, never executed.
 */
export function escapeLogicAppsLiteral(value: string): string {
  const escapedInterpolations = value.replace(/@\{/g, '@@{')
  return value.startsWith('@') && !value.startsWith('@{')
    ? `@${escapedInterpolations}`
    : escapedInterpolations
}

const PLACEHOLDER_PATTERN = /^(?:placeholder|todo|tbd|example|changeme|your[_-]|00000000-0000-0000-0000-000000000000)/i
const BINDING_TOKEN_PATTERN = /^[a-zA-Z0-9/][a-zA-Z0-9._:/-]{1,239}$/

export function validateAgentNodeConnectionBinding(binding: AgentNodeConnectionBinding): AgentNodeConnectionBinding {
  const fields: [keyof AgentNodeConnectionBinding, string][] = [
    ['connectionName', binding.connectionName],
    ['connectionReferenceLogicalName', binding.connectionReferenceLogicalName],
    ['apiId', binding.apiId],
    ['operationId', binding.operationId],
  ]
  for (const [name, raw] of fields) {
    const trimmed = typeof raw === 'string' ? raw.trim() : ''
    if (!trimmed || !BINDING_TOKEN_PATTERN.test(trimmed) || PLACEHOLDER_PATTERN.test(trimmed)) {
      throw new Error(`Studio draft refused: a real Agent Node connector ${name} binding is required (placeholders are not allowed).`)
    }
  }
  if (binding.connectionId !== undefined) {
    const trimmedId = binding.connectionId.trim()
    if (!trimmedId || !BINDING_TOKEN_PATTERN.test(trimmedId) || PLACEHOLDER_PATTERN.test(trimmedId)) {
      throw new Error('Studio draft refused: a real Agent Node connector connectionId binding is required (placeholders are not allowed).')
    }
  }
  const normalizedApiId = binding.apiId.trim().startsWith('/')
    ? binding.apiId.trim()
    : `/providers/Microsoft.PowerApps/apis/${binding.apiId.trim()}`
  return {
    connectionName: binding.connectionName.trim(),
    connectionReferenceLogicalName: binding.connectionReferenceLogicalName.trim(),
    apiId: normalizedApiId,
    operationId: binding.operationId.trim(),
    ...(binding.connectionId ? { connectionId: binding.connectionId.trim() } : {}),
    ...(binding.embedded ? { embedded: true } : {}),
  }
}

function ownedFieldsProjection(
  connectionReferences: Readonly<Record<string, CompiledConnectionReference>>,
  triggers: CompiledWorkflowPayload['definition']['triggers'],
  actions: Readonly<Record<string, CompiledWorkflowAction>>,
) {
  return {
    connectionReferences,
    triggers,
    actions: Object.entries(actions).map(([key, action]) => (
      action.type === 'If'
        ? {
            key,
            type: action.type,
            runAfter: action.runAfter,
            metadata: action.metadata,
            expression: action.expression,
            actions: action.actions,
            else: action.else,
          }
        : {
            key,
            type: action.type,
            runAfter: action.runAfter,
            metadata: action.metadata,
            host: action.inputs.host,
            message: action.inputs.parameters['body/message'],
            botDefinition: action.inputs.parameters['body/definition'],
          }
    )),
  }
}

export function computeOwnedFieldsHash(
  displayName: string,
  connectionReferences: Readonly<Record<string, CompiledConnectionReference>>,
  triggers: CompiledWorkflowPayload['definition']['triggers'],
  actions: Readonly<Record<string, CompiledWorkflowAction>>,
): string {
  return createHash('sha256')
    .update(canonicalArtifactJson({ displayName, ...ownedFieldsProjection(connectionReferences, triggers, actions) }))
    .digest('hex')
}

/** Summarize only the checked inputs and model, never the agent instructions. */
export function reviewHandoffs(plan: StudioDraftPlan, payload: CompiledWorkflowPayload, models: Readonly<Record<string,string>>) {
  const actions = Object.entries(payload.definition.actions).filter(([, action]) => action.type === 'OpenApiConnection')
  if (actions.length !== plan.agents.length) throw Error('Unexpected inline agent count.')
  const rules = plan.decisions?.filter(d => d.rule) ?? []
  const route = rules.length ? '\nComputed route: @{' + invoiceExpressions(rules[0].rule === 'invoice-line-strict-v1').invoiceRoute + '}' : ''
  return plan.agents.map((agent, index) => {
    const [key, action] = actions[index]
    const previous = index ? actions[index - 1][0] : undefined
    if (action.type !== 'OpenApiConnection' || key !== sanitizeActionKey(index, agent.sourceNodeId) ||
        action.metadata.pbcSourceNodeId !== agent.sourceNodeId || !agent.model)
      throw Error('Unexpected inline agent identity.')
    const params = action.inputs.parameters
    const settings = params['body/definition'].entity.configuration.agentSettings
    if (params['body/message'] !== buildAgentMessage(agent.name, agent.instructions, previous) + route ||
        settings.model.series !== models[agent.model.id] ||
        !isDeepStrictEqual(JSON.parse(settings.output.schema), studioReviewOutputSchema))
      throw Error('Unexpected inline agent handoff.')
    return {
      step: agent.sourceNodeId,
      previous: index ? plan.agents[index - 1].sourceNodeId : null,
      model: settings.model.series,
      label: agent.model.label,
      fields: [...studioReviewOutputSchema.required],
    }
  })
}

function buildAgentMessage(displayName: string, instructions: string, previousKey: string | undefined): string {
  const header = `Step: ${escapeLogicAppsLiteral(displayName)}\n\nInstructions:\n${escapeLogicAppsLiteral(instructions)}`
  const caseBinding = "Case details:\n@{triggerBody()?['caseDetails']}"
  if (!previousKey) {
    return `${header}\n\nReview the supplied case details and return the structured review output.\n\n${caseBinding}`
  }
  return `${header}\n\nReview the supplied case details and the preceding agent review output, then return the structured review output.\n\n${caseBinding}\n\nPrevious review output (${previousKey}):\n@{outputs('${previousKey}')?['body']?['structuredOutput']}`
}

/**
 * Deterministically compiles a validated `StudioDraftPlan` into an unpublished Logic Apps + Inline Agent Node
 * (`shared_agentnode` / `InvokeDefinition` `BotDefinition`) workflow payload (AD-0014).
 * Never includes business connectors, write tools, knowledge sources, web search, or human assistance.
 */
export function compileStudioWorkflowDefinition(
  plan: StudioDraftPlan,
  connectionBinding: AgentNodeConnectionBinding,
  options: { modelSeriesMap?: Readonly<Record<string, string>>; readback?: boolean; environmentModels?: EnvironmentModelList; asOf?: string } = {},
): CompiledWorkflowPayload {
  validateStudioDraftPlan(plan, {
    readback: options.readback ?? false,
    environmentModels: options.environmentModels,
    asOf: options.asOf,
  })
  const binding = validateAgentNodeConnectionBinding(connectionBinding)
  const invoiceRules = (plan.decisions ?? []).filter(d => d.rule !== undefined)
  const strict = invoiceRules[0]?.rule === 'invoice-line-strict-v1'
  if (invoiceRules.length && (invoiceRules.length !== 1 || (!strict && invoiceRules[0].rule !== 'invoice-line-v1'))) {
    throw new Error('Unknown or ambiguous invoice mapping.')
  }
  const { invoiceCondition, invoiceRoute } = invoiceExpressions(strict)
  const actions: Record<string, CompiledWorkflowAction> = {}
  const agentKeyByNodeId = new Map<string, string>()
  const decisionsByPredecessor = new Map<string | null, NonNullable<StudioDraftPlan['decisions']>>()
  for (const decision of plan.decisions ?? []) {
    const bucket = decisionsByPredecessor.get(decision.afterAgentSourceNodeId) ?? []
    bucket.push(decision)
    decisionsByPredecessor.set(decision.afterAgentSourceNodeId, bucket)
  }

  let previousKey: string | undefined
  let previousAgentKey: string | undefined
  let decisionIndex = 0

  const emitDecisionsFor = (predecessorAgentNodeId: string | null) => {
    for (const decision of decisionsByPredecessor.get(predecessorAgentNodeId) ?? []) {
      const key = sanitizeActionKey(decisionIndex, decision.sourceNodeId, 'cond')
      decisionIndex += 1
      const refAgentKey = decision.afterAgentSourceNodeId ? agentKeyByNodeId.get(decision.afterAgentSourceNodeId) : undefined
      const invoice = decision.rule !== undefined
      const expression: CompiledDecisionAction['expression'] = invoice
        ? { and: [{ equals: [invoiceCondition, 1] }] }
        : refAgentKey
        ? { and: [{ equals: [`@length(outputs('${refAgentKey}')?['body']?['structuredOutput']?['missingFacts'])`, 0] }] }
        : { and: [{ greater: [`@length(triggerBody()?['caseDetails'])`, 0] }] }
      actions[key] = {
        type: 'If',
        runAfter: previousKey ? { [previousKey]: ['Succeeded'] } : {},
        metadata: {
          description: escapeLogicAppsLiteral(decision.label),
          nodeId: key,
          pbcProcessId: plan.processId,
          pbcProcessVersion: plan.processVersion,
          pbcBlueprintId: plan.blueprintId,
          pbcBlueprintVersion: plan.blueprintVersion,
          pbcSourceNodeId: decision.sourceNodeId,
          pbcDecisionLabel: escapeLogicAppsLiteral(decision.label),
          pbcTrueBranchLabel: escapeLogicAppsLiteral(decision.trueBranchLabel),
          pbcFalseBranchLabel: escapeLogicAppsLiteral(decision.falseBranchLabel),
        },
        expression,
        actions: {
          [`${key}_true_note`]: {
            type: 'Compose',
            runAfter: {},
            metadata: { nodeId: `${key}_true_note` },
            inputs: invoice ? `@${invoiceRoute}` : escapeLogicAppsLiteral(`Branch (${decision.trueBranchLabel}) -> ${decision.trueTargetLabel} [${decision.trueTargetNodeId}]. Review-only draft; downstream controls remain unconfigured.`),
          },
        },
        else: {
          actions: {
            [`${key}_false_note`]: {
              type: 'Compose',
              runAfter: {},
              metadata: { nodeId: `${key}_false_note` },
              inputs: invoice ? 'AP - routine review' : escapeLogicAppsLiteral(`Branch (${decision.falseBranchLabel}) -> ${decision.falseTargetLabel} [${decision.falseTargetNodeId}]. Review-only draft; downstream controls remain unconfigured.`),
            },
          },
        },
      }
      previousKey = key
    }
  }

  // Emit decisions that occur before the first agent (if any), then each agent followed by its subsequent decisions.
  emitDecisionsFor(null)
  for (const [index, agent] of plan.agents.entries()) {
    const key = sanitizeActionKey(index, agent.sourceNodeId, 'step')
    agentKeyByNodeId.set(agent.sourceNodeId, key)
    const modelSeries = resolveModelSeries(agent.model!.id, options)
    actions[key] = {
      type: 'OpenApiConnection',
      runAfter: previousKey ? { [previousKey]: ['Succeeded'] } : {},
      metadata: {
        description: escapeLogicAppsLiteral(agent.name),
        nodeId: key,
        pbcProcessId: plan.processId,
        pbcProcessVersion: plan.processVersion,
        pbcBlueprintId: plan.blueprintId,
        pbcBlueprintVersion: plan.blueprintVersion,
        pbcSourceNodeId: agent.sourceNodeId,
      },
      inputs: {
        host: {
          connectionName: binding.connectionName,
          operationId: binding.operationId,
          apiId: binding.apiId,
        },
        parameters: {
          'body/definition': {
            $kind: 'BotDefinition',
            components: [],
            connectionReferences: [],
            entity: {
              $kind: 'BotEntity',
              schemaName: sanitizeBotSchemaName(key),
              language: 1033,
              accessControlPolicy: 'Any',
              authenticationMode: 'Integrated',
              authenticationTrigger: 'Always',
              configuration: {
                $kind: 'BotConfiguration',
                recognizer: { $kind: 'CLICopilotRecognizer' },
                agentSettings: {
                  $kind: 'AgentSettings',
                  instructions: { $kind: 'Instructions', segments: [] },
                  model: { $kind: 'ModelSettings', series: modelSeries },
                  output: { $kind: 'StructuredAgentOutput', schema: JSON.stringify(agent.outputSchema) },
                },
              },
            },
          },
          'body/message': buildAgentMessage(agent.name, agent.instructions, previousAgentKey)
            + (invoiceRules.length > 0 ? `\nComputed route: @{${invoiceRoute}}` : ''),
        },
      },
    }
    previousKey = key
    previousAgentKey = key
    emitDecisionsFor(agent.sourceNodeId)
  }

  const connectionEntry: CompiledConnectionReference = binding.embedded
    ? {
        api: { name: apiShortName(binding.apiId) },
        connection: { connectionReferenceLogicalName: binding.connectionReferenceLogicalName },
        runtimeSource: 'embedded',
      }
    : {
        api: { name: apiShortName(binding.apiId) },
        connectionName: binding.connectionId ?? binding.connectionName,
        connection: { connectionReferenceLogicalName: binding.connectionReferenceLogicalName },
        runtimeSource: 'embedded',
      }
  const connectionReferences: Readonly<Record<string, CompiledConnectionReference>> = {
    [binding.connectionName]: connectionEntry,
  }
  const triggers: CompiledWorkflowPayload['definition']['triggers'] = {
    manual: {
      type: 'Request',
      kind: 'Button',
      inputs: {
        schema: {
          type: 'object',
          properties: {
            caseDetails: { type: 'string', title: escapeLogicAppsLiteral(plan.inputName) },
          },
          required: ['caseDetails'],
        },
      },
    },
  }
  const ownedFieldsHash = computeOwnedFieldsHash(plan.name, connectionReferences, triggers, actions)
  return {
    displayName: plan.name,
    description: `Unpublished tool-free review draft compiled from ${plan.processId} (blueprint v${plan.blueprintVersion}).`,
    connectionReferences,
    definition: {
      $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
      contentVersion: '1.0.0.0',
      parameters: {
        $authentication: { defaultValue: {}, type: 'SecureObject' },
        $connections: { defaultValue: {}, type: 'Object' },
      },
      triggers,
      actions,
      outputs: {},
    },
    ownedFieldsHash,
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function parseJsonSafe(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

function hasRequiredMetadata(actual: Record<string, unknown> | undefined, expected: Record<string, unknown>): boolean {
  if (!actual) return false
  return Object.entries(expected).every(([key, value]) => isDeepStrictEqual(actual[key], value))
}

const ALLOWED_TRIGGER_KEYS = new Set(['type', 'kind', 'inputs'])
const ALLOWED_TRIGGER_INPUT_KEYS = new Set(['schema'])
const ALLOWED_TRIGGER_SCHEMA_KEYS = new Set(['type', 'properties', 'required'])
const ALLOWED_TRIGGER_PROP_KEYS = new Set(['type', 'title', 'description', 'x-ms-content-hint', 'x-ms-dynamically-added'])

function triggerMatchesCompiled(actualTriggers: Record<string, unknown> | undefined, expectedTriggers: CompiledWorkflowPayload['definition']['triggers']): boolean {
  if (!actualTriggers) return false
  const keys = Object.keys(actualTriggers)
  if (keys.length !== 1 || keys[0] !== 'manual') return false
  const actual = asRecord(actualTriggers.manual)
  const expected = expectedTriggers.manual
  if (!actual || actual.type !== expected.type || actual.kind !== expected.kind) return false
  if (Object.keys(actual).some(key => !ALLOWED_TRIGGER_KEYS.has(key))) return false
  const inputs = asRecord(actual.inputs)
  if (!inputs || Object.keys(inputs).some(key => !ALLOWED_TRIGGER_INPUT_KEYS.has(key))) return false
  const schema = asRecord(inputs.schema)
  if (!schema || schema.type !== 'object' || Object.keys(schema).some(key => !ALLOWED_TRIGGER_SCHEMA_KEYS.has(key))) return false
  if (!isDeepStrictEqual(schema.required, expected.inputs.schema.required)) return false
  const props = asRecord(schema.properties)
  if (!props || Object.keys(props).length !== 1) return false
  const caseDetails = asRecord(props.caseDetails)
  if (!caseDetails || Object.keys(caseDetails).some(key => !ALLOWED_TRIGGER_PROP_KEYS.has(key))) return false
  if (caseDetails.type !== 'string' || caseDetails.title !== expected.inputs.schema.properties.caseDetails.title) return false
  return true
}

function composeActionsMatch(actual: Record<string, unknown> | undefined, expected: Readonly<Record<string, CompiledComposeBranchNote>>): boolean {
  if (!actual) return false
  const expectedEntries = Object.entries(expected)
  if (Object.keys(actual).length !== expectedEntries.length) return false
  for (const [key, expectedNote] of expectedEntries) {
    const actualNote = asRecord(actual[key])
    if (!actualNote || actualNote.type !== expectedNote.type || actualNote.inputs !== expectedNote.inputs) return false
    const actualRunAfter = actualNote.runAfter ?? {}
    if (!isDeepStrictEqual(actualRunAfter, expectedNote.runAfter)) return false
  }
  return true
}

/**
 * Verifies an authoritative definition returned by Copilot Studio MCP `manage_workflows` `get_definition` against
 * the compiled plan, asserting every Composer-owned field (workflow displayName, manual trigger schema, action
 * ordering/runAfter, type, provenance metadata, message/chaining bindings, exact model series, structured
 * output schema, and tool-free invariants) while tolerating benign platform defaults added by Copilot Studio.
 */
export function verifyWorkflowDefinitionReadback(
  plan: StudioDraftPlan,
  connectionBinding: AgentNodeConnectionBinding,
  persisted: unknown,
  options: { modelSeriesMap?: Readonly<Record<string, string>>; environmentModels?: EnvironmentModelList; asOf?: string } = {},
): ReadbackVerificationResult {
  const compiled = compileStudioWorkflowDefinition(plan, connectionBinding, { ...options, readback: true })
  const driftReasons: string[] = []
  const unwrapped = unwrapMcpEnvelope(persisted)
  if (unwrapped.failed) {
    return {
      matches: false,
      driftReasons: [unwrapped.message ?? 'Copilot Studio returned a failed workflow definition envelope.'],
      ownedFieldsHash: compiled.ownedFieldsHash,
    }
  }
  const envelope = asRecord(unwrapped.payload)
  const definition = asRecord(envelope?.definition) ?? envelope

  const persistedDisplayName = typeof envelope?.displayName === 'string'
    ? envelope.displayName
    : typeof envelope?.name === 'string'
      ? envelope.name
      : undefined
  if (persistedDisplayName === undefined || persistedDisplayName !== compiled.displayName) {
    driftReasons.push(`Workflow display name drifted (expected "${compiled.displayName}").`)
  }

  const persistedRefs = asRecord(envelope?.connections)
    ?? asRecord(envelope?.connectionReferences)
    ?? asRecord(definition?.connections)
    ?? asRecord(definition?.connectionReferences)
  if (connectionBinding.embedded) {
    // Per Copilot Studio workflow-authoring SKILL.md, MCP omits embedded `shared_agentnode` metadata from saved/returned
    // `connections` while preserving actions. Verify no unexpected foreign connector binding was introduced.
    if (persistedRefs) {
      const refKeys = Object.keys(persistedRefs)
      if (refKeys.length > 0 && !isDeepStrictEqual(persistedRefs, compiled.connectionReferences)) {
        driftReasons.push('Workflow connections drifted from the embedded shared_agentnode binding.')
      }
    }
  } else if (!persistedRefs || !isDeepStrictEqual(persistedRefs, compiled.connectionReferences)) {
    driftReasons.push('Workflow Agent Node connectionReferences drifted from the verified environment binding.')
  }

  const persistedTriggers = asRecord(definition?.triggers)
  if (!triggerMatchesCompiled(persistedTriggers, compiled.definition.triggers)) {
    driftReasons.push('Workflow trigger definition drifted from the compiled manual Case details trigger.')
  }

  if (definition?.staticResults !== undefined) {
    const staticResults = asRecord(definition.staticResults)
    if (!staticResults || Object.keys(staticResults).length > 0) {
      driftReasons.push('Workflow definition contains staticResults mock overrides.')
    }
  }

  const persistedActions = asRecord(definition?.actions)
  if (!persistedActions) {
    return {
      matches: false,
      driftReasons: [...driftReasons, 'Persisted workflow definition does not contain an actions object.'],
      ownedFieldsHash: compiled.ownedFieldsHash,
    }
  }

  const expectedEntries = Object.entries(compiled.definition.actions)
  const actualKeys = Object.keys(persistedActions)
  if (actualKeys.length !== expectedEntries.length) {
    driftReasons.push(`Expected ${expectedEntries.length} action(s), found ${actualKeys.length}.`)
  }

  for (const [key, expected] of expectedEntries) {
    const actualAction = asRecord(persistedActions[key])
    if (!actualAction) {
      driftReasons.push(`Missing compiled action "${key}".`)
      continue
    }
    const actualRunAfter = actualAction.runAfter ?? {}
    if (!isDeepStrictEqual(actualRunAfter, expected.runAfter)) {
      driftReasons.push(`Action "${key}" execution ordering (runAfter) drifted.`)
    }
    if (!hasRequiredMetadata(asRecord(actualAction.metadata), expected.metadata)) {
      driftReasons.push(`Action "${key}" provenance metadata drifted.`)
    }
    if (actualAction.runtimeConfiguration !== undefined) {
      driftReasons.push(`Action "${key}" contains an unexpected runtimeConfiguration override.`)
    }

    if (expected.type === 'If') {
      if (actualAction.type !== 'If') {
        driftReasons.push(`Decision action "${key}" type drifted (expected If).`)
      }
      if (!isDeepStrictEqual(actualAction.expression, expected.expression)) {
        driftReasons.push(`Decision action "${key}" condition expression drifted.`)
      }
      if (!composeActionsMatch(asRecord(actualAction.actions), expected.actions)) {
        driftReasons.push(`Decision action "${key}" true-branch actions drifted.`)
      }
      const actualElse = asRecord(actualAction.else)
      if (!actualElse || Object.keys(actualElse).some(elseKey => elseKey !== 'actions')
        || !composeActionsMatch(asRecord(actualElse.actions), expected.else.actions)) {
        driftReasons.push(`Decision action "${key}" else-branch drifted.`)
      }
      continue
    }

    if (actualAction.type !== expected.type) {
      driftReasons.push(`Action "${key}" type drifted (expected ${expected.type}).`)
    }
    const inputs = asRecord(actualAction.inputs)
    if (!inputs || !isDeepStrictEqual(inputs.host, expected.inputs.host)) {
      driftReasons.push(`Action "${key}" Agent Node connector host binding drifted.`)
    }
    const params = asRecord(inputs?.parameters)
    if (!params || params['body/message'] !== expected.inputs.parameters['body/message']) {
      driftReasons.push(`Action "${key}" message/prompt input bindings drifted.`)
    }
    const botDef = asRecord(params?.['body/definition'])
    if (!botDef || botDef.$kind !== 'BotDefinition') {
      driftReasons.push(`Action "${key}" is missing its inline BotDefinition configuration.`)
      continue
    }
    const forbiddenNonEmptyLists = [
      'components',
      'connectionReferences',
      'flows',
      'connectedBots',
      'connectedAgentDefinitions',
      'aIPluginOperations',
      'dataverseTableSearchs',
    ] as const
    const hasUnexpectedToolsOrSources = forbiddenNonEmptyLists.some(field => {
      const value = botDef[field]
      return value !== undefined && (!Array.isArray(value) || value.length > 0)
    })
    if (hasUnexpectedToolsOrSources) {
      driftReasons.push(`Action "${key}" violated tool-free review draft invariants (unexpected tools, flows, or knowledge components).`)
    }
    const entity = asRecord(botDef.entity)
    const config = asRecord(entity?.configuration)
    const settings = asRecord(config?.agentSettings)
    if (!settings) {
      driftReasons.push(`Action "${key}" is missing agentSettings inside BotDefinition.`)
      continue
    }
    const expectedSettings = expected.inputs.parameters['body/definition'].entity.configuration.agentSettings
    const actualInstructions = settings.instructions
    if (actualInstructions !== undefined) {
      const instrRec = asRecord(actualInstructions)
      const segments = instrRec?.segments
      const hasUnexpectedSegments = segments !== undefined && (!Array.isArray(segments) || segments.length > 0)
      const hasUnexpectedText = typeof instrRec?.text === 'string' && instrRec.text.trim().length > 0
      const hasUnexpectedKeys = !instrRec || Object.keys(instrRec).some(k => !['$kind', 'diagnostics', 'segments'].includes(k))
      if (!instrRec || (instrRec.$kind !== undefined && instrRec.$kind !== 'Instructions') || hasUnexpectedSegments || hasUnexpectedText || hasUnexpectedKeys) {
        driftReasons.push(`Action "${key}" native agentSettings.instructions drifted from compiled empty instructions.`)
      }
    }
    const actualModel = asRecord(settings.model)
    const modelMatches = typeof actualModel?.series === 'string' && (
      actualModel.series === expectedSettings.model.series
      || (!options.environmentModels && !options.modelSeriesMap && canonicalSeriesKey(actualModel.series) === canonicalSeriesKey(expectedSettings.model.series))
    )
    if (!modelMatches) {
      driftReasons.push(`Action "${key}" model series drifted (expected ${expectedSettings.model.series}, got ${String(actualModel?.series)}).`)
    }
    const actualOutput = asRecord(settings.output)
    const persistedSchema = parseJsonSafe(actualOutput?.schema)
    const expectedSchema = parseJsonSafe(expectedSettings.output.schema)
    if (!isDeepStrictEqual(persistedSchema, expectedSchema)) {
      driftReasons.push(`Action "${key}" structured output schema drifted.`)
    }
    if (settings.webSearch === true || settings.humanAssistance === true) {
      driftReasons.push(`Action "${key}" violated tool-free review draft invariants (webSearch or humanAssistance enabled).`)
    }
  }

  return {
    matches: driftReasons.length === 0,
    driftReasons,
    ownedFieldsHash: compiled.ownedFieldsHash,
  }
}
