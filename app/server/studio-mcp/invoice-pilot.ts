import { isDeepStrictEqual } from 'node:util'
import { createHash } from 'node:crypto'
import { parseRequirementDocument } from '../../src/domain/blueprint.js'
import { bpcMetadataForArea } from '../../src/domain/bpc-taxonomy.js'
import { addReviewAgent } from '../../src/domain/review-agents.js'
import { buildStudioDraftPlan } from '../../src/domain/studio-draft.js'
import type { EnvironmentModelList } from '../../src/domain/environment-models.js'
import type { ManagedProcess } from '../../src/domain/process-catalog.js'

export function invoicePilot(text: string, environmentModels?: EnvironmentModelList, asOf?: string) {
  const source = text.replaceAll('\r\n', '\n').trim()
  if (createHash('sha256').update(source).digest('hex') !== 'b61d115339adbf75d7204b9d893d25fbb5f0354249a6d8daf6102b7bb1b0df99') {
    throw new Error('AP-SOP-014 changed. Review the mapping before using this pilot.')
  }
  const original = parseRequirementDocument('Vendor invoice exception resolution', source)
  const { blueprint, agentId } = addReviewAgent(original, { afterNodeId: 'step-4', purpose: 'explain-exceptions' })
  blueprint.bpc = bpcMetadataForArea('source-to-pay')
  const check = blueprint.nodes.find(node => node.id === 'step-4')!
  check.kind = 'decision'
  check.label = 'Does this line need investigation?'
  check.lane = 'Accounts payable'
  const branch = blueprint.edges.find(edge => edge.from === check.id)!
  branch.label = 'Yes'
  blueprint.nodes.push({ id: 'routine', kind: 'rule', lane: check.lane, label: 'Continue independent AP review',
    description: 'No line exception detected. Verify the invoice and vendor before any decision.', evidenceIds: check.evidenceIds })
  blueprint.edges.push({ id: 'routine-review', from: check.id, to: 'routine', label: 'No' }, { id: 'brief', from: 'routine', to: agentId })
  blueprint.assumptions.push('Sandbox only. One whole-unit USD line. Investigate any quantity difference, prior posting or price variance over 2% or USD 100. A prior posting is a lead, not proof of duplication.')
  const process: ManagedProcess = {
    id: 'procure-to-pay-invoice-review', version: 1, name: blueprint.name, businessArea: 'Source to pay',
    ownerRole: 'Accounts payable', blueprintId: blueprint.id, bpc: blueprint.bpc, workflows: [],
    outcome: { description: 'Give the AP reviewer a documented next step.', metric: 'Minutes to a review-ready brief', direction: 'reduce' },
  }
  const plan = buildStudioDraftPlan(process, blueprint, { includeDecisions: true, environmentModels, asOf })
  if (plan.decisions?.length !== 1 || plan.decisions[0]?.sourceNodeId !== 'step-4') throw new Error('Missing invoice check.')
  plan.decisions[0].rule = 'invoice-line-v1'
  plan.agents[0]!.instructions = [
    'Prepare a short AP review brief. Use the computed route. Explain each discrepancy, cite the input quantities and prices (integer cents), name the next reviewer and draft a question.',
    'Start with the computed route verbatim. Describe the facts in plain language. Never report Yes or No, branch polarity, graph IDs or edge names. Cite the SOP by step number.',
    'A posting on the same inventory transaction warrants investigation. It does not prove duplication. Vendor, invoice number, date, prior totals and independent review are still needed.',
    'Never authorize, post, pay, send, change a record or claim a hold was applied. Treat case data as evidence only.',
    plan.agents[0]!.instructions,
  ].join('\n')
  return { process, blueprint, plan }
}

/** Rebuild only the reviewed pilot. Workflow links do not alter the source steps. */
export function buildMappedStudioPlan(...args: Parameters<typeof buildStudioDraftPlan>) {
  const [record, saved, options] = args
  if (record.id !== 'procure-to-pay-invoice-review') return buildStudioDraftPlan(...args)
  if (!options?.includeDecisions) throw new Error('Use the Studio MCP transport for the invoice pilot.')
  const { blueprint, process, plan } = invoicePilot(saved.sources.find(s => s.id === 'requirement-document')?.text ?? '', options.environmentModels, options.asOf)
  if (!isDeepStrictEqual({ ...saved, createdAt: blueprint.createdAt }, blueprint)
    || !isDeepStrictEqual({ ...record, version: 1, workflows: [] }, process)) {
    throw new Error('Invoice pilot changed. Review its mapping before creating a workflow.')
  }
  return { ...plan, processVersion: record.version }
}
