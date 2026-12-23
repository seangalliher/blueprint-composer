import type { Blueprint, EvidenceSource, GenerationRequest } from '../src/domain/contracts.js'

export const TEST_WORKFLOW_URL = 'https://copilotstudio.preview.microsoft.com/environments/00000000-0000-4000-8000-000000000001/flows/00000000-0000-4000-8000-000000000002'

export const TEST_SOURCE: EvidenceSource = {
  id: 'source-1',
  title: 'Test requirement',
  text: 'A reviewer approves a request.',
  kind: 'requirement',
  provenance: 'synthetic',
}

export function testRequest(documents: EvidenceSource[] = [structuredClone(TEST_SOURCE)]): GenerationRequest {
  return { name: 'Test process', domain: 'Operations', documents }
}

export function testBlueprint(id = 'test-blueprint'): Blueprint {
  return {
    id,
    name: 'Test process',
    domain: 'Operations',
    summary: 'A request is received and recorded.',
    version: 1,
    reviewStatus: 'draft',
    generator: 'curated',
    sources: [structuredClone(TEST_SOURCE)],
    nodes: [
      { id: 'start', label: 'Receive request', kind: 'trigger', lane: 'Reviewer', description: 'Receive the documented request.', evidenceIds: ['source-1'] },
      { id: 'end', label: 'Finish', kind: 'end', lane: 'Reviewer', description: 'Record the result.', evidenceIds: ['source-1'] },
    ],
    edges: [{ id: 'start-end', from: 'start', to: 'end' }],
    assumptions: ['Test-only synthetic example.'],
    createdAt: '2026-09-01T00:00:00.000Z',
  }
}