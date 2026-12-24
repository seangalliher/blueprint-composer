import type { buildStudioDraftPlan } from '../src/domain/studio-draft.js'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import {
  artifactObservationSchema, canonicalArtifactJson, createGenerationManifest, generationArtifactSchema, generationSnapshotSchema, validateGenerationManifest,
  type ArtifactHasher, type ArtifactObservation, type GenerationArtifact, type GenerationManifest, type GenerationSnapshot,
} from '../src/domain/capabilities.js'
import { studioWorkflowIdentity } from '../src/domain/process-catalog.js'

export interface ArtifactRepository {
  saveGeneration(jobId: string, manifest: GenerationManifest, snapshot: GenerationSnapshot): GenerationArtifact
  retainArtifact(jobId: string, artifactUrl: string): GenerationArtifact
  appendObservation(observation: ArtifactObservation): ArtifactObservation
  get(jobId: string): GenerationArtifact | undefined
  listProcess(processId: string, limit?: number, offset?: number): GenerationArtifact[]
}

type ArtifactDatabase = Pick<DatabaseSync, 'exec' | 'prepare'>
const pageSchema = z.strictObject({ limit: z.number().int().min(1).max(1000), offset: z.number().int().nonnegative() })

function requireSnapshot(manifest: GenerationManifest, value: GenerationSnapshot, hash: ArtifactHasher, options: { retained?: boolean; compileInvoice?: typeof buildStudioDraftPlan } = {}): GenerationSnapshot {
  const snapshot = generationSnapshotSchema.parse(value)
  const { contentHash: _capabilityHash, ...capability } = manifest.capability
  const { contentHash: _bindingHash, ...bindings } = manifest.bindings
  const reconstructed = createGenerationManifest({
    ...snapshot, id: manifest.id, createdAt: manifest.createdAt, compiler: manifest.compiler, prompt: manifest.prompt,
    targetScope: manifest.targetScope, capability, bindings,
    ...(manifest.modelBindings ? { modelBindings: manifest.modelBindings } : {}),
  }, hash, options)
  if (reconstructed.manifestHash !== manifest.manifestHash) throw new Error('Generation requires the exact original snapshots, not current store revisions.')
  return snapshot
}

function canonicalWorkflowUrl(value: string): string {
  const identity = studioWorkflowIdentity(value)
  if (!identity) throw new Error('A canonical Copilot Studio artifact URL is required.')
  return `${new URL(value).origin}/environments/${identity.environmentId}/flows/${identity.workflowId}`
}

export class SqliteArtifactRepository implements ArtifactRepository {
  private readonly database: ArtifactDatabase
  private readonly hash: ArtifactHasher

  private readonly compileInvoice?: typeof buildStudioDraftPlan

  constructor(database: ArtifactDatabase, hash: ArtifactHasher, compileInvoice?: typeof buildStudioDraftPlan) {
    this.compileInvoice = compileInvoice
    this.database = database
    this.hash = hash
    database.exec(`
      CREATE TABLE IF NOT EXISTS generation_artifacts (
        job_id TEXT PRIMARY KEY,
        manifest_id TEXT NOT NULL UNIQUE,
        process_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        manifest TEXT NOT NULL CHECK (json_valid(manifest)),
        snapshot TEXT NOT NULL CHECK (json_valid(snapshot)),
        artifact_url TEXT UNIQUE
      );
      CREATE INDEX IF NOT EXISTS generation_artifacts_process ON generation_artifacts (process_id, created_at, job_id);
      CREATE TABLE IF NOT EXISTS artifact_observations (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES generation_artifacts(job_id),
        checked_at TEXT NOT NULL,
        record TEXT NOT NULL CHECK (json_valid(record))
      );
      CREATE INDEX IF NOT EXISTS artifact_observations_job ON artifact_observations (job_id, checked_at, id);
      CREATE TRIGGER IF NOT EXISTS generation_artifacts_immutable BEFORE UPDATE ON generation_artifacts
        WHEN NEW.job_id IS NOT OLD.job_id OR NEW.manifest_id IS NOT OLD.manifest_id OR NEW.process_id IS NOT OLD.process_id
          OR NEW.created_at IS NOT OLD.created_at OR NEW.manifest IS NOT OLD.manifest OR NEW.snapshot IS NOT OLD.snapshot
          OR (OLD.artifact_url IS NOT NULL AND NEW.artifact_url IS NOT OLD.artifact_url)
        BEGIN SELECT RAISE(ABORT, 'Generation snapshots and retained identity are immutable'); END;
      CREATE TRIGGER IF NOT EXISTS generation_artifacts_no_delete BEFORE DELETE ON generation_artifacts
        BEGIN SELECT RAISE(ABORT, 'Generation history is append-only'); END;
      CREATE TRIGGER IF NOT EXISTS generation_artifacts_no_replace BEFORE INSERT ON generation_artifacts
        WHEN EXISTS (SELECT 1 FROM generation_artifacts WHERE job_id = NEW.job_id OR manifest_id = NEW.manifest_id OR artifact_url = NEW.artifact_url)
        BEGIN SELECT RAISE(ABORT, 'Generation history cannot be replaced'); END;
      CREATE TRIGGER IF NOT EXISTS artifact_observations_no_update BEFORE UPDATE ON artifact_observations
        BEGIN SELECT RAISE(ABORT, 'Artifact observations are append-only'); END;
      CREATE TRIGGER IF NOT EXISTS artifact_observations_no_delete BEFORE DELETE ON artifact_observations
        BEGIN SELECT RAISE(ABORT, 'Artifact observations are append-only'); END;
      CREATE TRIGGER IF NOT EXISTS artifact_observations_no_replace BEFORE INSERT ON artifact_observations
        WHEN EXISTS (SELECT 1 FROM artifact_observations WHERE id = NEW.id)
        BEGIN SELECT RAISE(ABORT, 'Artifact observations cannot be replaced'); END;
    `)
  }

  saveGeneration(jobId: string, value: GenerationManifest, original: GenerationSnapshot): GenerationArtifact {
    generationArtifactSchema.shape.jobId.parse(jobId)
    const manifest = validateGenerationManifest(value, this.hash)
    const snapshot = requireSnapshot(manifest, original, this.hash, { compileInvoice: this.compileInvoice })
    const existing = this.get(jobId)
    if (existing) {
      if (existing.manifest.manifestHash !== manifest.manifestHash || canonicalArtifactJson(existing.snapshot) !== canonicalArtifactJson(snapshot)) {
        throw new Error('A job cannot be rebound to another manifest or snapshot.')
      }
      return existing
    }
    this.database.prepare('INSERT INTO generation_artifacts (job_id, manifest_id, process_id, created_at, manifest, snapshot) VALUES (?, ?, ?, ?, ?, ?)')
      .run(jobId, manifest.id, manifest.process.id, manifest.createdAt, JSON.stringify(manifest), JSON.stringify(snapshot))
    return this.get(jobId)!
  }

  retainArtifact(jobId: string, value: string): GenerationArtifact {
    const artifact = this.get(jobId)
    if (!artifact) throw new Error('Record the original generation snapshots before retaining a native artifact.')
    const artifactUrl = canonicalWorkflowUrl(value)
    const identity = studioWorkflowIdentity(artifactUrl)!
    if (!artifact.manifest.targetScope || identity.environmentId !== artifact.manifest.targetScope.environmentId || new URL(artifactUrl).origin !== artifact.manifest.targetScope.origin) {
      throw new Error('The retained artifact must belong to the pinned target scope.')
    }
    if (artifact.artifactUrl === artifactUrl) return artifact
    if (artifact.artifactUrl) throw new Error('A retained artifact cannot be replaced; inspect or verify the original artifact.')
    const result = this.database.prepare('UPDATE generation_artifacts SET artifact_url = ? WHERE job_id = ? AND artifact_url IS NULL').run(artifactUrl, jobId)
    if (result.changes !== 1) throw new Error('The retained artifact identity changed concurrently.')
    return this.get(jobId)!
  }

  appendObservation(value: ArtifactObservation): ArtifactObservation {
    const observation = artifactObservationSchema.parse(value)
    const row = this.database.prepare('SELECT job_id FROM generation_artifacts WHERE manifest_id = ?').get(observation.manifestId)
    const artifact = row && this.get(row.job_id as string)
    if (!artifact || artifact.artifactUrl !== observation.artifactUrl || artifact.manifest.process.id !== observation.processId
      || artifact.manifest.manifestHash !== observation.manifestHash || artifact.manifest.expectedFingerprint !== observation.expectedFingerprint
      || Date.parse(observation.checkedAt) < Date.parse(artifact.manifest.createdAt)) throw new Error('Observation does not match the original retained generation.')
    if (observation.status !== 'unknown' && (observation.configuration !== 'configured' || observation.access !== 'authorized'
      || !observation.observedAt || !observation.readbackSource || Date.parse(observation.observedAt) > Date.parse(observation.checkedAt)
      || Date.parse(observation.observedAt) < Date.parse(artifact.manifest.createdAt))) throw new Error('A conclusive observation requires attributed authorized readback evidence.')
    if ((observation.status === 'unchanged' && observation.observedFingerprint !== observation.expectedFingerprint)
      || (observation.status === 'changed' && (!observation.observedFingerprint || observation.observedFingerprint === observation.expectedFingerprint))
      || (['missing', 'unknown'].includes(observation.status) && observation.observedFingerprint !== null)) throw new Error('Observation status contradicts its fingerprints.')
    const existing = this.database.prepare('SELECT record FROM artifact_observations WHERE id = ?').get(observation.id)
    if (existing) {
      if (canonicalArtifactJson(JSON.parse(existing.record as string)) !== canonicalArtifactJson(observation)) throw new Error('An observation cannot be replaced.')
      return artifactObservationSchema.parse(JSON.parse(existing.record as string))
    }
    this.database.prepare('INSERT INTO artifact_observations (id, job_id, checked_at, record) VALUES (?, ?, ?, ?)')
      .run(observation.id, artifact.jobId, observation.checkedAt, JSON.stringify(observation))
    return observation
  }

  get(jobId: string): GenerationArtifact | undefined {
    const row = this.database.prepare('SELECT * FROM generation_artifacts WHERE job_id = ?').get(jobId)
    if (!row) return undefined
    const manifest = validateGenerationManifest(JSON.parse(row.manifest as string), this.hash)
    if (manifest.id !== row.manifest_id || manifest.process.id !== row.process_id || manifest.createdAt !== row.created_at) throw new Error('Stored generation identity mismatch.')
    const snapshot = requireSnapshot(manifest, JSON.parse(row.snapshot as string) as GenerationSnapshot, this.hash, { retained: true, compileInvoice: this.compileInvoice })
    const observations = this.database.prepare('SELECT record FROM artifact_observations WHERE job_id = ? ORDER BY julianday(checked_at), rowid').all(jobId)
    return generationArtifactSchema.parse({ jobId, manifest, snapshot, artifactUrl: row.artifact_url, observations: observations.map(record => JSON.parse(record.record as string)) })
  }

  listProcess(processId: string, limit = 100, offset = 0): GenerationArtifact[] {
    generationManifestSchemaProcessId(processId)
    pageSchema.parse({ limit, offset })
    const rows = this.database.prepare('SELECT job_id FROM generation_artifacts WHERE process_id = ? ORDER BY julianday(created_at) DESC, job_id LIMIT ? OFFSET ?').all(processId, limit, offset)
    return rows.map(row => this.get(row.job_id as string)!)
  }
}

function generationManifestSchemaProcessId(value: string): void {
  generationArtifactSchema.shape.manifest.shape.process.shape.id.parse(value)
}