import type { Blueprint, EvidenceSource, ProcessNode } from './contracts'
import type { ExpectedBlueprintStep, ExtractionSampleDocument, SampleDocumentShape } from './extraction-eval-fixtures'

export interface StepMatchScore {
  readonly expectedId: string
  readonly matchedNodeId: string | null
  readonly roleMatched: boolean
  readonly kindMatched: boolean
  readonly sourceLinkMatched: boolean
  readonly systemMatched: boolean
}

export interface DocumentEvaluationScore {
  readonly sampleId: string
  readonly title: string
  readonly shape: SampleDocumentShape
  readonly expectedStepCount: number
  readonly extractedStepCount: number
  readonly matchedStepCount: number
  readonly stepRecall: number
  readonly roleAccuracy: number
  readonly decisionApprovalExpected: number
  readonly decisionApprovalRecall: number
  readonly sourceLinkAccuracy: number
  readonly systemCoverage: number
  readonly overallScore: number
  readonly unmatched: { expected: number[]; generated: number[] } | null
  readonly stepMatches: readonly StepMatchScore[]
}

export interface SuiteEvaluationReport {
  readonly generatorName: string
  readonly documents: readonly DocumentEvaluationScore[]
  readonly summary: {
    readonly stepRecall: number
    readonly roleAccuracy: number
    readonly decisionApprovalRecall: number
    readonly sourceLinkAccuracy: number
    readonly systemCoverage: number
    readonly overallScore: number
  }
}

export type BlueprintExtractor = (sample: ExtractionSampleDocument) => Blueprint | Promise<Blueprint>

const LOCAL_PARSER_SCAFFOLD_IDS = new Set([
  'document-start',
  'document-approval',
  'document-end',
  'document-revise',
  'unstructured-review',
])

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'before', 'after', 'when', 'where',
  'must', 'whether', 'both', 'above', 'below', 'against', 'using', 'under', 'only', 'within',
])

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

function tokenize(value: string): Set<string> {
  return new Set(
    normalizeText(value)
      .split(/\s+/)
      .filter(token => token.length >= 3 && !STOPWORDS.has(token)),
  )
}

function isSubstantiveNode(blueprint: Blueprint, node: ProcessNode): boolean {
  if (blueprint.generator === 'local-parser' && (LOCAL_PARSER_SCAFFOLD_IDS.has(node.id)||/^review-source-\d+$/.test(node.id))) return false
  if (node.evidenceIds.length === 1 && node.evidenceIds[0] === 'local-parser-policy') return false
  return true
}

function isVerbatimPassageMatch(documentText: string, sourceText: string, expectedPassage: string): boolean {
  const collapsedDoc = collapseWhitespace(documentText)
  const collapsedSource = collapseWhitespace(sourceText)
  const collapsedExpected = collapseWhitespace(expectedPassage)
  if (!collapsedSource || !collapsedExpected) return false
  // Quoted evidence must exist verbatim in the original document AND contain the exact expected passage (preserving punctuation & numbers).
  if (!collapsedDoc.includes(collapsedSource)) return false
  if (!collapsedSource.includes(collapsedExpected)) return false
  return collapsedSource.length <= collapsedExpected.length * 2.5 + 160
}

function scoreNodeAgainstExpected(
  node: ProcessNode,
  expected: ExpectedBlueprintStep,
  sourceMap: Map<string, EvidenceSource>,
  documentText: string,
): number {
  const combined = normalizeText(`${node.label} ${node.description}`)
  const keywordHits = expected.keywords.filter(keyword => combined.includes(normalizeText(keyword))).length
  const keywordRatio = expected.keywords.length > 0 ? keywordHits / expected.keywords.length : 0

  const expectedTokens = tokenize(`${expected.label} ${expected.sourcePassage}`)
  const nodeTokens = tokenize(`${node.label} ${node.description}`)
  let tokenHits = 0
  for (const token of expectedTokens) {
    if (nodeTokens.has(token)) tokenHits += 1
  }
  const tokenRatio = expectedTokens.size > 0 ? tokenHits / expectedTokens.size : 0

  const linkedSourceMatch = node.evidenceIds.some(id => {
    if (id === 'requirement-document' || id === 'local-parser-policy') return false
    const source = sourceMap.get(id)
    if (!source) return false
    return isVerbatimPassageMatch(documentText, source.text, expected.sourcePassage)
  })

  const exactLabelMatch = normalizeText(node.label) === normalizeText(expected.label)

  // Require substantive lexical match in the node itself so a blank node with a whole-document citation never matches.
  if (!exactLabelMatch && keywordRatio < 0.5 && tokenRatio < 0.35) return 0
  return (exactLabelMatch ? 1 : keywordRatio * 0.55 + tokenRatio * 0.35) + (linkedSourceMatch ? 0.1 : 0)
}

function matchesRole(node: ProcessNode, expected: ExpectedBlueprintStep): boolean {
  const lane = normalizeText(node.lane)
  if (!lane || lane === 'unassigned' || lane === 'document review' || lane === 'process owner') return false
  const accepted = [expected.role, ...(expected.roleAliases ?? [])].map(normalizeText)
  return accepted.includes(lane)
}

function matchesExpectedKind(node: ProcessNode, expectedKind: ExpectedBlueprintStep['kind']): boolean {
  if (expectedKind === 'decision') return node.kind === 'decision'
  if (expectedKind === 'approval') return node.kind === 'approval'
  return true
}

function matchesSourceLink(
  node: ProcessNode,
  expected: ExpectedBlueprintStep,
  sourceMap: Map<string, EvidenceSource>,
  documentText: string,
): boolean {
  return node.evidenceIds.some(id => {
    if (id === 'requirement-document' || id === 'local-parser-policy') return false
    const source = sourceMap.get(id)
    if (!source) return false
    return isVerbatimPassageMatch(documentText, source.text, expected.sourcePassage)
  })
}

function matchesSystem(node: ProcessNode, expectedSystem: string): boolean {
  const normSystem = normalizeText(expectedSystem)
  if (!normSystem) return true
  // Score only the extracted node's own attribution (not raw cited document quotes).
  const nodeText = normalizeText(`${node.label} ${node.description} ${node.lane}`)
  return nodeText.includes(normSystem)
}

/**
 * Scores an extracted blueprint against a synthetic gold-standard sample document.
 * Works identically for the local parser, Copilot Studio generator, and Copilot agent-host generator.
 */
export function scoreExtractedBlueprint(
  sample: ExtractionSampleDocument,
  blueprint: Blueprint,
): DocumentEvaluationScore {
  const sourceMap = new Map(blueprint.sources.map(source => [source.id, source]))
  const candidates = blueprint.nodes.filter(node => isSubstantiveNode(blueprint, node))
  const usedNodeIds = new Set<string>()
  const stepMatches: StepMatchScore[] = []

  // Greedy best-first 1-to-1 matching between expected steps and extracted substantive nodes.
  const scoredPairs: Array<{ expectedIndex: number; node: ProcessNode; score: number }> = []
  sample.expectedSteps.forEach((expected, expectedIndex) => {
    for (const node of candidates) {
      const score = scoreNodeAgainstExpected(node, expected, sourceMap, sample.text)
      if (score > 0) scoredPairs.push({ expectedIndex, node, score })
    }
  })
  scoredPairs.sort((a, b) => b.score - a.score)

  const assigned = new Map<number, ProcessNode>()
  for (const pair of scoredPairs) {
    if (assigned.has(pair.expectedIndex) || usedNodeIds.has(pair.node.id)) continue
    assigned.set(pair.expectedIndex, pair.node)
    usedNodeIds.add(pair.node.id)
  }

  let matchedSteps = 0
  let roleMatches = 0
  let controlExpected = 0
  let controlMatches = 0
  let sourceMatches = 0
  let systemExpected = 0
  let systemMatches = 0

  sample.expectedSteps.forEach((expected, index) => {
    const node = assigned.get(index) ?? null
    const isControl = expected.kind === 'decision' || expected.kind === 'approval'
    if (isControl) controlExpected += 1
    if (expected.system !== null) systemExpected += 1

    if (!node) {
      stepMatches.push({
        expectedId: expected.id,
        matchedNodeId: null,
        roleMatched: false,
        kindMatched: false,
        sourceLinkMatched: false,
        systemMatched: false,
      })
      return
    }

    matchedSteps += 1
    const roleMatched = matchesRole(node, expected)
    const kindMatched = matchesExpectedKind(node, expected.kind)
    const sourceLinkMatched = matchesSourceLink(node, expected, sourceMap, sample.text)
    const systemMatched = expected.system !== null ? matchesSystem(node, expected.system) : true

    if (roleMatched) roleMatches += 1
    if (isControl && kindMatched) controlMatches += 1
    if (sourceLinkMatched) sourceMatches += 1
    if (expected.system !== null && systemMatched) systemMatches += 1

    stepMatches.push({
      expectedId: expected.id,
      matchedNodeId: node.id,
      roleMatched,
      kindMatched,
      sourceLinkMatched,
      systemMatched,
    })
  })

  const expectedCount = sample.expectedSteps.length
  const stepRecall = expectedCount > 0 ? matchedSteps / expectedCount : 0
  const roleAccuracy = expectedCount > 0 ? roleMatches / expectedCount : 0
  const decisionApprovalRecall = controlExpected > 0 ? controlMatches / controlExpected : 1
  const sourceLinkAccuracy = expectedCount > 0 ? sourceMatches / expectedCount : 0
  const systemCoverage = systemExpected > 0 ? systemMatches / systemExpected : 1
  const overallScore = (
    stepRecall * 30
    + sourceLinkAccuracy * 25
    + roleAccuracy * 20
    + decisionApprovalRecall * 15
    + systemCoverage * 10
  ) / 100

  return {
    sampleId: sample.id,
    title: sample.title,
    shape: sample.shape,
    expectedStepCount: expectedCount,
    extractedStepCount: candidates.length,
    matchedStepCount: matchedSteps,
    stepRecall,
    roleAccuracy,
    decisionApprovalExpected: controlExpected,
    decisionApprovalRecall,
    sourceLinkAccuracy,
    systemCoverage,
    overallScore,
    unmatched: {
      expected: sample.expectedSteps.flatMap((_, i) => assigned.has(i) ? [] : [i + 1]),
      generated: candidates.flatMap((node, i) => usedNodeIds.has(node.id) ? [] : [i + 1]),
    },
    stepMatches,
  }
}

export async function evaluateExtractionSuite(
  generatorName: string,
  samples: readonly ExtractionSampleDocument[],
  extractor: BlueprintExtractor,
): Promise<SuiteEvaluationReport> {
  const documents: DocumentEvaluationScore[] = []
  for (const sample of samples) {
    const blueprint = await extractor(sample)
    documents.push(scoreExtractedBlueprint(sample, blueprint))
  }
  const count = Math.max(1, documents.length)
  const average = (pick: (doc: DocumentEvaluationScore) => number) =>
    documents.reduce((sum, doc) => sum + pick(doc), 0) / count

  return {
    generatorName,
    documents,
    summary: {
      stepRecall: average(doc => doc.stepRecall),
      roleAccuracy: average(doc => doc.roleAccuracy),
      decisionApprovalRecall: average(doc => doc.decisionApprovalRecall),
      sourceLinkAccuracy: average(doc => doc.sourceLinkAccuracy),
      systemCoverage: average(doc => doc.systemCoverage),
      overallScore: average(doc => doc.overallScore),
    },
  }
}

function pct(value: number): string {
  return `${(value * 100).toFixed(0).padStart(3)}%`
}

export function formatEvaluationTable(report: SuiteEvaluationReport): string {
  const header = `Extraction Quality Report — ${report.generatorName}`
  const cols = '| Sample | Shape | Steps | Recall | Roles | Controls | Systems | Sources | Overall |'
  const sep = '| --- | --- | --- | --- | --- | --- | --- | --- | --- |'
  const rows = report.documents.map(doc =>
    `| ${doc.sampleId} | ${doc.shape} | ${doc.matchedStepCount}/${doc.expectedStepCount} (${doc.extractedStepCount}) | ${pct(doc.stepRecall)} | ${pct(doc.roleAccuracy)} | ${pct(doc.decisionApprovalRecall)} | ${pct(doc.systemCoverage)} | ${pct(doc.sourceLinkAccuracy)} | ${pct(doc.overallScore)} |`,
  )
  const total = `| AVERAGE | ${report.documents.length} docs | - | ${pct(report.summary.stepRecall)} | ${pct(report.summary.roleAccuracy)} | ${pct(report.summary.decisionApprovalRecall)} | ${pct(report.summary.systemCoverage)} | ${pct(report.summary.sourceLinkAccuracy)} | ${pct(report.summary.overallScore)} |`
  return [header, cols, sep, ...rows, total].join('\n')
}
