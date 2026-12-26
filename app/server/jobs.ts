import { randomUUID } from 'node:crypto'
import type { Blueprint, GenerationJob, GenerationRequest } from '../src/domain/contracts.js'
import { CLEANUP_DEADLINE_MS, JOB_DEADLINE_MS, MAX_PENDING_JOBS } from './config.js'
import { abortable, checkAbort, settlesWithin } from './deadline.js'
import { ApiError, safeError, type ErrorCode } from './errors.js'
import { NATIVE_STAGES, type BlueprintGenerator } from './generator.js'
import { BlueprintStore } from './store.js'
import { blueprintSchema, hasUnsafeNarrative, MAX_JSON_BYTES } from './validation.js'

export type DomainValidator = (input: unknown) => { valid: boolean; errors: unknown }

export function finalizeNativeBlueprint(output: unknown, request: GenerationRequest, validateDomain: DomainValidator): Blueprint {
  if (typeof output !== 'object' || output === null || Array.isArray(output)) throw new ApiError('NATIVE_OUTPUT_INVALID')
  const parsed = blueprintSchema.safeParse({
    ...output,
    ...('nodes' in output && Array.isArray(output.nodes) ? { nodes: output.nodes.map((node: unknown) => {
      if (typeof node !== 'object' || node === null || Array.isArray(node)) return node
      const { agentModel: _untrustedSelection, startPlan: _untrustedStart, ...sourceNode } = node as Record<string, unknown>
      return sourceNode
    }) } : {}),
    id: `blueprint-${randomUUID()}`,
    name: request.name,
    domain: request.domain,
    createdAt: new Date().toISOString(),
    version: 1,
    generator: 'copilot-studio',
    reviewStatus: 'draft',
    sources: structuredClone(request.documents),
  })
  if (!parsed.success) throw new ApiError('NATIVE_OUTPUT_INVALID')
  const blueprint = parsed.data
  try {
    if (Buffer.byteLength(JSON.stringify(blueprint), 'utf8') > MAX_JSON_BYTES
      || hasUnsafeNarrative(blueprint)
      || blueprint.nodes.some((node) => node.evidenceIds.length === 0)
      || !validateDomain(blueprint).valid) {
      throw new ApiError('NATIVE_OUTPUT_INVALID')
    }
  } catch {
    throw new ApiError('NATIVE_OUTPUT_INVALID')
  }
  return blueprint
}

interface WorkerLimits {
  maxPending?: number
  deadlineMs?: number
  cleanupMs?: number
}

export class GenerationWorker {
  private readonly pending: string[] = []
  private readonly maxPending: number
  private readonly deadlineMs: number
  private readonly cleanupMs: number
  private pumping = false
  private closed = false
  private blocked = false
  private currentController: AbortController | undefined
  private idlePromise: Promise<void> = Promise.resolve()

  constructor(
    private readonly store: BlueprintStore,
    private readonly generator: BlueprintGenerator | undefined,
    private readonly validateDomain: DomainValidator,
    limits: WorkerLimits = {},
  ) {
    this.maxPending = limits.maxPending ?? MAX_PENDING_JOBS
    this.deadlineMs = limits.deadlineMs ?? JOB_DEADLINE_MS
    this.cleanupMs = limits.cleanupMs ?? CLEANUP_DEADLINE_MS
  }

  get available(): boolean {
    return Boolean(this.generator) && !this.closed && !this.blocked
  }

  enqueue(request: GenerationRequest): GenerationJob {
    if (!this.generator) throw new ApiError('GENERATOR_NOT_CONFIGURED')
    if (!this.available) throw new ApiError('WORKER_UNAVAILABLE')
    if (this.store.pendingCount() >= this.maxPending) throw new ApiError('QUEUE_FULL')
    const job = this.store.createJob(request)
    this.pending.push(job.id)
    this.kick()
    return job
  }

  private failPending(code: ErrorCode): void {
    for (const id of this.pending.splice(0)) this.store.failJob(id, code)
  }

  private kick(): void {
    if (this.pumping) return
    this.pumping = true
    this.idlePromise = Promise.resolve().then(async () => {
      while (!this.closed && !this.blocked && this.pending.length) {
        const id = this.pending.shift()!
        try {
          await this.execute(id)
        } catch {
          this.blocked = true
          this.store.failJob(id, 'INTERNAL_ERROR')
          this.failPending('WORKER_UNAVAILABLE')
        }
      }
    }).catch(() => {
      this.blocked = true
    }).finally(() => {
      this.pumping = false
    })
  }

  private async execute(id: string): Promise<void> {
    const job = this.store.getJob(id)
    if (!job || !this.generator) throw new ApiError('GENERATION_INTERRUPTED')
    this.store.startJob(id)
    const controller = new AbortController()
    this.currentController = controller
    const timer = setTimeout(() => controller.abort(new ApiError('GENERATION_TIMEOUT')), this.deadlineMs)
    const operation = Promise.resolve().then(() => {
      checkAbort(controller.signal)
      return this.generator!.generate(structuredClone(job.request), {
        signal: controller.signal,
        onStage: (stage) => {
          if (!this.closed && !controller.signal.aborted && NATIVE_STAGES.includes(stage)) this.store.updateStage(id, stage)
        },
      })
    })
    try {
      const output = await abortable(operation, controller.signal)
      checkAbort(controller.signal)
      this.store.updateStage(id, 'Validating generated blueprint')
      const blueprint = finalizeNativeBlueprint(output, job.request, this.validateDomain)
      checkAbort(controller.signal)
      this.store.completeJob(id, blueprint)
    } catch (error) {
      const safe = safeError(error)
      this.store.failJob(id, safe.code)
      if (safe.code === 'NATIVE_STOP_UNCONFIRMED' || safe.code === 'GENERATION_TIMEOUT') this.blocked = true
    } finally {
      clearTimeout(timer)
      if (controller.signal.aborted && !await settlesWithin(operation, this.cleanupMs)) this.blocked = true
      if (this.blocked) this.failPending('WORKER_UNAVAILABLE')
      this.currentController = undefined
    }
  }

  waitForIdle(): Promise<void> {
    return this.idlePromise
  }

  async close(): Promise<void> {
    this.closed = true
    this.failPending('SERVER_SHUTDOWN')
    this.currentController?.abort(new ApiError('SERVER_SHUTDOWN'))
    await this.idlePromise
  }
}