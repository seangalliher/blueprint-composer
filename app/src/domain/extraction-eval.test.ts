import { describe, expect, it } from 'vitest'
import { parseRequirementDocument } from './blueprint'
import { scoreExtractedBlueprint, evaluateExtractionSuite, formatEvaluationTable } from './extraction-eval'
import { EXTRACTION_SAMPLE_DOCUMENTS } from './extraction-eval-fixtures'

const STRUCTURED_SHAPES = new Set(['numbered-sop', 'bulleted-checklist', 'mixed-approvals', 'fenced-runbook', 'markdown-table'])

// Baseline floors for the deterministic local list parser.
// A regression that drops steps, breaks evidence links, or parses fenced code fails these thresholds.
const LOCAL_PARSER_THRESHOLDS = {
  structuredStepRecall: 1.0,
  structuredSourceLinkAccuracy: 1.0,
  suiteStepRecall: 0.65,
  suiteSourceLinkAccuracy: 0.65,
  suiteOverallScore: 0.40,
}

describe('blueprint extraction quality harness (#53)', () => {
  it('provides 6 distinct synthetic sample documents with verified source passages', () => {
    expect(EXTRACTION_SAMPLE_DOCUMENTS).toHaveLength(6)
    const shapes = new Set(EXTRACTION_SAMPLE_DOCUMENTS.map(doc => doc.shape))
    expect(shapes.size).toBe(6)
    for (const sample of EXTRACTION_SAMPLE_DOCUMENTS) {
      expect(sample.expectedSteps.length).toBeGreaterThanOrEqual(5)
      for (const step of sample.expectedSteps) {
        expect(sample.text).toContain(step.sourcePassage)
        if (step.system !== null) {
          expect(sample.text.toLowerCase()).toContain(step.system.toLowerCase())
        }
      }
    }
  })

  it('reports missing, duplicated, split and reordered candidates by position', () => {
    const sample = EXTRACTION_SAMPLE_DOCUMENTS[0]
    const blueprint = parseRequirementDocument(sample.title, sample.text)
    const steps = blueprint.nodes.filter(node => node.id.startsWith('step-'))
    const gaps = (nodes: typeof steps) => scoreExtractedBlueprint(sample, { ...blueprint, nodes }).unmatched
    expect(gaps(steps.slice(1))).toEqual({ expected: [1], generated: [] })
    expect(gaps([...steps].reverse())).toEqual({ expected: [], generated: [] })
    const extra = { ...steps[0], id: 'extra' }
    expect(gaps([...steps, extra])).toEqual({ expected: [], generated: [steps.length + 1] })
    expect(gaps([steps[0], { ...extra, label: 'Record the supporting evidence' }, ...steps.slice(1)]))
      .toEqual({ expected: [], generated: [2] })
  })

  it('scores the local parser across all 6 synthetic documents, prints the table, and meets baseline thresholds', async () => {
    const report = await evaluateExtractionSuite(
      'local-parser',
      EXTRACTION_SAMPLE_DOCUMENTS,
      sample => parseRequirementDocument(sample.title, sample.text),
    )

    const table = formatEvaluationTable(report)
    process.stdout.write(`\n${table}\n\n`)
    expect(table).toContain('Extraction Quality Report — local-parser')
    expect(table).toContain('AVERAGE')

    // Structured shapes (numbered, bulleted checklist, Step N:, fenced runbook, numbered step table) must achieve full recall & source linking.
    for (const doc of report.documents.filter(item => STRUCTURED_SHAPES.has(item.shape))) {
      expect(doc.stepRecall).toBeGreaterThanOrEqual(LOCAL_PARSER_THRESHOLDS.structuredStepRecall)
      expect(doc.sourceLinkAccuracy).toBeGreaterThanOrEqual(LOCAL_PARSER_THRESHOLDS.structuredSourceLinkAccuracy)
      // Fenced code lines must not be extracted as extra steps.
      expect(doc.extractedStepCount).toBe(doc.expectedStepCount)
    }

    // Honest baseline gaps: the local parser does not infer decision/approval node kinds or read prose, and it reads a role
    // only from the Role column of a numbered step table, never from a sentence.
    for (const doc of report.documents) {
      expect(doc.roleAccuracy).toBe(doc.shape === 'markdown-table' ? 1 : 0)
    }
    expect(report.summary.decisionApprovalRecall).toBe(0)
    expect(report.documents.find(doc => doc.shape === 'narrative-prose')?.stepRecall).toBe(0)
    expect(report.summary.stepRecall).toBeGreaterThanOrEqual(LOCAL_PARSER_THRESHOLDS.suiteStepRecall)
    expect(report.summary.sourceLinkAccuracy).toBeGreaterThanOrEqual(LOCAL_PARSER_THRESHOLDS.suiteSourceLinkAccuracy)
    expect(report.summary.overallScore).toBeGreaterThanOrEqual(LOCAL_PARSER_THRESHOLDS.suiteOverallScore)
  })

  it('fails thresholds when a deliberate parser regression drops steps or mislinks evidence passages', async () => {
    // Deliberate regression 1: drop every second step from extracted nodes.
    const droppedStepsReport = await evaluateExtractionSuite(
      'regressed-dropped-steps',
      EXTRACTION_SAMPLE_DOCUMENTS,
      sample => {
        const parsed = parseRequirementDocument(sample.title, sample.text)
        let kept = 0
        return {
          ...parsed,
          nodes: parsed.nodes.filter(node => {
            if (!node.id.startsWith('step-')) return true
            kept += 1
            return kept % 2 === 1
          }),
        }
      },
    )
    expect(droppedStepsReport.summary.stepRecall).toBeLessThan(LOCAL_PARSER_THRESHOLDS.suiteStepRecall)
    expect(droppedStepsReport.summary.overallScore).toBeLessThan(LOCAL_PARSER_THRESHOLDS.suiteOverallScore)

    // Deliberate regression 2: point every extracted step at the whole document instead of its exact source line.
    const brokenLinksReport = await evaluateExtractionSuite(
      'regressed-source-links',
      EXTRACTION_SAMPLE_DOCUMENTS,
      sample => {
        const parsed = parseRequirementDocument(sample.title, sample.text)
        return {
          ...parsed,
          nodes: parsed.nodes.map(node =>
            node.id.startsWith('step-') ? { ...node, evidenceIds: ['requirement-document'] } : node,
          ),
        }
      },
    )
    expect(brokenLinksReport.summary.sourceLinkAccuracy).toBe(0)
    expect(brokenLinksReport.summary.sourceLinkAccuracy).toBeLessThan(LOCAL_PARSER_THRESHOLDS.suiteSourceLinkAccuracy)
    expect(brokenLinksReport.summary.overallScore).toBeLessThan(LOCAL_PARSER_THRESHOLDS.suiteOverallScore)
    // Deliberate regression 3: removing code-fence handling causes fenced list lines to leak into extracted steps.
    const fencedSample = EXTRACTION_SAMPLE_DOCUMENTS.find(doc => doc.shape === 'fenced-runbook')!
    const strippedFences = fencedSample.text.replace(/^```.*$/gm, '')
    const leakedFenceReport = await evaluateExtractionSuite(
      'regressed-fenced-code',
      [fencedSample],
      sample => parseRequirementDocument(sample.title, strippedFences),
    )
    expect(leakedFenceReport.documents[0].extractedStepCount).toBeGreaterThan(fencedSample.expectedSteps.length)
  })

  it('scores 100% across all 6 fixtures for AI blueprints including trigger/end steps and penalizes role collisions, altered quotes, and wrong systems', async () => {
    const buildGoldFor = (sample: (typeof EXTRACTION_SAMPLE_DOCUMENTS)[number], overrides?: {
      wrongRoles?: boolean
      alterQuote?: boolean
      wrongSystem?: boolean
    }) => ({
      id: sample.id,
      name: sample.title,
      domain: sample.domain,
      version: 1,
      reviewStatus: 'draft' as const,
      generator: 'copilot-studio' as const,
      summary: sample.summary,
      assumptions: ['Synthetic gold benchmark'],
      createdAt: '2026-10-15T12:00:00.000Z',
      sources: sample.expectedSteps.map(step => ({
        id: `src-${step.id}`,
        title: `Passage for ${step.label}`,
        text: overrides?.alterQuote ? step.sourcePassage.replace('.', '!') : step.sourcePassage,
        kind: 'requirement' as const,
        provenance: 'user' as const,
      })),
      nodes: sample.expectedSteps.map((step, index) => ({
        id: step.id,
        label: step.label,
        // Exercise legitimate AI trigger (first step) and end (final step) kinds!
        kind: index === 0
          ? 'trigger' as const
          : index === sample.expectedSteps.length - 1
            ? 'end' as const
            : step.kind === 'decision'
              ? 'decision' as const
              : step.kind === 'approval'
                ? 'approval' as const
                : 'action' as const,
        lane: overrides?.wrongRoles ? 'Receiving Clerk' : step.role,
        description: overrides?.wrongSystem
          ? step.label
          : `${step.label}${step.system ? ` in ${step.system}` : ''}`,
        evidenceIds: [`src-${step.id}`],
      })),
      edges: [],
    })

    const goldReport = await evaluateExtractionSuite(
      'gold-reference',
      EXTRACTION_SAMPLE_DOCUMENTS,
      sample => buildGoldFor(sample),
    )
    expect(goldReport.summary.stepRecall).toBe(1)
    expect(goldReport.summary.roleAccuracy).toBe(1)
    expect(goldReport.summary.decisionApprovalRecall).toBe(1)
    expect(goldReport.summary.sourceLinkAccuracy).toBe(1)
    expect(goldReport.summary.systemCoverage).toBe(1)
    expect(goldReport.summary.overallScore).toBe(1)

    const sample = EXTRACTION_SAMPLE_DOCUMENTS[0]
    // Wrong roles sharing a common word ("Clerk") must NOT earn credit.
    const wrongRoleReport = await evaluateExtractionSuite('wrong-roles', [sample], item => buildGoldFor(item, { wrongRoles: true }))
    expect(wrongRoleReport.summary.roleAccuracy).toBe(0)
    expect(wrongRoleReport.summary.overallScore).toBeLessThan(1)

    // Altered non-verbatim quotes must NOT earn source-link credit.
    const alteredQuoteReport = await evaluateExtractionSuite('altered-quote', [sample], item => buildGoldFor(item, { alterQuote: true }))
    expect(alteredQuoteReport.summary.sourceLinkAccuracy).toBe(0)
    expect(alteredQuoteReport.summary.overallScore).toBeLessThan(1)

    // Omitting/misattributing named systems on the node must drop systemCoverage and overallScore.
    const wrongSystemReport = await evaluateExtractionSuite('wrong-system', [sample], item => buildGoldFor(item, { wrongSystem: true }))
    expect(wrongSystemReport.summary.systemCoverage).toBe(0)
    expect(wrongSystemReport.summary.overallScore).toBeLessThan(1)
  })
})
