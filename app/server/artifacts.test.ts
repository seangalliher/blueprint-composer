import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { buildStudioDraftHistory, compareArtifactReadback, createGenerationManifest, type GenerationManifest, type GenerationSnapshot, type TargetScope } from '../src/domain/capabilities.js'
import { supersededCatalogVersions } from '../src/domain/agent-models.js'
import { initialProcessCatalog } from '../src/domain/process-catalog.js'
import { getSeedBlueprints } from '../src/domain/seeds.js'
import { buildStudioDraftPlan, type StudioDraftJob } from '../src/domain/studio-draft.js'
import { SqliteArtifactRepository } from './artifacts.js'

const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const targetScope: TargetScope = { origin: 'https://copilotstudio.microsoft.com', environmentId: '11111111-1111-1111-1111-111111111111', tenantId: null }
const artifactUrl = `${targetScope.origin}/environments/${targetScope.environmentId}/flows/22222222-2222-2222-2222-222222222222`
const databases: DatabaseSync[] = []
const directories: string[] = []

afterEach(() => {
  for (const database of databases) database.close()
  databases.length = 0
  for (const directory of directories) rmSync(directory, { recursive: true, force: true })
  directories.length = 0
})

function repository(path = ':memory:') {
  const database = new DatabaseSync(path)
  databases.push(database)
  return { database, artifacts: new SqliteArtifactRepository(database, hash) }
}

function generation(id = 'studio-fixture', index = 0) {
  const blueprint = getSeedBlueprints()[index]!
  const process = initialProcessCatalog([blueprint])[0]!
  const snapshot: GenerationSnapshot = { process, blueprint, plan: buildStudioDraftPlan(process, blueprint) }
  const manifest = createGenerationManifest({
    ...snapshot, id, createdAt: '2026-09-11T10:00:00Z', targetScope,
    compiler: { id: 'compiler', version: '1', contentHash: hash('fixture compiler') },
    prompt: { id: 'prompt', version: '1', contentHash: hash('fixture prompt') },
  }, hash)
  const job: StudioDraftJob = {
    id, processId: process.id, processVersion: process.version, blueprintId: blueprint.id, blueprintVersion: blueprint.version,
    status: 'failed', stage: 'Partial authoring', createdAt: manifest.createdAt, updatedAt: '2026-09-11T10:01:00Z',
    sourceNodeIds: snapshot.plan.agents.map(agent => agent.sourceNodeId), unconfiguredNodeIds: snapshot.plan.unconfiguredNodeIds, workflowUrl: artifactUrl,
  }
  return { snapshot, manifest, job }
}

function observe(manifest: ReturnType<typeof generation>['manifest'], id = 'observation-fixture') {
  return compareArtifactReadback(manifest, { id, artifactUrl, checkedAt: '2026-09-11T10:02:00Z', configuration: 'configured' }, {
    status: 'found', access: 'authorized', targetScope, artifactUrl,
    observedAt: '2026-09-11T10:01:00Z', validUntil: '2026-09-11T10:06:00Z', source: 'injected-authorized-fixture',
    completeness: 'complete', content: structuredClone(manifest.expectedArtifact),
  }, hash)
}

describe('durable generation artifact repository', () => {
  it('reopens exact original snapshots and process-scoped observations without native calls or duplicate creation', () => {
    const directory = mkdtempSync(join(tmpdir(), 'pbc-artifact-fixture-'))
    directories.push(directory)
    const path = join(directory, 'fixture.sqlite')
    const { artifacts, database } = repository(path)
    const { manifest, snapshot, job } = generation()
    artifacts.saveGeneration(job.id, manifest, snapshot)
    artifacts.retainArtifact(job.id, artifactUrl)
    const observation = observe(manifest)
    artifacts.appendObservation(observation)
    database.close()
    databases.splice(databases.indexOf(database), 1)
    const reopened = repository(path).artifacts
    expect(reopened.get(job.id)).toEqual({ jobId: job.id, manifest, snapshot, artifactUrl, observations: [observation] })
    expect(reopened.listProcess(job.processId)).toHaveLength(1)
    expect(reopened.listProcess('unrelated-process')).toEqual([])
    const history = buildStudioDraftHistory([job], reopened.listProcess(job.processId))
    expect(history[0]).toMatchObject({ job: { status: 'failed' }, actions: ['inspect-retained', 'review-failure', 'verify-retained'], cancellationSupported: false })
    expect(history[0]!.observations[0]!.status).toBe('unchanged')
    expect(reopened.get(job.id)!.snapshot.blueprint.version).toBe(snapshot.blueprint.version)
  })

  it('makes exact persistence retries idempotent and keeps one artifact across retained verification attempts', () => {
    const { artifacts, database } = repository()
    const { manifest, snapshot, job } = generation()
    artifacts.saveGeneration(job.id, manifest, snapshot)
    artifacts.retainArtifact(job.id, artifactUrl)
    artifacts.appendObservation(observe(manifest))
    artifacts.saveGeneration(job.id, structuredClone(manifest), structuredClone(snapshot))
    artifacts.retainArtifact(job.id, artifactUrl)
    artifacts.appendObservation(observe(manifest))
    artifacts.appendObservation(observe(manifest, 'observation-retry'))
    expect(database.prepare('SELECT COUNT(*) AS count FROM generation_artifacts').get()!.count).toBe(1)
    expect(artifacts.get(job.id)!.observations).toHaveLength(2)
    expect(artifacts.get(job.id)!.artifactUrl).toBe(artifactUrl)
    const another = generation('studio-another-attempt')
    artifacts.saveGeneration(another.job.id, another.manifest, another.snapshot)
    expect(() => artifacts.retainArtifact(another.job.id, artifactUrl)).toThrow()
  })

  it('refuses later snapshots, source changes, and rebinding an existing job to a new manifest', () => {
    const { artifacts } = repository()
    const { manifest, snapshot, job } = generation()
    artifacts.saveGeneration(job.id, manifest, snapshot)
    const later = structuredClone(snapshot)
    later.process.version += 1
    expect(() => artifacts.saveGeneration('new-job', manifest, later)).toThrow('original process and blueprint snapshots')
    later.process.version = snapshot.process.version
    later.blueprint.sources[0]!.text += ' Changed source.'
    expect(() => artifacts.saveGeneration('new-job', manifest, later)).toThrow('original process and blueprint snapshots')
    const revised = createGenerationManifest({ ...snapshot, id: 'new-manifest', createdAt: manifest.createdAt, targetScope, compiler: manifest.compiler, prompt: { ...manifest.prompt, version: '2' } }, hash)
    expect(() => artifacts.saveGeneration(job.id, revised, snapshot)).toThrow('cannot be rebound')
    expect(artifacts.get(job.id)!.snapshot).toEqual(snapshot)
  })

  it('protects immutable manifests and observations from SQL update, deletion, and replace', () => {
    const { artifacts, database } = repository()
    const { manifest, snapshot, job } = generation()
    artifacts.saveGeneration(job.id, manifest, snapshot)
    artifacts.retainArtifact(job.id, artifactUrl)
    artifacts.appendObservation(observe(manifest))
    expect(() => database.prepare("UPDATE generation_artifacts SET snapshot = '{}' WHERE job_id = ?").run(job.id)).toThrow('immutable')
    expect(() => database.prepare('DELETE FROM generation_artifacts WHERE job_id = ?').run(job.id)).toThrow('append-only')
    expect(() => database.prepare('INSERT OR REPLACE INTO generation_artifacts SELECT * FROM generation_artifacts WHERE job_id = ?').run(job.id)).toThrow('cannot be replaced')
    expect(() => database.prepare("UPDATE artifact_observations SET record = '{}' WHERE id = ?").run('observation-fixture')).toThrow('append-only')
    expect(() => database.prepare('DELETE FROM artifact_observations WHERE id = ?').run('observation-fixture')).toThrow('append-only')
    expect(() => database.prepare('INSERT OR REPLACE INTO artifact_observations SELECT * FROM artifact_observations WHERE id = ?').run('observation-fixture')).toThrow('cannot be replaced')
  })

  it('rejects foreign targets, artifact replacement, contradictory observations, and history scope mismatches', () => {
    const { artifacts } = repository()
    const { manifest, snapshot, job } = generation()
    artifacts.saveGeneration(job.id, manifest, snapshot)
    expect(() => artifacts.retainArtifact(job.id, artifactUrl.replace(targetScope.environmentId, '33333333-3333-3333-3333-333333333333'))).toThrow('pinned target scope')
    artifacts.retainArtifact(job.id, artifactUrl)
    expect(() => artifacts.retainArtifact(job.id, artifactUrl.replace('22222222-', '44444444-'))).toThrow('cannot be replaced')
    const observation = observe(manifest)
    expect(() => artifacts.appendObservation({ ...observation, processId: 'foreign-process' })).toThrow('original retained generation')
    expect(() => artifacts.appendObservation({ ...observation, status: 'changed' })).toThrow('contradicts')
    expect(() => artifacts.appendObservation({ ...observation, access: 'denied' })).toThrow('authorized readback')
    artifacts.appendObservation(observation)
    expect(() => artifacts.appendObservation({ ...observation, reasons: ['A different observation'] })).toThrow('cannot be replaced')
    expect(() => buildStudioDraftHistory([{ ...job, blueprintVersion: job.blueprintVersion + 1 }], artifacts.listProcess(job.processId))).toThrow('original job')
  })

  it('lists bounded process history without silently returning another process or accepting invalid paging', () => {
    const { artifacts } = repository()
    for (const entry of [generation('first'), generation('second'), generation('foreign', 1)]) artifacts.saveGeneration(entry.job.id, entry.manifest, entry.snapshot)
    const processId = generation().job.processId
    expect(artifacts.listProcess(processId).map(artifact => artifact.jobId)).toEqual(['first', 'second'])
    expect(artifacts.listProcess(processId, 1, 1).map(artifact => artifact.jobId)).toEqual(['second'])
    expect(() => artifacts.listProcess(processId, 0)).toThrow()
    expect(() => artifacts.listProcess(processId, 1001)).toThrow()
    expect(() => artifacts.listProcess(processId, 10, -1)).toThrow()
  })
})

describe('generations recorded before the model catalog changed', () => {
  // Reproduces a record written by an earlier build: it pinned the recommendation of its day, which the current catalog no longer makes.
  function recordedUnderEarlierCatalog(id = 'studio-recorded-earlier') {
    const { snapshot, manifest: current, job } = generation(id)
    snapshot.plan.agents[0]!.model = { id: 'gpt-5-chat', label: 'GPT-5 Chat', selection: 'recommended', catalogVersion: supersededCatalogVersions[0]! }
    const manifest = createGenerationManifest({ ...snapshot, id, createdAt: current.createdAt, targetScope, compiler: current.compiler, prompt: current.prompt }, hash, { retained: true })
    return { snapshot, manifest, job }
  }

  function insertRecord(database: DatabaseSync, jobId: string, manifest: GenerationManifest, snapshot: GenerationSnapshot) {
    database.prepare('INSERT INTO generation_artifacts (job_id, manifest_id, process_id, created_at, manifest, snapshot) VALUES (?, ?, ?, ?, ?, ?)')
      .run(jobId, manifest.id, manifest.process.id, manifest.createdAt, JSON.stringify(manifest), JSON.stringify(snapshot))
  }

  it('reopens the exact original snapshot with the model it recorded rather than re-applying the current recommendation', () => {
    const { artifacts, database } = repository()
    const { manifest, snapshot, job } = recordedUnderEarlierCatalog()
    insertRecord(database, job.id, manifest, snapshot)
    artifacts.retainArtifact(job.id, artifactUrl)
    const observation = observe(manifest)
    artifacts.appendObservation(observation)
    const reopened = artifacts.get(job.id)!
    expect(reopened.snapshot).toEqual(snapshot)
    expect(reopened.snapshot.plan.agents[0]!.model).toEqual({ id: 'gpt-5-chat', label: 'GPT-5 Chat', selection: 'recommended', catalogVersion: supersededCatalogVersions[0] })
    expect(reopened.manifest.expectedArtifact.agents[0]!.modelLabel).toBe('GPT-5 Chat')
    expect(reopened.observations).toEqual([observation])
    expect(artifacts.listProcess(job.processId).map(artifact => artifact.jobId)).toEqual([job.id])
    expect(buildStudioDraftHistory([job], artifacts.listProcess(job.processId))[0]).toMatchObject({ job: { id: job.id }, actions: ['inspect-retained', 'review-failure', 'verify-retained'] })
  })

  it('still refuses a stored snapshot whose recorded model no longer matches its manifest', () => {
    const { artifacts, database } = repository()
    const { manifest, snapshot, job } = recordedUnderEarlierCatalog()
    const tampered = structuredClone(snapshot)
    tampered.plan.agents[0]!.model!.label = 'Claude Opus 5'
    insertRecord(database, job.id, manifest, tampered)
    expect(() => artifacts.get(job.id)).toThrow('exact original snapshots')
  })

  it('still refuses a stored snapshot whose source blueprint differs from the one the manifest pinned', () => {
    const { artifacts, database } = repository()
    const { manifest, snapshot, job } = recordedUnderEarlierCatalog()
    const tampered = structuredClone(snapshot)
    tampered.blueprint.sources[0]!.text += ' Changed source.'
    insertRecord(database, job.id, manifest, tampered)
    expect(() => artifacts.get(job.id)).toThrow('original process and blueprint snapshots')
  })

  it('keeps refusing to save a new generation whose plan does not match the current recommendation', () => {
    const { artifacts } = repository()
    const { manifest, snapshot, job } = recordedUnderEarlierCatalog()
    expect(() => artifacts.saveGeneration(job.id, manifest, snapshot)).toThrow('original process and blueprint snapshots')
    expect(artifacts.get(job.id)).toBeUndefined()
  })
})