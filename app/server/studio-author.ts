import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { chromium, type Browser, type Frame, type Locator, type Page, type Route } from 'playwright-core'
import { targetScopeSchema, type TargetAccessCheck } from '../src/domain/capabilities.js'
import { agentModelById, agentModelCatalog, agentModelStatus, supersededCatalogVersions } from '../src/domain/agent-models.js'
import { evaluateEnvironmentModelAvailability, type EnvironmentModelList } from '../src/domain/environment-models.js'
import { studioReviewOutputSchema, type StudioDraftPlan } from '../src/domain/studio-draft.js'
import { isGeneratorPage, validateBrowserEndpoint, validateGeneratorUrl, type NativeConfiguration } from './config.js'
import { abortable } from './deadline.js'
import { matchesNativeInstructions } from './generator.js'

export interface StudioDraftAccess {
  listingUrl: string
  authentication: TargetAccessCheck
  authorization: TargetAccessCheck
}

export interface StudioAuthorContext {
  signal: AbortSignal
  onStage: (stage: string) => void
  beforeCreate: (access: StudioDraftAccess) => void
  onCreated: (url: string) => void
}

export interface StudioAuthorResult {
  url: string
  name: string
  createdAt: string
  sourceNodeIds: string[]
  kind: 'tool-free-review-draft'
  verified: true
}

export interface StudioAuthor {
  accessValidation?: 'at-authoring'
  create(plan: StudioDraftPlan, context: StudioAuthorContext): Promise<StudioAuthorResult>
  verifySaved?(plan: StudioDraftPlan, url: string, context: StudioAuthorContext): Promise<StudioAuthorResult>
}

function requireSafe(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Studio draft refused: ${message}`)
}

// Readback verifies a draft that already exists, so it also accepts a superseded catalog and a retired model.
export function validateStudioDraftPlan(
  plan: StudioDraftPlan,
  options: { readback?: boolean; environmentModels?: EnvironmentModelList; asOf?: string } = { readback: false },
): void {
  requireSafe(plan.kind === 'tool-free-review-draft' && plan.publish === false && plan.execute === false, 'only unpublished, unexecuted review drafts are supported.')
  requireSafe(plan.inputName === 'Case details', 'the manual input must be Case details.')
  for (const version of [plan.processVersion, plan.blueprintVersion]) {
    requireSafe(Number.isSafeInteger(version) && version > 0, 'source versions must be positive integers.')
  }
  const identifier = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,159}$/
  requireSafe(typeof plan.processId === 'string' && typeof plan.blueprintId === 'string' && identifier.test(plan.processId) && identifier.test(plan.blueprintId), 'source identity is invalid.')
  // oxlint-disable-next-line no-control-regex -- a plan name containing control characters is refused
  requireSafe(typeof plan.name === 'string' && plan.name.length <= 120 && !/[\x00-\x1f\x7f]/.test(plan.name) && new RegExp(`^PBC [^\\r\\n]+ v${plan.blueprintVersion}(?: [a-f0-9]{8})?$`).test(plan.name), 'the name must identify the blueprint version.')
  requireSafe(Array.isArray(plan.agents) && plan.agents.length >= 1 && plan.agents.length <= 4, 'one to four explicit review agents are required.')
  const names = new Set<string>()
  const sourceIds = new Set<string>()
  for (const [index, agent] of plan.agents.entries()) {
    requireSafe(typeof agent.sourceNodeId === 'string' && identifier.test(agent.sourceNodeId) && !sourceIds.has(agent.sourceNodeId), 'agent source IDs must be distinct.')
    // oxlint-disable-next-line no-control-regex -- an agent name containing control characters is refused
    requireSafe(typeof agent.name === 'string' && agent.name.startsWith(`${index + 1}. `) && agent.name.trim() === agent.name && agent.name.length <= 100 && !/[\x00-\x1f\x7f]/.test(agent.name) && !names.has(agent.name.toLowerCase()), 'agent role names must be distinct and ordered.')
    requireSafe(typeof agent.instructions === 'string' && agent.instructions.trim().length > 0 && agent.instructions.length <= 70000, 'agent instructions are missing or oversized.')
    const selection = agent.model
    const model = selection && agentModelById(selection.id)
    const knownCatalog = selection && (selection.catalogVersion === agentModelCatalog.version || (options.readback && supersededCatalogVersions.includes(selection.catalogVersion)))
    requireSafe(selection && model && model.label === selection.label && ['recommended', 'selected'].includes(selection.selection)
      && knownCatalog, 'an exact catalog model choice is required for each agent; legacy drafts without a model pin remain unverified.')
    const liveAvailability = options.environmentModels
      ? evaluateEnvironmentModelAvailability(model.id, options.environmentModels, { asOf: options.asOf })
      : undefined
    const offeredLive = liveAvailability?.status === 'available' || liveAvailability?.status === 'retiring-soon'
    requireSafe(options.readback || offeredLive || agentModelStatus(model) !== 'retired', `the pinned model ${model.label} is retired; no substitute is selected.`)
    requireSafe(selection.selection !== 'recommended' || !model.experimental, 'experimental models cannot be automatically recommended.')
    requireSafe(isDeepStrictEqual(agent.outputSchema, studioReviewOutputSchema), 'the review output schema cannot authorize execution or approval.')
    names.add(agent.name.toLowerCase())
    sourceIds.add(agent.sourceNodeId)
  }
  const decisionIds = new Set<string>()
  if (plan.decisions !== undefined) {
    requireSafe(Array.isArray(plan.decisions) && plan.decisions.length <= 4, 'at most four compiled decision conditions are supported.')
    for (const decision of plan.decisions) {
      requireSafe(typeof decision.sourceNodeId === 'string' && identifier.test(decision.sourceNodeId) && !sourceIds.has(decision.sourceNodeId) && !decisionIds.has(decision.sourceNodeId), 'compiled decision source IDs must be distinct from agents and each other.')
      requireSafe(decision.afterAgentSourceNodeId === null || sourceIds.has(decision.afterAgentSourceNodeId), 'compiled decision predecessor must reference a compiled agent or null.')
      for (const field of [decision.label, decision.trueBranchLabel, decision.trueTargetLabel, decision.falseBranchLabel, decision.falseTargetLabel]) {
        // oxlint-disable-next-line no-control-regex -- decision labels containing control characters are refused
        requireSafe(typeof field === 'string' && field.trim().length > 0 && field.length <= 120 && !/[\x00-\x1f\x7f]/.test(field), 'compiled decision labels must be bounded single-line text.')
      }
      requireSafe(identifier.test(decision.trueTargetNodeId) && identifier.test(decision.falseTargetNodeId), 'compiled decision targets must be valid node IDs.')
      decisionIds.add(decision.sourceNodeId)
    }
  }
  requireSafe(Array.isArray(plan.unconfiguredNodeIds) && new Set(plan.unconfiguredNodeIds).size === plan.unconfiguredNodeIds.length && plan.unconfiguredNodeIds.every(id => typeof id === 'string' && identifier.test(id) && !sourceIds.has(id) && !decisionIds.has(id)), 'unconfigured source nodes must remain separate from authored agents and compiled decisions.')
}

export class StudioDraftTarget {
  readonly listingUrl: string
  readonly newUrl: string
  readonly generatorUrl: string
  private readonly existing = new Set<string>()
  private creationAttempted = false
  private ownedUrl?: string

  constructor(configuration: NativeConfiguration, preexistingUrls: string[]) {
    const generatorUrl = validateGeneratorUrl(configuration.workflowUrl)
    requireSafe(generatorUrl && validateBrowserEndpoint(configuration.browserEndpoint), 'a canonical generator and loopback browser endpoint are required.')
    this.generatorUrl = generatorUrl
    this.listingUrl = generatorUrl.replace(/\/flows\/[^/]+$/, '/workflows')
    this.newUrl = this.listingUrl.replace(/\/workflows$/, '/flows/new')
    this.existing.add(generatorUrl.toLowerCase())
    for (const url of preexistingUrls) this.exclude(url)
  }

  canonicalFlow(value: string): string | undefined {
    try {
      const url = new URL(value)
      const allowedQuery = [...url.searchParams].every(([key, entry]) => key === 'creationMechanism' && entry === 'WorkflowsNew')
      if (url.username || url.password || url.hash || !allowedQuery) return undefined
      const canonical = validateGeneratorUrl(`${url.origin}${url.pathname}`)
      if (!canonical || canonical.replace(/\/flows\/[^/]+$/, '/workflows') !== this.listingUrl) return undefined
      return canonical
    } catch {
      return undefined
    }
  }

  exclude(value: string): void {
    requireSafe(!this.creationAttempted, 'the preexisting inventory cannot change after creation begins.')
    const canonical = this.canonicalFlow(value)
    if (canonical) this.existing.add(canonical.toLowerCase())
  }

  beginCreation(value: string): void {
    this.assertListing(value)
    requireSafe(!this.creationAttempted, 'New workflow may be attempted only once.')
    this.creationAttempted = true
  }

  claim(value: string): string {
    requireSafe(this.creationAttempted && !this.ownedUrl, 'a new target can be claimed only once after New workflow.')
    const canonical = this.canonicalFlow(value)
    requireSafe(canonical && !this.existing.has(canonical.toLowerCase()), 'creation redirected to a protected or foreign workflow.')
    this.ownedUrl = canonical
    return canonical
  }

  assertListing(value: string): void {
    requireSafe(!this.ownedUrl && value === this.listingUrl, 'the page is not the authorized workflow list.')
  }

  assertOwned(value: string): void {
    requireSafe(this.ownedUrl && this.canonicalFlow(value) === this.ownedUrl && !this.existing.has(this.ownedUrl.toLowerCase()), 'the page no longer identifies the newly created draft.')
  }

  assertAuthoring(value: string): void {
    if (this.ownedUrl) this.assertOwned(value)
    else requireSafe(this.creationAttempted && isGeneratorPage(value, this.newUrl), 'the unsaved editor was not opened by this creation attempt.')
  }
}

export interface StudioDraftNode {
  id: string
  name: string
  type: 'trigger' | 'action'
}

export function verifyStudioDraftGraph(nodes: StudioDraftNode[], edges: string[], names: string[]): void {
  const expected = ['Start', ...names]
  requireSafe(nodes.length === expected.length && new Set(nodes.map(node => node.id)).size === nodes.length && nodes.every(node => node.id), 'unexpected or duplicate native nodes.')
  const ordered = expected.map((name, index) => {
    const matches = nodes.filter(node => node.name === name && node.type === (index === 0 ? 'trigger' : 'action'))
    requireSafe(matches.length === 1, `exact native role identity is missing: ${name}`)
    return matches[0]!
  })
  const requiredEdges = ordered.slice(0, -1).map((node, index) => `Edge from ${node.id} to ${ordered[index + 1]!.id}`)
  requireSafe(isDeepStrictEqual([...edges].sort(), requiredEdges.sort()), 'the native graph is not the planned linear review sequence.')
}

interface DynamicBinding {
  from: string
  label: string
}

function splitStudioInstructions(text: string) {
  const normalized = text.trim().replace(/\u200b\u200c$/, '').trim()
  const start = /(?:^|\n)SOURCE_BLUEPRINT_JSON:[ \t]*\n+/.exec(normalized)
  const end = [...normalized.matchAll(/(?:^|\n)END_SOURCE_BLUEPRINT_JSON\.(?=\n|$)/g)].at(-1)
  requireSafe(start && end && end.index > start.index, 'the trusted source JSON delimiters are missing.')
  const payloadStart = start.index + start[0].length
  return { prefix: normalized.slice(0, payloadStart), source: JSON.parse(normalized.slice(payloadStart, end.index).trim()) as unknown, suffix: normalized.slice(end.index) }
}

export function formatStudioDraftInstructions(instructions: string): string {
  const { prefix, source, suffix } = splitStudioInstructions(instructions)
  const formatted = `${prefix}${JSON.stringify(source, null, 2)}${suffix}`
  requireSafe(formatted.length <= 70000, 'the literal source presentation exceeds the native instruction limit.')
  return formatted
}

function matchesStudioInstructionSuffix(actual: string, expected: string): boolean {
  const lines = (text: string) => text.trim().replace(/\u200b\u200c$/, '').trim().replace(/\r\n/g, '\n').replace(/\n+/g, '\n').split('\n')
  const observed = lines(actual)
  const planned = lines(expected)
  return observed.length === planned.length && planned.every((line, index) => {
    if (observed[index] === line) return true
    const renderedBinding = /^[1-4]\. (.+ \/ (?:Review Brief|Missing Facts|Requires Human Review|Execution State) = )$/.exec(line)
    return Boolean(renderedBinding && observed[index] === renderedBinding[1])
  })
}

export function verifyStudioDraftInstructions(actual: string, planned: string, bindings: DynamicBinding[]): void {
  const observed = splitStudioInstructions(actual)
  const expected = splitStudioInstructions(planned)
  const layout = (text: string) => text.trim().replace(/\u200b\u200c$/, '').trim().replace(/\r\n/g, '\n').replace(/\n+/g, '\n')
  requireSafe(layout(observed.prefix) === layout(expected.prefix), 'the native review instructions differ from the trusted plan.')
  requireSafe(isDeepStrictEqual(observed.source, expected.source), 'the native source JSON differs from the pinned blueprint and process.')
  const suffix = expected.suffix + bindings.map(binding => `\n${binding.from} / ${binding.label} = \n${binding.label}`).join('')
  requireSafe(matchesStudioInstructionSuffix(observed.suffix, suffix), 'unexpected text was added after the pinned source JSON.')
}

interface AgentReadback {
  name: string
  modelLabel: string
  instructions: string
  tokens: string[]
  references: string[]
  inline: boolean
  schema: unknown
  webSearch: boolean
  humanAssistance: boolean
  toolCount: number
  attachmentCount: number
}

export function matchesPersistedStudioInstructions(actual: string, expected: string): boolean {
  if (matchesNativeInstructions(actual, expected.trim().replace(/\u200b\u200c$/, '').trim())) return true
  try {
    const observed = splitStudioInstructions(actual)
    const planned = splitStudioInstructions(expected)
    const layout = (value: string) => value.trim().replace(/\u200b\u200c$/, '').trim().replace(/\r\n/g, '\n').replace(/\n+/g, '\n')
    return layout(observed.prefix) === layout(planned.prefix)
      && isDeepStrictEqual(observed.source, planned.source)
      && matchesStudioInstructionSuffix(observed.suffix, planned.suffix)
  } catch { return false }
}

export function verifyStudioDraftAgent(actual: AgentReadback, expected: { name: string; modelLabel: string; instructions: string; tokens: string[]; references: string[] }): void {
  requireSafe(actual.name === expected.name, 'the selected native role is not the planned role.')
  requireSafe(Boolean(expected.modelLabel) && sameStudioModelLabel(actual.modelLabel, expected.modelLabel), 'the persisted native model differs from the planned model; no fallback is allowed.')
  requireSafe(matchesPersistedStudioInstructions(actual.instructions, expected.instructions), 'native instructions changed or did not persist exactly.')
  requireSafe(isDeepStrictEqual(actual.tokens, expected.tokens), 'visible Designer tokens do not match the planned inputs.')
  requireSafe(actual.inline && actual.references.length === actual.tokens.length && actual.references.every(reference => reference.trim()) && isDeepStrictEqual(actual.references, expected.references), 'inline-agent identity or dynamic source expressions changed.')
  requireSafe(isDeepStrictEqual(actual.schema, studioReviewOutputSchema), 'the persisted custom review schema differs from the plan.')
  requireSafe(!actual.webSearch && !actual.humanAssistance && actual.toolCount === 0 && actual.attachmentCount === 0, 'the native agent is not tool-free.')
}

export function nativeStudioModelLabel(text: string): string {
  return text.split(/\r?\n/)[0]!.trim().replace(/ \(default\)$/, '')
}

// Studio spells some model names with a space where the catalog has a hyphen ("GPT 6 Luna" and "GPT-6 Luna").
// That is the same model, so only hyphen, space and case differences are ignored. A choice must still match one option.
export function sameStudioModelLabel(left: string, right: string): boolean {
  const key = (label: string) => nativeStudioModelLabel(label).toLowerCase().replace(/[-\s]+/g, ' ').trim()
  return Boolean(key(left)) && key(left) === key(right)
}

export function studioModelOptionIndex(label: string, options: { text: string; disabled: boolean }[]): number {
  const matches = options.map((option, index) => ({ ...option, index }))
    .filter(option => sameStudioModelLabel(option.text, label))
  requireSafe(matches.length === 1 && !matches[0]!.disabled, `the exact requested model is unavailable, disabled, or ambiguous: ${label}`)
  return matches[0]!.index
}

export async function selectStudioDraftModel(page: Page, panel: Locator, label: string, step: <Result>(operation: () => Promise<Result>) => Promise<Result>): Promise<void> {
  const picker = panel.getByRole('combobox', { name: 'Prompt model', exact: true })
  // The picker renders a moment after the Configure tab opens, so give it a short, bounded time to appear and enable.
  await step(() => picker.waitFor({ state: 'visible' }))
  const enabledBy = Date.now() + 3000
  while (!await step(() => picker.isEnabled()) && Date.now() < enabledBy) await step(() => page.waitForTimeout(150))
  requireSafe(await step(() => picker.count()) === 1 && await step(() => picker.isEnabled()), 'the per-agent model picker is unavailable.')
  await step(() => picker.click())
  const listboxes = page.getByRole('listbox').filter({ visible: true })
  await step(() => listboxes.first().waitFor({ state: 'visible' }))
  const ownedId = (await step(() => picker.getAttribute('aria-controls')))?.trim()
  const ids = await step(() => listboxes.evaluateAll(elements => elements.map(element => element.id)))
  const matches = ids.map((id, index) => ({ id, index })).filter(entry => ownedId ? entry.id === ownedId : ids.length === 1)
  requireSafe(matches.length === 1, 'the model picker listbox identity is ambiguous.')
  const options = listboxes.nth(matches[0]!.index).getByRole('option')
  await step(() => options.first().waitFor({ state: 'visible' }))
  const observed = await step(() => options.evaluateAll(elements => elements.map(element => ({
    text: (element as HTMLElement).innerText, disabled: element.getAttribute('aria-disabled') === 'true' || element.matches(':disabled'),
  }))))
  const option = options.nth(studioModelOptionIndex(label, observed))
  requireSafe(await step(() => option.isVisible()) && await step(() => option.isEnabled())
    && sameStudioModelLabel(await step(() => option.innerText()), label), 'the requested model option cannot be selected.')
  await step(() => option.click())
  requireSafe(sameStudioModelLabel(await step(() => picker.innerText()), label), 'the selected model does not match the plan.')
}

type StudioStep = <Result>(operation: () => Promise<Result>) => Promise<Result>

// The canvas toolbar no longer always offers "Fit to view", so fitting is best effort rather than required.
export async function fitCanvasToView(page: Page, step: StudioStep): Promise<void> {
  const fit = page.getByRole('button', { name: 'Fit to view', exact: true })
  if (await step(() => fit.count()) === 1) await step(() => fit.click())
}

// A new Agent node opens with its name already editable. Older editors needed a click on the name first.
export async function renameAgentNode(panel: Locator, name: string, step: StudioStep): Promise<void> {
  const field = panel.getByRole('textbox', { name: 'Node name', exact: true })
  const title = panel.getByRole('button', { name: 'Agent', exact: true })
  await step(() => field.or(title).first().waitFor({ state: 'visible' }))
  if (!await step(() => field.isVisible())) await step(() => title.click())
  await step(() => field.fill(name))
  await step(() => field.press('Enter'))
}

// Inserted tokens are tags inside the editor: the visible text is the label and the title is the source expression.
export function studioTokenChips(instructions: Locator): Locator {
  return instructions.locator('button[title]')
}

export async function readStudioTokens(instructions: Locator, step: StudioStep): Promise<{ tokens: string[]; references: string[] }> {
  const chips = studioTokenChips(instructions)
  return {
    tokens: await step(() => chips.evaluateAll(elements => elements.map(element => (element.textContent ?? '').trim()))),
    references: await step(() => chips.evaluateAll(elements => elements.map(element => element.getAttribute('title') ?? ''))),
  }
}

// The editor toolbar button that opens the "Insert dynamic content" dialog was renamed from that title to "Insert token".
export function insertTokenButton(panel: Locator): Locator {
  return panel.getByRole('button', { name: 'Insert token', exact: true }).or(panel.getByRole('button', { name: 'Insert dynamic content', exact: true }))
}

export async function probeStudioDraftAccess(target: StudioDraftTarget, signal: AbortSignal, currentUrl: () => string, read: () => Promise<{
  inventoryReadable: boolean; newWorkflowCount: number; newWorkflowVisible: boolean; newWorkflowEnabled: boolean
}>): Promise<StudioDraftAccess> {
  signal.throwIfAborted()
  target.assertListing(currentUrl())
  const boundedSignal = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
  const observed = await abortable(Promise.resolve().then(read), boundedSignal).catch(error => {
    signal.throwIfAborted()
    requireSafe(!boundedSignal.aborted, 'the read-only target access check exceeded its deadline.')
    throw error
  })
  signal.throwIfAborted()
  target.assertListing(currentUrl())
  requireSafe(observed.inventoryReadable, 'authenticated workflow-list access could not be verified.')
  requireSafe(observed.newWorkflowCount === 1 && observed.newWorkflowVisible && observed.newWorkflowEnabled, 'New workflow must be uniquely visible and enabled before creation.')
  const observedAt = new Date()
  const targetScope = targetScopeSchema.parse({ origin: new URL(target.listingUrl).origin, environmentId: new URL(target.listingUrl).pathname.split('/')[2], tenantId: null })
  const evidence = { state: 'verified' as const, targetScope, observedAt: observedAt.toISOString(), validUntil: new Date(observedAt.getTime() + 30_000).toISOString(), source: 'copilot-studio-browser-workflow-list-and-new-control' }
  return { listingUrl: target.listingUrl, authentication: { ...evidence, permission: 'authentication' }, authorization: { ...evidence, permission: 'create-review-draft' } }
}

const activeBrowsers = new Set<string>()
const nativeTimeout = 45_000
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const reviewOutputs = [
  ['Review Brief', 'reviewBrief'],
  ['Missing Facts', 'missingFacts'],
  ['Requires Human Review', 'requiresHumanReview'],
  ['Execution State', 'executionState'],
] as const

// Check the native expressions independently of visible chip labels and of the
// previously captured editor state. Unknown editor syntax requires review.
export function verifyStudioBindings(plan: StudioDraftPlan, index: number, nodes: StudioDraftNode[], references: string[]): void {
  requireSafe(Number.isInteger(index) && index >= 0 && index < plan.agents.length, 'unexpected agent index.')
  requireSafe(references[0] === "triggerBody()?['text']", 'the Case details token must reference the saved manual input.')
  requireSafe(references.length === (index ? 1 + reviewOutputs.length : 1), 'unexpected number of source expressions.')
  if (!index) return
  const previous = nodes.filter(node => node.type === 'action' && node.name === plan.agents[index - 1]!.name)
  const id = previous[0]?.id
  requireSafe(previous.length === 1 && id && /^[a-zA-Z0-9_.-]+$/.test(id), 'cannot identify the preceding native agent.')
  for (const [position, [, field]] of reviewOutputs.entries()) {
    requireSafe(references[position + 1] === `outputs('${id}')?['body/${field}']`,
      'review output must reference the exact preceding native agent and field.')
  }
}

function bindingsFor(plan: StudioDraftPlan, index: number): DynamicBinding[] {
  const bindings: DynamicBinding[] = [{ from: 'Start', label: plan.inputName }]
  if (index > 0) {
    for (const [label] of reviewOutputs) {
      bindings.push({ from: plan.agents[index - 1]!.name, label })
    }
  }
  return bindings
}

export class BrowserStudioAuthor implements StudioAuthor {
  readonly accessValidation = 'at-authoring' as const
  private browser?: Browser

  constructor(private readonly configuration: NativeConfiguration) {
    new StudioDraftTarget(configuration, [])
  }

  async verifySaved(plan: StudioDraftPlan, url: string, context: StudioAuthorContext): Promise<StudioAuthorResult> {
    validateStudioDraftPlan(plan, { readback: true })
    const target = new StudioDraftTarget(this.configuration, [])
    requireSafe(target.canonicalFlow(url) === url && url !== target.generatorUrl, 'the retained draft must belong to the authorized environment.')
    const lock = validateBrowserEndpoint(this.configuration.browserEndpoint)!
    requireSafe(!activeBrowsers.has(lock), 'another Studio draft author is using this browser.')
    activeBrowsers.add(lock)
    try {
      context.signal.throwIfAborted()
      if (!this.browser?.isConnected()) this.browser = await chromium.connectOverCDP(lock, { timeout: 15000 })
      const contexts = this.browser.contexts().filter(candidate => candidate.pages().some(page => isGeneratorPage(page.url(), target.generatorUrl)))
      requireSafe(contexts.length === 1, 'the configured signed-in browser context is unavailable.')
      const page = contexts[0]!.pages().find(candidate => isGeneratorPage(candidate.url(), url)) ?? await contexts[0]!.newPage()
      page.setDefaultTimeout(nativeTimeout)
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: nativeTimeout })
      const step = async <Result>(operation: () => Promise<Result>) => {
        context.signal.throwIfAborted()
        requireSafe(target.canonicalFlow(page.url()) === url, 'the retained draft page changed identity.')
        const result = await operation()
        context.signal.throwIfAborted()
        requireSafe(target.canonicalFlow(page.url()) === url, 'the retained draft page changed identity.')
        return result
      }
      context.onStage('Reopening the retained native draft for verification')
      const navigation = page.getByRole('navigation', { name: 'Workflow actions', exact: true })
      const canvas = page.getByRole('application', { name: 'Workflow canvas', exact: true })
      const panel = page.getByRole('region', { name: 'Node configuration panel', exact: true })
      await step(() => canvas.waitFor({ state: 'visible' }))
      await step(() => navigation.getByRole('button', { name: 'Save', exact: true, disabled: true }).waitFor({ state: 'visible' }))
      const names = await step(() => navigation.getByRole('button').allInnerTexts())
      const name = names.find(value => value === plan.name || value.startsWith(`${plan.name} `))
      requireSafe(name, 'the retained draft name does not identify this blueprint version.')
      const statuses = await step(() => navigation.getByRole('status').allInnerTexts())
      requireSafe(statuses.includes('Draft') && !statuses.some(value => value.includes('Published')), 'the retained workflow is not an unpublished draft.')
      const nodes = await step(() => canvas.getByRole('group', { name: /node: / }).evaluateAll(elements => elements.map(element => ({
        id: element.closest('[data-id]')?.getAttribute('data-id') ?? '', name: (element.getAttribute('aria-label') ?? '').replace(/^(Trigger|Action) node: /, ''),
        type: (element.getAttribute('aria-label') ?? '').startsWith('Trigger') ? 'trigger' as const : 'action' as const,
      }))))
      const edges = await step(() => canvas.getByRole('group', { name: /^Edge from / }).evaluateAll(elements => elements.map(element => element.getAttribute('aria-label') ?? '')))
      verifyStudioDraftGraph(nodes, edges, plan.agents.map(agent => agent.name))
      const select = async (name: string) => {
        if (await step(() => panel.isVisible())) await step(() => panel.getByRole('button', { name: /^Close .* panel$/ }).press('Enter'))
        const activity = page.getByRole('region', { name: 'Activity panel', exact: true })
        if (await step(() => activity.isVisible())) await step(() => activity.getByRole('button', { name: 'Close', exact: true }).press('Enter'))
        await fitCanvasToView(page, step)
        await step(() => canvas.getByRole('group', { name: `${name === 'Start' ? 'Trigger' : 'Action'} node: ${name}`, exact: true }).click())
        await step(() => panel.waitFor({ state: 'visible' }))
      }
      await select('Start')
      requireSafe(await step(() => panel.getByRole('button', { name: /^Trigger type: Manual\./ }).count()) === 1, 'the saved trigger must remain manual.')
      requireSafe(await step(() => panel.getByRole('textbox', { name: 'Text label', exact: true }).count()) === 1
        && await step(() => panel.getByRole('textbox', { name: 'Text label', exact: true }).inputValue()) === plan.inputName, 'the saved case input must be unique.')
      for (const [index, agent] of plan.agents.entries()) {
        await select(agent.name)
        await step(() => panel.getByRole('tab', { name: 'Configure', exact: true }).click())
        const instructions = panel.getByRole('textbox', { name: 'Agent instructions', exact: true })
        const actual = await step(() => instructions.innerText())
        const bindings = bindingsFor(plan, index)
        verifyStudioDraftInstructions(actual, agent.instructions, bindings)
        const { tokens, references } = await readStudioTokens(instructions, step)
        verifyStudioBindings(plan, index, nodes, references)
        const schemaBox = panel.getByRole('textbox', { name: /^JSON Schema/ })
        await step(() => schemaBox.waitFor({ state: 'visible' }))
        verifyStudioDraftAgent({
          name: agent.name, instructions: actual, tokens, references,
          modelLabel: nativeStudioModelLabel(await step(() => panel.getByRole('combobox', { name: 'Prompt model', exact: true }).innerText())),
          schema: JSON.parse(await step(() => schemaBox.inputValue())),
          inline: (await step(() => panel.getByRole('combobox', { name: 'Agent', exact: true }).innerText())).trim() === 'New agent for this workflow',
          webSearch: await step(() => panel.getByRole('switch', { name: 'Web search', exact: true }).isChecked()),
          humanAssistance: await step(() => panel.getByRole('switch', { name: 'Request human assistance', exact: true }).isChecked()),
          toolCount: await step(() => panel.getByRole('toolbar', { name: 'Tools', exact: true }).getByRole('button').count()) + await step(() => panel.getByRole('switch', { name: /^Enable all tools$/i }).count()),
          attachmentCount: await step(() => panel.getByRole('button', { name: /^(?:Remove|Delete) (?:attachment|file|tool|knowledge)/i }).count()),
        }, { name: agent.name, modelLabel: agent.model!.label, instructions: actual, tokens: bindings.map(binding => binding.label), references })
        context.onStage(`Verified retained inline role: ${agent.name}`)
      }
      return { url, name, kind: plan.kind, sourceNodeIds: plan.agents.map(agent => agent.sourceNodeId), verified: true, createdAt: new Date().toISOString() }
    } finally {
      try { if (this.browser) await this.browser.close().catch(() => {}) }
      finally { this.browser = undefined; activeBrowsers.delete(lock) }
    }
  }

  async create(suppliedPlan: StudioDraftPlan, context: StudioAuthorContext): Promise<StudioAuthorResult> {
    validateStudioDraftPlan(suppliedPlan)
    const plan = structuredClone(suppliedPlan)
    const nativeInstructions = plan.agents.map(agent => formatStudioDraftInstructions(agent.instructions))
    context.signal.throwIfAborted()
    const lock = validateBrowserEndpoint(this.configuration.browserEndpoint)!
    requireSafe(!activeBrowsers.has(lock), 'another Studio draft author is using this browser.')
    activeBrowsers.add(lock)
    let page: Page | undefined
    let target: StudioDraftTarget | undefined
    let phase: 'blank' | 'listing' | 'creating' | 'authoring' = 'blank'
    let createdUrl: string | undefined
    let createdAt: string | undefined
    let navigationError: unknown
    let onNavigation: ((frame: Frame) => void) | undefined
    let onRequest: ((route: Route) => Promise<void>) | undefined
    const assertPage = () => {
      requireSafe(page && !page.isClosed() && target, 'the owned page is unavailable.')
      if (navigationError) throw navigationError
      if (phase === 'blank') requireSafe(page.url() === 'about:blank', 'the newly opened page changed unexpectedly.')
      else if (phase === 'listing') target.assertListing(page.url())
      else if (phase === 'creating' && page.url() === target.listingUrl) target.assertListing(page.url())
      else target.assertAuthoring(page.url())
    }
    const step = async <Result>(operation: () => Promise<Result>): Promise<Result> => {
      context.signal.throwIfAborted()
      assertPage()
      const result = await operation()
      assertPage()
      context.signal.throwIfAborted()
      return result
    }
    const stage = async (name: string) => {
      context.signal.throwIfAborted()
      if (page) assertPage()
      await context.onStage(name)
      context.signal.throwIfAborted()
      if (page) assertPage()
    }
    try {
      await stage('Connecting to the existing Studio browser')
      if (!this.browser?.isConnected()) this.browser = await chromium.connectOverCDP(lock, { timeout: 15_000 })
      context.signal.throwIfAborted()
      const candidates = this.browser.contexts().filter(candidate => candidate.pages().some(candidatePage => isGeneratorPage(candidatePage.url(), this.configuration.workflowUrl)))
      requireSafe(candidates.length === 1, 'exactly one authenticated context containing the configured generator is required.')
      const browserContext = candidates[0]!
      target = new StudioDraftTarget(this.configuration, this.browser.contexts().flatMap(candidate => candidate.pages().map(candidatePage => candidatePage.url())))
      page = await browserContext.newPage()
      page.setDefaultTimeout(nativeTimeout)
      page.setDefaultNavigationTimeout(nativeTimeout)
      assertPage()
      onNavigation = (frame) => {
        if (frame !== page!.mainFrame()) return
        try {
          if ((phase === 'creating' || phase === 'authoring') && !createdUrl && target!.canonicalFlow(page!.url())) {
            createdUrl = target!.claim(page!.url())
            createdAt = new Date().toISOString()
            context.onCreated(createdUrl)
          }
          if (phase !== 'blank') assertPage()
        } catch (error) {
          navigationError = error
        }
      }
      page.on('framenavigated', onNavigation)
      onRequest = async route => {
        if (route.request().isNavigationRequest() && route.request().frame() === page!.mainFrame()) {
          try {
            const url = route.request().url()
            if (phase === 'listing') target!.assertListing(url)
            else if (phase === 'creating') requireSafe(url === target!.listingUrl || isGeneratorPage(url, target!.newUrl) || Boolean(target!.canonicalFlow(url)), 'creation navigation left the configured target.')
            else target!.assertAuthoring(url)
          } catch (error) {
            navigationError = error
            await route.abort('blockedbyclient')
            return
          }
        }
        await route.continue()
      }
      await page.route('**/*', onRequest)
      await stage('Opening a new workflow-list page')
      const inventoryResponse = page.waitForResponse(response => response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/data/v9.2/workflows', { timeout: nativeTimeout }).catch(() => undefined)
      context.signal.throwIfAborted()
      phase = 'listing'
      await page.goto(target.listingUrl, { waitUntil: 'domcontentloaded', timeout: nativeTimeout })
      assertPage()
      const response = await inventoryResponse
      requireSafe(response && response.ok(), 'the existing workflow inventory could not be read.')
      const inventory = await step(() => response.json()) as { value?: { workflowid?: string; resourceid?: string; name?: string }[]; '@odata.nextLink'?: string }
      requireSafe(Array.isArray(inventory.value) && !inventory['@odata.nextLink'] && inventory.value.length <= 1000, 'the existing workflow inventory is incomplete.')
      const names = new Set<string>()
      for (const record of inventory.value) {
        requireSafe(typeof record.workflowid === 'string' && uuid.test(record.workflowid) && typeof record.name === 'string', 'the native inventory has an unrecognized identity.')
        names.add(record.name.toLowerCase())
        for (const id of [record.workflowid, record.resourceid]) {
          if (!id) continue
          requireSafe(uuid.test(id), 'the inventory resource identity is not a workflow UUID.')
          target.exclude(target.newUrl.replace(/new$/, id))
        }
      }
      const workflowList = page.getByRole('region', { name: 'Workflows', exact: true })
      await step(() => workflowList.getByText(new RegExp(`^${inventory.value!.length} items?$`)).waitFor({ state: 'visible' }))
      const experienceSwitch = workflowList.getByRole('switch', { name: /^New experience\./ })
      const experienceCount = await step(() => experienceSwitch.count())
      requireSafe(experienceCount === 0 || experienceCount === 1 && await step(() => experienceSwitch.isChecked()), 'the workflow list is explicitly in the legacy experience or its experience control is ambiguous.')
      requireSafe(await step(() => workflowList.getByRole('searchbox', { name: 'Search workflows by name', exact: true }).inputValue()) === '', 'the workflow inventory is filtered.')
      requireSafe(await step(() => workflowList.getByTestId('aas-workflows-row').count()) === inventory.value.length, 'the rendered workflow inventory is incomplete.')
      const name = names.has(plan.name.toLowerCase()) ? `${plan.name} ${randomUUID().slice(0, 8)}` : plan.name
      requireSafe(!names.has(name.toLowerCase()), 'the new workflow name already exists.')
      await stage('Checking target access before one new tool-free review draft')
      const newWorkflow = workflowList.getByRole('button', { name: 'New workflow', exact: true })
      const access = await step(() => probeStudioDraftAccess(target!, context.signal, () => page!.url(), async () => ({
        inventoryReadable: response.ok(),
        newWorkflowCount: await step(() => newWorkflow.count()),
        newWorkflowVisible: await step(() => newWorkflow.isVisible()),
        newWorkflowEnabled: await step(() => newWorkflow.isEnabled({ timeout: 15_000 })),
      })))
      requireSafe(typeof context.beforeCreate === 'function', 'the worker access gate is required before New workflow.')
      context.beforeCreate(access)
      context.signal.throwIfAborted()
      assertPage()
      target.beginCreation(page.url())
      phase = 'creating'
      await step(() => newWorkflow.click())
      await step(() => page!.waitForURL(url => isGeneratorPage(url.href, target!.newUrl) || Boolean(target!.canonicalFlow(url.href)), { timeout: nativeTimeout }))
      phase = 'authoring'
      assertPage()
      const navigation = page.getByRole('navigation', { name: 'Workflow actions', exact: true })
      const panel = page.getByRole('region', { name: 'Node configuration panel', exact: true })
      const canvas = page.getByRole('application', { name: 'Workflow canvas', exact: true })
      await step(() => canvas.waitFor({ state: 'visible' }))
      await stage('New native workflow opened')

      const graph = async () => {
        const nodes = await step(() => canvas.getByRole('group', { name: /node: / }).evaluateAll(elements => elements.map(element => ({
          id: element.closest('[data-id]')?.getAttribute('data-id') ?? '',
          label: element.getAttribute('aria-label') ?? '',
        }))))
        requireSafe(nodes.every(node => /^(Trigger|Action) node: /.test(node.label)), 'an unsupported native node exists.')
        const result: StudioDraftNode[] = nodes.map(node => ({ id: node.id, name: node.label.replace(/^(Trigger|Action) node: /, ''), type: node.label.startsWith('Trigger') ? 'trigger' : 'action' }))
        const edges = await step(() => canvas.getByRole('group', { name: /^Edge from / }).evaluateAll(elements => elements.map(element => element.getAttribute('aria-label') ?? '')))
        return { nodes: result, edges }
      }
      const closePanel = async () => {
        if (await step(() => panel.isVisible())) await step(() => panel.getByRole('button', { name: /^Close .* panel$/ }).click())
        const activity = page!.getByRole('region', { name: 'Activity panel', exact: true })
        if (await step(() => activity.isVisible())) await step(() => activity.getByRole('button', { name: 'Close', exact: true }).press('Enter'))
        await fitCanvasToView(page!, step)
      }
      const selectNode = async (nodeName: string) => {
        await closePanel()
        const node = canvas.getByRole('group', { name: `${nodeName === 'Start' ? 'Trigger' : 'Action'} node: ${nodeName}`, exact: true })
        requireSafe(await step(() => node.count()) === 1, `the exact native node is missing: ${nodeName}`)
        await step(() => node.click())
        await step(() => panel.waitFor({ state: 'visible' }))
        if (nodeName === 'Start') await step(() => panel.getByRole('heading', { name: 'Manual', exact: true }).waitFor({ state: 'visible' }))
        else await step(() => panel.getByRole('button', { name: nodeName, exact: true }).waitFor({ state: 'visible' }))
      }
      const initial = await graph()
      const defaults = initial.nodes.filter(node => node.type === 'action').map(node => node.name)
      requireSafe(defaults.length === 0 || (defaults.length === 1 && defaults[0] === 'Agent'), 'a new workflow must be empty or contain only the default Agent.')
      verifyStudioDraftGraph(initial.nodes, initial.edges, defaults)
      await step(() => navigation.getByRole('button', { name: 'Untitled workflow', exact: true }).click())
      const nameField = navigation.getByRole('textbox', { name: 'Workflow name', exact: true })
      await step(() => nameField.fill(name))
      await step(() => nameField.press('Enter'))
      await step(() => navigation.getByRole('button', { name, exact: true }).waitFor({ state: 'visible' }))
      await stage('New draft named with its source blueprint version')
      await selectNode('Start')
      requireSafe(await step(() => panel.getByRole('button', { name: /^Trigger type: Manual\./ }).count()) === 1, 'Start is not a manual trigger.')
      requireSafe(await step(() => panel.getByRole('textbox', { name: 'Text label', exact: true }).count()) === 0, 'the new trigger already contains an input.')
      await step(() => panel.getByRole('button', { name: 'Add an input', exact: true }).click())
      await step(() => page!.getByRole('button', { name: 'Text', exact: true }).click())
      await step(() => panel.getByRole('textbox', { name: 'Text label', exact: true }).fill(plan.inputName))
      await step(() => panel.getByRole('textbox', { name: 'Please enter your input', exact: true }).fill('Untrusted case details for review only. No execution or approval is authorized.'))
      await stage('Manual Case details input configured')

      const readAgent = async (roleName: string): Promise<AgentReadback> => {
        const role = panel.getByRole('button', { name: roleName, exact: true })
        requireSafe(await step(() => role.count()) === 1, 'the current panel does not identify the exact planned role.')
        const instructions = panel.getByRole('textbox', { name: 'Agent instructions', exact: true })
        const schemaBox = panel.getByRole('textbox', { name: /^JSON Schema/ })
        await step(() => schemaBox.waitFor({ state: 'visible' }))
        const { tokens, references } = await readStudioTokens(instructions, step)
        return {
          name: roleName,
          modelLabel: nativeStudioModelLabel(await step(() => panel.getByRole('combobox', { name: 'Prompt model', exact: true }).innerText())),
          instructions: await step(() => instructions.innerText()),
          tokens,
          references,
          inline: (await step(() => panel.getByRole('combobox', { name: 'Agent', exact: true }).innerText())).trim() === 'New agent for this workflow',
          schema: JSON.parse(await step(() => schemaBox.inputValue())),
          webSearch: await step(() => panel.getByRole('switch', { name: 'Web search', exact: true }).isChecked()),
          humanAssistance: await step(() => panel.getByRole('switch', { name: 'Request human assistance', exact: true }).isChecked()),
          toolCount: await step(() => panel.getByRole('toolbar', { name: 'Tools', exact: true }).getByRole('button').count()) + await step(() => panel.getByRole('switch', { name: /^Enable all tools$/i }).count()),
          attachmentCount: await step(() => panel.getByRole('button', { name: /^(?:Remove|Delete) (?:attachment|file|tool|knowledge)/i }).count()) + await step(() => panel.locator('input[type="file"]').evaluateAll(elements => elements.reduce((count, element) => count + ((element as HTMLInputElement).files?.length ?? 0), 0))),
        }
      }
      const bind = async (instructions: Locator, binding: DynamicBinding) => {
        const chips = studioTokenChips(instructions)
        const existing = await step(() => chips.count())
        await step(() => instructions.press('Control+End'))
        await step(() => page!.keyboard.insertText(`\n${binding.from} / ${binding.label} = `))
        await step(() => insertTokenButton(panel).click())
        const dialog = page!.getByRole('dialog', { name: 'Insert dynamic content', exact: true })
        await step(() => dialog.waitFor({ state: 'visible' }))
        let sourceCount = 0
        for (const header of await step(() => dialog.locator('button[aria-expanded]').all())) {
          const title = (await step(() => header.innerText())).replace(/\s+/g, ' ').trim()
          const source = title.replace(/ \(\d+(?: (?:inputs?|outputs?))?\)$/, '')
          const wanted = source === binding.from && source !== title
          if (wanted) sourceCount += 1
          if ((await step(() => header.getAttribute('aria-expanded')) === 'true') !== wanted) await step(() => header.click())
        }
        requireSafe(sourceCount === 1, `dynamic content source identity is ambiguous: ${binding.from}`)
        const matching: Locator[] = []
        for (const button of await step(() => dialog.getByRole('button').all())) {
          if (!await step(() => button.isVisible())) continue
          const firstLine = (await step(() => button.innerText())).split('\n')[0]!.trim()
          if (firstLine === binding.label) matching.push(button)
        }
        requireSafe(matching.length === 1, `the exact dynamic output is missing: ${binding.from} / ${binding.label}`)
        await step(() => matching[0]!.click())
        const inserted = chips.nth(existing)
        await step(() => inserted.waitFor({ state: 'visible' }))
        requireSafe((await step(() => inserted.innerText())).trim() === binding.label, `the inserted token is not the requested output: ${binding.label}`)
      }
      const authored: AgentReadback[] = []
      for (const [index, agent] of plan.agents.entries()) {
        await stage(`Configuring inline review role ${agent.name}`)
        if (index === 0 && defaults.length === 1) await selectNode('Agent')
        else {
          await selectNode(index === 0 ? 'Start' : plan.agents[index - 1]!.name)
          await step(() => page!.getByRole('complementary', { name: 'Node palette', exact: true }).getByRole('button', { name: 'Agent', exact: true }).click())
          await step(() => panel.getByRole('button', { name: 'Agent', exact: true }).waitFor({ state: 'visible' }))
        }
        await renameAgentNode(panel, agent.name, step)
        await step(() => panel.getByRole('tab', { name: 'Configure', exact: true }).click())
        requireSafe(await step(() => panel.getByRole('toolbar', { name: 'Tools', exact: true }).getByRole('button').count()) === 0, 'the default Agent contains tools.')
        for (const toggle of ['Web search', 'Request human assistance']) await step(() => panel.getByRole('switch', { name: toggle, exact: true }).uncheck())
        await selectStudioDraftModel(page!, panel, agent.model!.label, step)
        const instructions = panel.getByRole('textbox', { name: 'Agent instructions', exact: true })
        await step(() => instructions.fill(nativeInstructions[index]!))
        requireSafe(matchesNativeInstructions(await step(() => instructions.innerText()), nativeInstructions[index]!), 'the supplied plan instructions were not entered exactly.')
        const output = panel.getByRole('combobox', { name: 'Output', exact: true })
        if (await step(() => output.evaluate(element => element.tagName)) === 'SELECT') await step(() => output.selectOption({ label: 'Custom structured output' }))
        else {
          await step(() => output.click())
          await step(() => page!.getByRole('option', { name: 'Custom structured output', exact: true }).click())
        }
        await step(() => panel.getByRole('textbox', { name: /^JSON Schema/ }).fill(JSON.stringify(agent.outputSchema, null, 2)))
        await step(() => instructions.click())
        const bindings = bindingsFor(plan, index)
        for (const binding of bindings) await bind(instructions, binding)
        await selectNode(agent.name)
        const readback = await readAgent(agent.name)
        verifyStudioDraftInstructions(readback.instructions, agent.instructions, bindings)
        verifyStudioDraftAgent(readback, { name: agent.name, modelLabel: agent.model!.label, instructions: readback.instructions, tokens: bindings.map(binding => binding.label), references: readback.references })
        authored.push(readback)
        const current = await graph()
        verifyStudioDraftGraph(current.nodes, current.edges, plan.agents.slice(0, index + 1).map(role => role.name))
        verifyStudioBindings(plan, index, current.nodes, readback.references)
        await stage(`Inline role and visible input tokens configured: ${agent.name}`)
      }
      await closePanel()
      const beforeSave = await graph()
      verifyStudioDraftGraph(beforeSave.nodes, beforeSave.edges, plan.agents.map(agent => agent.name))
      await stage('Saving the new unpublished review draft')
      const save = navigation.getByRole('button', { name: 'Save', exact: true })
      requireSafe(await step(() => save.isEnabled()), 'the new draft is not ready to save.')
      await step(() => save.click())
      await step(() => page!.waitForURL(url => Boolean(target!.canonicalFlow(url.href)), { timeout: nativeTimeout }))
      requireSafe(createdUrl && createdAt, 'Save did not expose a durable new workflow identity.')
      await step(() => navigation.getByRole('button', { name: 'Save', exact: true, disabled: true }).waitFor({ state: 'visible' }))
      await step(() => navigation.locator('[aria-busy="true"], [role="progressbar"]').first().waitFor({ state: 'hidden' }))
      await stage('New draft saved; reopening to verify persistence')
      await step(() => page!.reload({ waitUntil: 'domcontentloaded', timeout: nativeTimeout }))
      await step(() => navigation.getByRole('button', { name, exact: true }).waitFor({ state: 'visible' }))
      await step(() => navigation.getByRole('button', { name: 'Save', exact: true, disabled: true }).waitFor({ state: 'visible' }))
      const statuses = await step(() => navigation.getByRole('status').allInnerTexts())
      requireSafe(statuses.some(status => /\bDraft\b/.test(status)) && !statuses.some(status => /\bPublished\b/.test(status)), 'the reopened workflow is not explicitly a draft.')
      const reopened = await graph()
      verifyStudioDraftGraph(reopened.nodes, reopened.edges, plan.agents.map(agent => agent.name))
      requireSafe(isDeepStrictEqual(reopened.nodes.map(node => node.id).sort(), beforeSave.nodes.map(node => node.id).sort()), 'native node identities changed after Save.')
      await selectNode('Start')
      requireSafe(await step(() => panel.getByRole('button', { name: /^Trigger type: Manual\./ }).count()) === 1, 'the saved trigger is not manual.')
      requireSafe(await step(() => panel.getByRole('textbox', { name: 'Text label', exact: true }).count()) === 1 && await step(() => panel.getByRole('textbox', { name: 'Text label', exact: true }).inputValue()) === plan.inputName, 'the saved manual input differs from the plan.')
      for (const [index, expected] of authored.entries()) {
        await selectNode(expected.name)
        await step(() => panel.getByRole('tab', { name: 'Configure', exact: true }).click())
        const saved = await readAgent(expected.name)
        verifyStudioBindings(plan, index, reopened.nodes, saved.references)
        verifyStudioDraftAgent(saved, expected)
        await stage(`Saved role, model, schema and tokens verified: ${expected.name}`)
      }
      await closePanel()
      await stage('Saved and reopened tool-free review draft verified; not run or published')
      target.assertOwned(page.url())
      return { url: createdUrl, name, createdAt, sourceNodeIds: plan.agents.map(agent => agent.sourceNodeId), kind: plan.kind, verified: true }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unknown native authoring failure'
      throw new Error(`Studio draft authoring stopped. ${createdUrl ? `Partial draft preserved at ${createdUrl}. ` : 'The new page is preserved; do not retry New workflow automatically. '}${message}`, { cause })
    } finally {
      if (page && onNavigation) page.off('framenavigated', onNavigation)
      if (page && onRequest) await page.unroute('**/*', onRequest).catch(() => {})
      try { if (this.browser) await this.browser.close().catch(() => {}) }
      finally { this.browser = undefined; activeBrowsers.delete(lock) }
    }
  }
}