import { createHash } from 'node:crypto'
import { getSeedBlueprints } from '../../src/domain/seeds.js'
import { buildDocx } from './docx-writer.js'
import { buildPdf } from './pdf-writer.js'
import { expectationsFor, renderSpec, type PackArea, type PackExpectations, type PackSpec, type RenderedSpec } from './spec.js'
import { COMMERCIAL_SERVICE_SPECS } from './specs/commercial-service.js'
import { FINANCE_SPECS } from './specs/finance.js'
import { PEOPLE_IT_SPECS } from './specs/people-it.js'
import { SUPPLY_CHAIN_SPECS } from './specs/supply-chain.js'

export const PACK_SPECS: readonly PackSpec[] = [...FINANCE_SPECS, ...SUPPLY_CHAIN_SPECS, ...COMMERCIAL_SERVICE_SPECS, ...PEOPLE_IT_SPECS]

export const PACK_DIRECTORY_NAME = 'process-documents'

export interface PackFile {
  /** Relative to the pack directory, with forward slashes. */
  readonly path: string
  readonly content: Buffer
}

export interface PackDocument {
  readonly spec: PackSpec
  readonly area: PackArea
  readonly rendered: RenderedSpec
  readonly expectations: PackExpectations
  readonly files: readonly PackFile[]
}

export interface SamplePack {
  readonly documents: readonly PackDocument[]
  readonly files: readonly PackFile[]
}

function areaOf(templateId: string): PackArea {
  const bpc = getSeedBlueprints().find(blueprint => blueprint.id === templateId)?.bpc
  if (!bpc) throw new Error(`The sample pack names the template "${templateId}", which is not a BPC template.`)
  return { id: bpc.bpcAreaId, title: bpc.bpcAreaTitle, ...(bpc.bpcSequenceId ? { sequenceId: bpc.bpcSequenceId } : {}) }
}

const json = (value: unknown): Buffer => Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8')
const sha256 = (content: Buffer): string => createHash('sha256').update(content).digest('hex')

function assertTableSafe(spec: PackSpec): void {
  const cells = [...spec.roles.flatMap(role => [role.name, role.duty]), ...spec.steps.flatMap(step => [step.role, step.text ?? '', step.system ?? ''])]
  for (const cell of cells) {
    if (cell.includes('|')) throw new Error(`${spec.slug}: "${cell}" holds a pipe, which would split a table cell.`)
  }
}

export async function buildDocument(spec: PackSpec): Promise<PackDocument> {
  assertTableSafe(spec)
  const area = areaOf(spec.templateId)
  const rendered = renderSpec(spec)
  const folder = area.id
  const names = [`${spec.slug}.md`, ...spec.formats.map(format => `${spec.slug}.${format}`)]
  const files: PackFile[] = [{ path: `${folder}/${spec.slug}.md`, content: Buffer.from(rendered.markdown, 'utf8') }]
  if (spec.formats.includes('docx')) files.push({ path: `${folder}/${spec.slug}.docx`, content: await buildDocx(rendered.blocks) })
  if (spec.formats.includes('pdf')) files.push({ path: `${folder}/${spec.slug}.pdf`, content: buildPdf(rendered.blocks) })
  const expectations = expectationsFor(spec, area, names)
  files.push(
    { path: `${folder}/${spec.slug}.expected.json`, content: json(expectations) },
    { path: `${folder}/${spec.slug}.case.json`, content: json({ caseDetails: spec.caseDetails }) },
  )
  return { spec, area, rendered, expectations, files }
}

function manifestOf(documents: readonly PackDocument[]): Buffer {
  return json({
    schema: 'process-blueprint-composer/sample-pack@1',
    generatedBy: 'npm run samples:build --prefix app',
    documents: documents.map(document => ({
      slug: document.spec.slug,
      areaId: document.area.id,
      templateId: document.spec.templateId,
      shape: document.spec.shape,
      documentNumber: document.spec.documentNumber,
      expectedSteps: document.expectations.expectedSteps.length,
      files: document.files.map(file => ({ path: file.path, bytes: file.content.length, sha256: sha256(file.content) })),
    })),
  })
}

const SHAPE_NAMES: Record<PackSpec['shape'], string> = {
  'numbered-sop': 'Numbered SOP',
  'bulleted-checklist': 'Checklist',
  'mixed-approvals': 'Step paragraphs',
  'fenced-runbook': 'Runbook with a payload',
  'markdown-table': 'Step table',
  'narrative-prose': 'Narrative prose',
}

function readmeOf(documents: readonly PackDocument[]): Buffer {
  const rows = documents.map(document => {
    const formats = ['md', ...document.spec.formats].join(', ')
    return `| ${document.area.title} | [${document.spec.documentNumber} ${document.spec.title}](${document.area.id}/${document.spec.slug}.md) | ${SHAPE_NAMES[document.spec.shape]} | ${formats} | ${document.spec.steps.length} |`
  })
  const text = [
    '# Sample process documents',
    '',
    'Sixteen invented process documents, one for each Business Process Catalog area, so everyone tests document import and blueprint generation on the same data. Nothing here is real: the people, numbers and policies are made up for testing, and the company names are the fictitious ones Microsoft uses in its documentation, such as Northwind Traders and Litware, Inc.',
    '',
    'Each document describes the same process as the template of the same name, written the way a team would write it. The shapes differ on purpose: numbered SOPs, checklists, step paragraphs, runbooks with a payload, step tables and plain prose. Some are also provided as Word and PDF files, so import is tested on all three formats.',
    '',
    '| Area | Document | Shape | Formats | Steps |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
    '',
    '## What is next to each document',
    '',
    '- `<name>.expected.json` lists the steps a reader should find: the role, the system, whether it is a step, a decision or an approval, and the exact passage that supports it. The evaluation scores a generated blueprint against it.',
    '- `<name>.case.json` is a ready-made trigger input (`caseDetails`) for testing the deployed workflow in Copilot Studio.',
    '- `manifest.json` lists every file with its size and SHA-256, so a change to the data set is visible.',
    '',
    '## Using them',
    '',
    '1. Start the app, open the **Sources** drawer and upload any `.md`, `.docx` or `.pdf` file.',
    '2. Generate a blueprint from it. The user guide describes the local parser and the Copilot-hosted generator.',
    '3. Compare the result with the template of the same name in the catalog.',
    '',
    '## Keeping the data set consistent',
    '',
    'These files are generated. Do not edit them by hand. Change the specification in `app/server/sample-pack/specs/` and run:',
    '',
    '```',
    'npm run samples:build --prefix app',
    '```',
    '',
    '`npm run samples:build --prefix app -- --check` fails when a file on disk differs from what the specification produces, and the tests run the same check.',
    '',
  ].join('\n')
  return Buffer.from(text, 'utf8')
}

export async function buildSamplePack(): Promise<SamplePack> {
  const documents = await Promise.all(PACK_SPECS.map(buildDocument))
  const files = [
    { path: 'README.md', content: readmeOf(documents) },
    { path: 'manifest.json', content: manifestOf(documents) },
    ...documents.flatMap(document => document.files),
  ]
  const seen = new Set<string>()
  for (const file of files) {
    if (seen.has(file.path)) throw new Error(`The sample pack produces ${file.path} twice.`)
    seen.add(file.path)
  }
  return { documents, files }
}
