import type { ExpectedBlueprintStep, ExtractionSampleDocument, SampleDocumentShape } from '../../src/domain/extraction-eval-fixtures.js'
import { blocksToMarkdown, type Block } from './blocks.js'

export type PackStepKind = ExpectedBlueprintStep['kind']

export interface PackStep {
  readonly role: string
  /** The step as it is written in a list item or a table cell. The narrative shape does not use it. */
  readonly text?: string
  /** The step as a sentence in running prose. Only the narrative shape uses it. */
  readonly prose?: string
  readonly kind?: PackStepKind
  /** The system the step names, when it names one. A table row names it in its System column. */
  readonly system?: string
  readonly label: string
  readonly keywords: readonly string[]
  readonly roleAliases?: readonly string[]
}

export interface PackSpec {
  readonly slug: string
  /** The curated template that describes the same process, so the two can be compared. */
  readonly templateId: string
  readonly title: string
  readonly documentNumber: string
  readonly owner: string
  readonly version: string
  readonly effective: string
  readonly shape: SampleDocumentShape
  /** Renditions built next to the Markdown source. */
  readonly formats: readonly ('docx' | 'pdf')[]
  readonly purpose: string
  readonly scope: string
  readonly roles: readonly { readonly name: string; readonly duty: string }[]
  readonly steps: readonly PackStep[]
  readonly controls: readonly string[]
  readonly exceptions: readonly string[]
  readonly records: readonly string[]
  /** Real documents hold other lists. Rendering the records as bullets shows what a line-based parser makes of them. */
  readonly recordsAsBullets?: boolean
  readonly related: readonly string[]
  /** Example payload for the runbook shape. */
  readonly payload?: readonly string[]
  readonly caseDetails: string
}

export interface PackArea {
  readonly id: string
  readonly title: string
  readonly sequenceId?: string
}

export interface RenderedSpec {
  readonly blocks: readonly Block[]
  readonly markdown: string
  readonly passages: readonly string[]
}

const sentenceGroups = (sentences: readonly string[], size: number): string[] => {
  const groups: string[] = []
  for (let index = 0; index < sentences.length; index += size) groups.push(sentences.slice(index, index + size).join(' '))
  return groups
}

const joinList = (items: readonly string[]): string => (
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
)

export function passageOf(spec: PackSpec, step: PackStep): string {
  const narrative = spec.shape === 'narrative-prose'
  const passage = narrative ? step.prose : step.text
  if (!passage) throw new Error(`${spec.slug}: "${step.label}" needs ${narrative ? 'prose' : 'text'} for the ${spec.shape} shape.`)
  return passage
}

function procedureBlocks(spec: PackSpec): Block[] {
  const texts = spec.steps.map(step => passageOf(spec, step))
  switch (spec.shape) {
    case 'numbered-sop':
      return [{ type: 'numbered', items: texts }]
    case 'bulleted-checklist':
      return [{ type: 'bullets', checkbox: true, items: texts }]
    case 'mixed-approvals':
      return texts.map((text, index) => ({ type: 'paragraph', text: `Step ${index + 1}: ${text}` }))
    case 'fenced-runbook':
      return [
        { type: 'paragraph', text: 'Run these steps in order. The example payload after the steps shows what the first step attaches.' },
        { type: 'numbered', items: texts },
        { type: 'paragraph', text: 'Example payload for step 1:' },
        { type: 'code', lines: spec.payload ?? ['{}'] },
      ]
    case 'markdown-table':
      return [{
        type: 'table',
        header: ['#', 'Role', 'Action', 'System'],
        rows: spec.steps.map((step, index) => [String(index + 1), step.role, texts[index], step.system ?? '']),
      }]
    case 'narrative-prose':
      return sentenceGroups(texts, 3).map(text => ({ type: 'paragraph', text }) as Block)
  }
}

export function renderSpec(spec: PackSpec): RenderedSpec {
  const blocks: Block[] = [
    { type: 'heading', level: 1, text: `${spec.documentNumber} ${spec.title}` },
    { type: 'paragraph', text: `**Document** ${spec.documentNumber} | **Owner** ${spec.owner} | **Version** ${spec.version} | **Effective** ${spec.effective}` },
    { type: 'heading', level: 2, text: 'Purpose' },
    { type: 'paragraph', text: spec.purpose },
    { type: 'heading', level: 2, text: 'Scope' },
    { type: 'paragraph', text: spec.scope },
    { type: 'heading', level: 2, text: 'Roles' },
    { type: 'table', header: ['Role', 'Responsibility'], rows: spec.roles.map(role => [role.name, role.duty]) },
    { type: 'heading', level: 2, text: 'Procedure' },
    ...procedureBlocks(spec),
    { type: 'heading', level: 2, text: 'Controls' },
    { type: 'paragraph', text: spec.controls.join(' ') },
    { type: 'heading', level: 2, text: 'Exceptions' },
    { type: 'paragraph', text: spec.exceptions.join(' ') },
    { type: 'heading', level: 2, text: 'Records' },
    spec.recordsAsBullets
      ? { type: 'bullets', items: spec.records }
      : { type: 'paragraph', text: `Keep ${joinList(spec.records)}.` },
    { type: 'heading', level: 2, text: 'Related documents' },
    { type: 'paragraph', text: spec.related.join(' ') },
  ]
  return { blocks, markdown: blocksToMarkdown(blocks), passages: spec.steps.map(step => passageOf(spec, step)) }
}

export interface PackExpectations {
  readonly id: string
  readonly title: string
  readonly domain: string
  readonly shape: SampleDocumentShape
  readonly summary: string
  readonly templateId: string
  readonly area: PackArea
  readonly documentNumber: string
  readonly files: readonly string[]
  readonly caseInput: string
  /** Lines in the source that a line-based parser reads as steps although they are not. */
  readonly distractorLines: number
  readonly expectedSteps: readonly ExpectedBlueprintStep[]
}

export function expectationsFor(spec: PackSpec, area: PackArea, files: readonly string[]): PackExpectations {
  const expectedSteps: ExpectedBlueprintStep[] = spec.steps.map((step, index) => ({
    id: `${spec.slug}-${index + 1}`,
    label: step.label,
    role: step.role,
    ...(step.roleAliases ? { roleAliases: step.roleAliases } : {}),
    system: step.system ?? null,
    kind: step.kind ?? 'step',
    sourcePassage: passageOf(spec, step),
    keywords: step.keywords,
  }))
  return {
    id: `pack-${spec.slug}`,
    title: spec.title,
    domain: area.title,
    shape: spec.shape,
    summary: spec.purpose,
    templateId: spec.templateId,
    area,
    documentNumber: spec.documentNumber,
    files,
    caseInput: `${spec.slug}.case.json`,
    distractorLines: spec.recordsAsBullets ? spec.records.length : 0,
    expectedSteps,
  }
}

export function toSampleDocument(expectations: PackExpectations, text: string): ExtractionSampleDocument {
  return {
    id: expectations.id,
    title: expectations.title,
    domain: expectations.domain,
    shape: expectations.shape,
    summary: expectations.summary,
    text,
    expectedSteps: expectations.expectedSteps,
  }
}
