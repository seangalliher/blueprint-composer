import { z } from 'zod'
import type { Blueprint } from './contracts'
import type { Collection } from './collections'
import type { ManagedProcess } from './process-catalog'
const slug = 'vendor-invoice-three-way-match-status'
const commit = '0ded78cfcc8f0f40010591ca5448ee7ef6437dd9'
export const recipe = {
  slug,
  title: 'Vendor Invoice Three-Way Match Status Report',
  version: '1.0.0',
  author: 'Sean Galliher',
  license: 'CC BY 4.0',
  terms: 'https://creativecommons.org/licenses/by/4.0/',
  url: 'https://coworkcookbook.com/recipes/' + slug,
  commit,
  source: 'https://github.com/seangalliher/Coworkcookbook/tree/' + commit + '/recipes/source-to-pay/' + slug,
  changes:
    'Adapted to one invoice and an evidence-only response. Omits the Excel workbook, OneDrive save and email draft.',
  originalSkills: ['Dynamics 365 ERP apps · vendor-invoice-query', 'Excel', 'Email'],
}
export const tools = ['Dynamics 365 ERP apps', 'Business apps (preview) · Work IQ'] as const
export const fields = ['company', 'invoice', 'order', 'response', 'reviewer'] as const
const token = z
  .string()
  .trim()
  .regex(/^[a-zA-Z][a-zA-Z0-9_.]{0,79}$/)
export const config = z.strictObject({
  step: z.string().min(1).max(200),
  plugin: z.enum(tools),
  company: token,
  invoice: token,
  order: token,
  response: token,
  reviewer: z.string().trim().min(1).max(160),
  instructions: z.string().trim().min(1).max(3000),
  credits: z.number().min(0).max(100000),
  price: z.number().min(0).max(1000),
  attempts: z.int().min(1).max(10),
})
export type Config = z.infer<typeof config>
export function invoiceTargets(b: Blueprint, c?: Collection) {
  const selected = b.sources.find((s) => s.id === 'cookbook-options')?.text.split('\n')
  const mapped = c?.id === 'vendor-invoice-exceptions' ? c.assets.businessSkill.readStep : 'invoice-evidence'
  const invoice =
    b.nodes.some((n) => n.id === mapped && n.kind === 'read') &&
    b.nodes.some((n) => n.id === (c?.assets.agent.agentStep ?? 'invoice-explain') && n.kind === 'agent')
  if (!invoice && !(b.bpc?.bpcSequenceId === '75.50.020.000' && selected?.includes(slug))) return []
  return b.nodes.filter((n) => n.kind === 'read' || n.kind === 'agent')
}
export const initialTask = (step: string, reviewer: string): Config => ({
  step,
  reviewer,
  plugin: tools[0],
  company: 'Trigger.Company',
  invoice: 'Trigger.Invoice',
  order: 'Trigger.PurchaseOrder',
  response: 'Review.Evidence',
  credits: 50,
  price: 0.01,
  attempts: 1,
  instructions:
    'Compare invoice lines with the order and product receipts. Report invoiced, ordered and received quantities, price differences, currency, record references and unresolved discrepancies. Flag missing evidence for investigation.',
})
export function buildTask(raw: Config, p: ManagedProcess, b: Blueprint, c?: Collection) {
  const v = config.parse(raw)
  if (new Set([v.company, v.invoice, v.order, v.response].map((t) => t.toLowerCase())).size !== 4)
    throw Error('Use distinct mappings')
  const target = invoiceTargets(b, c).find((t) => t.id === v.step)
  if (!target || p.blueprintId !== b.id) throw Error('Review current scope')
  const reachable = new Set([target.id])
  for (const id of reachable) {
    const node = b.nodes.find((t) => t.id === id)
    if (!node || ['approval', 'end', 'action'].includes(node.kind)) continue
    for (const e of b.edges) if (e.from === id) reachable.add(e.to)
  }
  const gate = b.nodes.find(
    (t) => t.kind === 'approval' && reachable.has(t.id) && (!c || t.id === c.assets.workflow.reviewStep),
  )
  if (!gate) throw Error('Missing human review')
  const prompt = [
    'Use ' + v.plugin + ' with read-only access. Investigate one invoice only.',
    'Company {{' + v.company + '}} · Invoice {{' + v.invoice + '}} · Purchase order {{' + v.order + '}}.',
    v.instructions,
    'Return the evidence in the response. If the scope, permissions or records are incomplete, stop and explain the gap. Do not change records, authorize a transaction, send messages or create files.',
  ].join('\n')
  return {
    recipe,
    process: p.id,
    processVersion: p.version,
    blueprint: b.id,
    revision: b.version,
    step: target.id,
    label: target.label,
    gate: gate.id,
    config: v,
    prompt,
    reviewer: v.reviewer,
    output: 'Response → ' + v.response,
    usd: v.attempts * v.credits * v.price,
    mode: 'manual-designer-handoff' as const,
  }
}
export type Handoff = ReturnType<typeof buildTask>
export function rehearse(v: Config, receipt: number | null) {
  return {
    inputs: { [v.company]: 'DEMO', [v.invoice]: 'INV-042', [v.order]: 'PO-017' },
    output: {
      [v.response]:
        receipt === null
          ? 'Missing receipt. Stop and ask Receiving for evidence.'
          : '10 ordered · 10 invoiced · ' +
            receipt +
            ' received · ' +
            (10 - receipt) +
            ' short. Hold for ' +
            v.reviewer +
            '.',
    },
  }
}
export function copyText(h: Handoff) {
  const r = h.recipe
  return [
    'Design only · ' + h.label + ' (' + h.step + ')',
    h.process + ' v' + h.processVersion + ' / ' + h.blueprint + ' v' + h.revision,
    'Studio → Copilot → Run a Cowork task. Leave Task empty. Replace each placeholder with dynamic content.',
    'Task instructions',
    h.prompt,
    h.output + ' · Human review by ' + h.reviewer + ' at ' + h.gate,
    'If missing or rejected, return to investigation. No automatic retries or writes.',
    'Illustrative credit cost USD ' + h.usd.toFixed(2) + ' for ' + h.config.attempts + ' attempt(s).',
    r.title + ' v' + r.version + ' by ' + r.author + ' · ' + r.license,
    r.url,
    r.source,
    r.terms,
    r.changes,
  ].join('\n\n')
}
