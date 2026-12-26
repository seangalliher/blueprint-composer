import { workflowStart } from '../src/domain/workflow-start.js'
import { z } from 'zod'
import { bpcMetadataSchema } from '../src/domain/bpc-taxonomy.js'
import type { Blueprint, GenerationRequest, ProofEvidence } from '../src/domain/contracts.js'
import { agentModelSelectionSchema } from '../src/domain/blueprint.js'
import { MAX_DOCUMENTS, MAX_DOCUMENT_BINARY_BYTES, MAX_DOCUMENT_CHARACTERS, UNSAFE_NARRATIVE_PATTERN as unsafeNarrativePattern } from '../src/domain/generation-limits.js'

export { MAX_DOCUMENTS, MAX_DOCUMENT_BINARY_BYTES, MAX_DOCUMENT_CHARACTERS, MAX_JSON_BYTES } from '../src/domain/generation-limits.js'
export const MAX_CATALOG_BYTES = 5 * 1024 * 1024
export const MAX_CATALOG_JSON_BYTES = 7 * 1024 * 1024
export const MAX_DOCUMENT_EXTRACT_BYTES = MAX_DOCUMENT_BINARY_BYTES
export const MAX_DOCUMENT_EXTRACT_JSON_BYTES = 7 * 1024 * 1024

export const catalogUploadSchema = z.strictObject({
  filename: z.string().trim().min(6).max(255).regex(/\.xlsx$/i),
  workbookBase64: z.string().min(4),
})

export const documentExtractUploadSchema = z.strictObject({
  filename: z.string().trim().min(5).max(240).regex(/\.(pdf|docx)$/i),
  contentBase64: z.string().min(4),
})

export const identifierSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/)

const sourceUrlSchema = z.string().max(2048).url().refine((value) => {
  const url = new URL(value)
  return url.protocol === 'https:' && !url.username && !url.password
}, 'Source URLs must be HTTPS URLs without credentials.')

import { matchesStructure, structureSchema } from '../src/domain/source-structure.js'

export const evidenceSourceSchema = z.strictObject({
  structure: structureSchema.optional(),
  id: identifierSchema,
  title: z.string().min(1).max(240).refine((value) => value.trim().length > 0),
  text: z.string().min(1).max(MAX_DOCUMENT_CHARACTERS),
  kind: z.enum(['documentation', 'policy', 'requirement']),
  provenance: z.enum(['public', 'synthetic', 'user']),
  url: sourceUrlSchema.optional(),
}).refine(matchesStructure, 'Source structure does not match its text.')

export const sourcesSchema = z.array(evidenceSourceSchema).min(1).max(MAX_DOCUMENTS).superRefine((sources, context) => {
  if (sources.reduce((total, source) => total + source.text.length, 0) > MAX_DOCUMENT_CHARACTERS) {
    context.addIssue({ code: 'custom', message: 'Document text must total at most 50000 characters.' })
  }
  if (new Set(sources.map((source) => source.id)).size !== sources.length) {
    context.addIssue({ code: 'custom', message: 'Document source IDs must be unique.' })
  }
  if (sources.some((source) => source.text.trim().length === 0)) {
    context.addIssue({ code: 'custom', message: 'Document text must not be blank.' })
  }
  if (sources.some((source) => source.kind === 'documentation' && source.provenance === 'public' && !source.url)) {
    context.addIssue({ code: 'custom', message: 'Public documentation needs an HTTPS source URL.' })
  }
})

export const generationRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(160),
  domain: z.string().trim().min(1).max(160),
  documents: sourcesSchema,
}) satisfies z.ZodType<GenerationRequest>

const nodeSchema = z.strictObject({
  id: identifierSchema,
  label: z.string().min(1).max(240),
  kind: z.enum(['trigger', 'read', 'agent', 'rule', 'decision', 'approval', 'action', 'end']),
  lane: z.string().min(1).max(160),
  description: z.string().min(1).max(4000),
  evidenceIds: z.array(identifierSchema).max(128),
  instructions: z.string().max(8000).optional(),
  agentModel: agentModelSelectionSchema.optional(),
  startPlan: workflowStart.optional(),
}).refine(n => !n.startPlan || n.kind === 'trigger', 'Only a trigger can define a workflow start.')

export const blueprintSchema = z.strictObject({
  id: identifierSchema,
  name: z.string().min(1).max(160),
  domain: z.string().min(1).max(160),
  summary: z.string().min(1).max(4000),
  version: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER - 1),
  reviewStatus: z.enum(['draft', 'reviewed']),
  generator: z.enum(['curated', 'local-parser', 'copilot-studio', 'copilot-host']),
  sources: z.array(evidenceSourceSchema).min(1).max(128),
  nodes: z.array(nodeSchema).min(2).max(120),
  edges: z.array(z.strictObject({
    id: identifierSchema,
    from: identifierSchema,
    to: identifierSchema,
    label: z.string().max(240).optional(),
  })).min(1).max(300),
  assumptions: z.array(z.string().min(1).max(2000)).max(50),
  createdAt: z.iso.datetime({ offset: true }),
  bpc: bpcMetadataSchema.optional(),
}).superRefine((blueprint, context) => {
  const sourceIds = new Set(blueprint.sources.map((source) => source.id))
  const nodeIds = new Set(blueprint.nodes.map((node) => node.id))
  const edgeIds = new Set(blueprint.edges.map((edge) => edge.id))
  if (sourceIds.size !== blueprint.sources.length) {
    context.addIssue({ code: 'custom', message: 'Source identifiers must be unique.' })
  }
  if (nodeIds.size !== blueprint.nodes.length || edgeIds.size !== blueprint.edges.length) {
    context.addIssue({ code: 'custom', message: 'Graph identifiers must be unique.' })
  }
  if (blueprint.nodes.some((node) => node.evidenceIds.some((id) => !sourceIds.has(id)))) {
    context.addIssue({ code: 'custom', message: 'Evidence references must identify original sources.' })
  }
  if (blueprint.nodes.some((node) => node.kind !== 'agent' && node.agentModel !== undefined)) {
    context.addIssue({ code: 'custom', message: 'Only agent steps can select a model.' })
  }
  if (blueprint.edges.some((edge) => !nodeIds.has(edge.from) || !nodeIds.has(edge.to))) {
    context.addIssue({ code: 'custom', message: 'Edges must reference existing nodes.' })
  }
}) satisfies z.ZodType<Blueprint>

export function hasUnsafeNarrative(blueprint: Blueprint): boolean {
  const text = [
    blueprint.name, blueprint.domain, blueprint.summary,
    ...(blueprint.bpc ? [blueprint.bpc.bpcRelease, blueprint.bpc.bpcAreaId, blueprint.bpc.bpcAreaTitle, blueprint.bpc.bpcSequenceId ?? ''] : []),
    ...blueprint.nodes.flatMap((node) => [node.label, node.lane, node.description, node.instructions ?? '']),
    ...blueprint.edges.map((edge) => edge.label ?? ''),
    ...blueprint.assumptions,
  ]
  return text.some((value) => unsafeNarrativePattern.test(value))
}

export const proofEvidenceSchema = z.strictObject({
  id: identifierSchema,
  title: z.string().min(1).max(240),
  kind: z.enum(['native-node-test', 'captured-erp', 'synthetic']),
  observedAt: z.iso.datetime({ offset: true }),
  workflowUrl: sourceUrlSchema.optional(),
  details: z.record(z.string().min(1).max(80), z.union([z.string().max(4096), z.number().finite(), z.boolean()]))
    .refine((details) => Object.keys(details).length <= 64),
}) satisfies z.ZodType<ProofEvidence>

export const proofEvidenceListSchema = z.array(proofEvidenceSchema).max(64)
  .refine((evidence) => new Set(evidence.map((entry) => entry.id)).size === evidence.length)