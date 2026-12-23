import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './errors.js'
import type { BlueprintGenerator, GeneratorContext } from './generator.js'
import { finalizeNativeBlueprint, GenerationWorker, type DomainValidator } from './jobs.js'
import { BlueprintStore } from './store.js'
import { TEST_SOURCE, testBlueprint, testRequest } from './test-fixtures.js'
import { blueprintSchema } from './validation.js'

const TEST_ONLY_validator: DomainValidator = (input) => ({ valid: blueprintSchema.safeParse(input).success, errors: [] })

function TEST_ONLY_generator(operation: BlueprintGenerator['generate']): BlueprintGenerator {
  return { generate: vi.fn(operation) }
}

describe('serialized generation worker with TEST ONLY generators', () => {
  let directory: string
  let store: BlueprintStore
  let worker: GenerationWorker | undefined

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'pbc-worker-test-'))
    store = new BlueprintStore(directory, [testBlueprint()])
  })

  afterEach(async () => {
    await worker?.close()
    store.close()
    rmSync(directory, { recursive: true, force: true })
  })

  it('pins original sources and stamps trusted draft metadata server-side', async () => {
    const generator = TEST_ONLY_generator(async (request, context) => {
      context.onStage('Running native Agent')
      request.documents[0].text = 'Generator attempted to replace original evidence.'
      return { ...testBlueprint('untrusted-id'), version: 999, reviewStatus: 'reviewed', sources: request.documents }
    })
    worker = new GenerationWorker(store, generator, TEST_ONLY_validator)
    const submitted = worker.enqueue(testRequest())
    expect(submitted.status).toBe('queued')
    await worker.waitForIdle()
    const job = store.getJob(submitted.id)!
    expect(job.status).toBe('succeeded')
    expect(job.blueprint).toMatchObject({ version: 1, reviewStatus: 'draft', generator: 'copilot-studio', sources: [TEST_SOURCE] })
    expect(job.blueprint?.id).not.toBe('untrusted-id')
    expect(job.blueprint?.createdAt).not.toBe(testBlueprint().createdAt)
    expect(store.getBlueprint(job.blueprint!.id)).toEqual(job.blueprint)
    expect(job.request.documents).toEqual([TEST_SOURCE])
  })

  it('discards document-derived model selections without mutating the generated source graph', () => {
    for (const model of ['mistral-medium-3.5', 'gpt-5.5-chat', 'invented-model']) {
      const output = testBlueprint()
      output.nodes[0]!.agentModel = { mode: 'selected', complexity: 'high', modelId: model }
      const before = structuredClone(output)
      const result = finalizeNativeBlueprint(output, testRequest(), TEST_ONLY_validator)
      expect(result.nodes.every(node => node.agentModel === undefined)).toBe(true)
      expect(result.nodes[0]!.instructions).toBe(output.nodes[0]!.instructions)
      expect(result.sources).toEqual(testRequest().documents)
      expect(result.edges).toEqual(output.edges)
      expect(output).toEqual(before)
    }
  })

  it('bounds pending jobs and runs only one generator at a time with persisted real stages', async () => {
    const gates: Array<() => void> = []
    let active = 0
    let peakActive = 0
    const generator = TEST_ONLY_generator(async (_request, context) => {
      active += 1
      peakActive = Math.max(peakActive, active)
      context.onStage('Running native Agent')
      await new Promise<void>((resolve) => gates.push(resolve))
      active -= 1
      return testBlueprint()
    })
    worker = new GenerationWorker(store, generator, TEST_ONLY_validator)
    const jobs = Array.from({ length: 4 }, () => worker!.enqueue(testRequest()))
    expect(() => worker!.enqueue(testRequest())).toThrow('queue is full')
    await vi.waitFor(() => expect(gates).toHaveLength(1))
    expect(store.getJob(jobs[0].id)).toMatchObject({ status: 'running', stage: 'Running native Agent' })
    expect(store.getJob(jobs[1].id)?.status).toBe('queued')
    for (let index = 0; index < 4; index += 1) {
      await vi.waitFor(() => expect(gates).toHaveLength(index + 1))
      gates[index]()
    }
    await worker.waitForIdle()
    expect(peakActive).toBe(1)
    expect(jobs.map((job) => store.getJob(job.id)?.status)).toEqual(['succeeded', 'succeeded', 'succeeded', 'succeeded'])
  })

  it('fails explicitly without leaking native exception messages or using a local template', async () => {
    const generator = TEST_ONLY_generator(async () => { throw new Error('secret session credential and internal stack') })
    worker = new GenerationWorker(store, generator, TEST_ONLY_validator)
    const job = worker.enqueue(testRequest())
    await worker.waitForIdle()
    expect(store.getJob(job.id)).toMatchObject({ status: 'failed', error: new ApiError('INTERNAL_ERROR').message })
    expect(JSON.stringify(store.getJob(job.id))).not.toContain('secret session')
    expect(store.getJob(job.id)?.blueprint).toBeUndefined()
    expect(store.listBlueprints()).toHaveLength(1)
  })

  it('quarantines an unsettled timed-out operation and fails queued jobs rather than overlapping work', async () => {
    const generator = TEST_ONLY_generator(async () => new Promise<never>(() => {}))
    worker = new GenerationWorker(store, generator, TEST_ONLY_validator, { deadlineMs: 25, cleanupMs: 25 })
    const first = worker.enqueue(testRequest())
    const second = worker.enqueue(testRequest())
    await worker.waitForIdle()
    expect(store.getJob(first.id)).toMatchObject({ status: 'failed', error: new ApiError('GENERATION_TIMEOUT').message })
    expect(store.getJob(second.id)).toMatchObject({ status: 'failed', error: new ApiError('WORKER_UNAVAILABLE').message })
    expect(generator.generate).toHaveBeenCalledTimes(1)
    expect(worker.available).toBe(false)
    expect(() => worker!.enqueue(testRequest())).toThrow('worker is unavailable')
  })

  it('also quarantines a settled native deadline failure until explicit operator recovery', async () => {
    const generator = TEST_ONLY_generator(async () => { throw new ApiError('GENERATION_TIMEOUT') })
    worker = new GenerationWorker(store, generator, TEST_ONLY_validator)
    const first = worker.enqueue(testRequest())
    const second = worker.enqueue(testRequest())
    await worker.waitForIdle()
    expect(store.getJob(first.id)?.status).toBe('failed')
    expect(store.getJob(second.id)?.error).toBe(new ApiError('WORKER_UNAVAILABLE').message)
    expect(generator.generate).toHaveBeenCalledTimes(1)
    expect(worker.available).toBe(false)
  })

  it('persists shutdown failure and ignores late callbacks and output', async () => {
    let finish: ((value: unknown) => void) | undefined
    let callback: GeneratorContext['onStage'] | undefined
    const generator = TEST_ONLY_generator(async (_request, context) => {
      callback = context.onStage
      return new Promise((resolve) => { finish = resolve })
    })
    worker = new GenerationWorker(store, generator, TEST_ONLY_validator, { cleanupMs: 25 })
    const job = worker.enqueue(testRequest())
    await vi.waitFor(() => expect(finish).toBeDefined())
    await worker.close()
    callback?.('Reading native outputs')
    finish?.(testBlueprint())
    await Promise.resolve()
    expect(store.getJob(job.id)).toMatchObject({ status: 'failed', error: new ApiError('SERVER_SHUTDOWN').message })
    expect(store.listBlueprints()).toHaveLength(1)
  })

  it('rejects forged evidence and domain-invalid graphs after generation', () => {
    const output = testBlueprint()
    output.nodes[0].evidenceIds = ['not-in-request']
    expect(() => finalizeNativeBlueprint(output, testRequest(), TEST_ONLY_validator)).toThrow('valid, bounded JSON blueprint')
    expect(() => finalizeNativeBlueprint(testBlueprint(), testRequest(), () => ({ valid: false, errors: ['Invalid graph'] }))).toThrow('valid, bounded JSON blueprint')
  })

  it('accepts dotted catalog identifiers followed by explanatory parentheses, not executable method calls', () => {
    const output = { ...testBlueprint(), assumptions: ['Catalog scenario 75.40.030.600 (and its documented system processes) is a semantic source association.'] }
    expect(finalizeNativeBlueprint(output, testRequest(), TEST_ONLY_validator).assumptions).toEqual(output.assumptions)
    for (const text of ['Math.max(1, 2)', 'process.exit(0)', '$client.send()', '_tool.run()', 'require("fs")', 'javascript:alert(1)', 'const value = 1', 'https://example.test']) {
      expect(() => finalizeNativeBlueprint({ ...output, assumptions: [text] }, testRequest(), TEST_ONLY_validator), text).toThrow('valid, bounded JSON blueprint')
    }
  })
})