import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { studioWorkflowIdentity, type ManagedProcess } from '../../src/domain/process-catalog.js'
import { studioDraftRequestSchema } from '../../src/domain/studio-draft.js'
import type { BlueprintStore } from '../store.js'
import { signInKey, type StudioConnection } from './connection.js'
import { canonicalArtifactJson } from '../../src/domain/capabilities.js'
import { runRehearsal, pendingAttempt, type Runner, type RunTarget } from './approval-run.js'
import { unwrapMcpEnvelope } from './contract.js'
import type { approvalPreview } from './approval-preview.js'

export const previewRequest = studioDraftRequestSchema.extend({
  environment: z.guid(),
  signInKey: z.string().regex(/^[a-f0-9]{32}$/),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
})
export type PreviewRequest = z.infer<typeof previewRequest>
type Flow = ReturnType<typeof approvalPreview>
type Ticket = { name: string; input: PreviewRequest; digest: string; expires: number }

function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Recheck the saved Teams rehearsal in Studio.')
}
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const save = (file: string, data: unknown) =>
  writeFileSync(file, JSON.stringify(data), { flag: 'wx', flush: true })
const load = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const creation = z.object({ workflowId: z.guid(), revision: z.string().min(1).max(160) })
const receipt = creation.extend({
  name: z.string(),
  source: z.number().int().positive(),
  identity: z.string(),
  digest: z.string(),
})
const strip = (value: object) => ({ ...value, metadata: undefined })
const fingerprint = (flow: { connections: unknown; definition: object }) =>
  digest(canonicalArtifactJson(JSON.parse(JSON.stringify([flow.connections, strip(flow.definition)]))))

export class ApprovalDrafts {
  private pending = new Map<string, Ticket>()
  private active = false
  private closing = false
  constructor(
    private directory: string,
    private store: BlueprintStore,
    private c: StudioConnection,
    private runner?: Runner,
  ) {}
  private tests = new Map<string, { input: PreviewRequest; target: RunTarget; expires: number }>()

  async drain() {
    this.closing = true
    while (this.active) await new Promise((resolve) => setTimeout(resolve, 100))
  }

  private path(input: PreviewRequest, process: ManagedProcess) {
    return join(
      this.directory,
      digest([input.environment.toLowerCase(), process.id, process.blueprintId, input.blueprintVersion]),
    )
  }

  private current(input: PreviewRequest) {
    const process = this.store.getProcess(input.processId)
    check(
      process &&
        process.version === input.processVersion &&
        this.store.getBlueprint(process.blueprintId)?.version === input.blueprintVersion,
    )
    return process
  }

  private async owner(input: PreviewRequest) {
    const who = await this.c.identity()
    check(who.account && who.tenantId && signInKey(who) === input.signInKey)
    return digest([who.account.toLowerCase(), who.tenantId.toLowerCase()])
  }

  async offer(input: PreviewRequest, flow: Flow) {
    const process = this.current(input)
    const file = this.path(input, process)
    if (existsSync(file)) {
      if (!existsSync(file + '.verified')) return { state: 'uncertain' }
      const saved = receipt.parse(load(file + '.verified'))
      const link = process.workflows.find((w) => {
        const ref = studioWorkflowIdentity(w.url)
        return (
          ref?.workflowId === saved.workflowId.toLowerCase() &&
          ref.environmentId === input.environment.toLowerCase() &&
          w.blueprintVersion === input.blueprintVersion &&
          w.name === saved.name
        )
      })
      if (!link) return { state: 'uncertain' }
      const original = this.store.getProcessRevision(process.id, saved.source)?.snapshot
      const linked = this.store.getProcessRevision(process.id, saved.source + 1)?.snapshot
      check(
        original?.blueprintId === process.blueprintId &&
          linked &&
          isDeepStrictEqual(linked, {
            ...original,
            version: saved.source + 1,
            workflows: [...original.workflows, link],
          }),
      )
      return this.c.runExclusive(async () => {
        check((await this.owner(input)) === saved.identity)
        const data = await this.inspection(input, saved, link.url, flow.connections)
        const target = {
          file,
          workflowId: saved.workflowId,
          revision: data.revision,
          environment: input.environment,
          blueprintId: process.blueprintId,
          blueprintVersion: input.blueprintVersion,
          name: saved.name,
          signInKey: input.signInKey,
          url: link.url,
          agentKey: Object.keys(flow.definition.actions)[0],
          invoice:'Compare_invoice_price' in flow.definition.actions,
        }
        // The test uses the previously verified binding, never a replacement discovered later.
        check(saved.digest && target.agentKey)
        const attempt = pendingAttempt(file)
        const key = randomUUID()
        for (const [id, item] of this.tests)
          if (item.expires <= Date.now() || item.target.file === file) this.tests.delete(id)
        const allowed =
          this.runner && (attempt.pending || (process.version === saved.source + 1 && data.state === 'Draft'))
        if (allowed) this.tests.set(key, { input, target, expires: Date.now() + 600000 })
        return {
          state: 'linked',
          name: saved.name,
          source: saved.source,
          url: link.url,
          live: data.state,
          revision: data.revision,
          pending: attempt.pending,
          outcome: attempt.last,
          key: allowed ? key : undefined,
        }
      })
    }
    if (process.workflows.length >= 30 || this.closing) return { state: 'unavailable' }
    for (const [key, t] of this.pending)
      if (t.expires <= Date.now() || t.input.processId === process.id) this.pending.delete(key)
    const key = randomUUID()
    this.pending.set(key, {
      name: flow.displayName,
      input,
      digest: fingerprint(flow),
      expires: Date.now() + 600000,
    })
    return { state: 'ready', name: flow.displayName, key }
  }

  async test(input: PreviewRequest, key: string, revision: string, recover: boolean) {
    const ticket = this.tests.get(key)
    check(
      !this.active &&
        !this.closing &&
        ticket &&
        this.runner &&
        ticket.expires > Date.now() &&
        ticket.target.revision === revision &&
        isDeepStrictEqual(ticket.input, input),
    )
    this.tests.delete(key)
    this.active = true
    try {
      const t = ticket.target
      const saved = receipt.parse(load(t.file + '.verified'))
      const guard = async () => {
        check((await this.owner(input)) === saved.identity)
        return this.inspection(input, saved, t.url)
      }
      const current = () => {
        check(!this.closing && ticket.expires > Date.now())
        this.current(input)
      }
      return await runRehearsal(this.c, this.store, this.runner, t, guard, current, recover)
    } finally {
      this.active = false
    }
  }

  private async inspection(
    input: PreviewRequest,
    saved: z.infer<typeof receipt>,
    url: string,
    connections?: Flow['connections'],
  ) {
    const s = await this.c.status()
    check(
      s.ready &&
        s.signInKey === input.signInKey &&
        s.environment?.id === input.environment &&
        s.environment.type?.toLowerCase() === 'sandbox',
    )
    const read = async (action: string) => {
      const result = await this.c.callOnlineTool(
        'manage_workflows',
        {
          action,
          parameters: { workflowId: saved.workflowId },
          responseMode: 'inline',
        },
        { timeoutMs: 60000 },
      )
      const body = unwrapMcpEnvelope(result.json)
      check(!result.isError && !body.failed)
      return body.payload
    }
    await this.c.clearReadCache()
    const back = creation
      .extend({
        displayName: z.string(),
        environmentId: z.string(),
        editUrl: z.string(),
        definition: z.record(z.string(), z.unknown()),
        connections: z.unknown(),
      })
      .parse(await read('get_definition'))
    check(
      back.workflowId === saved.workflowId &&
        back.environmentId === input.environment &&
        back.displayName === saved.name &&
        back.editUrl === url &&
        (!connections || isDeepStrictEqual(connections, back.connections)) &&
        fingerprint(back) === saved.digest,
    )
    const { summary } = z
      .object({
        summary: z.object({
          state: z.enum(['Draft', 'Activated']),
          workflowId: z.string(),
          displayName: z.string(),
        }),
      })
      .parse(await read('get_summary'))
    check(summary.workflowId === back.workflowId && summary.displayName === saved.name)
    return { state: summary.state, revision: back.revision }
  }

  async create(input: PreviewRequest, key: string, name: string, revalidate: () => Promise<Flow>) {
    const ticket = this.pending.get(key)
    check(
      !this.active &&
        !this.closing &&
        ticket &&
        ticket.name === name &&
        isDeepStrictEqual(input, ticket.input) &&
        ticket.expires > Date.now(),
    )
    this.pending.delete(key)
    this.active = true
    try {
      const process = this.current(input)
      const file = this.path(input, process)
      check(!existsSync(file))
      const flow = await revalidate()
      check(flow.displayName === name && fingerprint(flow) === ticket.digest)
      return await this.c.runExclusive(async () => {
        const guard = async () => {
          const s = await this.c.status()
          check(
            s.ready &&
              s.environment?.type?.toLowerCase() === 'sandbox' &&
              s.environment.id === input.environment &&
              s.signInKey === input.signInKey &&
              s.account?.toLowerCase() ===
                flow.definition.actions.Manager_review.inputs.parameters['body/body/recipient/to'],
          )
          this.current(input)
        }
        const call = async (action: string, parameters: object) => {
          const response = await this.c.callOnlineTool(
            'manage_workflows',
            { action, parameters, responseMode: 'inline' },
            { timeoutMs: 90000 },
          )
          const result = unwrapMcpEnvelope(response.json)
          check(!response.isError && !result.failed)
          return result.payload
        }
        await this.c.clearReadCache()
        await guard()
        check(!this.closing && !this.c.uncertainWrite && ticket.expires > Date.now())
        mkdirSync(this.directory, { recursive: true })
        const intent = {
          source: process.version,
          identity: await this.owner(input),
          digest: ticket.digest,
          name,
        }
        await guard()
        check(!this.closing && ticket.expires > Date.now())
        save(file, intent)
        const created = creation.parse(await call('create', flow))
        save(file + '.created', created)
        await this.c.clearReadCache()
        const scope = { workflowId: created.workflowId }
        const back = creation
          .extend({
            displayName: z.string(),
            environmentId: z.string(),
            editUrl: z.string(),
            definition: z.record(z.string(), z.unknown()),
            connections: z.unknown(),
          })
          .parse(await call('get_definition', scope))
        const identity = studioWorkflowIdentity(back.editUrl)
        check(
          identity?.environmentId === input.environment.toLowerCase() &&
            identity.workflowId === created.workflowId.toLowerCase() &&
            back.environmentId === input.environment &&
            back.workflowId === created.workflowId &&
            back.revision === created.revision &&
            back.displayName === name &&
            isDeepStrictEqual(back.connections, flow.connections) &&
            isDeepStrictEqual(strip(back.definition), strip(flow.definition)),
        )
        const { summary } = z
          .object({
            summary: z.object({ state: z.literal('Draft'), workflowId: z.string(), displayName: z.string() }),
          })
          .parse(await call('get_summary', scope))
        check(summary.workflowId === created.workflowId && summary.displayName === name)
        await guard()
        const updated = this.store.saveProcess({
          ...process,
          workflows: [
            ...process.workflows,
            {
              name,
              url: back.editUrl,
              blueprintVersion: input.blueprintVersion,
              lifecycle: 'draft',
              verification: 'user-linked',
              linkedAt: new Date().toISOString(),
            },
          ],
        })
        save(file + '.verified', { ...intent, ...created })
        return updated
      })
    } finally {
      this.active = false
    }
  }
}
