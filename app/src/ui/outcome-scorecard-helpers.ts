import type { Blueprint } from '../domain/contracts'
import { canonicalDecisionJson, decisionContextSchema, hashDecisionValue, type DecisionContext } from '../domain/decision-lab'
import { outcomePlanHistorySchema, outcomePlanRevisionSchema, outcomePlanSchema, type OutcomePlan, type OutcomePlanHistory, type OutcomePlanRevision, type OutcomePlanSave, type OutcomePreview } from '../domain/outcomes'
import type { ManagedProcess } from '../domain/process-catalog'
import { requestJson } from './workbench'

export { formatOutcomeValue } from '../domain/outcome-visuals'

export type OutcomeSession = {
  plan: OutcomePlan
  changed: boolean
  baseVersion?: number
  savedRevision?: OutcomePlanRevision
  pendingSave?: OutcomePlanSave
  file?: { name: string; content: string }
  preview?: OutcomePreview
}

export function hasOutcomePlanChanges(session?: OutcomeSession): boolean {
  if (!session) return false
  if (!session.savedRevision) return session.changed
  const plan = outcomePlanSchema.safeParse(session.plan)
  return !plan.success || canonicalDecisionJson(plan.data) !== canonicalDecisionJson(session.savedRevision.plan)
}

export async function matchedOutcomeContext(input: unknown, process: ManagedProcess, blueprint: Blueprint): Promise<DecisionContext> {
  const context = decisionContextSchema.parse(input)
  if (context.workspaceId !== 'local' || context.variantId || context.processId !== process.id || context.processRevision.version !== process.version
    || context.blueprintRevision.blueprintId !== blueprint.id || context.blueprintRevision.version !== blueprint.version || process.blueprintId !== blueprint.id) {
    throw new Error('The requested process and blueprint revisions are no longer current. No revision was substituted.')
  }
  const [processHash, blueprintHash] = await Promise.all([hashDecisionValue(process), hashDecisionValue(blueprint)])
  if (context.processRevision.contentHash !== processHash || context.blueprintRevision.contentHash !== blueprintHash) throw new Error('The selected snapshots differ from the saved revisions. Save or reload the process and blueprint before analysis.')
  return context
}

export async function validateOutcomeRevision(input: unknown, context: DecisionContext): Promise<OutcomePlanRevision> {
  const revision = outcomePlanRevisionSchema.parse(input)
  const { recordHash, ...record } = revision
  if (canonicalDecisionJson(revision.plan.context) !== canonicalDecisionJson(context) || revision.planHash !== await hashDecisionValue(revision.plan)
    || recordHash !== await hashDecisionValue(record)) throw new Error('Saved measurement revision failed identity or integrity validation.')
  return revision
}

export async function validateOutcomeHistory(input: unknown, context: DecisionContext, offset = 0): Promise<OutcomePlanHistory> {
  const history = outcomePlanHistorySchema.parse(input)
  if (canonicalDecisionJson(history.context) !== canonicalDecisionJson(context) || history.currentVersion !== (history.current?.version ?? 0)
    || history.page.total !== history.currentVersion || history.page.offset !== offset || history.page.limit !== 10
    || history.revisions.length !== Math.min(10, Math.max(0, history.page.total - offset))
    || history.page.hasMore !== (offset + history.revisions.length < history.page.total)
    || history.revisions.some((revision, index) => revision.version !== history.currentVersion - offset - index)) throw new Error('The saved plan history is incomplete or does not match this context.')
  await Promise.all([...(history.current ? [history.current] : []), ...history.revisions].map(revision => validateOutcomeRevision(revision, context)))
  return history
}

export async function loadOutcomePlanHistory(process: ManagedProcess, blueprint: Blueprint, signal?: AbortSignal, offset = 0): Promise<OutcomePlanHistory> {
  const query = new URLSearchParams({ processVersion: String(process.version), blueprintVersion: String(blueprint.version), limit: '10', offset: String(offset) })
  const history = outcomePlanHistorySchema.parse(await requestJson<unknown>(`/api/processes/${encodeURIComponent(process.id)}/outcome-plans?${query}`, { signal, cache: 'no-store' }))
  const context = await matchedOutcomeContext(history.context, process, blueprint)
  return validateOutcomeHistory(history, context, offset)
}
