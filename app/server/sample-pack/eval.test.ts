import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseRequirementDocument } from '../../src/domain/blueprint.js'
import { passageContext, replaySet } from '../../src/domain/document-set.js'
import { extractLocalBlueprint } from '../../src/ui/workbench.js'
import { BlueprintStore } from '../store.js'
import { DEFAULT_DATA_DIRECTORY } from '../paths.js'
import { DEFAULT_HOST_EVAL_API, EvalUsageError, parseEvalArguments } from './eval-arguments.js'
import {
  evaluateLocalParser,
  evaluateRenditions,
  formatPackReport,
  loadRenditions,
  localParserBlueprint,
  renditionId,
  reportOf,
  selectRenditions,
  type PackRendition,
} from './eval.js'
import { acceptEvaluationConsent, EVALUATION_WORKSPACE_MARKER, generateWithHost, readHostStatus } from './eval-host.js'

const STRUCTURED = new Set(['numbered-sop', 'bulleted-checklist', 'mixed-approvals', 'fenced-runbook'])

let renditions: PackRendition[]

beforeAll(async () => {
  renditions = await loadRenditions()
}, 60_000)

describe('sample pack evaluation (#105)', () => {
  it('loads every Markdown, Word and PDF file the way the Sources drawer reads it', () => {
    expect(renditions).toHaveLength(36)
    expect(renditions.filter(rendition => rendition.format === 'md')).toHaveLength(16)
    const word = renditions.find(rendition => rendition.format === 'docx')!
    const pdf = renditions.find(rendition => rendition.format === 'pdf')!
    expect(word.text).toMatch(/^\[Paragraph 1\]/)
    expect(pdf.text).toMatch(/^\[Page 1\]/)
    expect(selectRenditions(renditions, { formats: ['pdf'], documents: [pdf.slug] }).every(rendition => rendition.format === 'pdf' && rendition.slug === pdf.slug)).toBe(true)
  })

  describe('local parser floors', () => {
    const scoresOf = async () => {
      const evaluation = await evaluateLocalParser(renditions)
      const byId = new Map(evaluation.scores.map(score => [score.sampleId, score]))
      return renditions.map(rendition => ({ rendition, score: byId.get(`${rendition.slug}.${rendition.format}`)! }))
    }

    it('reads every step of the list documents in all three formats, with their systems and evidence, and no more than the document lists', async () => {
      for (const { rendition, score } of (await scoresOf()).filter(entry => STRUCTURED.has(entry.rendition.expectations.shape))) {
        const name = `${rendition.slug}.${rendition.format}`
        expect(score.stepRecall, name).toBe(1)
        expect(score.systemCoverage, name).toBe(1)
        expect(score.sourceLinkAccuracy, name).toBe(1)
        expect(score.extractedStepCount, name).toBe(score.expectedStepCount)
      }
    })

    it('reads the numbered step tables in Markdown, Word and PDF files with their roles and systems', async () => {
      const tables = (await scoresOf()).filter(entry => entry.rendition.expectations.shape === 'markdown-table')
      expect(tables.length).toBeGreaterThan(0)
      for (const { rendition, score } of tables) {
        const name = `${rendition.slug}.${rendition.format}`
        expect(score.stepRecall, name).toBe(1)
        expect(score.roleAccuracy, name).toBe(1)
        expect(score.systemCoverage, name).toBe(1)
        expect(score.sourceLinkAccuracy, name).toBe(1)
        expect(score.extractedStepCount, name).toBe(score.expectedStepCount)
      }
    })

    it('does not read prose, and does not infer roles or decisions, which are the documented gaps of the offline parser', async () => {
      const scores = await scoresOf()
      for (const { rendition, score } of scores.filter(entry => entry.rendition.expectations.shape === 'narrative-prose')) {
        expect(score.stepRecall, `${rendition.slug}.${rendition.format}`).toBe(0)
        expect(score.extractedStepCount).toBe(0)
      }
      for (const { rendition, score } of scores.filter(entry => entry.rendition.expectations.shape !== 'markdown-table')) {
        expect(score.roleAccuracy, `${rendition.slug}.${rendition.format}`).toBe(0)
      }
      for (const { rendition, score } of scores) expect(score.decisionApprovalRecall, `${rendition.slug}.${rendition.format}`).toBe(0)
    })

    it('keeps the filename in the display copy without shifting source lines', () => {
      const rendition = renditions[0]
      expect(localParserBlueprint(rendition).sources[0].text).toBe(`# ${renditionId(rendition)}\n\n${rendition.text}`)
    })

    it('matches the workbench and reopens exact line evidence for every LF and CRLF rendition', async () => {
      const directory = await mkdtemp(join(tmpdir(), 'composer-sample-replay-'))
      const drafts = []
      let store = new BlueprintStore(directory, [])
      try {
        for (const rendition of renditions) {
          const title = renditionId(rendition)
          for (const ending of ['\n', '\r\n']) {
            const text = rendition.text.replace(/\r?\n/g, ending)
            const scored = localParserBlueprint({ ...rendition, text })
            const draft = extractLocalBlueprint({
              name: rendition.expectations.title, domain: 'Sample evaluation',
              documents: [{ id: 'sample-file', title, text, ...(rendition.structure ? {structure:rendition.structure} : {}), kind: 'requirement', provenance: 'user' }],
            })
            expect(scored.nodes, title).toEqual(draft.nodes)
            expect(scored.edges, title).toEqual(draft.edges)
            expect(scored.sources, title).toEqual(draft.sources)
            expect(draft.sources[0].structure).toBeUndefined()
            if (rendition.format !== 'md') {
              expect(rendition.structure?.format).toBe(rendition.format)
              expect(draft.sources.find(item => item.id === 'sample-file')?.structure).toEqual(rendition.structure)
            }
            store.saveEditedBlueprint(draft)
            drafts.push(draft)
          }
        }
        store.close()
        store = new BlueprintStore(directory, [])
        for (const draft of drafts) {
          const saved = store.getBlueprint(draft.id)!
          const original = saved.sources.find(s => s.id === 'sample-file')!
          expect(saved.sources).toEqual(draft.sources)
          const replay = replaySet(saved.name, saved.sources)
          expect(replay.nodes).toEqual(draft.nodes)
          expect(replay.sources).toEqual(draft.sources)
          const lines = original.text.split(/\r?\n/)
          const ending = original.text.includes('\r\n') ? '\r\n' : '\n'
          for (const node of saved.nodes.filter(n => n.id.startsWith('step-') || n.id === 'document-approval')) {
            for (const id of node.evidenceIds.filter(key => key !== 'local-parser-policy')) {
              expect(id).toMatch(/^doc-1-line-\d+$/)
              const first = Number(id.split('-').at(-1)) - 1
              const quote = saved.sources.find(s => s.id === id)!.text
              const count = quote.split(/\r?\n/).length
              expect(passageContext(saved.sources, saved.sources.find(s => s.id === id)!)).toMatchObject({
                title: original.title, start: first + 1, end: first + count,
              })
              expect(quote, original.title + ' ' + id).toBe(lines.slice(first, first + count).join(ending))
            }
          }
        }
        expect(drafts).toHaveLength(72)
      } finally {
        store.close()
        await rm(directory, { recursive: true, force: true })
      }
    }, 30_000)
  })

  describe('evaluation harness', () => {
    it('keeps only bounded categories and durations for failed hosted requests', async () => {
      const codes = ['TURN_FAILED', 'OUTPUT_REJECTED', 'ARBITRARY']
      const result = await evaluateRenditions('copilot-host', renditions.slice(0,3), () => {
        throw Error('/api/agent-host/generate answered 502 AGENT_HOST_' + codes.shift() + ': private detail')
      })
      const report = reportOf(result)
      expect(report.failures.map(f=>f.reason)).toEqual(['Host turn failed','Blueprint rejected','Unclassified failure'])
      expect(report.failures.every(f=>Number.isFinite(f.durationMs))).toBe(true)
      expect(JSON.stringify(report)).not.toContain('private detail')
      expect(formatPackReport(report)).toContain(' ms)')
    })

    it('scores a generator that fails on a file as zero for it and reports the reason', async () => {
      const [first, second] = renditions
      const evaluation = await evaluateRenditions('broken', [first, second], rendition => {
        if (rendition === first) throw new Error('The host timed out.')
        return parseRequirementDocument(rendition.expectations.title, rendition.text)
      })
      expect(evaluation.failures).toEqual([{ sampleId: `${first.slug}.${first.format}`, reason: 'The host timed out.' }])
      expect(evaluation.scores[0]).toMatchObject({ stepRecall: 0, extractedStepCount: 0, overallScore: 0 })
      const report = reportOf(evaluation)
      expect(formatPackReport(report)).toContain('### Failures')
      expect(formatPackReport(report)).toContain('The host timed out.')
    })

    it('groups the scores by shape and by format and counts precision from the extracted steps', async () => {
      const records = selectRenditions(renditions, { documents: ['period-close-journal-variance-review'] })
      const original = reportOf(await evaluateLocalParser(records))
      expect(original.overall.extractedSteps).toBe(27)
      expect(original.overall.precision).toBe(1)
      expect(original.gaps).toEqual([])
      for (const rendition of records) {
        const draft = localParserBlueprint(rendition)
        const approval = draft.nodes.find(node => node.id === 'document-approval')!
        const quote = draft.sources.find(source => source.id === approval.evidenceIds[1])!
        expect(quote.text).toContain('signed reconciliation schedule')
        expect(quote.text).toContain('investigation log')
        expect(rendition.text).toContain(quote.text)
      }
      // Without an explicit inventory heading the same bullet list must stay visible.
      const changed = records.map(r => ({ ...r, text: r.text.replace('Records', 'Tasks') }))
      for (const r of changed) if (r.structure) expect(() => localParserBlueprint(r)).toThrow('Source structure')
      // A user edit creates a new text source, without the obsolete binary evidence.
      const report = reportOf(await evaluateLocalParser(changed.map(r => ({ ...r, structure: undefined }))))
      expect(report.byFormat.map(summary => summary.group)).toEqual(['docx', 'md', 'pdf'])
      expect(report.byShape.map(summary => summary.group)).toEqual(['numbered-sop'])
      // The document lists four records as bullets, which a line-based parser reads as steps.
      expect(report.overall.extractedSteps).toBe(3 * 13)
      expect(report.overall.precision).toBeCloseTo(27 / 39)
      expect(report.gaps).toHaveLength(3)
      for (const gap of report.gaps) {
        expect(gap.expected).toEqual([])
        expect(gap.generated).toHaveLength(4)
        expect(formatPackReport(report)).toContain(gap.generated.join(', '))
      }
    })
  })

  describe('host generator client', () => {
    let server: Server
    let base = ''
    let evaluationDirectory = ''
    let workspaceId = ''
    const received: { path: string; body: unknown }[] = []

    const readBody = (request: IncomingMessage): Promise<unknown> => new Promise(resolveBody => {
      const chunks: Buffer[] = []
      request.on('data', chunk => chunks.push(chunk))
      request.on('end', () => resolveBody(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined))
    })

    beforeAll(async () => {
      // The API reports its data directory with a trailing separator.
      evaluationDirectory = await mkdtemp(join(tmpdir(), 'pbc-eval-workspace-'))
      workspaceId = `${evaluationDirectory}${sep}`
      server = createServer(async (request, response) => {
        const body = await readBody(request)
        received.push({ path: request.url ?? '', body })
        response.setHeader('Content-Type', 'application/json')
        if (request.url === '/api/agent-host/status') {
          response.end(JSON.stringify({ available: true, consent: { workspaceId, accepted: false, acknowledgedDisclosure: false } }))
        } else if (request.url === '/api/agent-host/consent') {
          response.end(JSON.stringify({ consent: { accepted: true } }))
        } else if (request.url === '/api/agent-host/generate' && (body as { name?: string }).name?.startsWith('Turn failure')) {
          response.statusCode = 502
          response.setHeader('X-Composer-Host-Kind', (body as { name: string }).name === 'Turn failure' ? 'quota' : 'private detail')
          response.end(JSON.stringify({ error: 'private response', code: 'AGENT_HOST_TURN_FAILED' }))
        } else if (request.url === '/api/agent-host/generate' && (body as { name?: string }).name === 'Refused') {
          response.statusCode = 409
          response.end(JSON.stringify({ error: 'Consent is required.', code: 'AGENT_HOST_CONSENT_REQUIRED' }))
        } else if (request.url === '/api/agent-host/generate') {
          response.statusCode = 201
          response.end(JSON.stringify({ blueprint: { id: 'host-bp-1' } }))
        } else {
          response.statusCode = 404
          response.end('{}')
        }
      })
      await new Promise<void>(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    })

    afterAll(async () => {
      await new Promise<void>(resolveClose => server.close(() => resolveClose()))
      await rm(evaluationDirectory, { recursive: true, force: true })
    })

    it('records consent only where the data directory is marked as an evaluation workspace', async () => {
      const status = await readHostStatus(base)
      const before = received.length

      // A directory other than the default one can still be the user's own workspace, so it needs the marker file.
      await expect(acceptEvaluationConsent(base, status)).rejects.toThrow(/not marked as an evaluation workspace/)
      await mkdir(join(evaluationDirectory, EVALUATION_WORKSPACE_MARKER))
      await expect(acceptEvaluationConsent(base, status)).rejects.toThrow(/not marked as an evaluation workspace/)
      await expect(acceptEvaluationConsent(base, { ...status, consent: { ...status.consent, workspaceId: DEFAULT_DATA_DIRECTORY } })).rejects.toThrow(/your own workspace/)
      expect(received).toHaveLength(before)

      await rm(join(evaluationDirectory, EVALUATION_WORKSPACE_MARKER), { recursive: true })
      await writeFile(join(evaluationDirectory, EVALUATION_WORKSPACE_MARKER), '')
      await acceptEvaluationConsent(base, status)
      expect(received.at(-1)).toMatchObject({ path: '/api/agent-host/consent', body: { accepted: true, acknowledgedDisclosure: true } })
    })

    it('sends the text of one file as the requirement document and returns the blueprint', async () => {
      const rendition = renditions[0]
      await expect(generateWithHost(base, rendition)).resolves.toEqual({ id: 'host-bp-1' })
      expect(received.at(-1)).toMatchObject({
        path: '/api/agent-host/generate',
        body: { name: rendition.expectations.title, domain: rendition.expectations.domain, documents: [{ id: 'requirement-document', text: rendition.text, kind: 'requirement', provenance: 'user' }] },
      })
    })

    it('retains only recognized turn categories from the local API and never retries', async () => {
      const count = received.length
      const samples = ['Turn failure', 'Turn failure untrusted'].map(title => ({
        ...renditions[0], expectations: { ...renditions[0].expectations, title },
      }))
      const result = await evaluateRenditions('copilot-host', samples, sample => generateWithHost(base, sample))
      expect(received.length - count).toBe(2)
      expect(result.failures.map(f => f.reason)).toEqual(['Host turn failed (quota)', 'Host turn failed'])
      expect(JSON.stringify(reportOf(result))).not.toContain('private')
    })

    it('names the API error code when the host refuses', async () => {
      const rendition = { ...renditions[0], expectations: { ...renditions[0].expectations, title: 'Refused' } }
      await expect(generateWithHost(base, rendition)).rejects.toThrow(/409 AGENT_HOST_CONSENT_REQUIRED: Consent is required\./)
    })

    it('reaches the API whether or not the address ends in a slash', async () => {
      for (const address of [base, `${base}/`, `${base}//`]) {
        await readHostStatus(address)
        expect(received.at(-1)?.path, address).toBe('/api/agent-host/status')
      }
    })
  })
})

describe('sample evaluation command line (#105)', () => {
  it('reads the defaults, and each option with its value', () => {
    expect(parseEvalArguments([])).toEqual({ help: false, generators: ['local'], formats: undefined, documents: undefined, api: DEFAULT_HOST_EVAL_API, acceptConsent: false, json: undefined })
    expect(parseEvalArguments(['--generators', 'local, host', '--formats', 'md,pdf', '--documents', 'a,b', '--api', 'http://localhost:4181/', '--accept-consent-v2', '--json', 'out.json'])).toEqual({
      help: false, generators: ['local', 'host'], formats: ['md', 'pdf'], documents: ['a', 'b'], api: 'http://localhost:4181', acceptConsent: true, json: 'out.json',
    })
    expect(parseEvalArguments(['-h']).help).toBe(true)
  })

  it('refuses an option that has no value, so that a mistake never widens what runs', () => {
    for (const option of ['--documents', '--formats', '--generators', '--api', '--json']) {
      expect(() => parseEvalArguments([option]), option).toThrow(EvalUsageError)
      expect(() => parseEvalArguments([option, '--accept-consent-v2']), option).toThrow(/needs a value/)
      expect(() => parseEvalArguments([option, '  ']), option).toThrow(/needs a value/)
    }
    // The case that would have sent every document to GitHub Copilot.
    expect(() => parseEvalArguments(['--generators', 'host', '--formats', 'md', '--documents'])).toThrow(/--documents needs a value/)
    expect(() => parseEvalArguments(['--documents', ','])).toThrow(/at least one value/)
  })

  it('refuses unknown options, stray words, repeated options, and values that cannot be used', () => {
    expect(() => parseEvalArguments(['--document', 'a'])).toThrow(/Unknown option --document/)
    expect(() => parseEvalArguments(['host'])).toThrow(/Unexpected argument "host"/)
    expect(() => parseEvalArguments(['--formats', 'md', '--formats', 'pdf'])).toThrow(/more than once/)
    expect(() => parseEvalArguments(['--generators', 'cloud'])).toThrow(/Unknown generator "cloud"/)
    expect(() => parseEvalArguments(['--formats', 'rtf'])).toThrow(/Unknown format "rtf"/)
  })

  it('accepts only the address of a loopback API, as an origin', () => {
    expect(parseEvalArguments(['--api', 'http://127.0.0.1:4180//']).api).toBe('http://127.0.0.1:4180')
    expect(parseEvalArguments(['--api', 'http://[::1]:4180']).api).toBe('http://[::1]:4180')
    for (const address of ['https://example.com', 'http://192.168.1.20:4180', 'ftp://127.0.0.1', 'not a url', 'http://127.0.0.1:4180/composer', 'http://user:secret@127.0.0.1:4180', 'http://127.0.0.1:4180/?x=1']) {
      expect(() => parseEvalArguments(['--api', address]), address).toThrow(EvalUsageError)
    }
  })
})
