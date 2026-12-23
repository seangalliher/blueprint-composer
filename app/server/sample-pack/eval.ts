import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseDocumentSet } from '../../src/domain/document-set.js'
import type { Blueprint } from '../../src/domain/contracts.js'
import { scoreExtractedBlueprint, type DocumentEvaluationScore } from '../../src/domain/extraction-eval.js'
import type { ExtractionSampleDocument } from '../../src/domain/extraction-eval-fixtures.js'
import { extractDocumentText } from '../document-extract.js'
import { HostedTurnFailure } from './eval-host.js'
import { PACK_DIRECTORY } from './pack-files.js'
import { toSampleDocument, type PackExpectations } from './spec.js'

export type PackFormat = 'md' | 'docx' | 'pdf'

export const PACK_FORMATS: readonly PackFormat[] = ['md', 'docx', 'pdf']

export interface PackRendition {
  readonly slug: string
  readonly areaId: string
  readonly format: PackFormat
  readonly expectations: PackExpectations
  /** What a generator reads: the Markdown file, or the text the Sources drawer extracts from the Word or PDF file. */
  readonly structure?: import('../../src/domain/source-structure.js').SourceStructure
  readonly text: string
}

interface ManifestDocument {
  readonly slug: string
  readonly areaId: string
  readonly files: readonly { readonly path: string }[]
}

export const renditionId = (rendition: Pick<PackRendition, 'slug' | 'format'>): string => `${rendition.slug}.${rendition.format}`

export async function loadRenditions(directory: string = PACK_DIRECTORY): Promise<PackRendition[]> {
  const manifest = JSON.parse(await readFile(join(directory, 'manifest.json'), 'utf8')) as { documents: ManifestDocument[] }
  const renditions: PackRendition[] = []
  for (const document of manifest.documents) {
    const expectations = JSON.parse(await readFile(join(directory, document.areaId, `${document.slug}.expected.json`), 'utf8')) as PackExpectations
    for (const format of PACK_FORMATS) {
      if (!document.files.some(file => file.path === `${document.areaId}/${document.slug}.${format}`)) continue
      const buffer = await readFile(join(directory, document.areaId, `${document.slug}.${format}`))
      const binary = format === 'md' ? undefined : await extractDocumentText(`${document.slug}.${format}`, buffer)
      renditions.push({ slug: document.slug, areaId: document.areaId, format, expectations, text: binary?.text ?? buffer.toString('utf8'), ...(binary ? {structure:binary.structure} : {}) })
    }
  }
  return renditions
}

export interface RenditionFilter {
  readonly formats?: readonly PackFormat[]
  readonly documents?: readonly string[]
}

export function selectRenditions(renditions: readonly PackRendition[], filter: RenditionFilter = {}): PackRendition[] {
  return renditions.filter(rendition => (
    (!filter.formats || filter.formats.includes(rendition.format))
    && (!filter.documents || filter.documents.includes(rendition.slug))
  ))
}

// Never persist API response text, model output or exception details in a hosted report.
function hostedFailure(error: unknown): string {
  if (error instanceof HostedTurnFailure && error.category) return 'Host turn failed (' + error.category + ')'
  const message = error instanceof Error ? error.message : ''
  const code = /^\/api\/agent-host\/generate answered \d{3} AGENT_HOST_([A-Z_]+)(?::|$)/.exec(message)?.[1]
  switch (code) {
    case 'TURN_FAILED': return 'Host turn failed'
    case 'OUTPUT_REJECTED': return 'Blueprint rejected'
    case 'TIMEOUT': return 'Host timed out'
    case 'CONSENT_REQUIRED': return 'Consent required'
    case 'AUTH_REFUSED': case 'CREDENTIAL_UNAVAILABLE': case 'CREDENTIAL_SOURCE_INVALID': return 'Authentication unavailable'
    case 'NOT_FOUND': case 'UNREACHABLE': case 'ENDPOINT_REFUSED': case 'PROXY_BLOCKED': return 'Connection unavailable'
    default: return error instanceof Error && error.name === 'TimeoutError' ? 'Request timed out' : 'Unclassified failure'
  }
}

export interface RenditionFailure {
  readonly durationMs?: number
  readonly sampleId: string
  readonly reason: string
}

export interface PackEvaluation {
  readonly generatorName: string
  readonly scores: readonly DocumentEvaluationScore[]
  readonly failures: readonly RenditionFailure[]
}

export interface EvaluationProgress {
  readonly position: number
  readonly total: number
  readonly sampleId: string
  readonly seconds: number
  readonly score: DocumentEvaluationScore
  readonly failure?: string
}

const sampleOf = (rendition: PackRendition): ExtractionSampleDocument => ({
  ...toSampleDocument(rendition.expectations, rendition.text),
  id: renditionId(rendition),
})

/** A generator that fails on a file scores zero for it, so a failure lowers the averages instead of hiding. */
function zeroScore(sample: ExtractionSampleDocument): DocumentEvaluationScore {
  return {
    sampleId: sample.id,
    title: sample.title,
    shape: sample.shape,
    expectedStepCount: sample.expectedSteps.length,
    extractedStepCount: 0,
    matchedStepCount: 0,
    stepRecall: 0,
    roleAccuracy: 0,
    decisionApprovalExpected: sample.expectedSteps.filter(step => step.kind !== 'step').length,
    decisionApprovalRecall: 0,
    sourceLinkAccuracy: 0,
    systemCoverage: 0,
    overallScore: 0,
    unmatched: null,
    stepMatches: [],
  }
}

export async function evaluateRenditions(
  generatorName: string,
  renditions: readonly PackRendition[],
  extractor: (rendition: PackRendition) => Blueprint | Promise<Blueprint>,
  onProgress?: (progress: EvaluationProgress) => void,
): Promise<PackEvaluation> {
  const scores: DocumentEvaluationScore[] = []
  const failures: RenditionFailure[] = []
  for (const [index, rendition] of renditions.entries()) {
    const sample = sampleOf(rendition)
    const started = Date.now()
    let score: DocumentEvaluationScore
    let failure: string | undefined
    try {
      score = scoreExtractedBlueprint(sample, await extractor(rendition))
    } catch (error) {
      const hosted = generatorName === 'copilot-host'
      failure = hosted ? hostedFailure(error) : error instanceof Error ? error.message : String(error)
      failures.push({ sampleId: sample.id, reason: failure, ...(hosted ? { durationMs: Date.now() - started } : {}) })
      score = zeroScore(sample)
    }
    scores.push(score)
    onProgress?.({ position: index + 1, total: renditions.length, sampleId: sample.id, seconds: (Date.now() - started) / 1000, score, ...(failure ? { failure } : {}) })
  }
  return { generatorName, scores, failures }
}

/** Score the same independent source and citations as a one-file workbench import.
 * The filename heading belongs only in the combined display copy. */
export const localParserBlueprint = (rendition: PackRendition): Blueprint => parseDocumentSet(
  rendition.expectations.title,
  [{ id: 'sample-file', title: renditionId(rendition), text: rendition.text, ...(rendition.structure ? {structure:rendition.structure} : {}), kind: 'requirement', provenance: 'user' }],
)

export const evaluateLocalParser = (renditions: readonly PackRendition[]): Promise<PackEvaluation> => (
  evaluateRenditions('local-parser', renditions, localParserBlueprint)
)

export interface GroupSummary {
  readonly group: string
  readonly files: number
  readonly expectedSteps: number
  readonly extractedSteps: number
  readonly matchedSteps: number
  readonly recall: number
  /** Matched steps over extracted steps: the share of what was extracted that is a real step. */
  readonly precision: number
  readonly roles: number
  readonly controls: number
  readonly systems: number
  readonly sources: number
  readonly overall: number
}

function summarize(group: string, scores: readonly DocumentEvaluationScore[]): GroupSummary {
  const sum = (pick: (score: DocumentEvaluationScore) => number) => scores.reduce((total, score) => total + pick(score), 0)
  const average = (pick: (score: DocumentEvaluationScore) => number) => (scores.length ? sum(pick) / scores.length : 0)
  const extracted = sum(score => score.extractedStepCount)
  const matched = sum(score => score.matchedStepCount)
  return {
    group,
    files: scores.length,
    expectedSteps: sum(score => score.expectedStepCount),
    extractedSteps: extracted,
    matchedSteps: matched,
    recall: average(score => score.stepRecall),
    precision: extracted > 0 ? matched / extracted : 0,
    roles: average(score => score.roleAccuracy),
    controls: average(score => score.decisionApprovalRecall),
    systems: average(score => score.systemCoverage),
    sources: average(score => score.sourceLinkAccuracy),
    overall: average(score => score.overallScore),
  }
}

export interface PackReport {
  readonly gaps: readonly { file: string; expected: number[]; generated: number[] }[]
  readonly generatorName: string
  readonly overall: GroupSummary
  readonly byShape: readonly GroupSummary[]
  readonly byFormat: readonly GroupSummary[]
  readonly files: readonly GroupSummary[]
  readonly failures: readonly RenditionFailure[]
}

export function reportOf(evaluation: PackEvaluation): PackReport {
  const formatOf = (score: DocumentEvaluationScore) => score.sampleId.split('.').at(-1) ?? ''
  const groups = (key: (score: DocumentEvaluationScore) => string) => [...new Set(evaluation.scores.map(key))]
    .sort()
    .map(group => summarize(group, evaluation.scores.filter(score => key(score) === group)))
  return {
    generatorName: evaluation.generatorName,
    overall: summarize('all', evaluation.scores),
    byShape: groups(score => score.shape),
    byFormat: groups(formatOf),
    gaps: evaluation.scores.flatMap(({sampleId, unmatched}) =>
      unmatched && (unmatched.expected.length || unmatched.generated.length)
        ? [{ file: sampleId, expected: unmatched.expected, generated: unmatched.generated }] : []),
    files: evaluation.scores.map(score => summarize(score.sampleId, [score])),
    failures: evaluation.failures,
  }
}

const pct = (value: number): string => `${(value * 100).toFixed(0)}%`

export function formatPackReport(report: PackReport): string {
  const row = (summary: GroupSummary) => `| ${summary.group} | ${summary.files} | ${summary.matchedSteps}/${summary.expectedSteps} (${summary.extractedSteps}) | ${pct(summary.recall)} | ${pct(summary.precision)} | ${pct(summary.roles)} | ${pct(summary.controls)} | ${pct(summary.systems)} | ${pct(summary.sources)} | ${pct(summary.overall)} |`
  const header = ['| Group | Files | Steps matched/expected (extracted) | Recall | Precision | Roles | Decisions and approvals | Systems | Source links | Score |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |']
  const section = (title: string, rows: readonly GroupSummary[]) => ['', `### ${title}`, '', ...header, ...rows.map(row)]
  return [
    `## ${report.generatorName}`,
    ...section('By shape', report.byShape),
    ...section('By format', report.byFormat),
    ...section('Overall', [report.overall]),
    ...section('Each file', report.files),
    ...(report.gaps.length ? ['', '### Unmatched steps (one-based positions)', '',
      ...report.gaps.map(gap => '- ' + gap.file + ' · expected ' + (gap.expected.join(', ') || 'none')
        + ' · generated ' + (gap.generated.join(', ') || 'none'))] : []),
    ...(report.failures.length > 0 ? ['', '### Failures', '', ...report.failures.map(failure => `- ${failure.sampleId}: ${failure.reason}${failure.durationMs === undefined ? '' : ' (' + failure.durationMs + ' ms)'}`)] : []),
    '',
  ].join('\n')
}
