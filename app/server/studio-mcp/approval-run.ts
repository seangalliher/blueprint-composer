import { invoiceRehearsal } from './catalog-invoice.js'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { z } from 'zod'
import { createExactScopeApproval } from '../../src/domain/service-evaluation.js'
import type { BlueprintStore } from '../store.js'
import type { StudioConnection } from './connection.js'
import { unwrapMcpEnvelope, assertUsedToolsUnchanged, type ContractSnapshot } from './contract.js'
import { StudioMcpEvaluator } from './evaluate.js'
import { StudioMcpPublisher } from './publish.js'
import { requireCompletePage } from './guided.js'

export interface Runner {
  open: () => StudioConnection
  baseline: () => Promise<ContractSnapshot | undefined>
}
export interface RunTarget {
  file: string
  workflowId: string
  revision: string
  environment: string
  blueprintId: string
  blueprintVersion: number
  name: string
  signInKey: string
  url: string
  agentKey: string
  invoice: boolean
}

const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const save = (path: string, data: unknown) =>
  writeFileSync(path, JSON.stringify(data), { flag: 'wx', flush: true })
const prior = z.object({
  runId: z.string().min(1),
  result: z.enum(['owner', 'brief', 'revision', 'inconclusive']),
})
export function pendingAttempt(path: string) {
  const previous: string[] = []
  let last
  let file = path + '.test-1'
  while (existsSync(file + '.done')) {
    const record = prior.parse(read(file + '.done'))
    previous.push(record.runId)
    last = record.result
    file = path + '.test-' + (previous.length + 1)
  }
  return { file, previous, last, pending: existsSync(file) }
}
function ensure(value: unknown): asserts value {
  if (!value) throw Error('Check the Teams rehearsal in Studio before continuing.')
}
type Action = { actionName: string; status: string }
export function approvalOutcome(actions: Action[], agentKey: string, invoice = false) {
  const matches = (key: string, status = 'Succeeded') => {
    const found = actions.filter((a) => a.actionName === key)
    return found.length === 1 && found[0].status === status
  }
  if (matches(agentKey) && matches('Manager_review') && matches('Approval_result')) {
    if (
      invoice &&
      (!matches('Check_supplied_records') ||
        !matches('Evidence_checked') ||
        !matches('Compare_invoice_price') ||
        !matches('Unsupported_case', 'Skipped') ||
        !matches('Price_exception') ||
        !matches('Within_tolerance', 'Skipped'))
    )
      return 'inconclusive'
    const positive = invoice ? 'Brief_reviewed' : 'Pending_owner_review'
    if (matches(positive) && matches('Revision_required', 'Skipped')) return invoice ? 'brief' : 'owner'
    if (matches('Revision_required') && matches(positive, 'Skipped')) return 'revision'
  }
  return 'inconclusive'
}

export async function runRehearsal(
  c: StudioConnection,
  store: BlueprintStore,
  runner: Runner,
  t: RunTarget,
  inspect: () => Promise<{ state: string; revision: string }>,
  current: () => void,
  recover: boolean,
) {
  const { workflowId, environment: environmentId } = t
  const { file, previous, pending } = pendingAttempt(t.file)
  ensure(pending === recover)
  const baseline = await runner.baseline()
  ensure(baseline)
  const guard = async () => {
    const s = await c.status()
    ensure(
      s.ready &&
        s.environment?.id === environmentId &&
        s.environment.type?.toLowerCase() === 'sandbox' &&
        s.signInKey === t.signInKey,
    )
    assertUsedToolsUnchanged(baseline.onlineTools, await c.onlineToolDescriptors(), ['manage_workflows'])
    await c.clearReadCache()
  }
  async function call(action: 'list_runs' | 'list_run_actions' | 'set_enabled', more: object = {}) {
    await guard()
    const r = await c.callOnlineTool(
      'manage_workflows',
      { action, parameters: { workflowId, ...more }, responseMode: 'inline' },
      { timeoutMs: 30000 },
    )
    const data = unwrapMcpEnvelope(r.json)
    ensure(!r.isError && !data.failed)
    requireCompletePage(r.json)
    requireCompletePage(data.payload)
    return data.payload
  }
  const identity = z.object({
    environmentId: z
      .string()
      .refine((s) => s.toLowerCase() === environmentId.toLowerCase())
      .optional(),
    workflowId: z
      .string()
      .refine((s) => s.toLowerCase() === workflowId.toLowerCase())
      .optional(),
  })
  const history = async () => {
    const data = await call('list_runs')
    const { items } = identity
      .extend({ items: z.array(identity.extend({ runId: z.string().min(1), status: z.string() })) })
      .parse(data)
    ensure(
      new Set(items.map((i) => i.runId)).size === items.length &&
        previous.every((id) => items.some((i) => i.runId === id)),
    )
    return items.filter((i) => !previous.includes(i.runId))
  }
  const scope = {
    workflowId,
    expectedEnvironmentId: environmentId,
    expectedRevision: t.revision,
    blueprintId: t.blueprintId,
    blueprintVersion: t.blueprintVersion,
  }
  const approve = (operation: 'publish-workflow' | 'run-workflow-test') =>
    createExactScopeApproval(
      {
        operation,
        workflowId,
        environmentId,
        serviceRevision: scope.expectedRevision,
        blueprintId: t.blueprintId,
        blueprintVersion: t.blueprintVersion,
        id: randomUUID(),
        approvedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 180000).toISOString(),
        note: 'One synthetic self-addressed Teams rehearsal with deactivation.',
      },
      (s) => createHash('sha256').update(s).digest('hex'),
    )
  const disable = () =>
    c.runExclusive(async () => {
      await guard()
      const live = await inspect()
      if (live.state === 'Activated') {
        await call('set_enabled', { enabled: false }).catch(() => undefined)
        for (let n = 0; n < 8; n++) {
          if ((await inspect()).state === 'Draft') return
          await pause(1000)
        }
        throw Error('Deactivation not verified')
      }
      ensure(live.state === 'Draft')
    })
  if (!recover) {
    const isolated = runner.open()
    try {
      const identity = await isolated.status()
      ensure(identity.signInKey === t.signInKey)
      if (identity.environment?.id !== environmentId)
        await isolated.selectEnvironment(environmentId, undefined, t.signInKey)
      const ready = await isolated.status()
      ensure(
        ready.ready &&
          ready.signInKey === t.signInKey &&
          ready.environment?.id === environmentId &&
          ready.environment.type?.toLowerCase() === 'sandbox',
      )
      await c.runExclusive(async () => {
        await guard()
        const live = await inspect()
        ensure(live.state === 'Draft' && live.revision === t.revision && !c.uncertainWrite)
        ensure((await history()).length === 0)
        current()
        save(file, { workflowId, revision: t.revision })
      })
      try {
        const publisher = new StudioMcpPublisher(c, runner.baseline, undefined, store)
        const result = await publisher.publishApproved(
          { ...scope, beforeDispatch: current },
          approve('publish-workflow'),
        )
        ensure(
          result.status === 'published' &&
            result.state === 'Activated' &&
            result.revision &&
            result.workflowId === workflowId &&
            result.environmentId === environmentId,
        )
        scope.expectedRevision = result.revision
        await c.runExclusive(async () => {
          const live = await inspect()
          ensure(
            live.state === 'Activated' && live.revision === result.revision && (await history()).length === 0,
          )
        })
        current()
        save(file + '.submitted', { revision: result.revision })
        const evaluator = new StudioMcpEvaluator(isolated, runner.baseline, undefined, store)
        const start = await evaluator
          .executeApprovedTestRun(
            {
              ...scope,
              triggerInputs: {
                caseDetails: t.invoice
                  ? invoiceRehearsal
                  : 'Synthetic rehearsal. The clerk checked the evidence. Explain the handoff only. No business transaction.',
              },
            },
            approve('run-workflow-test'),
          )
          .catch(() => undefined)
        if (start?.runId) {
          save(file + '.matched', {
            runId: start.runId,
            valid:
              start.status === 'matched' &&
              start.workflowId === workflowId &&
              start.environmentId === environmentId &&
              (!start.executedRevision || start.executedRevision === result.revision),
          })
        }
      } finally {
        await disable()
      }
    } finally {
      await isolated.close()
    }
  } else {
    ensure(read(file).workflowId === workflowId)
    await disable()
  }
  return c.runExclusive(async () => {
    const live = await inspect()
    ensure(live.state === 'Draft')
    const fresh = await history()
    if (fresh.length !== 1 || !existsSync(file + '.submitted'))
      return { disabled: true, result: 'unresolved' }
    const run = fresh[0]
    const matched = existsSync(file + '.matched') ? read(file + '.matched') : undefined
    if (matched && (!matched.valid || matched.runId !== run.runId))
      return { disabled: true, result: 'unresolved' }
    if (!['Succeeded', 'Failed', 'Cancelled', 'Canceled', 'TimedOut'].includes(run.status))
      return { disabled: true, result: 'waiting' }
    const runId = z.literal(run.runId)
    const { actions } = identity
      .extend({
        runId: runId.optional(),
        actions: z.array(
          identity.extend({
            runId: runId.optional(),
            actionName: z.string(),
            status: z.string(),
          }),
        ),
      })
      .parse(await call('list_run_actions', { runId: run.runId }))
    const result =
      run.status === 'Succeeded' ? approvalOutcome(actions, t.agentKey, t.invoice) : 'inconclusive'
    new StudioMcpEvaluator(c, runner.baseline, undefined, store).reconcileUncertainTestStart(
      environmentId,
      workflowId,
    )
    save(file + '.done', { runId: run.runId, result, matched: !!matched })
    return { disabled: true, result, matched: !!matched }
  })
}
