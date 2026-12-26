import { studioSetup, setupGuide, type StudioKitInput } from './studio-kit'
import { samples } from './kit-samples'
import { checkSource, renderSkill, skillForm, type SkillRecord } from './skill-record'
import { snapshotForExport } from './blueprint'
import type { Blueprint, ProcessNode } from './contracts'
import {
  DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
  formatMoneyUsd,
  projectBlueprintCreditOutcomes,
  SIMULATION_PATHS,
  type BlueprintCreditOutcomeProjection,
  type CreditSimulationAssumptions,
  accessLabel,
} from './credit-simulation'
import { displayDomain, displayName, draftSkillFromSnapshot, markdownText, orderedNodes, plainText, renderAgentSkill, safeMarkdownText, safePlainText, validateAgentSkill } from './business-skill'
import { money } from './economics'
import { copyWithinJsonBudget } from './generation-limits'
import type { ManagedProcess } from './process-catalog'

/**
 * A process kit: everything a person needs to perform one process with Copilot Cowork, as files built from one blueprint revision
 * (AD-0019). It holds the prompts, a draft business skill, the sources of the blueprint, a modeled cost and a modeled value. Building
 * a kit writes files and nothing else: it approves, publishes and runs nothing, and the cost and the value are modeled, never
 * measured. Everything is deterministic and offline: the same blueprint, process, assumptions and build time, built by the same
 * version of the Composer, give the same bytes, whatever the locale, the time zone or the day. A kit is built from a copy of a blueprint
 * whose compact JSON fits in 512 KiB, the size that the Composer accepts in one request, and a larger blueprint is refused at once.
 */

export interface ProcessKitFile {
  readonly path: string
  readonly content: string
}

export interface ProcessKit {
  /** The name of the folder that holds the kit. */
  readonly folder: string
  readonly skillName: string
  /** Every file of the kit, in path order, the manifest last. */
  readonly files: readonly ProcessKitFile[]
  readonly builtAt: string
}

export interface ProcessKitOptions {
  readonly studioMatch?: StudioKitInput
  readonly reviewed?: SkillRecord
  /** The process that the blueprint belongs to, when it has one. A template has none. */
  readonly process?: ManagedProcess
  /** The assumptions of the modeled cost and value. The Decision Lab defaults are used, and said so, when there are none. */
  readonly creditAssumptions?: CreditSimulationAssumptions
  /** When the kit was built, as an ISO date and time. It is the only thing about the build that is not read from the blueprint. */
  readonly builtAt: string
}

const EVIDENCE_QUOTE_LIMIT = 800
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/
const encoder = new TextEncoder()

async function sha256(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle
  // Web Crypto exists only in a secure context, such as https or http://localhost, and the kit cannot be hashed without it.
  if (!subtle) throw new Error('A process kit is hashed with the Web Crypto API, which this page cannot use. Open the Composer at http://127.0.0.1 or http://localhost, or over HTTPS.')
  const digest = await subtle.digest('SHA-256', encoder.encode(text))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** JSON with the keys in order, so that equal content gives equal text. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([first], [second]) => (first < second ? -1 : first > second ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** A value of kit.yaml as a quoted string, which is valid YAML whatever it holds. Wording that holds a link, code or markup is withheld. */
const quoted = (value: string): string => JSON.stringify(safePlainText(value))

function labelsOf(nodes: readonly ProcessNode[], kind: ProcessNode['kind']): string {
  const labels = nodes.filter(node => node.kind === kind).map(node => `  - ${quoted(node.label)}`)
  return labels.length > 0 ? `\n${labels.join('\n')}` : ' []'
}

const costText = (value: Parameters<typeof formatMoneyUsd>[0] | { readonly state: 'unknown'; readonly reason: string }): string =>
  value.state === 'known' ? formatMoneyUsd(value) : value.reason

/**
 * An assumption exactly as the model read it: the shortest text that gives the same number back, with thousands separators for a
 * whole number. Nothing is rounded, so every figure of the file can be reproduced from the assumptions that it prints.
 */
const exact = (value: number): string => (Number.isInteger(value) ? value.toLocaleString('en-US') : String(value))
const usd = (value: number): string => `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
/** A rate, which the build has already checked has at most six decimals, so that this shows it exactly. */
const rate = (value: number): string => `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 10 })}`
const minutesText = (minutes: number): string => `${exact(minutes)} ${minutes === 1 ? 'minute' : 'minutes'}`

/** Less than this is floating-point noise, not rounding. */
const NOISE = 1e-9
/** The model holds money in millionths of a dollar. A figure that is not larger than this, which covers that rounding and floating-point noise, is not told apart from zero. */
const MONEY_PRECISION_USD = 0.01
/** Whether a figure is no larger than a bound, give or take floating-point noise, so that a result that is only rounding is never read as a direction. */
const within = (value: number, bound: number): boolean => Math.abs(value) <= bound + NOISE * Math.max(1, bound)

/** Hours per month, signed. */
function capacityText(hours: number): string {
  const shown = Math.abs(hours).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  if (shown === '0.0') return 'No change in human hours per month'
  return hours > 0 ? `${shown} hours freed per month` : `${shown} hours of additional effort per month`
}

const dollars = (value: { readonly micros: number }): number => value.micros / 1_000_000

function netText(projection: BlueprintCreditOutcomeProjection): string {
  const net = projection.monthlyNetSavings
  if (net.state !== 'known') return net.reason
  if (within(dollars(net.value), MONEY_PRECISION_USD)) return `Not resolved: within the precision of money, about ${usd(MONEY_PRECISION_USD)} per month either way`
  return formatMoneyUsd(net)
}

function roiText(projection: BlueprintCreditOutcomeProjection): string {
  const net = projection.monthlyNetSavings
  const credits = projection.monthlyCreditCost
  if (net.state !== 'known' || credits.state !== 'known') return 'Not available: a rate is not set'
  if (credits.value.micros === 0) return 'Not available: the cost of the credits is zero'
  if (within(dollars(net.value), MONEY_PRECISION_USD) || within(dollars(credits.value), MONEY_PRECISION_USD)) return 'Not available: the net effect or the cost of the credits is within the precision of money'
  return `${projection.modeledRoiPercent!.toFixed(1)}%`
}

/** Every assumption of the projection, so that a figure can be reproduced from the file. The type fails to compile when one is missing. */
function assumptionRows(a: CreditSimulationAssumptions, asOf: string): string[] {
  const rows: Record<keyof CreditSimulationAssumptions, readonly [string, string]> = {
    pricingDate: ['Pricing date', a.pricingDate],
    billingMode: ['Billing mode', a.billingMode === 'payg' ? 'Pay-as-you-go' : 'Prepaid capacity pack'],
    creditPriceUsd: ['USD per Copilot Credit', a.creditPriceUsd === null ? 'Not configured (unknown)' : rate(a.creditPriceUsd)],
    monthlyCases: ['Cases per month', exact(a.monthlyCases)],
    baselineManualMinutesPerCase: ['Baseline manual minutes per case', exact(a.baselineManualMinutesPerCase)],
    humanHourlyRateUsd: ['Human hourly rate', a.humanHourlyRateUsd === null ? 'Not specified (unknown)' : `${rate(a.humanHourlyRateUsd)}/hr`],
    reviewMinutesPerApproval: ['Review minutes per approval', exact(a.reviewMinutesPerApproval)],
    exceptionMinutesPerStoppedCase: ['Exception minutes per stopped case', exact(a.exceptionMinutesPerStoppedCase)],
    outcomeMix: ['Outcome mix (share of cases)', `Normal ${exact(a.outcomeMix.normal)}, missing information ${exact(a.outcomeMix.missing)}, rejected ${exact(a.outcomeMix.rejected)}, repeat ${exact(a.outcomeMix.repeat)}`],
    agentBaseCreditsPerTurn: ['Agent base credits per turn', exact(a.agentBaseCreditsPerTurn)],
    agentInputTokensPerStep: ['Agent input tokens per step', exact(a.agentInputTokensPerStep)],
    agentOutputTokensPerStep: ['Agent output tokens per step', exact(a.agentOutputTokensPerStep)],
    readAccess: ['Read steps', accessLabel(a.readAccess, a.erpMcpToolCallsPerReadStep)],
    actionAccess: ['Action steps', accessLabel(a.actionAccess, a.erpMcpToolCallsPerActionStep)],
    erpMcpToolCallsPerReadStep: ['ERP MCP tool calls per read step (MCP only)', exact(a.erpMcpToolCallsPerReadStep)],
    erpMcpToolCallsPerActionStep: ['ERP MCP tool calls per action step (MCP only)', exact(a.erpMcpToolCallsPerActionStep)],
    erpMcpCreditsPerToolCall: ['ERP MCP credits per tool call', exact(a.erpMcpCreditsPerToolCall)],
    erpMcpSchemaTokensPerTool: ['ERP MCP schema tokens per tool', exact(a.erpMcpSchemaTokensPerTool)],
    erpMcpPayloadTokensPerCall: ['ERP MCP payload tokens per call', exact(a.erpMcpPayloadTokensPerCall)],
    workflowActionCreditsPerDeterministicStep: ['Workflow credits per deterministic step', exact(a.workflowActionCreditsPerDeterministicStep)],
  }
  return [
    '| Assumption | Value |',
    '| --- | --- |',
    `| Model lifecycle judged on | ${asOf} |`,
    ...Object.values(rows).map(([label, value]) => `| ${label} | ${value} |`),
  ]
}

const SCOPE = 'They model one run of the complete Copilot Studio workflow that the blueprint describes, including the actions that would follow an approval. They are not the cost of using the prompts of this kit in Copilot Cowork.'

/** What is rounded in the figures of a file, and what is not. */
function precisionLines(text: string): string[] {
  return [
    '## Precision',
    '',
    `${text} Decision Lab shows the same figures for the same blueprint revision and assumptions when it judges the retirement of a selected model on the same day.`,
    '',
  ]
}

const folderName = (skillName: string): string => `${skillName}-kit`

function kitYaml(blueprint: Blueprint, skillName: string, hash: string, options: ProcessKitOptions, studio?: ReturnType<typeof studioSetup>): string {
  const nodes = orderedNodes(blueprint)
  const process = options.process
  return [
    '# A process kit made by Process Blueprint Composer. Status: draft. Nothing in it is approved, published or run.',
    'kit: 1',
    `name: ${quoted(displayName(blueprint))}`,
    'status: draft',
    `built: ${quoted(options.builtAt)}`,
    ...(process
      ? [
          'process:',
          `  id: ${quoted(process.id)}`,
          `  version: ${process.version}`,
          `  businessArea: ${quoted(process.businessArea)}`,
          `  ownerRole: ${quoted(process.ownerRole)}`,
          `  outcome: ${quoted(process.outcome.description)}`,
          `  metric: ${quoted(process.outcome.metric)}`,
        ]
      : ['process: null']),
    'blueprint:',
    `  id: ${quoted(blueprint.id)}`,
    `  version: ${blueprint.version}`,
    `  review: ${blueprint.reviewStatus}`,
    `  generator: ${blueprint.generator}`,
    `  contentHash: ${quoted(hash)}`,
    'skills:',
    `  - ${quoted(skillName)}`,
    ...(options.reviewed ? [`  - ${quoted(options.reviewed.form.name)}`] : []),
    `reads:${labelsOf(nodes, 'read')}`,
    `wouldChangeAfterApproval:${labelsOf(nodes, 'action')}`,
    `approvalsNeeded:${labelsOf(nodes, 'approval')}`,
    ...(studio ? [
      'studioComparison:',
      '  result: matched',
      '  checkedAt: ' + quoted(studio.checkedAt),
      '  workflowCount: ' + studio.workflows,
      '  setup: references/studio-setup.md',
    ] : []),
    'modeled:',
    '  cost: references/cost-estimate.md',
    '  value: references/business-value.md',
    '',
  ].join('\n')
}

function readme(blueprint: Blueprint, skillName: string, options: ProcessKitOptions, studio?: ReturnType<typeof studioSetup>): string {
  const owner = options.process ? safeMarkdownText(options.process.ownerRole) : 'the process owner'
  const name = markdownText(displayName(blueprint))
  const domain = displayDomain(blueprint)
  return [
    `# Process kit: ${name}`,
    '',
    `**Status: draft.** ${blueprint.reviewStatus === 'reviewed' ? 'The blueprint was reviewed by a person, but the skill and the prompts in this kit were not.' : 'The blueprint this kit was built from has not been reviewed by a person, and neither have the skill or the prompts.'} Nothing in this kit is approved, published or run, and the cost and the value are modeled estimates.`,
    '',
    `This kit holds what is needed to perform the process "${name}"${domain ? ` (${markdownText(domain)})` : ''} with Copilot Cowork: prompts to start and to review a case, a draft business skill, the sources of the blueprint, a modeled cost and a modeled value. It was built from blueprint ${safeMarkdownText(blueprint.id)} version ${blueprint.version} on ${plainText(options.builtAt, 40)}.`,
    '',
    ...(samples.has(blueprint.id) ? ['Use sample.case.json for rehearsal only. Check that the original template example still suits your revision.', ''] : []),
    ...(options.reviewed ? ['Additional local skill reviewed separately: ' + options.reviewed.form.name + ' v' + options.reviewed.version + '. Its review covers only this extra file.', ''] : []),
    ...(studio ? ['A saved Studio process matched this design at comparison time. [Review setup in the target sandbox](references/studio-setup.md) before use.', ''] : []),
    '## What is in it',
    '',
    '| File | What it is |',
    '| --- | --- |',
    '| `kit.yaml` | The kit in brief: the process, the blueprint revision it was built from, and what the process reads and would change. |',
    `| \`skills/${skillName}/SKILL.md\` | A draft business skill in the Agent Skills format. |`,
    '| `prompts/run-the-process.md` | A prompt to start a case. |',
    '| `prompts/review-before-approval.md` | A prompt to check a proposal before a person approves it. |',
    '| `references/cost-estimate.md` | The modeled Copilot Credit cost of a case, with its assumptions. |',
    '| `references/business-value.md` | The modeled business value, with its assumptions. |',
    '| `evidence.json` | The sources of the blueprint, as they are: each with a hash and the length of its full text and its first 800 characters, and whether the rest was left out. |',
    '| `manifest.json` | Every file of the kit with its size and hash. |',
    '',
    '## How to use it with Copilot Cowork',
    '',
    `1. Have ${owner} read the skill and the prompts, and change what is wrong. Until a person has done that, treat them as drafts.`,
    `2. Upload \`skills/${skillName}/SKILL.md\` as a skill in Copilot Cowork.`,
    '3. Paste a prompt from `prompts/`, fill in the case, and read the proposal that comes back before anyone approves it.',
    '',
    '## What to know',
    '',
    '- The wording of the steps, the summary and the assumptions comes from source documents, some of it from a model. The skill shows it as data and not as instructions. Wording that holds a link, code or markup is left out of the skill, the prompts and `kit.yaml` by a filter that is a precaution, not a guarantee, so a person still has to read what is left; the full wording is in the blueprint in the Composer.',
    '- `evidence.json` quotes the sources as they are, links and code included. It is a record for a person to check, not instructions, so do not upload it as a skill.',
    '- The cost and the value follow from the assumptions in the files. They model one run of the complete Copilot Studio workflow that the blueprint describes, including the actions that would follow an approval. They are not the cost of using these prompts in Copilot Cowork, and they are not measured usage, a quote or realized savings.',
    '- The Composer does not set a license for this kit. Decide who may use and share it before you pass it on.',
    '- The kit is a snapshot. When the blueprint changes, build the kit again; `kit.yaml` records the revision this one was built from.',
    '',
  ].join('\n')
}

function prompts(blueprint: Blueprint, skillName: string, options: ProcessKitOptions): { run: string; review: string } {
  const plain = displayName(blueprint)
  const name = markdownText(plain)
  const owner = options.process ? `Owner of the process: ${safeMarkdownText(options.process.ownerRole)}.` : undefined
  return {
    run: [
      `# Prompt: run the process "${name}"`,
      '',
      'Paste this into Copilot Cowork and fill in the case. It uses the draft skill in this kit.',
      '',
      '```text',
      `Use the "${skillName}" skill to prepare a case of the process "${plain}".`,
      '',
      'The case: [describe the case here, or paste the request]',
      '',
      'Start at step 1 of the skill and follow the next step of each step. At a decision or an approval, stop: a named person chooses the outcome. Say what you relied on and what you would propose, and carry on along an outcome only when that person has given it.',
      'For each step, say what you did and what you relied on, and cite the evidence ids the skill lists.',
      'Say what is missing or unclear instead of guessing.',
      'Do not create, change or post any record. Prepare a proposal and stop, so that a person can approve it, and describe every action as proposed, never as done.',
      'List the decisions and approvals that a person still has to make.',
      '```',
      '',
      ...(owner ? [owner, ''] : []),
    ].join('\n'),
    review: [
      `# Prompt: review a proposal before approval for "${name}"`,
      '',
      'Paste this into Copilot Cowork together with the proposal that the first prompt produced.',
      '',
      '```text',
      `Use the "${skillName}" skill to review this proposal for the process "${plain}".`,
      '',
      'The proposal: [paste the proposal here]',
      '',
      'Check each step of the proposal against the steps, the decisions, the approvals and the outcomes that lead from them in the skill.',
      'List what is missing, what has no evidence, and what the proposal decided that only a named person may decide.',
      'Do not approve anything. End with the questions the approver has to answer.',
      '```',
      '',
    ].join('\n'),
  }
}

function costEstimate(blueprint: Blueprint, projection: BlueprintCreditOutcomeProjection, defaults: boolean, asOf: string): string {
  return [
    `# Modeled cost estimate: ${markdownText(displayName(blueprint))}`,
    '',
    `**Modeled, not measured.** These figures come from the assumptions below. ${SCOPE} They are not measured Copilot Studio usage, an invoice or a quote.`,
    '',
    `Built from blueprint ${safeMarkdownText(blueprint.id)} version ${blueprint.version}. ${defaults ? 'The assumptions are the Decision Lab defaults, because none were set for this revision.' : 'The assumptions are the ones set in Decision Lab for this revision.'}`,
    '',
    '## Assumptions',
    '',
    ...assumptionRows(projection.assumptions, asOf),
    '',
    '## One case, by path',
    '',
    '| Path | Credits | Tokens | ERP MCP calls | Human minutes | Cost of the credits |',
    '| --- | --- | --- | --- | --- | --- |',
    ...SIMULATION_PATHS.map(({ id, label }) => {
      const path = projection.paths[id]
      return `| ${label} | ${path.totalCredits.toFixed(2)} | ${path.totalTokens.toLocaleString('en-US')} | ${path.totalMcpToolCalls} | ${path.humanMinutes.toFixed(2)} | ${costText(path.estimatedCreditCost)} |`
    }),
    '',
    '## Weighted by the outcome mix',
    '',
    '| Measure | Modeled value |',
    '| --- | --- |',
    `| Credits per case | ${projection.expectedCreditsPerCase.toFixed(2)} |`,
    `| Credits per month | ${projection.monthlyCredits.toLocaleString('en-US')} |`,
    `| ERP MCP calls per month | ${projection.monthlyMcpToolCalls.toLocaleString('en-US')} |`,
    `| Cost of the credits per month | ${costText(projection.monthlyCreditCost)} |`,
    '',
    ...precisionLines('The figures for one case are rounded for display: credits and minutes to 0.01, tokens and calls to whole numbers. The figures for a month are worked out from the amounts before that rounding, so they are not the rounded figures above multiplied by the outcome mix and the cases per month. Money is held in millionths of a dollar.'),
    '## Limits',
    '',
    ...projection.disclaimers.map(disclaimer => `- ${disclaimer}`),
    '',
  ].join('\n')
}

function businessValue(blueprint: Blueprint, projection: BlueprintCreditOutcomeProjection, defaults: boolean): string {
  const a = projection.assumptions
  return [
    `# Modeled business value: ${markdownText(displayName(blueprint))}`,
    '',
    `**Modeled, not realized.** This file states what the assumptions imply. ${SCOPE} It does not claim a saving that has happened, and a draft workflow does not produce one.`,
    '',
    `Built from blueprint ${safeMarkdownText(blueprint.id)} version ${blueprint.version}. ${defaults ? 'The assumptions are the Decision Lab defaults, because none were set for this revision.' : 'The assumptions are the ones set in Decision Lab for this revision.'} They are listed in \`cost-estimate.md\`.`,
    '',
    `Read steps — ${accessLabel(a.readAccess, a.erpMcpToolCallsPerReadStep)}. Action steps — ${accessLabel(a.actionAccess, a.erpMcpToolCallsPerActionStep)}.`,
    '',
    '## What the assumptions imply each month',
    '',
    '| Measure | Modeled value |',
    '| --- | --- |',
    `| Human time per case without the workflow | ${minutesText(a.baselineManualMinutesPerCase)} |`,
    `| Human time per case with the workflow (review and exceptions) | ${projection.expectedHumanMinutesPerCase.toFixed(2)} minutes |`,
    `| Capacity | ${capacityText(projection.monthlyHumanHoursFreed)} |`,
    `| Human cost without the workflow | ${costText(projection.monthlyBaselineHumanCost)} |`,
    `| Human cost with the workflow | ${costText(projection.monthlyResidualHumanCost)} |`,
    `| Cost of the credits | ${costText(projection.monthlyCreditCost)} |`,
    `| Net effect | ${netText(projection)} |`,
    `| Return on the credit cost | ${roiText(projection)} |`,
    '',
    ...precisionLines(`The figures for a month are worked out from the amounts before they are rounded for display, so they are not the rounded figures multiplied by the cases per month. Money is held in millionths of a dollar, so a net effect or a cost of no more than ${usd(MONEY_PRECISION_USD)} a month is shown as not resolved, and a return is not stated when either is that small.`),
    '## Limits',
    '',
    ...projection.disclaimers.map(disclaimer => `- ${disclaimer}`),
    '- A figure that says unknown or not available is unknown. It is never zero.',
    '',
  ].join('\n')
}

/** The first `limit` characters of a text exactly as they are, cut between characters and never inside a surrogate pair. */
function excerpt(text: string, limit: number): { quote: string; truncated: boolean } {
  let end = 0
  for (let count = 0; count < limit && end < text.length; count += 1) end += text.codePointAt(end)! > 0xffff ? 2 : 1
  return { quote: text.slice(0, end), truncated: end < text.length }
}

/** How many characters a text has, counting a character outside the Basic Multilingual Plane once, as an excerpt does. */
function characterCount(text: string): number {
  let count = 0
  for (let index = 0; index < text.length; index += text.codePointAt(index)! > 0xffff ? 2 : 1) count += 1
  return count
}

/** The sources of the blueprint as they are, so a person can check the kit against them: nothing is rewritten, only bounded. */
async function evidenceFile(blueprint: Blueprint): Promise<string> {
  const sources = await Promise.all(blueprint.sources.map(async source => ({
    id: source.id,
    title: source.title,
    kind: source.kind,
    provenance: source.provenance,
    ...(source.url ? { url: source.url } : {}),
    characters: characterCount(source.text),
    sha256: await sha256(source.text),
    ...excerpt(source.text, EVIDENCE_QUOTE_LIMIT),
  })))
  return `${JSON.stringify({ blueprintId: blueprint.id, blueprintVersion: blueprint.version, sources }, null, 2)}\n`
}

/** The most JSON that the process of a kit can hold. A process has a few short fields and at most 30 workflow links. */
const MAX_PROCESS_BYTES = 64 * 1024

/** Builds the kit of one blueprint revision. Throws when the blueprint is not valid or is larger than a kit is built from. */
export async function buildProcessKit(source: Blueprint, options: ProcessKitOptions): Promise<ProcessKit> {
  // Everything is read from copies that are made before the first await, so a caller that changes what it passed in while the kit
  // is built cannot make the files disagree with each other or with the hash.
  const builtAt = options.builtAt
  if (typeof builtAt !== 'string' || !ISO_DATE_TIME.test(builtAt) || Number.isNaN(Date.parse(builtAt))) throw new Error('A kit needs the time it was built, as an ISO date and time.')
  const blueprint = snapshotForExport(source, 'process kit')
  const managed = options.process === undefined ? undefined : copyWithinJsonBudget(options.process, MAX_PROCESS_BYTES)
  if (options.process !== undefined && !managed) throw new Error('Cannot build this process kit: the process is larger than a kit holds.')
  if (managed && !(Number.isSafeInteger(managed.version) && managed.version > 0)) throw new Error('Cannot build this process kit: the version of the process is not a positive whole number.')
  const studio = options.studioMatch === undefined ? undefined : studioSetup(options.studioMatch, managed, blueprint, builtAt)
  const reviewed = options.reviewed && structuredClone(options.reviewed)
  if (reviewed) {
    if (!managed || !reviewed.reviewer || !reviewed.tested || reviewed.process !== managed.id ||
      reviewed.processVersion !== managed.version || reviewed.blueprint !== blueprint.id ||
      reviewed.blueprintVersion !== blueprint.version || !/^\d+\.\d+\.\d+$/.test(reviewed.version))
      throw Error('Skill review does not match this process revision.')
    checkSource(blueprint, skillForm.parse(reviewed.form))
  }
  const kitOptions: ProcessKitOptions = { ...(reviewed ? { reviewed } : {}), ...(managed ? { process: managed } : {}), builtAt }
  const skill = draftSkillFromSnapshot(blueprint)
  if (reviewed?.form.name === skill.name) throw Error('Give the reviewed skill a different name from the generated skill.')
  const sample = samples.get(blueprint.id)
  const skillText = renderAgentSkill(skill)
  const check = validateAgentSkill(skillText)
  if (!check.valid) throw new Error(`The draft skill is not a valid Agent Skill: ${check.errors.join(' ')}`)
  const creditAssumptions = options.creditAssumptions
  const defaults = creditAssumptions === undefined
  const assumptions = creditAssumptions ?? DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS
  // The model holds money in millionths of a dollar. A rate with more decimals would be rounded without a word, so the file would
  // state a rate that the figures did not use.
  for (const [name, value] of [['The credit price', assumptions.creditPriceUsd], ['The human hourly rate', assumptions.humanHourlyRateUsd]] as const) {
    if (value !== null && money(value).micros / 1_000_000 !== value) throw new Error(`${name} has more than six decimals, and the model holds money in millionths of a dollar, so it would not use ${value} as it is. Use at most six decimals.`)
  }
  // The lifecycle of a model that a step selects is judged on the day the kit was built, never on the day it is computed.
  const asOf = builtAt.slice(0, 10)
  // Both reference files read one projection, so they cannot disagree and the model runs once.
  const projection = projectBlueprintCreditOutcomes(blueprint, assumptions, asOf)
  const hash = await sha256(canonicalJson(blueprint))
  const text = prompts(blueprint, skill.name, kitOptions)
  const contents: ProcessKitFile[] = [
    ...(sample ? [{ path: 'sample.case.json', content: JSON.stringify({ caseDetails: sample }, null, 2) + '\n' }] : []),
    ...(reviewed ? [{ path: `skills/${reviewed.form.name}/SKILL.md`, content: renderSkill(reviewed.form, reviewed.version).markdown }] : []),
    ...(studio ? [{ path: 'references/studio-setup.md', content: setupGuide(studio) }] : []),
    { path: 'README.md', content: readme(blueprint, skill.name, kitOptions, studio) },
    { path: 'kit.yaml', content: kitYaml(blueprint, skill.name, hash, kitOptions, studio) },
    { path: 'evidence.json', content: await evidenceFile(blueprint) },
    { path: 'prompts/review-before-approval.md', content: text.review },
    { path: 'prompts/run-the-process.md', content: text.run },
    { path: 'references/business-value.md', content: businessValue(blueprint, projection, defaults) },
    { path: 'references/cost-estimate.md', content: costEstimate(blueprint, projection, defaults, asOf) },
    { path: `skills/${skill.name}/SKILL.md`, content: skillText },
  ].sort((first, second) => (first.path < second.path ? -1 : 1))
  const manifest = {
    kit: 1,
    files: await Promise.all(contents.map(async file => ({ path: file.path, bytes: encoder.encode(file.content).length, sha256: await sha256(file.content) }))),
  }
  return {
    folder: folderName(skill.name),
    skillName: skill.name,
    files: [...contents, { path: 'manifest.json', content: `${JSON.stringify(manifest, null, 2)}\n` }],
    builtAt,
  }
}
