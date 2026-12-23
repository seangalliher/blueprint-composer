import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from '../store.js'
import { describe, expect, it } from 'vitest'
import { parseRequirementDocument, validateBlueprint } from '../../src/domain/blueprint.js'
import type { GenerationRequest } from '../../src/domain/contracts.js'
import { evaluateExtractionSuite, formatEvaluationTable } from '../../src/domain/extraction-eval.js'
import { EXTRACTION_SAMPLE_DOCUMENTS, type ExtractionSampleDocument } from '../../src/domain/extraction-eval-fixtures.js'
import { blueprintSchema } from '../validation.js'
import {
  AGENT_HOST_CONSENT_DISCLOSURE,
  AgentHostBlueprintGenerator,
  buildHostProseInstructions,
  verifyHostBlueprintOutput,
  type AgentHostGeneratorOptions,
} from './blueprint-generator.js'
import { AgentHostConnection, explicitTarget } from './connection.js'
import type { GitHubCredential } from './credential.js'
import { FakeAgentHost } from './fake-host.js'
import { formatHostGenerationDiagnostic, type HostGenerationDiagnostic } from './generation-diagnostic.js'

const target = explicitTarget({ type: 'tcp', host: '127.0.0.1', port: 43223 })

function makeVerifiedModelJsonForSample(sample: ExtractionSampleDocument, freshnessId: string): string {
  const quoteSources = sample.expectedSteps.map((step, index) => ({
    id: `quote-${index + 1}`,
    title: `Passage ${index + 1}`,
    text: step.sourcePassage,
    kind: 'requirement',
    provenance: 'user',
  }))

  const nodes: Array<Record<string, unknown>> = []
  const edges: Array<Record<string, unknown>> = []

  const endDoneId = 'end-complete'
  const endStopId = 'end-escalate'
  const stepIds = sample.expectedSteps.map(step => step.id)

  sample.expectedSteps.forEach((step, index) => {
    const kind = index === 0
      ? 'trigger'
      : step.kind === 'decision'
        ? 'decision'
        : step.kind === 'approval'
          ? 'approval'
          : 'read'
    nodes.push({
      id: step.id,
      label: step.label,
      kind,
      lane: step.role,
      description: `${step.label}${step.system ? ` in ${step.system}` : ''}.`,
      evidenceIds: [`quote-${index + 1}`],
    })
    const nextId = stepIds[index + 1] ?? endDoneId
    if (kind === 'decision') {
      edges.push({ id: `e-${step.id}-yes`, from: step.id, to: nextId, label: 'Meets policy' })
      edges.push({ id: `e-${step.id}-no`, from: step.id, to: endStopId, label: 'Otherwise escalate' })
    } else if (kind === 'approval') {
      edges.push({ id: `e-${step.id}-ok`, from: step.id, to: nextId, label: 'Approved' })
      edges.push({ id: `e-${step.id}-rej`, from: step.id, to: endStopId, label: 'Rejected or timed out' })
    } else {
      edges.push({ id: `e-${step.id}-next`, from: step.id, to: nextId })
    }
  })

  nodes.push(
    {
      id: endDoneId,
      label: 'Draft proposal retained; not executed',
      kind: 'end',
      lane: 'Audit',
      description: 'Retains the reviewed draft without executing ERP changes.',
      evidenceIds: [`quote-${sample.expectedSteps.length}`],
    },
    {
      id: endStopId,
      label: 'Stop and escalate; no changes',
      kind: 'end',
      lane: 'Audit',
      description: 'Halts processing when evidence or approval is rejected.',
      evidenceIds: [`quote-${sample.expectedSteps.length}`],
    },
  )

  return JSON.stringify({
    id: freshnessId,
    name: sample.title,
    domain: sample.domain,
    summary: sample.summary,
    version: 1,
    reviewStatus: 'draft',
    generator: 'copilot-host',
    createdAt: '2026-12-14T10:00:00Z',
    assumptions: ['Generated from synthetic sample prose; requires human review.'],
    sources: quoteSources,
    nodes,
    edges,
  })
}

function extractFreshnessId(prompt: string): string {
  expect(prompt).toContain('REQUIRED_BLUEPRINT_JSON_SCHEMA:')
  expect(prompt).toContain('"summary"')
  expect(prompt).toContain('"lane"')
  const match = prompt.match(/set the output id to exactly "(fresh-[^"]+)"/)
  if (!match?.[1]) throw new Error('Expected freshnessId in instructions')
  return match[1]
}

describe('Copilot agent host prose-to-blueprint generator (#23)', () => {
  it('asks the host to keep the document\'s own roles and system names, and keeps the verbatim-evidence rules', () => {
    const prompt = buildHostProseInstructions({
      name: 'Sample',
      domain: 'Test',
      documents: [{ id: 'requirement-document', title: 'Sample', text: '1. AP Clerk opens the exception in Dynamics 365 Finance.', kind: 'requirement', provenance: 'user' }],
    }, 'fresh-test')
    expect(prompt).toContain('ROLE_AND_SYSTEM_REQUIREMENTS:')
    expect(prompt).toContain('in the document\'s own words')
    expect(prompt).toContain('exactly as the document spells it')
    expect(prompt).toContain('VERBATIM_EVIDENCE_REQUIREMENTS:')
    expect(prompt).toContain('"fresh-test"')
  })

  it('turns prose and tabular documents into schema-valid blueprints with verified verbatim quotes and scores across the golden set', async () => {
    const report = await evaluateExtractionSuite(
      'copilot-host',
      EXTRACTION_SAMPLE_DOCUMENTS,
      async sample => {
        const host = new FakeAgentHost({
          sessions: {
            onDispatchAction: (_channel, action, emit) => {
              if (action.type === 'chat/turnStarted') {
                const turnId = String(action.turnId)
                const promptText = String((action.message as { text?: string } | undefined)?.text ?? '')
                const freshnessId = extractFreshnessId(promptText)
                const json = makeVerifiedModelJsonForSample(sample, freshnessId)
                emit({ type: 'chat/responsePart', turnId, part: { kind: 'markdown', id: 'p1', content: json.slice(0, 120) } })
                emit({ type: 'chat/delta', turnId, partId: 'p1', content: json.slice(120) })
                emit({ type: 'chat/turnComplete', turnId, duration: 25 })
              }
            },
          },
        })
        const generator = new AgentHostBlueprintGenerator({
          openConnection: () => AgentHostConnection.open(target, { connectTransport: async () => host.client }),
          getConsent: () => ({
            workspaceId: 'ws-test',
            accepted: true,
            acknowledgedDisclosure: true,
            updatedAt: '2026-12-14T10:00:00Z',
          }),
        })
        try {
          const request: GenerationRequest = {
            name: sample.title,
            domain: sample.domain,
            documents: [{ id: 'doc-1', title: sample.title, kind: 'requirement', text: sample.text }],
          }
          const blueprint = await generator.generate(request, { signal: new AbortController().signal, onStage: () => undefined })
          expect(blueprint.generator).toBe('copilot-host')
          expect(blueprint.reviewStatus).toBe('draft')
          expect(blueprintSchema.safeParse(blueprint).success).toBe(true)
          expect(validateBlueprint(blueprint).valid).toBe(true)
          return blueprint
        } finally {
          await host.stop()
        }
      },
    )

    process.stdout.write(`\n${formatEvaluationTable(report)}\n\n`)
    // Specifically verify narrative prose & Markdown table achieve high recall & verbatim source accuracy!
    const prose = report.documents.find(d => d.shape === 'narrative-prose')!
    const table = report.documents.find(d => d.shape === 'markdown-table')!
    expect(prose.stepRecall).toBe(1)
    expect(prose.sourceLinkAccuracy).toBe(1)
    expect(table.stepRecall).toBe(1)
    expect(table.sourceLinkAccuracy).toBe(1)
    expect(report.summary.overallScore).toBe(1)
  })

  it('keeps local page records out of the host prompt and preserves them with verified evidence', () => {
    const sample = EXTRACTION_SAMPLE_DOCUMENTS.find(d => d.shape === 'narrative-prose')!
    const request: GenerationRequest = {
      name: sample.title, domain: sample.domain,
      documents: [{ id: 'doc-1', title: sample.title, kind: 'requirement', provenance:'user',
        text: '[Page 1]\n' + sample.text,
        structure: {format:'pdf', records:[{position:'Page 1',text:sample.text}]},
      }],
    }
    const prompt = buildHostProseInstructions(request,'page-source')
    expect(prompt).toContain('[Page 1]')
    expect(prompt).not.toContain('"structure"')
    const result = verifyHostBlueprintOutput(makeVerifiedModelJsonForSample(sample,'page-source'),request,'page-source')
    expect(result.sources[0]).toEqual(request.documents[0])
  })

  it.each(['A\\|B', '\\~~~'])('keeps the staged escape in a Word table quote with %s', marker => {
    const sample = EXTRACTION_SAMPLE_DOCUMENTS.find(d => d.shape === 'narrative-prose')!
    const freshness = 'table-escape'
    const passage = 'Code | Activity | Role\n' + marker + ' | Verify the invoice number | Clerk'
    const request: GenerationRequest = {
      name: sample.title, domain: sample.domain,
      documents: [{ id: 'doc-1', title: sample.title, kind: 'requirement', text: sample.text + '\n' + passage }],
    }
    const output = JSON.parse(makeVerifiedModelJsonForSample(sample, freshness))
    output.sources[0].text = passage
    expect(verifyHostBlueprintOutput(JSON.stringify(output), request, freshness).sources.some(s => s.text === passage)).toBe(true)
    output.sources[0].text = passage.replace('\\', '')
    expect(() => verifyHostBlueprintOutput(JSON.stringify(output), request, freshness)).toThrow(
      expect.objectContaining({ check: 'quote-not-in-documents' }))
  })

  it.each([
    'Hold the invoice\r\n\t  until the reviewer approves.',
    'Read A\\|B\u00a0before\tpayment.',
    'Verify ' + '📦'.repeat(2001) + ' before releasing the hold.',
    'Review ' + ' '.repeat(4100) + 'only after receipt.',
  ])('keeps the complete original evidence span for case %#', passage => {
    const sample = EXTRACTION_SAMPLE_DOCUMENTS.find(d => d.shape === 'narrative-prose')!
    const request: GenerationRequest = {
      name: sample.title, domain: sample.domain,
      documents: [{ id: 'doc-1', title: sample.title, kind: 'requirement', text: '\n ' + sample.text + '\r\n  ' + passage + ' \nEnd.' }],
    }
    const output = JSON.parse(makeVerifiedModelJsonForSample(sample, 'original'))
    output.sources[0].text = passage.replace(/\s+/g, ' ')
    const verified = verifyHostBlueprintOutput(JSON.stringify(output), request, 'original')
    const quote = verified.sources.find(s => s.id === 'quote-1')!
    expect(quote.text === passage).toBe(true)
    expect(request.documents[0]!.text.includes(quote.text)).toBe(true)
    const directory = mkdtempSync(join(tmpdir(), 'composer-passage-'))
    try {
      const writer = new BlueprintStore(directory, [])
      try { writer.saveHostGeneratedBlueprint(verified) } finally { writer.close() }
      const reader = new BlueprintStore(directory, [])
      try {
        const saved = reader.getBlueprint(verified.id)
        expect(saved?.sources.find(s => s.id === 'quote-1')?.text === passage).toBe(true)
      } finally { reader.close() }
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it('takes provenance from the literal match before a whitespace-only match in another document', () => {
    const sample = EXTRACTION_SAMPLE_DOCUMENTS.find(d => d.shape === 'narrative-prose')!
    const request: GenerationRequest = {
      name: sample.title, domain: sample.domain,
      documents: [
        { id: 'doc-1', title: 'Example', kind: 'requirement', text: sample.text + '\nHold\tinvoice.', provenance: 'synthetic' },
        { id: 'doc-2', title: 'Policy', kind: 'policy', text: 'Hold invoice.', provenance: 'user' },
      ],
    }
    const output = JSON.parse(makeVerifiedModelJsonForSample(sample, 'literal'))
    output.sources[0].text = 'Hold invoice.'
    const result = verifyHostBlueprintOutput(JSON.stringify(output), request, 'literal')
    expect(result.sources.find(s => s.id === 'quote-1')).toMatchObject({
      text: 'Hold invoice.', kind: 'policy', provenance: 'user',
    })
  })

  it('rejects repeated expanded evidence that cannot fit in a saved blueprint', () => {
    const sample = EXTRACTION_SAMPLE_DOCUMENTS.find(d => d.shape === 'narrative-prose')!
    const request: GenerationRequest = {
      name: sample.title, domain: sample.domain,
      documents: [{ id: 'doc-1', title: sample.title, kind: 'requirement', text: sample.text + '\nHold' + ' '.repeat(30000) + 'invoice.' }],
    }
    const output = JSON.parse(makeVerifiedModelJsonForSample(sample, 'limit'))
    for (let i = 0; i < 20; i++) output.sources.push({ id: 'extra-' + i, text: 'Hold invoice.' })
    expect(() => verifyHostBlueprintOutput(JSON.stringify(output), request, 'limit'))
      .toThrow(expect.objectContaining({ check: 'schema' }))
  })

  it('rejects any step whose cited quote does not appear verbatim in the source (never repairs)', () => {
    const proseSample = EXTRACTION_SAMPLE_DOCUMENTS.find(d => d.shape === 'narrative-prose')!
    const request: GenerationRequest = {
      name: proseSample.title,
      domain: proseSample.domain,
      documents: [{ id: 'doc-1', title: proseSample.title, kind: 'requirement', text: proseSample.text }],
    }
    const freshnessId = 'fresh-verbatim-check'
    const validJson = makeVerifiedModelJsonForSample(proseSample, freshnessId)

    // Paraphrasing or altering a single number (`2,500` -> `2,600`) must reject immediately.
    const alteredJson = validJson.replace('2,500', '2,600').replace('quarantine.', 'quarantine area.')
    let alteredErr: unknown
    try { verifyHostBlueprintOutput(alteredJson, request, freshnessId) } catch (e) { alteredErr = e }
    expect(alteredErr).toMatchObject({ code: 'AGENT_HOST_OUTPUT_REJECTED', check: 'quote-not-in-documents' })

    // Removing a step's verified quote citation must reject without repairing.
    const parsed = JSON.parse(validJson) as { nodes: Array<{ evidenceIds: string[] }> }
    parsed.nodes[1]!.evidenceIds = ['doc-1']
    // Only concise docs <= 600 chars qualify for whole-doc citation; pad doc-1 over 600 chars to prove rejection.
    const longRequest: GenerationRequest = {
      ...request,
      documents: [{ ...request.documents[0]!, text: `${proseSample.text}\n${'Additional policy context. '.repeat(30)}` }],
    }
    let missingQuoteErr: unknown
    try { verifyHostBlueprintOutput(JSON.stringify(parsed), longRequest, freshnessId) } catch (e) { missingQuoteErr = e }
    expect(missingQuoteErr).toMatchObject({ code: 'AGENT_HOST_OUTPUT_REJECTED', check: 'step-without-quote' })

    // Cross-document quote attribution (quote from doc-2 emitted under doc-1 ID) must be rejected.
    const twoDocRequest: GenerationRequest = {
      name: proseSample.title,
      domain: proseSample.domain,
      documents: [
        { id: 'doc-1', title: 'Doc 1', kind: 'requirement', text: 'Completely unrelated short policy text.' },
        { id: 'doc-2', title: 'Doc 2', kind: 'requirement', text: proseSample.text },
      ],
    }
    const crossDocParsed = JSON.parse(validJson) as { sources: Array<{ id: string; text: string }>; nodes: Array<{ evidenceIds: string[] }> }
    crossDocParsed.sources = [{ id: 'doc-1', text: proseSample.expectedSteps[0]!.sourcePassage }]
    for (const node of crossDocParsed.nodes) node.evidenceIds = ['doc-1']
    let crossDocErr: unknown
    try { verifyHostBlueprintOutput(JSON.stringify(crossDocParsed), twoDocRequest, freshnessId) } catch (e) { crossDocErr = e }
    expect(crossDocErr).toMatchObject({ code: 'AGENT_HOST_OUTPUT_REJECTED' })

    // Unsafe narrative (shell command in description) must be rejected without repair.
    const unsafeParsed = JSON.parse(validJson) as { nodes: Array<{ description: string }> }
    unsafeParsed.nodes[0]!.description = 'Run powershell -Command "Remove-Item -Recurse C:\\"'
    let unsafeErr: unknown
    try { verifyHostBlueprintOutput(JSON.stringify(unsafeParsed), request, freshnessId) } catch (e) { unsafeErr = e }
    expect(unsafeErr).toMatchObject({ code: 'AGENT_HOST_OUTPUT_REJECTED', check: 'unsafe-narrative' })
  })

  it('sends nothing when consent is declined (leaving local-parser working) and revokes turn-scoped credentials after generation', async () => {
    const proseSample = EXTRACTION_SAMPLE_DOCUMENTS.find(d => d.shape === 'narrative-prose')!
    const request: GenerationRequest = {
      name: proseSample.title,
      domain: proseSample.domain,
      documents: [{ id: 'doc-1', title: proseSample.title, kind: 'requirement', text: proseSample.text }],
    }

    // 1. Declined consent sends ZERO requests to the host, while local-parser keeps working offline.
    let connectionOpened = false
    const declinedGenerator = new AgentHostBlueprintGenerator({
      openConnection: async () => {
        connectionOpened = true
        throw new Error('Should never open host connection when consent is declined')
      },
      getConsent: () => ({
        workspaceId: 'ws-test',
        accepted: false,
        acknowledgedDisclosure: false,
        updatedAt: '2026-12-14T10:00:00Z',
      }),
    })
    await expect(declinedGenerator.generate(request, { signal: new AbortController().signal, onStage: () => undefined }))
      .rejects.toMatchObject({ code: 'AGENT_HOST_CONSENT_REQUIRED' })
    expect(connectionOpened).toBe(false)
    expect(AGENT_HOST_CONSENT_DISCLOSURE).toContain('GitHub Copilot endpoints')
    expect(validateBlueprint(parseRequirementDocument(proseSample.title, proseSample.text)).valid).toBe(true)

    // 2. Turn-scoped credential loan is offered for the turn and revoked in finally.
    const host = new FakeAgentHost({
      sessions: {
        onDispatchAction: (_channel, action, emit) => {
          if (action.type === 'chat/turnStarted') {
            const turnId = String(action.turnId)
            const promptText = String((action.message as { text?: string } | undefined)?.text ?? '')
            const freshnessId = extractFreshnessId(promptText)
            const json = makeVerifiedModelJsonForSample(proseSample, freshnessId)
            emit({ type: 'chat/responsePart', turnId, part: { kind: 'markdown', id: 'p1', content: json } })
            emit({ type: 'chat/turnComplete', turnId, duration: 10 })
          }
        },
      },
    })
    const fakeCred: GitHubCredential = {
      source: { kind: 'env', label: 'AGENT_HOST_GITHUB_TOKEN' },
      withToken: reveal => reveal('gho_synthetic_turn_loan_token'),
      redact: text => text.replaceAll('gho_synthetic_turn_loan_token', '[redacted]'),
    }
    const loanGenerator = new AgentHostBlueprintGenerator({
      openConnection: () => AgentHostConnection.open(target, { connectTransport: async () => host.client }),
      getConsent: () => ({ workspaceId: 'ws-test', accepted: true, acknowledgedDisclosure: true, updatedAt: '2026-12-14T10:00:00Z' }),
      credential: fakeCred,
    })
    try {
      const bp = await loanGenerator.generate(request, { signal: new AbortController().signal, onStage: () => undefined })
      expect(bp.generator).toBe('copilot-host')
      expect(host.authentications.some(a => a.token === 'gho_synthetic_turn_loan_token')).toBe(true)
      expect(host.authentications.at(-1)?.token).toBe('')
      expect(host.holdsCredential).toBe(false)
    } finally {
      await host.stop()
    }
  })
})

describe('reporting a failed Copilot-hosted generation (#112)', () => {
  const sample = EXTRACTION_SAMPLE_DOCUMENTS.find(d => d.shape === 'narrative-prose')!
  const request: GenerationRequest = {
    name: sample.title,
    domain: sample.domain,
    documents: [{ id: 'doc-1', title: sample.title, kind: 'requirement', text: sample.text }],
  }
  const consent = { workspaceId: 'ws-test', accepted: true, acknowledgedDisclosure: true, updatedAt: '2026-12-14T10:00:00Z' }

  type Emit = (action: Record<string, unknown>) => void

  /** Runs one generation against a host that answers as `respond` says, and returns what was thrown and what was reported. */
  async function generate(respond: (turnId: string, freshnessId: string, emit: Emit) => void, options: Partial<AgentHostGeneratorOptions> = {}, asked: GenerationRequest = request) {
    const host = new FakeAgentHost({
      sessions: {
        onDispatchAction: (_channel, action, emit) => {
          const turnId = String(action.turnId)
          if (action.type === 'chat/turnStarted') {
            respond(turnId, extractFreshnessId(String((action.message as { text?: string } | undefined)?.text ?? '')), emit as Emit)
          } else if (action.type === 'chat/turnCancelled') {
            emit({ type: 'chat/turnCancelled', turnId, duration: 60 })
          }
        },
      },
    })
    const diagnostics: HostGenerationDiagnostic[] = []
    const generator = new AgentHostBlueprintGenerator({
      openConnection: () => AgentHostConnection.open(target, { connectTransport: async () => host.client }),
      getConsent: () => consent,
      onFailure: diagnostic => diagnostics.push(diagnostic),
      ...options,
    })
    try {
      const result = await generator.generate(asked, { signal: new AbortController().signal, onStage: () => undefined }).then(blueprint => ({ blueprint, error: undefined }), (error: unknown) => ({ blueprint: undefined, error }))
      return { ...result, diagnostics }
    } finally {
      await host.stop()
    }
  }

  const answer = (content: string): ((turnId: string, freshnessId: string, emit: Emit) => void) => (turnId, _freshnessId, emit) => {
    emit({ type: 'chat/responsePart', turnId, part: { kind: 'markdown', id: 'p1', content } })
    emit({ type: 'chat/turnComplete', turnId, duration: 25 })
  }

  it('says that the output was cut short, how long it was and how long the document was, with nothing of either', async () => {
    const { error, diagnostics } = await generate((turnId, freshnessId, emit) => answer(makeVerifiedModelJsonForSample(sample, freshnessId).slice(0, 400))(turnId, freshnessId, emit))
    expect(error).toMatchObject({ code: 'AGENT_HOST_OUTPUT_REJECTED', message: expect.stringMatching(/^The Copilot host answered, but its blueprint was rejected and nothing was saved\./) })
    expect(diagnostics).toHaveLength(1)
    expect(diagnostics[0]).toMatchObject({
      code: 'AGENT_HOST_OUTPUT_REJECTED', check: 'output-truncated', turnOutcome: 'completed', outputChars: 400, documents: 1, documentChars: sample.text.length,
      detail: 'The output ends before its JSON is complete (400 characters).',
    })
    expect(JSON.stringify(diagnostics[0])).not.toContain(sample.expectedSteps[0]!.label)
  })

  it('tells an answer that is not JSON, and one that is not an answer to this request, from the rest', async () => {
    const prose = await generate(answer('I could not read the document, but here is what I understood about it.'))
    expect(prose.diagnostics[0]).toMatchObject({ check: 'output-not-json', detail: 'The output is not JSON: it starts with other text (70 characters).', outputChars: 70 })
    const stale = await generate((turnId, _freshnessId, emit) => answer(makeVerifiedModelJsonForSample(sample, 'fresh-of-another-request'))(turnId, '', emit))
    expect(stale.diagnostics[0]).toMatchObject({ check: 'freshness', code: 'AGENT_HOST_OUTPUT_REJECTED' })
    const empty = await generate(answer(''))
    expect(empty.diagnostics[0]).toMatchObject({ check: 'output-empty', turnOutcome: 'completed', outputChars: 0 })
  })

  it('reports the error that the host gave for a turn that failed, with its type, and a turn that ran out of time', async () => {
    const failed = await generate((turnId, _freshnessId, emit) => {
      emit({ type: 'chat/error', turnId, duration: 30_000, part: { kind: 'error', error: { errorType: 'rate_limit', message: 'Too many requests. Try again in a minute.' } } })
    })
    expect(failed.error).toMatchObject({ code: 'AGENT_HOST_TURN_FAILED', message: expect.stringMatching(/^The Copilot host stopped with an error before it finished the blueprint/) })
    expect(failed.diagnostics[0]).toMatchObject({ check: 'turn-failed', turnOutcome: 'error', detail: 'The host ended the turn with outcome error, error kind rate-limit, and a message of 41 character(s) that is not kept.' })
    const slow = await generate((turnId, _freshnessId, emit) => {
      emit({ type: 'chat/responsePart', turnId, part: { kind: 'markdown', id: 'p1', content: '{"id":"fresh-' } })
    }, { turnTimeoutMs: 60 })
    expect(slow.error).toMatchObject({ code: 'AGENT_HOST_TIMEOUT' })
    expect(slow.diagnostics[0]).toMatchObject({ check: 'turn-timeout', turnOutcome: 'timeout', outputChars: 13 })
    expect(slow.diagnostics[0]!.detail).toMatch(/^Copilot agent host timed out before completing the blueprint, \d+ ms into the turn\.$/)
  })

  it('names the check of each rejection of what the output claims', async () => {
    const passage = sample.expectedSteps[0]!.sourcePassage
    const checks: Array<[string, (output: { sources: Array<Record<string, unknown>>; nodes: Array<Record<string, unknown>> }) => void]> = [
      ['no-steps', output => { output.nodes = [] }],
      ['invalid-step', output => { output.nodes = ['not a step'] as never }],
      ['step-without-evidence', output => { output.nodes[0]!.evidenceIds = [] }],
      ['step-unknown-source', output => { output.nodes[0]!.evidenceIds = ['quote-404'] }],
      ['quote-not-in-documents', output => { output.sources.push({ id: 'quote-x', text: 'A sentence that is in no document at all.' }) }],
      ['unsafe-narrative', output => { output.nodes[0]!.description = 'Run powershell -Command "Remove-Item -Recurse C:\\"' }],
    ]
    for (const [check, change] of checks) {
      const { error, diagnostics } = await generate((turnId, freshnessId, emit) => {
        const output = JSON.parse(makeVerifiedModelJsonForSample(sample, freshnessId)) as { sources: Array<Record<string, unknown>>; nodes: Array<Record<string, unknown>> }
        change(output)
        answer(JSON.stringify(output))(turnId, freshnessId, emit)
      })
      expect(error, check).toMatchObject({ code: 'AGENT_HOST_OUTPUT_REJECTED' })
      expect(diagnostics.map(diagnostic => diagnostic.check), check).toEqual([check])
      expect(JSON.stringify(diagnostics), check).not.toContain(passage)
    }
  })

  it('never puts into what it reports a word that a document, the model or the host wrote, whichever check fails', async () => {
    // Each of these is text that no log should hold: the name of a step, the name of a property, a quotation, a message of the host.
    const secrets = ['SSN-123-45-6789', 'ACCT-4111-1111-1111-1111', 'Project Falcon payroll', 'Confidential HR', 'Falcon salary memo', 'card number 4111 1111 1111 1111']
    const hostile: GenerationRequest = {
      name: 'Project Falcon payroll reconciliation',
      domain: 'Confidential HR',
      documents: [{ id: 'doc-1', title: 'Falcon salary memo', kind: 'requirement', text: sample.text }],
    }
    type Output = { sources: Array<Record<string, unknown>>; nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> }
    const cases: Array<[string, (output: Output) => void]> = [
      ['step-without-evidence', output => { output.nodes[0]!.id = secrets[0]!; output.nodes[0]!.evidenceIds = [] }],
      ['step-unknown-source', output => { output.nodes[0]!.id = secrets[0]!; output.nodes[0]!.evidenceIds = [secrets[1]!] }],
      ['quote-not-in-documents', output => { output.sources.push({ id: secrets[1]!, title: secrets[2]!, text: `The ${secrets[5]!} is expiring.` }) }],
      ['schema', output => { output.nodes[0]![secrets[0]!] = secrets[5]!; output.nodes[1]!.lane = '' }],
      ['structure', output => {
        const prefix = `${secrets[0]!}-`
        for (const node of output.nodes) node.id = `${prefix}${String(node.id)}`
        for (const edge of output.edges) { edge.id = `${secrets[1]!}-${String(edge.id)}`; edge.from = `${prefix}${String(edge.from)}`; edge.to = `${prefix}${String(edge.to)}` }
        // A step with no way forward, which the schema lets through and the graph rules do not.
        output.edges = output.edges.filter(edge => edge.from !== output.nodes[1]!.id)
      }],
    ]
    for (const [check, change] of cases) {
      const { error, diagnostics } = await generate((turnId, freshnessId, emit) => {
        const output = JSON.parse(makeVerifiedModelJsonForSample(sample, freshnessId)) as Output
        change(output)
        answer(JSON.stringify(output))(turnId, freshnessId, emit)
      }, {}, hostile)
      expect(error, check).toMatchObject({ code: 'AGENT_HOST_OUTPUT_REJECTED' })
      expect(diagnostics.map(diagnostic => diagnostic.check), `${check} ${diagnostics.map(diagnostic => diagnostic.detail).join(' | ')}`).toEqual([check])
      for (const secret of secrets) expect(JSON.stringify(diagnostics) + formatHostGenerationDiagnostic(diagnostics[0]!), `${check} must not hold ${secret}`).not.toContain(secret)
    }
    // Neither does a turn that the host ended with a message that quotes the request, or an output that is not JSON and quotes it.
    const failed = await generate((turnId, _freshnessId, emit) => {
      emit({ type: 'chat/error', turnId, duration: 10, part: { kind: 'error', error: { errorType: 'content_filter', message: `Refused ${secrets[2]!}: ${secrets[5]!}` } } })
    }, {}, hostile)
    expect(failed.diagnostics[0]).toMatchObject({ check: 'turn-failed', detail: expect.stringContaining('error kind filtered') })
    // A type that is well formed and holds text of the request is not a type that the Composer knows, so it is not kept either.
    const typed = await generate((turnId, _freshnessId, emit) => {
      emit({ type: 'chat/error', turnId, duration: 10, part: { kind: 'error', error: { errorType: `Employee${secrets[0]!}`, message: 'x' } } })
    }, {}, hostile)
    expect(typed.diagnostics[0]!.detail).toBe('The host ended the turn with outcome error, error kind unknown, and a message of 1 character(s) that is not kept.')
    const prose = await generate(answer(`Here is ${secrets[0]!} and ${secrets[5]!} in prose.`), {}, hostile)
    expect(prose.diagnostics[0]).toMatchObject({ check: 'output-not-json' })
    for (const secret of secrets) for (const run of [failed, typed, prose]) expect(JSON.stringify(run.diagnostics), secret).not.toContain(secret)
  })

  it('does not put a credential that was lent back together from what it removes, and a log that fails does not change the answer', async () => {
    const lent = 'lent-for-this-turn-only'
    const credential: GitHubCredential = {
      source: { kind: 'env', label: 'AGENT_HOST_GITHUB_TOKEN' },
      withToken: reveal => reveal(lent),
      redact: text => text.replaceAll(lent, '[redacted]'),
    }
    // An otherwise valid blueprint with a property whose name is the credential with a NUL in it, which JSON writes as an escape and a
    // schema check can quote back with the NUL in it: a log that removed the credential first and the NUL after would be left with it.
    const split = `${lent.slice(0, 8)}\u0000${lent.slice(8)}`
    const reconstructed = await generate((turnId, freshnessId, emit) => {
      const output = JSON.parse(makeVerifiedModelJsonForSample(sample, freshnessId)) as { nodes: Array<Record<string, unknown>> }
      output.nodes[0]![split] = 'x'
      answer(JSON.stringify(output))(turnId, freshnessId, emit)
    }, { credential })
    expect(reconstructed.diagnostics.map(diagnostic => diagnostic.check)).toEqual(['schema'])
    expect(JSON.stringify(reconstructed.diagnostics)).not.toContain(lent.slice(0, 8))
    const broken = await generate(answer('not JSON'), { onFailure: () => { throw new Error('the log is full') } })
    expect(broken.error).toMatchObject({ code: 'AGENT_HOST_OUTPUT_REJECTED' })
  })

  it('reports nothing for a generation that succeeds, and nothing when consent is declined, because nothing was sent', async () => {
    const succeeded = await generate((turnId, freshnessId, emit) => answer(makeVerifiedModelJsonForSample(sample, freshnessId))(turnId, freshnessId, emit))
    expect(succeeded.blueprint?.generator).toBe('copilot-host')
    expect(succeeded.diagnostics).toEqual([])
    const declined = await generate(answer('never asked'), { getConsent: () => ({ ...consent, accepted: false }) })
    expect(declined.error).toMatchObject({ code: 'AGENT_HOST_CONSENT_REQUIRED' })
    expect(declined.diagnostics).toEqual([])
  })
})

it.each(['valid','invalid','old','refusal','credential','revoked'] as const)('limits in-session correction and verifies final output (%s)',async mode=>{
 const sample=EXTRACTION_SAMPLE_DOCUMENTS[0]
 const request:GenerationRequest={name:sample.title,domain:sample.domain,documents:[{id:'doc-1',title:sample.title,kind:'requirement',text:sample.text}]}
 const prompts:string[]=[],channels:string[]=[]
 let valid='',rejected='',attempts=0
 const host=new FakeAgentHost({sessions:{onDispatchAction:(channel,action,emit)=>{
 if(action.type!=='chat/turnStarted')return
 const text=String((action.message as {text:string}).text)
 prompts.push(text)
 channels.push(String(channel))
 if(prompts.length===1){
 const id=extractFreshnessId(text)
 valid=makeVerifiedModelJsonForSample(sample,id)
 rejected='{"id":"'+id+'","name":"PRIVATE-FIRST-ANSWER","nodes":['
 if(mode==='credential')rejected+='{"label":"ghp_abcdefghijklmnop"'
 if(mode==='refusal')rejected='{"id":"'+id+'","refusal":"cannot comply"}'
 }
 const turnId=String(action.turnId)
 emit({type:'chat/responsePart',turnId,part:{kind:'markdown',id:'p1',content:prompts.length===2&&mode==='valid'?valid:rejected}})
 emit({type:'chat/turnComplete',turnId,duration:15})
 }}})
 const generator=new AgentHostBlueprintGenerator({
 openConnection:()=>AgentHostConnection.open(target,{connectTransport:async()=>host.client}),
 getConsent:()=>({workspaceId:'test',accepted:mode!=='revoked'||!prompts.length,acknowledgedDisclosure:true,disclosureVersion:mode==='old'?1:2,updatedAt:'2026-12-14T10:00:00Z'}),
 onCorrection:()=>{attempts++},turnTimeoutMs:3000,
 })
 try{
 const result=generator.generate(request,{signal:new AbortController().signal,onStage:()=>undefined})
 if(mode==='valid')expect(validateBlueprint(await result).valid).toBe(true)
 else await expect(result).rejects.toThrow()
 const retry=mode==='valid'||mode==='invalid'
 expect(prompts).toHaveLength(retry?2:1)
 expect(attempts).toBe(retry?1:0)
 if(retry){
 expect(channels[0]).toBe(channels[1])
 expect(prompts[1]).toBe('Return a complete replacement JSON using the original request, same id and verbatim evidence. Fix this validation check: output-truncated')
 }
 }finally{await host.stop()}
})
