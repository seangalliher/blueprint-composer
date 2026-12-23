import { beforeAll, describe, expect, it } from 'vitest'
import { candidatePassages } from '../../src/domain/procedure-review.js'
import { parseRequirementDocument } from '../../src/domain/blueprint.js'
import { evaluateExtractionSuite } from '../../src/domain/extraction-eval.js'
import { getSeedBlueprints } from '../../src/domain/seeds.js'
import { extractDocumentText } from '../document-extract.js'
import { buildDocument, buildSamplePack, PACK_SPECS, type PackDocument, type SamplePack } from './pack.js'
import { blocksToMarkdown, type Block } from './blocks.js'
import { buildPdf } from './pdf-writer.js'
import { buildDocx } from './docx-writer.js'
import { comparePack } from './pack-files.js'
import { toSampleDocument } from './spec.js'

const collapse = (text: string): string => text.replace(/\s+/g, ' ').trim()
const STRUCTURED = new Set(['numbered-sop', 'bulleted-checklist', 'mixed-approvals', 'fenced-runbook'])

let pack: SamplePack

beforeAll(async () => {
  pack = await buildSamplePack()
})

const markdownOf = (document: PackDocument): string => document.rendered.markdown

describe('sample process document pack (#104)', () => {
  it('keeps numbered payload examples out of all three process maps, including nested markers', async () => {
    const blocks: Block[] = [
      { type: 'numbered', items: ['Review the request.'] },
      { type: 'code', lines: ['1. Example only', '```', '2. Still an example'] },
      { type: 'numbered', items: ['Record the review.'] },
    ]
    const texts = [
      blocksToMarkdown(blocks),
      (await extractDocumentText('example.docx', await buildDocx(blocks))).text,
      (await extractDocumentText('example.pdf', buildPdf(blocks))).text,
    ]
    for (const text of texts) {
      expect(text).toContain('Still an example')
      const steps = parseRequirementDocument('Example', text).nodes.filter(node => node.id.startsWith('step-'))
      expect(steps.map(node => node.label), text).toEqual(['Review the request.', 'Record the review.'])
    }
  })

  it('describes each of the 16 BPC templates once, in its own area, with unique documents', () => {
    const templates = getSeedBlueprints().filter(blueprint => blueprint.bpc)
    expect(PACK_SPECS.map(spec => spec.templateId).sort()).toEqual(templates.map(template => template.id).sort())
    expect(new Set(PACK_SPECS.map(spec => spec.slug)).size).toBe(16)
    expect(new Set(PACK_SPECS.map(spec => spec.documentNumber)).size).toBe(16)
    expect(new Set(pack.documents.map(document => document.area.id)).size).toBe(16)
  })

  it('covers every document shape and every file format', () => {
    expect(new Set(PACK_SPECS.map(spec => spec.shape))).toEqual(new Set(['numbered-sop', 'bulleted-checklist', 'mixed-approvals', 'fenced-runbook', 'markdown-table', 'narrative-prose']))
    const formats = new Set(PACK_SPECS.flatMap(spec => spec.formats))
    expect(formats).toEqual(new Set(['docx', 'pdf']))
  })

  it('matches the files checked in under samples/process-documents', async () => {
    const difference = await comparePack(pack)
    expect(difference).toEqual({ missing: [], changed: [], extra: [] })
  })

  it('builds byte-identical files on every run', async () => {
    const spec = PACK_SPECS.find(candidate => candidate.formats.includes('docx') && candidate.formats.includes('pdf'))!
    const first = await buildDocument(spec)
    const second = await buildDocument(spec)
    expect(second.files.map(file => file.content.toString('base64'))).toEqual(first.files.map(file => file.content.toString('base64')))
  })

  it('offers only sourced narrative procedure sentences for optional review across six renditions', async () => {
    let total = 0
    let renditions = 0
    for (const document of pack.documents.filter(d => d.spec.shape === 'narrative-prose')) {
      const expected = document.expectations.expectedSteps.map(step => collapse(step.sourcePassage))
      for (const file of document.files.filter(candidate => /\.(md|docx|pdf)$/.test(candidate.path))) {
        const source = file.path.endsWith('.md') ? markdownOf(document)
          : (await extractDocumentText(file.path.split('/').at(-1)!, file.content)).text
        const rows = candidatePassages(source)
        expect(rows.map(row => collapse(row.quote)), file.path).toEqual(expected.filter(t => !/\bnot\b/i.test(t)))
        expect(rows.every(row => source.includes(row.quote))).toBe(true)
        expect(parseRequirementDocument('Review', source).nodes.some(node => node.id.startsWith('step-'))).toBe(false)
        total += rows.length
        renditions++
      }
    }
    expect({ total, renditions }).toEqual({ total: 48, renditions: 6 })
  })

  it('keeps every expected passage verbatim in the Markdown source', () => {
    for (const document of pack.documents) {
      const text = collapse(markdownOf(document))
      expect(document.expectations.expectedSteps.length).toBeGreaterThanOrEqual(8)
      for (const step of document.expectations.expectedSteps) {
        expect(text, `${document.spec.slug}: ${step.id}`).toContain(collapse(step.sourcePassage))
        if (step.system) expect(text.toLowerCase(), `${document.spec.slug}: ${step.id} names ${step.system}`).toContain(step.system.toLowerCase())
      }
    }
  })

  it('keeps every expected passage in the text extracted from each Word and PDF rendition', async () => {
    let renditions = 0
    for (const document of pack.documents) {
      for (const file of document.files.filter(candidate => /\.(docx|pdf)$/.test(candidate.path))) {
        const extracted = await extractDocumentText(file.path.split('/').at(-1)!, file.content)
        const text = collapse(extracted.text)
        for (const step of document.expectations.expectedSteps) {
          expect(text, `${file.path}: ${step.id}`).toContain(collapse(step.sourcePassage))
        }
        renditions += 1
      }
    }
    expect(renditions).toBe(PACK_SPECS.reduce((total, spec) => total + spec.formats.length, 0))
  }, 120_000)

  it('scores a blueprint built from the expected steps as perfect on every document', async () => {
    const report = await evaluateExtractionSuite(
      'expected-steps',
      pack.documents.map(document => toSampleDocument(document.expectations, markdownOf(document))),
      sample => ({
        id: sample.id,
        name: sample.title,
        domain: sample.domain,
        version: 1,
        reviewStatus: 'draft' as const,
        generator: 'copilot-studio' as const,
        summary: sample.summary,
        assumptions: ['Built from the expected steps'],
        createdAt: '2026-10-15T12:00:00.000Z',
        sources: sample.expectedSteps.map(step => ({ id: `src-${step.id}`, title: step.label, text: step.sourcePassage, kind: 'requirement' as const, provenance: 'user' as const })),
        nodes: sample.expectedSteps.map(step => ({
          id: step.id,
          label: step.label,
          kind: step.kind === 'decision' ? 'decision' as const : step.kind === 'approval' ? 'approval' as const : 'action' as const,
          lane: step.role,
          description: `${step.label}${step.system ? ` in ${step.system}` : ''}`,
          evidenceIds: [`src-${step.id}`],
        })),
        edges: [],
      }),
    )
    expect(report.summary.stepRecall).toBe(1)
    expect(report.summary.roleAccuracy).toBe(1)
    expect(report.summary.decisionApprovalRecall).toBe(1)
    expect(report.summary.sourceLinkAccuracy).toBe(1)
    expect(report.summary.systemCoverage).toBe(1)
  })

  it('lets the local parser read every step of the Markdown list documents and nothing but the lists', async () => {
    const structured = pack.documents.filter(document => STRUCTURED.has(document.spec.shape))
    const report = await evaluateExtractionSuite(
      'local-parser',
      structured.map(document => toSampleDocument(document.expectations, markdownOf(document))),
      sample => parseRequirementDocument(sample.title, sample.text),
    )
    for (const [index, result] of report.documents.entries()) {
      expect(result.stepRecall, structured[index].spec.slug).toBe(1)
      expect(result.sourceLinkAccuracy, structured[index].spec.slug).toBe(1)
      expect(result.extractedStepCount, structured[index].spec.slug).toBe(result.expectedStepCount)
    }
  })
})
