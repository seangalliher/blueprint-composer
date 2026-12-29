import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import JSZip from 'jszip'
import { SaxesParser } from 'saxes'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { blueprintJsonSchema, parseRequirementDocument, validateBlueprint, wrappedActions } from '../src/domain/blueprint'
import { MAX_DOCUMENT_BINARY_BYTES, MAX_DOCUMENT_CHARACTERS, MAX_PDF_PAGES } from '../src/domain/generation-limits'
import { suggestStart } from '../src/domain/start-advice'
import { seedScenario } from '../src/domain/recovery'
import { getSeedBlueprints } from '../src/domain/seeds'
import { readRequirementFiles } from '../src/components/SourcesDrawer'
import { initialPassages, reconcileProcedure } from '../src/domain/procedure-review'
import { passageContext, replaySet } from '../src/domain/document-set'
import { extractLocalBlueprint } from '../src/ui/workbench'
import { createApp } from './app'
import { DocumentExtractError, extractDocumentText, ListCounters, MAX_DOCX_NAME_LENGTH, sanitizeExtractedText, styleNumberingResolver } from './document-extract'

function escapePdfString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

/**
 * Builds a minimal, self-contained valid PDF 1.4 binary with real Helvetica text streams and accurate xref offsets.
 */
function buildSyntheticPdf(pages: string[], options: { openActionJs?: string; encrypt?: boolean } = {}): Buffer {
  const objects: string[] = []
  const pageIds: number[] = []

  // Object 1: Catalog (filled after page tree ID is known)
  objects.push('')
  // Object 2: Pages tree (filled after page IDs are known)
  objects.push('')
  // Object 3: Helvetica Type1 font
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')

  for (const pageText of pages) {
    const contentId = objects.length + 1
    const lines = pageText.split('\n')
    const streamLines = ['BT', '/F1 12 Tf', '72 720 Td', '14 TL']
    lines.forEach((line, index) => {
      if (index === 0) streamLines.push(`(${escapePdfString(line)}) Tj`)
      else streamLines.push(`T* (${escapePdfString(line)}) Tj`)
    })
    streamLines.push('ET')
    const stream = streamLines.join('\n')
    objects.push(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`)

    const pageId = objects.length + 1
    pageIds.push(pageId)
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`,
    )
  }

  let catalogExtras = ''
  if (options.openActionJs) {
    const jsId = objects.length + 1
    objects.push(`<< /Type /Action /S /JavaScript /JS (${escapePdfString(options.openActionJs)}) >>`)
    catalogExtras += ` /OpenAction ${jsId} 0 R`
  }

  objects[0] = `<< /Type /Catalog /Pages 2 0 R${catalogExtras} >>`
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`

  let encryptRef = ''
  if (options.encrypt) {
    const encId = objects.length + 1
    objects.push('<< /Filter /Standard /V 1 /R 2 /O (12345678901234567890123456789012) /U (12345678901234567890123456789012) /P -4 >>')
    encryptRef = ` /Encrypt ${encId} 0 R`
  }

  let pdf = '%PDF-1.4\n'
  const offsets: number[] = [0]
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'))
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
  })

  const xrefOffset = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${encryptRef} >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

/** PDF 1.4 with one stream per page, Helvetica as /F1 and a selectable second font as /F2. */
function buildPdfWithContent(content: string | string[], secondFont = 'Helvetica-Bold'): Buffer {
  const pages = typeof content === 'string' ? [content] : content
  const kids = pages.map((_, i) => (5 + i * 2) + ' 0 R').join(' ')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [' + kids + '] /Count ' + pages.length + ' >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Type /Font /Subtype /Type1 /BaseFont /${secondFont} >>`,
    ...pages.flatMap((stream, i) => [
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (6 + i * 2) + ' 0 R >>',
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    ]),
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'))
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let index = 1; index < offsets.length; index += 1) pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

async function buildSyntheticDocx(options: {
  bodyXml: string
  contentType?: string
  extraParts?: Record<string, string | Buffer>
  relsXml?: string
  compress?: boolean
}): Promise<Buffer> {
  const zip = new JSZip()
  const mainType = options.contentType ?? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="${mainType}"/>
</Types>`,
  )
  zip.file(
    '_rels/.rels',
    options.relsXml ?? `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
  )
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${options.bodyXml}</w:body>
</w:document>`,
  )
  for (const [name, content] of Object.entries(options.extraParts ?? {})) {
    zip.file(name, content)
  }
  return zip.generateAsync({
    type: 'nodebuffer',
    compression: options.compress === false ? 'STORE' : 'DEFLATE',
    compressionOptions: { level: 9 },
  })
}

/** A Word table. A newline in a cell is a line break inside its paragraph. */
function wordTable(rows: readonly (readonly string[])[]): string {
  const text = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const paragraph = (cell: string): string => `<w:p>${cell.split('\n').map(
    (line, index) => `${index > 0 ? '<w:r><w:br/></w:r>' : ''}<w:r><w:t xml:space="preserve">${text(line)}</w:t></w:r>`,
  ).join('')}</w:p>`
  return `<w:tbl>${rows.map(cells => `<w:tr>${cells.map(cell => `<w:tc>${paragraph(cell)}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`
}

const requirementDocument = (title: string, text: string) => ({ id: title, title, text, kind: 'requirement' as const, provenance: 'user' as const })

/** Random text in an XML comment, which keeps an archive from shrinking by more than the extractor allows, as a document made to be slow would. */
const noise = (characters: number) => `<!--${randomBytes(characters / 2).toString('hex')}-->`
const stepNodes = (blueprint: ReturnType<typeof extractLocalBlueprint>) => blueprint.nodes.filter(node => node.id.startsWith('step-'))

describe('local defensive PDF and DOCX text extraction (#24)', () => {
  it.each([
    ['<w:rFonts w:ascii="Arial"/>', 'Code'],
    ['<w:rStyle w:val="Unknown"/>', 'Code'],
    ['', 'NormalText'],
    ['', 'Loop'],
  ])('respects Word paragraph font inheritance and overrides %s %s', async (override, style) => {
    const styles = '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:style w:styleId="Fixed"><w:rPr><w:rFonts w:ascii="Consolas"/></w:rPr></w:style>' +
      '<w:style w:styleId="Code"><w:basedOn w:val="Fixed"/></w:style>' +
      '<w:style w:styleId="NormalText"><w:basedOn w:val="Code"/><w:rPr><w:rFonts w:ascii="Arial"/></w:rPr></w:style>' +
      '<w:style w:styleId="Loop"><w:basedOn w:val="Loop"/></w:style></w:styles>'
    const paragraph = (text: string, id = 'NormalText', run = '') =>
      '<w:p><w:pPr><w:pStyle w:val="' + id + '"/></w:pPr><w:r><w:rPr>' + run +
      '</w:rPr><w:t>' + text + '</w:t></w:r></w:p>'
    const buffer = await buildSyntheticDocx({
      bodyXml: paragraph('1. Review the invoice.') + paragraph('Example payload:') +
        paragraph('1. Example line.', 'Code') + paragraph('2. Check the total.', style, override) +
        paragraph('3. Record the review.'),
      extraParts: { 'word/styles.xml': styles },
    })
    const result = await extractDocumentText('sample.docx', buffer)
    const map = parseRequirementDocument('Invoice', result.text)
    expect(map.nodes.filter(n => n.id.startsWith('step-')).map(n => n.label), result.text)
      .toEqual(['Review the invoice.', 'Check the total.', 'Record the review.'])
    expect(map.sources[0].text).toContain('1. Example line.')
  })

  it.each([
    '<w:rStyle w:val="Prose"/>',
    '<w:rStyle w:val="Sample"/><w:rFonts w:ascii="Arial"/>',
    '<w:rFonts w:ascii="Arial"/><w:rStyle w:val="Sample"/>',
    '<w:rStyle w:val="Cycle"/>',
    '<w:rStyle w:val="WrongKind"/>',
    '<w:rStyle w:val="Theme"/>',
  ])('reads inherited Word character fonts and stops the example at %s', async next => {
    const styles = '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:style w:type="paragraph" w:styleId="Fixed"><w:rPr><w:rFonts w:ascii="Consolas"/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="Base"><w:rPr><w:rFonts w:ascii="Courier New"/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="Sample"><w:basedOn w:val="Base"/></w:style>' +
      '<w:style w:type="character" w:styleId="Prose"><w:basedOn w:val="Base"/><w:rPr><w:rFonts w:ascii="Arial"/></w:rPr></w:style>' +
      '<w:style w:type="character" w:styleId="Cycle"><w:basedOn w:val="Cycle"/></w:style>' +
      '<w:style w:type="character" w:styleId="WrongKind"><w:basedOn w:val="Fixed"/></w:style>' +
      '<w:style w:type="character" w:styleId="Theme"><w:rPr><w:rFonts w:asciiTheme="minorHAnsi"/></w:rPr></w:style></w:styles>'
    const run = (text: string, properties = '') =>
      '<w:r><w:rPr>' + properties + '</w:rPr><w:t>' + text + '</w:t></w:r>'
    const sample = '<w:rStyle w:val="Sample"/>'
    const buffer = await buildSyntheticDocx({
      bodyXml: '<w:p>' + run('Example payload:') + '</w:p><w:p>' + run('1. Sample posting.', sample) +
        '</w:p><w:p><w:pPr><w:pStyle w:val="Fixed"/></w:pPr>' + run('1. ', sample) + run('Check the total.', next) +
        '</w:p><w:p>' + run('2. Record the review.') + '</w:p>',
      extraParts: { 'word/styles.xml': styles },
    })
    const result = await extractDocumentText('sample.docx', buffer)
    const map = parseRequirementDocument('Invoice', result.text)
    expect(map.nodes.filter(n => n.id.startsWith('step-')).map(n => n.label), result.text)
      .toEqual(['Check the total.', 'Record the review.'])
    expect(map.sources[0].text).toContain('1. Sample posting.')
  })

  it('keeps page-spanning PDF example rows out of the process and preserves source pages', async () => {
    const pages = [
      'BT /F1 12 Tf 72 720 Td (1. Review the invoice.) Tj 0 -18 Td (Example payload for step 1:) Tj 0 -600 Td (Page 1 of 3) Tj ET',
      'BT /F2 12 Tf 72 720 Td (1. Sample payment.) Tj 0 -18 Td (- Sample posting.) Tj 0 -600 Td /F1 12 Tf (Page 2 of 3) Tj ET',
      'BT /F2 12 Tf 72 720 Td (~~~~) Tj 0 -18 Td (2. Sample reversal.) Tj 0 -18 Td /F1 12 Tf (2. Check the total.) Tj ET',
    ]
    const result = await extractDocumentText('invoice.pdf', buildPdfWithContent(pages, 'Courier'))
    const map = parseRequirementDocument('Invoice', result.text)
    expect(stepNodes(map).map(n => n.label), result.text).toEqual(['Review the invoice.', 'Check the total.'])
    expect(result.segments.map(s => s.position)).toEqual(['Page 1', 'Page 2', 'Page 3'])
    expect(result.segments[1].text).toContain('1. Sample payment.')
    expect(result.segments[1].text).toContain('Page 2 of 3')
    expect(result.segments[2].text).toContain('2. Sample reversal.')
    expect(result.characters).toBe(result.text.length)
  })

  it.each([
    ['a blank page', ''],
    ['a new heading', 'BT /F1 14 Tf 72 720 Td (Procedure) Tj ET'],
    ['an unrelated page number', 'BT /F1 12 Tf 72 720 Td (Page 2 of 7) Tj ET'],
  ])('ends a PDF example at %s before a real fixed-width action', async (_, middle) => {
    const result = await extractDocumentText('invoice.pdf', buildPdfWithContent([
      'BT /F1 12 Tf 72 720 Td (1. Read the invoice.) Tj 0 -18 Td (Sample payload:) Tj 0 -18 Td /F2 12 Tf (1. Fake entry.) Tj ET',
      middle,
      'BT /F2 12 Tf 72 720 Td (2. Record the review.) Tj ET',
    ], 'Courier'))
    const map = parseRequirementDocument('Invoice', result.text)
    expect(stepNodes(map).map(n => n.label), result.text).toEqual(['Read the invoice.', 'Record the review.'])
  })

  it('carries a fixed-width example across a PDF header and keeps each page independently fenced', async () => {
    const result = await extractDocumentText('invoice.pdf', buildPdfWithContent([
      'BT /F1 12 Tf 72 720 Td (1. Read the invoice.) Tj 0 -18 Td (Sample payload:) Tj 0 -18 Td /F2 12 Tf (1. Fake entry.) Tj ET',
      'BT /F1 12 Tf 72 720 Td (Page 2 of 2) Tj 0 -18 Td /F2 12 Tf (2. Fake entry.) Tj 0 -18 Td /F1 12 Tf (2. Record the review.) Tj ET',
    ], 'Courier'))
    const map = extractLocalBlueprint({ name:'Invoice', domain:'Finance', documents:[requirementDocument('invoice.pdf',result.text)] })
    expect(stepNodes(map).map(n => n.label), result.text).toEqual(['Read the invoice.', 'Record the review.'])
    for (const page of result.segments) expect(page.text.match(/^~~~$/gm)).toHaveLength(2)
    expect(result.segments[1].text).toMatch(/^Page 2 of 2\s+~~~/)
  })

  it('breaks example carry at a structured PDF table even when the last row ends a page', async () => {
    const result = await extractDocumentText('invoice.pdf', buildPdfWithContent([
      'BT /F1 12 Tf 72 720 Td (Sample payload:) Tj 0 -18 Td /F2 12 Tf (1. Fake entry.) Tj ET',
      'BT /F1 12 Tf 72 720 Td (#) Tj 60 0 Td (Role) Tj 100 0 Td (Action) Tj 180 0 Td (System) Tj ET ' +
        'BT /F1 12 Tf 72 700 Td (1) Tj 60 0 Td (Clerk) Tj 100 0 Td (Verify) Tj 180 0 Td (ERP) Tj ET',
      'BT /F2 12 Tf 72 720 Td (2. Record the review.) Tj ET',
    ], 'Courier'))
    expect(result.segments[1].text).toContain('1 | Clerk | Verify | ERP')
    expect(result.segments[2].text).toBe('2. Record the review.')
  })

  it('preserves explicit PDF example fences that start after a page break', async () => {
    const result = await extractDocumentText('invoice.pdf', buildPdfWithContent([
      'BT /F1 12 Tf 72 720 Td (1. Read the invoice.) Tj 0 -18 Td (Sample payload:) Tj ET',
      'BT /F2 12 Tf 72 720 Td (~~~text) Tj 0 -18 Td (1. Fake entry.) Tj 0 -18 Td (~~~) Tj 0 -18 Td (2. Record the review.) Tj ET',
    ], 'Courier'))
    const map = parseRequirementDocument('Invoice', result.text)
    expect(stepNodes(map).map(n => n.label), result.text).toEqual(['Read the invoice.', 'Record the review.'])
    expect(result.text.match(/~~~/g)).toHaveLength(2)
  })

  it.each(['pdf', 'docx'])('keeps captioned monospace payloads as evidence in %s', async format => {
    const texts = [
      '1. Review the invoice.',
      'Example payload for step 1:',
      '1. Example line.',
      '~~~',
      '- Also an example.',
      '2. Check the total.',
      '3. Record the review.',
    ]
    const mono = (i: number) => (i >= 2 && i <= 4) || i === 6
    const buffer = format === 'pdf'
      ? buildPdfWithContent('BT 72 720 Td ' + texts.map((text, i) =>
          '/F' + (mono(i) ? 2 : 1) + ' 12 Tf (' + text + ') Tj 0 -16 Td').join(' ') + ' ET', 'Courier')
      : await buildSyntheticDocx({bodyXml: texts.map((text, i) =>
          '<w:p><w:r>' + (mono(i) ? '<w:rPr><w:rFonts w:ascii="Consolas"/></w:rPr>' : '') +
          '<w:t>' + text + '</w:t></w:r></w:p>').join('')})
    const result = await extractDocumentText('sample.' + format, buffer)
    const map = parseRequirementDocument('Invoice', result.text)
    expect(map.nodes.filter(n => n.id.startsWith('step-')).map(n => n.label), result.text)
      .toEqual([texts[0].slice(3), texts[5].slice(3), texts[6].slice(3)])
    for (const text of texts) expect(map.sources[0].text).toContain(text)
    expect(result.characters).toBe(result.text.length)
  })

  it('keeps ordinary steps when the caption or font change is missing or a Word run is mixed', async () => {
    const fixed = '<w:rPr><w:rFonts w:ascii="Courier New"/></w:rPr>'
    const paragraph = (text: string, font = '') => '<w:p><w:r>' + font + '<w:t>' + text + '</w:t></w:r></w:p>'
    const bodyXml = [
      paragraph('1. Open the case.', fixed),
      paragraph('Example payload:', fixed),
      paragraph('2. Inspect the sample.', fixed),
      paragraph('Sample payload:'),
      paragraph('3. Verify the invoice.'),
      paragraph('Example payload:'),
      '<w:p><w:r>' + fixed + '<w:t>4. </w:t></w:r><w:r><w:t>Record the result.</w:t></w:r></w:p>',
    ].join('')
    const result = await extractDocumentText('ordinary.docx', await buildSyntheticDocx({bodyXml}))
    const labels = stepNodes(parseRequirementDocument('Invoice', result.text)).map(node => node.label)
    expect(labels).toEqual(['Open the case.', 'Inspect the sample.', 'Verify the invoice.', 'Record the result.'])
  })

  it('keeps a Word table separate from adjacent prose and unrelated tables, including a grid offset',async()=>{
    const table=wordTable([['Step','Action','Role'],['1','Verify invoice','Clerk']])
    const paragraph='<w:p><w:r><w:t>2 | A note | Manager</w:t></w:r></w:p>'
    for(const suffix of [paragraph,wordTable([['2','Other record','Manager']])]){
      for(const offset of [0,1]){
        const bodyXml=(table+suffix).replaceAll('<w:tr>','<w:tr><w:trPr><w:gridBefore w:val="'+offset+'"/></w:trPr>')
        const doc=await extractDocumentText('boundaries.docx',await buildSyntheticDocx({bodyXml}))
        expect(doc.segments[0].table).toEqual({id:1,offset,cells:[...Array<string>(offset).fill(''),'Step','Action','Role']})
        const steps=stepNodes(extractLocalBlueprint({name:'Review',domain:'Finance',documents:[{...requirementDocument('boundaries.docx',doc.text),structure:doc.structure}]}))
        expect(steps.map(s=>[s.label,s.lane])).toEqual([['Verify invoice','Clerk']])
      }
    }
  })

  it('keeps explicit Word action lists distinct and links their steps to the same exact row',async()=>{
    const cell=(s:string)=>'<w:tc><w:p><w:r><w:t>'+s+'</w:t></w:r></w:p></w:tc>'
    const row=(...cells:string[])=>'<w:tr>'+cells.map(cell).join('')+'</w:tr>'
    const bodyXml='<w:tbl>'+row('Step','Action','Role')+
      row('1','1. Verify</w:t><w:br/><w:t>2. Review','Clerk')+
      row('2','- Check</w:t></w:r></w:p><w:p><w:r><w:t>- Confirm','Lead')+
      row('3','1. Record / 2. Archive','AP')+'</w:tbl>'
    const doc=await extractDocumentText('steps.docx',await buildSyntheticDocx({bodyXml}))
    const b=extractLocalBlueprint({name:'Review',domain:'Finance',documents:[requirementDocument('steps.docx',doc.text)]})
    const steps=stepNodes(b)
    expect(steps.map(n=>[n.label,n.lane])).toEqual([['Verify','Clerk'],['Review','Clerk'],['Check','Lead'],['Confirm','Lead'],['1. Record / 2. Archive','AP']])
    expect(steps[0].evidenceIds).toEqual(steps[1].evidenceIds)
    expect(new Set(b.sources.map(s=>s.id)).size).toBe(b.sources.length)
  })

  it('reads matching Word column spans and keeps inconsistent actions for review', async () => {
    const cell = (text: string, width = 1) =>
      '<w:tc><w:tcPr><w:gridSpan w:val="' + width + '"/></w:tcPr><w:p><w:r><w:t>' + text + '</w:t></w:r></w:p></w:tc>'
    const row = (...cells: string[]) => '<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr>' + cells.join('') + '</w:tr>'
    const bodyXml = '<w:tbl>' +
      row(cell('Step'), cell('Action', 2), cell('Role', 2), cell('System', 2)) +
      row(cell('1'), cell('Check invoice', 2), cell('AP Clerk', 2), cell('Finance', 2)) +
      row(cell('2'), cell('Check'), cell('Cancel'), cell('Buyer', 2), cell('ERP', 2)) +
      row(cell('3'), cell('Verify amount', 2), cell('Buyer'), cell('Clerk'), cell('ERP'), cell('CRM')) +
      row(cell('4'), cell('1. Read</w:t><w:br/><w:t>2. Compare', 2), cell('Manager', 2), cell('Finance', 2)) +
      row(cell('5'), cell('Review', 2), cell('Manager', 2), '<w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>' +
        wordTable([['Internal', 'External']]) + '</w:tc>') + '</w:tbl>'
    const doc = await extractDocumentText('spans.docx', await buildSyntheticDocx({ bodyXml }))
    const blueprint = extractLocalBlueprint({ name: 'Compare', domain: 'Finance',
      documents: [requirementDocument('spans.docx', doc.text)] })
    const steps = stepNodes(blueprint)
    expect(steps.map(s => [s.label, s.lane])).toEqual([
      ['Check invoice', 'AP Clerk'], [expect.stringMatching(/^Review source requirement/), 'Unassigned'],
      ['Verify amount', 'Unassigned'], ['Read', 'Manager'], ['Compare', 'Manager'], ['Review', 'Manager'],
    ])
    expect(steps[0].description).toContain('System column names Finance')
    expect(steps[2].description).not.toContain('System column')
    expect(steps[5].description).not.toContain('System column')
    expect(steps[3].evidenceIds).toEqual(steps[4].evidenceIds)
    for (const step of steps) {
      const quote = blueprint.sources.find(source => source.id === step.evidenceIds[0])?.text
      expect(quote).toBeTruthy()
      expect(doc.text).toContain(quote)
    }
  })

  it('traces start advice through extracted PDF and Word records without treating table columns as instructions', async () => {
    const pdf = await extractDocumentText('intake.pdf', buildSyntheticPdf(['Every morning review invoice holds.', 'Only the AP manager may start this workflow.']))
    const advice = suggestStart(parseRequirementDocument('Holds', pdf.text, pdf.structure))
    expect(advice).toMatchObject({ kind: 'manual', references: ['Holds · Page 2 · line 5', 'Holds · Page 1 · line 2'] })
    const word = async (rows: string[][]) => {
      const doc = await extractDocumentText('start.docx', await buildSyntheticDocx({bodyXml:wordTable(rows)}))
      return suggestStart(parseRequirementDocument('Holds', doc.text, doc.structure))
    }
    const schedule = ['Workflow start', 'Every weekday at 8']
    expect((await word([['Name', 'Invoice intake'], schedule])).kind).toBe('schedule')
    expect((await word([schedule, ['Trigger', 'Owner decides']])).kind).toBe('manual')
    expect((await word([['Report', 'Every morning']])).references).toEqual([])
    expect((await word([['Trigger', 'Every morning', 'When a file arrives']])).kind).toBe('manual')
  })

  it('binds Word cells and paragraph locations to the staged text and rejects stale structures', async () => {
    const bodyXml = wordTable([['Step','Action','Role'],['1','Check PO | receipt','Clerk']])
    const doc = await extractDocumentText('review.docx',await buildSyntheticDocx({bodyXml}))
    const parse = () => parseRequirementDocument('Review',doc.text,doc.structure)
    expect(stepNodes(parse()).map(n=>n.label)).toEqual(['Check PO | receipt'])
    const row = doc.structure.records[1]
    if (!('table' in row)) throw Error('Missing table row')
    row.table.cells[2] = 'Controller'
    expect(parse).toThrow('Source structure')
    row.table.cells[2] = 'Clerk'
    row.position = 'Paragraph 99'
    expect(parse).toThrow('Source structure')
  })

  it('preserves literal separators and pipes in Word checklist items through local parsing', async () => {
    const bodyXml = wordTable([
      ['Step', 'Action', 'Role'],
      ['1', '1. Check PO / receipt | ID.\n2. Route to AP / buyer.', 'Clerk'],
      ['2', 'Check PO / receipt / vendor.', 'Buyer'],
    ])
    const doc = await extractDocumentText('list.docx', await buildSyntheticDocx({ bodyXml }))
    const parse = (text: string) => extractLocalBlueprint({ name: 'Review', domain: 'Finance',
      documents: [requirementDocument('list.docx', text)] })
    const blueprint = parse(doc.text)
    const steps = stepNodes(blueprint)
    expect(steps.map(s => [s.label, s.lane])).toEqual([
      ['Check PO / receipt | ID.', 'Clerk'], ['Route to AP / buyer.', 'Clerk'],
      ['Check PO / receipt / vendor.', 'Buyer'],
    ])
    expect(steps[0].evidenceIds).toEqual(steps[1].evidenceIds)
    expect(blueprint.sources.find(s => s.id === steps[0].evidenceIds[0])?.text).toBe(doc.segments[1].text)
    for (const bad of ['1l2l0l1', '1l2l3', '1l2l999999l2', '1l2l5l5', '1l2']) {
      expect(stepNodes(parse(doc.text.replace(/1l2l\d+l\d+/, bad)))).toHaveLength(2)
    }
  })

  it('reads a procedure inside a Word layout cell with its own columns, roles and evidence', async () => {
    const rows = wordTable([
      ['Step', 'Action', 'Role'],
      ['1', 'Verify the receipt.', 'AP Clerk'],
      ['2', '1. Compare quantities.\n2. Report the variance.', 'Buyer'],
    ])
    const bodyXml = '<w:tbl><w:tr><w:tc><w:tcPr/><w:p/>' + rows + '<w:p/></w:tc></w:tr></w:tbl>' +
      wordTable([['Step', 'Action', 'Role'], ['1', 'Check the hold.', 'Controller']])
    const doc = await extractDocumentText('layout.docx', await buildSyntheticDocx({ bodyXml }))
    const blueprint = extractLocalBlueprint({ name: 'Review', domain: 'Finance',
      documents: [requirementDocument('layout.docx', doc.text)] })
    const steps = stepNodes(blueprint)
    expect(steps.map(s => [s.label, s.lane])).toEqual([
      ['Verify the receipt.', 'AP Clerk'], ['Compare quantities.', 'Buyer'],
      ['Report the variance.', 'Buyer'], ['Check the hold.', 'Controller'],
    ])
    expect(doc.segments.map(s => s.table?.id)).toEqual([1, 1, 1, 2, 2])
    expect(doc.segments[1].position).toBe('Paragraphs 5-7')
    expect(steps[1].evidenceIds).toEqual(steps[2].evidenceIds)
    expect(blueprint.sources.find(s => s.id === steps[0].evidenceIds[0])?.text).toBe('1 | Verify the receipt. | AP Clerk')
  })

  it('preserves nested evidence paths without adding sample actions or overriding the explicit role', async () => {
    const p = (value:string) => '<w:p><w:r><w:t>'+value+'</w:t></w:r></w:p>'
    const cell = (value:string) => '<w:tc>'+value+'</w:tc>'
    const row = (...values:string[]) => '<w:tr>'+values.map(cell).join('')+'</w:tr>'
    const nested = '<w:tbl>'+row(p('Example'),p('1. Pay now')+wordTable([['Buyer','Manager']]))+
      '<w:tr><w:trPr><w:del/></w:trPr>'+cell(p('Deleted'))+'</w:tr></w:tbl>'
    const bodyXml = '<w:tbl>'+row(p('Step'),p('Action'),p('Role'))+
      row(p('1'),p('Check PO / receipt')+nested,p('AP Clerk')+wordTable([['Controller']])+wordTable([['Director']]))+
      row(p('2'),p('Record decision'),p('AP Clerk')+nested+p('Buyer'))+
      row(p('3'),p('Check hold'),nested)+'</w:tbl>'
    const doc = await extractDocumentText('owners.docx',await buildSyntheticDocx({bodyXml}))
    expect(doc.text).not.toContain('Deleted')
    const source = {...requirementDocument('owners.docx', doc.text), structure: doc.structure}
    const bp = extractLocalBlueprint({ name:'Review',domain:'Finance',documents:[source] })
    const guided = parseRequirementDocument('Review',doc.text,doc.structure)
    for (const draft of [bp,guided,replaySet('Review',JSON.parse(JSON.stringify(bp.sources)))]) {
      const steps = stepNodes(draft)
      expect(steps.map(n=>[n.label,n.lane])).toEqual([
        ['Check PO / receipt','AP Clerk'],['Record decision','Unassigned'],['Check hold','Unassigned'],
      ])
      const quote = draft.sources.find(s=>s.id===steps[0].evidenceIds[0])!
      expect(quote.text).toContain('Pay now')
      const cells = passageContext(draft.sources,quote)?.nested
      expect(cells?.[0].parts.at(-1)).toEqual({text:'Manager',path:[[1,1,2],[2,1,2]]})
      expect(cells?.[1].parts.map(part=>part.path)).toEqual([[],[[1,1,1]],[[2,1,1]]])
    }
    const record = doc.structure.records[1]
    if (!('table' in record) || !record.table.nested) throw Error('Expected mixed row')
    record.table.nested[0].parts[1].path[0][2]++
    expect(() => parseRequirementDocument('Review',doc.text,doc.structure)).toThrow('Source structure')
    record.table.nested[0].parts[1].path[0][2]--
    record.table.nested[0].parts[0].text = 'Check PO / payment'
    expect(() => parseRequirementDocument('Review',doc.text,doc.structure)).toThrow('Source structure')
  })

  it('keeps ambiguous nested cells as evidence beside the outer instructions', async () => {
    const paragraph = (text: string) => '<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p>'
    const bodyXml = '<w:tbl><w:tr><w:tc>' + paragraph('1. Verify the invoice.') +
      wordTable([['1. Example payment.\n2. Example release.', 'Buyer'], ['~~~', 'Example']]) +
      paragraph('2. Check the approval.') + '</w:tc></w:tr></w:tbl>' + paragraph('3. Record the review.')
    const doc = await extractDocumentText('mixed.docx', await buildSyntheticDocx({ bodyXml }))
    expect(doc.text).toContain('Example payment.')
    expect(doc.text).toContain('Example release.')
    expect(stepNodes(parseRequirementDocument('Review', doc.text)).map(s => s.label)).toEqual([
      'Verify the invoice.', 'Check the approval.', 'Record the review.',
    ])
  })

  it('does not unwrap a deleted Word wrapper or a table inside a second column', async () => {
    const grid = wordTable([['Step', 'Action', 'Role'], ['1', 'Example payment.', 'Buyer']])
    const bodyXml = '<w:tbl><w:tr><w:trPr><w:del/></w:trPr><w:tc>' + grid + '</w:tc></w:tr></w:tbl>' +
      '<w:tbl><w:tr><w:tc><w:p/></w:tc><w:tc>' + grid + '</w:tc></w:tr></w:tbl>' +
      '<w:p><w:r><w:t>1. Verify the invoice.</w:t></w:r></w:p>'
    const doc = await extractDocumentText('other.docx', await buildSyntheticDocx({ bodyXml }))
    expect(doc.text.match(/Example payment/g)).toHaveLength(1)
    expect(stepNodes(parseRequirementDocument('Review', doc.text)).map(s => s.label)).toEqual(['Verify the invoice.'])
  })

  it('tracks visible vertical merges and does not assign nested table content as a role',async()=>{
    const cell=(value:string,merge='')=>'<w:tc>'+(merge?'<w:tcPr><w:vMerge w:val="'+merge+'"/></w:tcPr>':'')+'<w:p><w:r><w:t>'+value+'</w:t></w:r></w:p></w:tc>'
    const row=(...cells:string[])=>'<w:tr>'+cells.join('')+'</w:tr>'
    const bodyXml='<w:tbl>'+row(cell('Step'),cell('Action'),cell('Role'))+
      row(cell('1','restart'),cell('Check invoice'),cell('AP Clerk','restart'))+
      row(cell('','continue'),cell('Compare receipts'),cell('','continue'))+
      row(cell('2'),cell('Escalate'),'<w:tc>'+wordTable([['Director','Supervisor']])+'</w:tc>')+'</w:tbl>'
    const doc=await extractDocumentText('groups.docx',await buildSyntheticDocx({bodyXml}))
    const steps=stepNodes(extractLocalBlueprint({name:'Review',domain:'Finance',documents:[requirementDocument('groups.docx',doc.text)]}))
    expect(steps.map(s=>[s.label,s.lane])).toEqual([['Check invoice','AP Clerk'],['Compare receipts','AP Clerk'],['Escalate','Unassigned']])
    expect(steps[1].description).toContain('on line')
    expect(doc.text).toContain('Director')
  })

  it('extracts multi-page synthetic PDF text with explicit page anchors', async () => {
    const pdf = buildSyntheticPdf([
      '1. Receive vendor invoice exception in Dynamics 365 Finance.\n2. Validate purchase order match.',
      '3. Route variance over threshold for controller approval.\n4. Post cleared invoice.',
    ])
    const result = await extractDocumentText('invoice-sop.pdf', pdf)
    expect(result.format).toBe('pdf')
    expect(result.unit).toBe('page')
    expect(result.segmentCount).toBe(2)
    expect(result.segments[0].position).toBe('Page 1')
    expect(result.segments[0].text).toContain('Receive vendor invoice exception')
    expect(result.segments[1].position).toBe('Page 2')
    expect(result.segments[1].text).toContain('controller approval')
    expect(result.text).toContain('[Page 1]')
    expect(result.text).toContain('[Page 2]')
    expect(result.characters).toBe(result.text.length)

    const blueprint = extractLocalBlueprint({
      name: 'Invoice Exception',
      domain: 'Source to pay',
      documents: [{ id: 'pdf-1', title: 'invoice-sop.pdf', text: result.text, kind: 'requirement', provenance: 'user' }],
    })
    expect(blueprint.nodes.filter(n => n.kind !== 'end').length).toBeGreaterThanOrEqual(4)
  })

  it('extracts synthetic DOCX paragraphs and table rows with paragraph anchors while preserving empty cells and local step extraction', async () => {
    const docx = await buildSyntheticDocx({
      bodyXml: `
        <w:p><w:r><w:t>1. Submit purchase requisition in Dynamics 365.</w:t></w:r><w:del><w:r><w:delText>OBSOLETE DRAFT</w:delText></w:r></w:del></w:p>
        <w:p><w:r><w:t>2. Verify vendor eligibility and budget.</w:t></w:r><w:r><w:instrText>MERGEFIELD SECRET</w:instrText></w:r></w:p>
        <w:tbl><w:tr>
          <w:tc><w:p><w:r><w:t>Step</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>Owner</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>Amount</w:t></w:r></w:p></w:tc>
        </w:tr><w:tr>
          <w:tc><w:p><w:r><w:t>Budget approval</w:t></w:r></w:p></w:tc>
          <w:tc><w:p/></w:tc>
          <w:tc><w:p><w:r><w:t>1000</w:t></w:r></w:p></w:tc>
        </w:tr></w:tbl>
      `,
    })
    const result = await extractDocumentText('procurement-sop.docx', docx)
    expect(result.format).toBe('docx')
    expect(result.unit).toBe('paragraph')
    expect(result.segmentCount).toBe(4)
    expect(result.text).toContain('[Paragraph 1]\n1. Submit purchase requisition in Dynamics 365.')
    expect(result.text).toContain('[Paragraph 2]\n2. Verify vendor eligibility and budget.')
    expect(result.text).toContain('[Paragraphs 3-5]\nStep | Owner | Amount')
    expect(result.text).toContain('[Paragraphs 6-8]\nBudget approval |  | 1000')
    expect(result.text).not.toContain('OBSOLETE DRAFT')
    expect(result.text).not.toContain('MERGEFIELD')

    // Local deterministic step extractor must still recognize numbered DOCX paragraphs cleanly.
    const blueprint = extractLocalBlueprint({
      name: 'Procurement SOP',
      domain: 'Source to pay',
      documents: [{ id: 'docx-1', title: 'procurement-sop.docx', text: result.text, kind: 'requirement', provenance: 'user' }],
    })
    expect(blueprint.nodes.some(n => /Submit purchase requisition/i.test(n.label))).toBe(true)
    expect(blueprint.nodes.some(n => /Verify vendor eligibility/i.test(n.label))).toBe(true)
  })

  it('resolves native Word numbering, preserves source paragraph ordinals across blanks/tables, and honors gridSpan', async () => {
    const numberingXml = `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="10">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>
  </w:abstractNum>
  <w:abstractNum w:abstractNumId="20">
    <w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="10"/></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="20"/></w:num>
</w:numbering>`
    const docx = await buildSyntheticDocx({
      extraParts: { 'word/numbering.xml': numberingXml },
      bodyXml: `
        <w:p/>
        <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Receive vendor invoice exception</w:t></w:r></w:p>
        <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Validate purchase order match in Dynamics 365</w:t></w:r></w:p>
        <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr><w:r><w:t>Notify controller if over tolerance</w:t></w:r></w:p>
        <w:tbl>
          <w:tr>
            <w:tc><w:p><w:r><w:t>Step</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>Owner</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>Amount</w:t></w:r></w:p></w:tc>
          </w:tr>
          <w:tr>
            <w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Budget approval</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>1000</w:t></w:r></w:p></w:tc>
          </w:tr>
        </w:tbl>
        <w:p><w:r><w:t>Post approved voucher</w:t></w:r></w:p>
      `,
    })
    const result = await extractDocumentText('word-list.docx', docx)
    // Empty <w:p/> is paragraph 1, so the first non-empty step must be anchored to Paragraph 2.
    expect(result.text).toContain('[Paragraph 2]\n1. Receive vendor invoice exception')
    expect(result.text).toContain('[Paragraph 3]\n2. Validate purchase order match in Dynamics 365')
    expect(result.text).toContain('[Paragraph 4]\n- Notify controller if over tolerance')
    // Table spans paragraphs 5-7 (header) and 8-9 (merged row), with gridSpan=2 preserving Amount in column 3.
    expect(result.text).toContain('[Paragraphs 5-7]\nStep | Owner | Amount')
    expect(result.text).toContain('[Paragraphs 8-9]\nBudget approval |  | 1000')
    // Trailing paragraph after the 5 table paragraphs is Paragraph 10.
    expect(result.text).toContain('[Paragraph 10]\nPost approved voucher')

    const blueprint = extractLocalBlueprint({
      name: 'Word List SOP',
      domain: 'Source to pay',
      documents: [{ id: 'docx-list', title: 'word-list.docx', text: result.text, kind: 'requirement', provenance: 'user' }],
    })
    expect(blueprint.nodes.some(n => /Receive vendor invoice exception/i.test(n.label))).toBe(true)
    expect(blueprint.nodes.some(n => /Validate purchase order match/i.test(n.label))).toBe(true)
    expect(blueprint.nodes.some(n => /Notify controller/i.test(n.label))).toBe(true)
  })

  it('writes no marker for a Word list level whose number format is none, so that a plain paragraph is not read as a step, and leaves the other levels as they were', async () => {
    const numberingXml = `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="10">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>
    <w:lvl w:ilvl="1"><w:numFmt w:val="none"/></w:lvl>
    <w:lvl w:ilvl="2"><w:numFmt w:val="bullet"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="10"/></w:num>
</w:numbering>`
    const atLevel = (level: number, text: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
    const docx = await buildSyntheticDocx({
      extraParts: { 'word/numbering.xml': numberingXml },
      bodyXml: [atLevel(0, 'Receive the invoice'), atLevel(1, 'This applies to invoices of the current period'), atLevel(2, 'Check the vendor'), atLevel(0, 'Post the voucher')].join(''),
    })
    const result = await extractDocumentText('none.docx', docx)
    expect(result.text).toContain('[Paragraph 1]\n1. Receive the invoice')
    expect(result.text).toContain('[Paragraph 2]\nThis applies to invoices of the current period')
    expect(result.text).not.toContain('- This applies')
    expect(result.text).toContain('[Paragraph 3]\n- Check the vendor')
    // A level with no marker is not counted, so the next paragraph of the numbered level is the second.
    expect(result.text).toContain('[Paragraph 4]\n2. Post the voucher')
    const blueprint = extractLocalBlueprint({ name: 'None', domain: 'Source to pay', documents: [requirementDocument('none.docx', result.text)] })
    expect(stepNodes(blueprint).map(node => node.label)).toEqual(['Receive the invoice', 'Check the vendor', 'Post the voucher'])
  })

  it('numbers a level that a numbered list defines for itself without a number format, and keeps the format of a list that only restarts the count', async () => {
    const numberingXml = `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="10">
    <w:lvl w:ilvl="0"><w:numFmt w:val="none"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="10"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>
  <w:num w:numId="2"><w:abstractNumId w:val="10"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="4"/><w:lvl w:ilvl="0"><w:lvlText w:val="%1."/></w:lvl></w:lvlOverride></w:num>
</w:numbering>`
    const inList = (numId: number, text: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr></w:pPr><w:r><w:t>${text}</w:t></w:r></w:p>`
    const docx = await buildSyntheticDocx({
      extraParts: { 'word/numbering.xml': numberingXml },
      bodyXml: [inList(1, 'A note that only restarts the count'), inList(2, 'Approve the invoice')].join(''),
    })
    const result = await extractDocumentText('override.docx', docx)
    // The first list only restarts the count of the abstract list, so it keeps its format of none. The second defines its own level, which names no format and is numbered.
    expect(result.text).toContain('[Paragraph 1]\nA note that only restarts the count')
    expect(result.text).not.toContain('- A note')
    expect(result.text).toContain('[Paragraph 2]\n4. Approve the invoice')
  })

  it('resolves style-inherited Word numbering (with basedOn + direct override), honors gridBefore/gridAfter, and preserves contiguous PDF runs', async () => {
    const numberingXml = `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="30">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="5"><w:abstractNumId w:val="30"/></w:num>
</w:numbering>`
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="ListBase">
    <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="5"/></w:numPr></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="ListNumber">
    <w:basedOn w:val="ListBase"/>
  </w:style>
</w:styles>`
    const docx = await buildSyntheticDocx({
      extraParts: {
        'word/numbering.xml': numberingXml,
        'word/styles.xml': stylesXml,
      },
      bodyXml: `
        <w:p><w:pPr><w:pStyle w:val="ListNumber"/></w:pPr><w:r><w:t>Capture supplier invoice exception</w:t></w:r></w:p>
        <w:p><w:pPr><w:pStyle w:val="ListNumber"/></w:pPr><w:r><w:t>Confirm three-way match in Dynamics 365</w:t></w:r></w:p>
        <w:p><w:pPr><w:pStyle w:val="ListNumber"/><w:numPr><w:numId w:val="0"/></w:numPr></w:pPr><w:r><w:t>Unnumbered note</w:t></w:r></w:p>
        <w:tbl>
          <w:tr>
            <w:tc><w:p><w:r><w:t>Step</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>Owner</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>Amount</w:t></w:r></w:p></w:tc>
          </w:tr>
          <w:tr>
            <w:trPr><w:gridBefore w:val="1"/></w:trPr>
            <w:tc><w:p><w:r><w:t>Controller</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>1000</w:t></w:r></w:p></w:tc>
          </w:tr>
        </w:tbl>
      `,
    })
    const docxResult = await extractDocumentText('styled-list.docx', docx)
    expect(docxResult.text).toContain('[Paragraph 1]\n1. Capture supplier invoice exception')
    expect(docxResult.text).toContain('[Paragraph 2]\n2. Confirm three-way match in Dynamics 365')
    expect(docxResult.text).toContain('[Paragraph 3]\nUnnumbered note')
    expect(docxResult.text).toContain('[Paragraphs 7-8]\n| Controller | 1000')
    const docxBp = extractLocalBlueprint({
      name: 'Styled Word List',
      domain: 'Source to pay',
      documents: [{ id: 'styled', title: 'styled-list.docx', text: docxResult.text, kind: 'requirement', provenance: 'user' }],
    })
    expect(docxBp.nodes.some(n => /Capture supplier invoice exception/i.test(n.label))).toBe(true)
    expect(docxBp.nodes.some(n => /Confirm three-way match/i.test(n.label))).toBe(true)

    // Contiguous PDF font switches (`1` in Bold + `. Receive invoice` in Regular) must not split `1.` with an extra space.
    const stream = [
      'BT',
      '72 720 Td',
      '/F2 12 Tf (1) Tj /F1 12 Tf (. Receive vendor invoice) Tj',
      '0 -16 Td',
      '/F2 12 Tf (2) Tj /F1 12 Tf (. Validate purchase order) Tj',
      'ET',
    ].join('\n')
    const objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [5 0 R] /Count 1 >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents 6 0 R >>',
      `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    ]
    let rawPdf = '%PDF-1.4\n'
    const offsets = [0]
    objs.forEach((body, idx) => {
      offsets.push(Buffer.byteLength(rawPdf, 'latin1'))
      rawPdf += `${idx + 1} 0 obj\n${body}\nendobj\n`
    })
    const xrefPos = Buffer.byteLength(rawPdf, 'latin1')
    rawPdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
    for (let i = 1; i < offsets.length; i += 1) rawPdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
    rawPdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`

    const pdfResult = await extractDocumentText('font-switch.pdf', Buffer.from(rawPdf, 'latin1'))
    expect(pdfResult.text).toContain('1. Receive vendor invoice')
    expect(pdfResult.text).toContain('2. Validate purchase order')
    const pdfBp = extractLocalBlueprint({
      name: 'Font Switch PDF',
      domain: 'Source to pay',
      documents: [{ id: 'pdf-fs', title: 'font-switch.pdf', text: pdfResult.text, kind: 'requirement', provenance: 'user' }],
    })
    expect(pdfBp.nodes.some(n => /Receive vendor invoice/i.test(n.label))).toBe(true)
    expect(pdfBp.nodes.some(n => /Validate purchase order/i.test(n.label))).toBe(true)
  })

  it('ignores historical pPrChange formatting, honors lvlOverride startOverride, and preserves rotated PDF step lines', async () => {
    const numberingXml = `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="40">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="9">
    <w:abstractNumId w:val="40"/>
    <w:lvlOverride w:ilvl="0">
      <w:startOverride w:val="7"/>
      <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>
    </w:lvlOverride>
  </w:num>
</w:numbering>`
    const docx = await buildSyntheticDocx({
      extraParts: { 'word/numbering.xml': numberingXml },
      bodyXml: `
        <w:p>
          <w:pPr>
            <w:numPr><w:ilvl w:val="0"/><w:numId w:val="9"/></w:numPr>
            <w:pPrChange w:id="1" w:author="Editor"><w:pPr><w:numPr><w:numId w:val="0"/></w:numPr></w:pPr></w:pPrChange>
          </w:pPr>
          <w:r><w:t>Re-verify budget allocation</w:t></w:r>
        </w:p>
        <w:p>
          <w:pPr>
            <w:numPr><w:ilvl w:val="0"/><w:numId w:val="9"/></w:numPr>
            <w:pPrChange w:id="2" w:author="Editor"><w:pPr><w:numPr><w:numId w:val="0"/></w:numPr></w:pPr></w:pPrChange>
          </w:pPr>
          <w:r><w:t>Return to step 7 on failure</w:t></w:r>
        </w:p>
        <w:tbl>
          <w:tr>
            <w:trPr><w:del w:id="3" w:author="Reviewer"/></w:trPr>
            <w:tc><w:p><w:r><w:t>1. Pay vendor without approval</w:t></w:r></w:p></w:tc>
          </w:tr>
          <w:tr>
            <w:trPr><w:trPrChange w:id="4" w:author="Reviewer"><w:trPr><w:del/></w:trPr></w:trPrChange></w:trPr>
            <w:tc><w:p><w:r><w:t>Require controller sign-off</w:t></w:r></w:p></w:tc>
          </w:tr>
        </w:tbl>
      `,
    })
    const docxResult = await extractDocumentText('restarted-list.docx', docx)
    expect(docxResult.text).toContain('[Paragraph 1]\n7. Re-verify budget allocation')
    expect(docxResult.text).toContain('[Paragraph 2]\n8. Return to step 7 on failure')
    expect(docxResult.text).not.toContain('Pay vendor without approval')
    expect(docxResult.text).toContain('Require controller sign-off')
    const docxBp = extractLocalBlueprint({
      name: 'Restarted List',
      domain: 'Source to pay',
      documents: [{ id: 'restart', title: 'restarted-list.docx', text: docxResult.text, kind: 'requirement', provenance: 'user' }],
    })
    expect(docxBp.nodes.some(n => /Re-verify budget allocation/i.test(n.label))).toBe(true)
    expect(docxBp.nodes.some(n => /Return to step 7 on failure/i.test(n.label))).toBe(true)

    // /Rotate 90 page with rotated text matrices advancing along the Y axis must keep step prefixes on the same line.
    const rotStream = [
      'BT',
      '0 1 -1 0 100 72 Tm /F2 12 Tf (1.) Tj /F1 12 Tf ( Receive vendor invoice) Tj',
      '0 1 -1 0 120 72 Tm /F2 12 Tf (2.) Tj /F1 12 Tf ( Validate purchase order) Tj',
      'ET',
    ].join('\n')
    const rotObjs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [5 0 R] /Count 1 >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
      '<< /Type /Page /Parent 2 0 R /Rotate 90 /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents 6 0 R >>',
      `<< /Length ${Buffer.byteLength(rotStream, 'latin1')} >>\nstream\n${rotStream}\nendstream`,
    ]
    let rotPdf = '%PDF-1.4\n'
    const rotOffsets = [0]
    rotObjs.forEach((body, idx) => {
      rotOffsets.push(Buffer.byteLength(rotPdf, 'latin1'))
      rotPdf += `${idx + 1} 0 obj\n${body}\nendobj\n`
    })
    const rotXref = Buffer.byteLength(rotPdf, 'latin1')
    rotPdf += `xref\n0 ${rotObjs.length + 1}\n0000000000 65535 f \n`
    for (let i = 1; i < rotOffsets.length; i += 1) rotPdf += `${String(rotOffsets[i]).padStart(10, '0')} 00000 n \n`
    rotPdf += `trailer\n<< /Size ${rotObjs.length + 1} /Root 1 0 R >>\nstartxref\n${rotXref}\n%%EOF\n`

    const rotResult = await extractDocumentText('rotated.pdf', Buffer.from(rotPdf, 'latin1'))
    expect(rotResult.text).toContain('1. Receive vendor invoice')
    expect(rotResult.text).toContain('2. Validate purchase order')
    const rotBp = extractLocalBlueprint({
      name: 'Rotated PDF',
      domain: 'Source to pay',
      documents: [{ id: 'pdf-rot', title: 'rotated.pdf', text: rotResult.text, kind: 'requirement', provenance: 'user' }],
    })
    expect(rotBp.nodes.some(n => /Receive vendor invoice/i.test(n.label))).toBe(true)
    expect(rotBp.nodes.some(n => /Validate purchase order/i.test(n.label))).toBe(true)
  })

  it('suppresses nested deleted table rows, keeps numbering counters unaffected by deleted rows, and rejects PDF stream bombs', async () => {
    const numberingXml = `<?xml version="1.0" encoding="UTF-8"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:abstractNum w:abstractNumId="50">
    <w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl>
  </w:abstractNum>
  <w:num w:numId="11"><w:abstractNumId w:val="50"/></w:num>
</w:numbering>`
    const docx = await buildSyntheticDocx({
      extraParts: { 'word/numbering.xml': numberingXml },
      bodyXml: `
        <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="11"/></w:numPr></w:pPr><w:r><w:t>First active step</w:t></w:r></w:p>
        <w:tbl>
          <w:tr>
            <w:trPr><w:del w:id="1" w:author="Reviewer"/></w:trPr>
            <w:tc><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="11"/></w:numPr></w:pPr><w:r><w:t>Deleted numbered step</w:t></w:r></w:p></w:tc>
          </w:tr>
          <w:tr>
            <w:tc>
              <w:p><w:r><w:t>Outer active cell</w:t></w:r></w:p>
              <w:tbl>
                <w:tr>
                  <w:trPr><w:del w:id="2" w:author="Reviewer"/></w:trPr>
                  <w:tc><w:p><w:r><w:t>Pay vendor without approval</w:t></w:r></w:p></w:tc>
                </w:tr>
                <w:tr>
                  <w:tc><w:p><w:r><w:t>Nested active cell</w:t></w:r></w:p></w:tc>
                </w:tr>
              </w:tbl>
            </w:tc>
          </w:tr>
        </w:tbl>
        <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="11"/></w:numPr></w:pPr><w:r><w:t>Second active step</w:t></w:r></w:p>
      `,
    })
    const docxResult = await extractDocumentText('nested-deleted.docx', docx)
    expect(docxResult.text).toContain('1. First active step')
    expect(docxResult.text).toContain('2. Second active step')
    expect(docxResult.text).not.toContain('Deleted numbered step')
    expect(docxResult.text).not.toContain('Pay vendor without approval')
    expect(docxResult.text).toContain('Outer active cell')
    expect(docxResult.text).toContain('Nested active cell')

    // 10 MiB compressed FlateDecode stream (~10 KiB compressed -> ~1000:1 ratio) must be rejected before PDF.js expands it.
    const hugeStream = Buffer.from(`BT /F1 12 Tf 72 720 Td (1. Review invoice) Tj ET\n${' '.repeat(10 * 1024 * 1024)}`, 'latin1')
    const compressed = deflateSync(hugeStream, { level: 9 })
    const prefix = [
      '%PDF-1.4\n',
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [4 0 R] /Count 1 >>\nendobj\n',
      '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
      '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>\nendobj\n',
      `5 0 obj\n<< /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`,
    ].join('')
    const suffix = '\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n'
    const bombPdf = Buffer.concat([Buffer.from(prefix, 'latin1'), compressed, Buffer.from(suffix, 'latin1')])
    expect(bombPdf.length).toBeLessThan(64 * 1024)
    await expect(extractDocumentText('stream-bomb.pdf', bombPdf)).rejects.toMatchObject({
      status: 413,
      message: expect.stringMatching(/decompression ratio|expanded-size/i),
    })

    // Nested /DecodeParms << ... >> or long >1024-byte stream dictionaries must NOT bypass FlateDecode checks.
    const nestedDictPdf = Buffer.concat([
      Buffer.from(prefix.replace(
        `<< /Filter /FlateDecode /Length ${compressed.length} >>`,
        `<< /Filter /FlateDecode /Padding (${'p'.repeat(1500)}) /DecodeParms << /Predictor 1 >> /Length ${compressed.length} >>`,
      ), 'latin1'),
      compressed,
      Buffer.from(suffix, 'latin1'),
    ])
    await expect(extractDocumentText('nested-dict-bomb.pdf', nestedDictPdf)).rejects.toMatchObject({
      status: 413,
      message: expect.stringMatching(/decompression ratio|expanded-size/i),
    })

    // Chained [/ASCIIHexDecode /FlateDecode] stream filters must fail closed instead of bypassing pre-scan.
    const hexCompressed = Buffer.from(`${compressed.toString('hex')}>`, 'latin1')
    const chainedPdf = Buffer.concat([
      Buffer.from(prefix.replace(
        `<< /Filter /FlateDecode /Length ${compressed.length} >>`,
        `<< /Filter [/ASCIIHexDecode /FlateDecode] /Length ${hexCompressed.length} >>`,
      ), 'latin1'),
      hexCompressed,
      Buffer.from(suffix, 'latin1'),
    ])
    await expect(extractDocumentText('chained-filter.pdf', chainedPdf)).rejects.toMatchObject({
      status: 422,
      message: expect.stringMatching(/chained stream filters/i),
    })

    // Comment spoofing, array spoofing, hex-escaped fake keys, and whitespace after `stream` must ALL still reject the bomb.
    const bypassVariants = [
      `<< % /Filter /ASCIIHexDecode\n/Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`,
      `<< /Dummy [/Filter /ASCIIHexDecode] /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`,
      `<< /Dummy#2fFilter /ASCIIHexDecode /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`,
      `<< /Title (% not a comment) /Filter /FlateDecode /Length ${compressed.length} >> stream\n`,
      `<< /Title (multiline\n% literal line) /Filter /FlateDecode /Length ${compressed.length} >> stream\n`,
      `<< /Filter /FlateDecode /Length ${compressed.length} >>\nstream \n`,
      `<< /Filter /FlateDecode /Length ${compressed.length} >>\nstream\t\n`,
    ]
    for (const [idx, headerVariant] of bypassVariants.entries()) {
      const variantPdf = Buffer.concat([
        Buffer.from(prefix.replace(`<< /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`, headerVariant), 'latin1'),
        compressed,
        Buffer.from(suffix, 'latin1'),
      ])
      await expect(extractDocumentText(`bypass-${idx}.pdf`, variantPdf)).rejects.toMatchObject({
        status: 413,
        message: expect.stringMatching(/decompression ratio|expanded-size/i),
      })
    }

    // Valid PDF with a 60 KiB hex dictionary value and nested `<< /Hash <abcd>>>` must parse linearly (< 500ms).
    const safeStream = 'BT /F1 12 Tf 72 720 Td (1. Review invoice) Tj ET'
    const bigHexPdf = Buffer.from([
      '%PDF-1.4\n',
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [4 0 R] /Count 1 >>\nendobj\n',
      '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
      '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>\nendobj\n',
      `5 0 obj\n<< /Dummy << /Hash <abcd>>> /LargeHex <${'ab'.repeat(30_000)}> /Length ${safeStream.length} >>\nstream\n${safeStream}\nendstream\nendobj\n`,
      'trailer\n<< /Root 1 0 R >>\n%%EOF\n',
    ].join(''), 'latin1')
    const started = performance.now()
    const bigHexResult = await extractDocumentText('nested-hex-large.pdf', bigHexPdf)
    const elapsedMs = performance.now() - started
    expect(bigHexResult.text).toContain('1. Review invoice')
    expect(elapsedMs).toBeLessThan(1000)

    // Tiny Flate stream with giant /DecodeParms /Predictor /Columns must be rejected before PDF.js allocates row buffers.
    const tinyFlate = deflateSync(Buffer.from([0x00]))
    const predictorBomb = Buffer.concat([
      Buffer.from([
        '%PDF-1.4\n',
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
        '2 0 obj\n<< /Type /Pages /Kids [4 0 R] /Count 1 >>\nendobj\n',
        '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
        '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>\nendobj\n',
        `5 0 obj\n<< /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 26214400 /Colors 1 /BitsPerComponent 8 >> /Length ${tinyFlate.length} >>\nstream\n`,
      ].join(''), 'latin1'),
      tinyFlate,
      Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'),
    ])
    await expect(extractDocumentText('predictor-bomb.pdf', predictorBomb)).rejects.toMatchObject({
      status: 413,
      message: expect.stringMatching(/DecodeParms/i),
    })

    // Page-level /AA /O /JavaScript must be rejected even when document-level JS actions are absent.
    const pageJsStream = 'BT /F1 12 Tf 72 720 Td (1. Review invoice) Tj ET'
    const pageJsObjs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /AA << /O << /Type /Action /S /JavaScript /JS (app.alert(1);) >> >> /Contents 5 0 R >>',
      `<< /Length ${pageJsStream.length} >>\nstream\n${pageJsStream}\nendstream`,
    ]
    let pageJsPdf = '%PDF-1.4\n'
    const pageJsOffsets = [0]
    pageJsObjs.forEach((body, idx) => {
      pageJsOffsets.push(Buffer.byteLength(pageJsPdf, 'latin1'))
      pageJsPdf += `${idx + 1} 0 obj\n${body}\nendobj\n`
    })
    const pageJsXref = Buffer.byteLength(pageJsPdf, 'latin1')
    pageJsPdf += `xref\n0 ${pageJsObjs.length + 1}\n0000000000 65535 f \n`
    for (let i = 1; i < pageJsOffsets.length; i += 1) pageJsPdf += `${String(pageJsOffsets[i]).padStart(10, '0')} 00000 n \n`
    pageJsPdf += `trailer\n<< /Size ${pageJsObjs.length + 1} /Root 1 0 R >>\nstartxref\n${pageJsXref}\n%%EOF\n`
    await expect(extractDocumentText('page-js.pdf', Buffer.from(pageJsPdf, 'latin1'))).rejects.toThrow(/JavaScript/i)

    // Widget /AA and widget /A JavaScript actions must also be rejected.
    const buildWidgetJsPdf = (widgetDict: string): Buffer => {
      const wStream = 'BT /F1 12 Tf 72 720 Td (1. Review invoice) Tj ET'
      const wObjs = [
        '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] >> >>',
        '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Annots [6 0 R] /Contents 5 0 R >>',
        `<< /Length ${wStream.length} >>\nstream\n${wStream}\nendstream`,
        widgetDict,
      ]
      let out = '%PDF-1.4\n'
      const offs = [0]
      wObjs.forEach((body, idx) => {
        offs.push(Buffer.byteLength(out, 'latin1'))
        out += `${idx + 1} 0 obj\n${body}\nendobj\n`
      })
      const xr = Buffer.byteLength(out, 'latin1')
      out += `xref\n0 ${wObjs.length + 1}\n0000000000 65535 f \n`
      for (let i = 1; i < offs.length; i += 1) out += `${String(offs[i]).padStart(10, '0')} 00000 n \n`
      out += `trailer\n<< /Size ${wObjs.length + 1} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF\n`
      return Buffer.from(out, 'latin1')
    }
    const widgetAaPdf = buildWidgetJsPdf(
      '<< /Type /Annot /Subtype /Widget /FT /Tx /T (Note) /Rect [72 680 200 700] /AA << /K << /S /JavaScript /JS (app.alert(1);) >> >> >>',
    )
    const widgetAPdf = buildWidgetJsPdf(
      '<< /Type /Annot /Subtype /Widget /FT /Btn /T (Go) /Rect [72 650 150 670] /A << /S /JavaScript /JS (app.alert(2);) >> >>',
    )
    await expect(extractDocumentText('widget-aa-js.pdf', widgetAaPdf)).rejects.toThrow(/JavaScript/i)
    await expect(extractDocumentText('widget-a-js.pdf', widgetAPdf)).rejects.toThrow(/JavaScript/i)

    // Flate-compressed /ObjStm containing Link /S /JavaScript or /S /Launch must be rejected.
    const buildCompressedObjStmPdf = (compressedAnnotObj: string): Buffer => {
      const objStmBody = `6 0 ${compressedAnnotObj}`
      const objStmFirst = '6 0 '.length
      const objStmCompressed = deflateSync(Buffer.from(objStmBody, 'latin1'))
      const cStream = 'BT /F1 12 Tf 72 720 Td (1. Review invoice) Tj ET'
      const parts: Buffer[] = [
        Buffer.from('%PDF-1.5\n', 'latin1'),
        Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n', 'latin1'),
        Buffer.from('2 0 obj\n<< /Type /Pages /Kids [4 0 R] /Count 1 >>\nendobj\n', 'latin1'),
        Buffer.from('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n', 'latin1'),
        Buffer.from('4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Annots [6 0 R] /Contents 5 0 R >>\nendobj\n', 'latin1'),
        Buffer.from(`5 0 obj\n<< /Length ${cStream.length} >>\nstream\n${cStream}\nendstream\nendobj\n`, 'latin1'),
        Buffer.from(`7 0 obj\n<< /Type /ObjStm /N 1 /First ${objStmFirst} /Filter /FlateDecode /Length ${objStmCompressed.length} >>\nstream\n`, 'latin1'),
        objStmCompressed,
        Buffer.from('\nendstream\nendobj\n', 'latin1'),
        Buffer.from('trailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'),
      ]
      return Buffer.concat(parts)
    }
    const objStmLinkJs = buildCompressedObjStmPdf(
      '<< /Type /Annot /Subtype /Link /Rect [72 680 200 700] /A << /S /JavaScript /JS (app.alert(4);) >> >>',
    )
    const objStmLaunch = buildCompressedObjStmPdf(
      '<< /Type /Annot /Subtype /Link /Rect [72 680 200 700] /A << /S /Launch /F (calc.exe) >> >>',
    )
    await expect(extractDocumentText('objstm-link-js.pdf', objStmLinkJs)).rejects.toThrow(/JavaScript/i)
    await expect(extractDocumentText('objstm-launch.pdf', objStmLaunch)).rejects.toThrow(/Launch/i)

    // Malformed array delimiter `[)` inside /ObjStm must fail fast (never hang).
    const malformedObjStm = buildCompressedObjStmPdf('<< /Dummy [) >>')
    const malformedStart = performance.now()
    await expect(extractDocumentText('objstm-malformed-array.pdf', malformedObjStm)).rejects.toThrow(/unexpected token/i)
    expect(performance.now() - malformedStart).toBeLessThan(1000)

    // Indirect `/Type 8 0 R` on a stream dictionary must fail closed rather than bypassing /ObjStm scanning.
    const indirectTypeCompressed = deflateSync(Buffer.from('6 0 << /Type /Annot /Subtype /Link /A << /S /Launch /F (calc.exe) >> >>', 'latin1'))
    const indirectTypePdf = Buffer.concat([
      Buffer.from([
        '%PDF-1.5\n',
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
        '2 0 obj\n<< /Type /Pages /Kids [4 0 R] /Count 1 >>\nendobj\n',
        '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
        '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>\nendobj\n',
        '5 0 obj\n<< /Length 44 >>\nstream\nBT /F1 12 Tf 72 720 Td (1. Review invoice) Tj ET\nendstream\nendobj\n',
        '8 0 obj\n/ObjStm\nendobj\n',
        `7 0 obj\n<< /Type 8 0 R /N 1 /First 4 /Filter /FlateDecode /Length ${indirectTypeCompressed.length} >>\nstream\n`,
      ].join(''), 'latin1'),
      indirectTypeCompressed,
      Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1'),
    ])
    await expect(extractDocumentText('indirect-type-objstm.pdf', indirectTypePdf)).rejects.toThrow(/indirect stream type/i)

    // Indirect `/S 8 0 R` resolving to `/Launch` must fail closed in both uncompressed and compressed /ObjStm dictionaries.
    const indirectActionPlain = buildWidgetJsPdf(
      '<< /Type /Annot /Subtype /Link /Rect [72 680 200 700] /A << /S 8 0 R /F (calc.exe) >> >>',
    )
    const indirectActionObjStm = buildCompressedObjStmPdf(
      '<< /Type /Annot /Subtype /Link /Rect [72 680 200 700] /A << /S 8 0 R /F (calc.exe) >> >>',
    )
    await expect(extractDocumentText('indirect-s-plain.pdf', indirectActionPlain)).rejects.toThrow(/non-name \/S/i)
    await expect(extractDocumentText('indirect-s-objstm.pdf', indirectActionObjStm)).rejects.toThrow(/non-name \/S/i)

    // Signed and decimal indirect references (`+8 0 R`, `8 +0 R`, `8.0 0 R`, `8 0.0 R`) must fail closed everywhere.
    for (const refSyntax of ['+8 0 R', '8 +0 R', '8.0 0 R', '8 0.0 R']) {
      const signedPlain = buildWidgetJsPdf(
        `<< /Type /Annot /Subtype /Link /Rect [72 680 200 700] /A << /S ${refSyntax} /F (calc.exe) >> >>`,
      )
      const signedObjStm = buildCompressedObjStmPdf(
        `<< /Type /Annot /Subtype /Link /Rect [72 680 200 700] /A << /S ${refSyntax} /F (calc.exe) >> >>`,
      )
      await expect(extractDocumentText('signed-s-plain.pdf', signedPlain)).rejects.toThrow(/non-name \/S/i)
      await expect(extractDocumentText('signed-s-objstm.pdf', signedObjStm)).rejects.toThrow(/non-name \/S/i)
    }
  })

  it('writes each Word table row on one line, so a line break in a cell cannot split a row or its header', async () => {
    const docx = await buildSyntheticDocx({
      bodyXml: wordTable([
        ['#', 'Responsible\nrole', 'Action'],
        ['1', 'AP Clerk', 'Check the invoice.\nRecord the reason.'],
        ['2', 'Controller', 'Approve it.\n\nPost the voucher.\u2028Archive it.'],
      ]),
    })
    const { text } = await extractDocumentText('breaks.docx', docx)
    expect(text.split('\n').filter(line => line.includes(' | '))).toEqual([
      '# | Responsible role | Action',
      '1 | AP Clerk | Check the invoice. Record the reason.',
      '2 | Controller | Approve it. Post the voucher. Archive it.',
    ])
    const blueprint = extractLocalBlueprint({ name: 'Breaks', domain: 'Source to pay', documents: [requirementDocument('breaks.docx', text)] })
    expect(stepNodes(blueprint).map(step => [step.label, step.lane])).toEqual([
      ['Check the invoice. Record the reason.', 'AP Clerk'],
      ['Approve it. Post the voucher. Archive it.', 'Controller'],
    ])
  })

  it('writes a pipe typed in a Word table cell as \\|, so it cannot shift the columns after it', async () => {
    const docx = await buildSyntheticDocx({
      bodyXml: wordTable([
        ['#', 'Action', 'Role', 'System'],
        ['1', 'Validate A | B against the invoice.', 'AP Clerk', 'ERP'],
        ['2', 'Post the voucher.', 'Controller', 'Dynamics 365 Finance | Supply Chain Management'],
      ]),
    })
    const { text } = await extractDocumentText('pipes.docx', docx)
    expect(text).toContain('\n1 | Validate A \\| B against the invoice. | AP Clerk | ERP')
    const blueprint = extractLocalBlueprint({ name: 'Pipes', domain: 'Source to pay', documents: [requirementDocument('pipes.docx', text)] })
    const steps = stepNodes(blueprint)
    expect(steps.map(step => [step.label, step.lane])).toEqual([
      ['Validate A | B against the invoice.', 'AP Clerk'],
      ['Post the voucher.', 'Controller'],
    ])
    expect(steps[0].description).toContain('The System column names ERP.')
    expect(steps[1].description).toContain('The System column names Dynamics 365 Finance | Supply Chain Management.')
  })

  it.each([
    ['a whole fenced block', '~~~json\n{}\n~~~', '\\~~~json {} ~~~'],
    ['an unclosed fence marker', '```json', '\\```json'],
  ])('keeps the steps after a Word table row whose first cell holds %s', async (_name, cell, written) => {
    const docx = await buildSyntheticDocx({
      bodyXml: `${wordTable([[cell, 'Example']])}<w:p><w:r><w:t>1. Verify the invoice.</w:t></w:r></w:p>`,
    })
    const { text } = await extractDocumentText('fence.docx', docx)
    expect(text).toContain(`\n${written} | Example`)
    const blueprint = extractLocalBlueprint({
      name: 'Fence',
      domain: 'Source to pay',
      documents: [requirementDocument('fence.docx', text), requirementDocument('after.md', '1. Check the callback.')],
    })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual(['Verify the invoice.', 'Check the callback.'])
  })

  it('still treats Word paragraphs between code fence markers as code', async () => {
    const paragraph = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
    const docx = await buildSyntheticDocx({ bodyXml: ['```json', '1. Quoted step', '```', '1. Verify the invoice.'].map(paragraph).join('') })
    const { text } = await extractDocumentText('payload.docx', docx)
    const blueprint = extractLocalBlueprint({ name: 'Payload', domain: 'Source to pay', documents: [requirementDocument('payload.docx', text)] })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual(['Verify the invoice.'])
  })

  it('preserves paragraph boundaries within a single-cell Word list',async()=>{
    const docx=await buildSyntheticDocx({bodyXml:'<w:tbl><w:tr><w:tc><w:p><w:r><w:t>1. Find invoice.</w:t></w:r></w:p><w:p><w:r><w:t>2. Verify receipt.</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'})
    const {text}=await extractDocumentText('invoice.docx',docx)
    const b=extractLocalBlueprint({name:'AP',domain:'Finance',documents:[requirementDocument('invoice.docx',text)]})
    expect(stepNodes(b).map(n=>n.label)).toEqual(['Find invoice.','Verify receipt.'])
  })

  it('keeps the line breaks and pipes of a Word table of one cell, so that list items in it stay separate steps', async () => {
    const docx = await buildSyntheticDocx({ bodyXml: wordTable([['1. Verify the invoice.\n2. Compare A | B in the case.']]) })
    const { text } = await extractDocumentText('callout.docx', docx)
    expect(text).toContain('1. Verify the invoice.\n2. Compare A | B in the case.')
    const blueprint = extractLocalBlueprint({ name: 'Callout', domain: 'Source to pay', documents: [requirementDocument('callout.docx', text)] })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual(['Verify the invoice.', 'Compare A | B in the case.'])
  })

  it('reads a backslash and a pipe typed in a Word cell back exactly, and leaves other backslashes alone', async () => {
    const docx = await buildSyntheticDocx({
      bodyXml: wordTable([
        ['#', 'Action', 'Role', 'System'],
        ['1', 'Record \\| as the delimiter.', 'AP Clerk', 'ERP'],
        ['2', 'Copy \\\\server\\share to C:\\Temp.', 'Controller', 'Dynamics 365 Finance'],
      ]),
    })
    const { text } = await extractDocumentText('backslashes.docx', docx)
    expect(text).toContain('\n1 | Record \\\\\\| as the delimiter. | AP Clerk | ERP')
    expect(text).toContain('\n2 | Copy \\\\server\\share to C:\\Temp. | Controller | Dynamics 365 Finance')
    const blueprint = extractLocalBlueprint({
      name: 'Backslashes',
      domain: 'Source to pay',
      documents: [requirementDocument('backslashes.docx', text), requirementDocument('after.md', '1. Check the callback.')],
    })
    const steps = stepNodes(blueprint)
    expect(steps.map(step => [step.label, step.lane])).toEqual([
      ['Record \\| as the delimiter.', 'AP Clerk'],
      ['Copy \\\\server\\share to C:\\Temp.', 'Controller'],
      ['Check the callback.', 'Unassigned'],
    ])
    expect(steps[0].description).toContain('The System column names ERP.')
  })

  it('refuses a table row of very long backslash runs without a long stall', async () => {
    const run = '\\'.repeat(40_000)
    const docx = await buildSyntheticDocx({ compress: false, bodyXml: wordTable([['#', 'Action'], [run, run, run, run, run, run, run, run]]) })
    const started = performance.now()
    await expect(extractDocumentText('runs.docx', docx)).rejects.toMatchObject({ status: 413 })
    expect(performance.now() - started).toBeLessThan(2000)
  })

  it('reads a paragraph of blanks in a time that grows with its length, not with its square', async () => {
    const docx = await buildSyntheticDocx({
      compress: false,
      bodyXml: `<w:p><w:r><w:t xml:space="preserve">${' '.repeat(50_000)}</w:t></w:r></w:p><w:p><w:r><w:t>Open the invoice.</w:t></w:r></w:p>`,
    })
    const started = performance.now()
    const result = await extractDocumentText('blanks.docx', docx)
    expect(performance.now() - started).toBeLessThan(1000)
    expect(result.text).toBe('[Paragraph 2]\nOpen the invoice.')
  })

  it('refuses a table row as soon as its cells are over the limit, without reading the rest of the row', async () => {
    const cell = (text: string) => `<w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc>`
    // Only the reader of the text of the document has a handler for text, so the calls of that handler say how far it read.
    const textsReadBeforeRefusal = async (bodyXml: string): Promise<number> => {
      let texts = 0
      const on = SaxesParser.prototype.on as (this: SaxesParser, name: string, handler: unknown) => void
      const spy = vi.spyOn(SaxesParser.prototype, 'on').mockImplementation(function (this: SaxesParser, name: string, handler: unknown) {
        on.call(this, name, name === 'text' ? (...values: unknown[]) => { texts += 1; (handler as (...rest: unknown[]) => void)(...values) } : handler)
      } as never)
      try {
        await expect(extractDocumentText('wide-row.docx', await buildSyntheticDocx({ compress: false, bodyXml }))).rejects.toMatchObject({ status: 413 })
      } finally {
        spy.mockRestore()
      }
      return texts
    }
    // Forty cells that are each under the limit and together far over it. The reader stops at the second one. Counting the limit only when
    // the row closes, it would have read all forty. White space inside a line is part of the row, so the cells that hold it count as well.
    expect(await textsReadBeforeRefusal(`<w:tbl><w:tr>${Array.from({ length: 40 }, () => cell('x'.repeat(30_000))).join('')}</w:tr></w:tbl>`)).toBeLessThan(10)
    expect(await textsReadBeforeRefusal(`<w:tbl><w:tr>${Array.from({ length: 40 }, () => cell(`a${' '.repeat(29_998)}b`)).join('')}</w:tr></w:tbl>`)).toBeLessThan(10)
    // Cells that fit are read, together, as before.
    const fits = await buildSyntheticDocx({ compress: false, bodyXml: `<w:tbl><w:tr>${cell('x'.repeat(15_000))}${cell('y'.repeat(15_000))}${cell('z'.repeat(15_000))}</w:tr></w:tbl>` })
    const result = await extractDocumentText('fitting-row.docx', fits)
    expect(result.characters).toBeGreaterThan(45_000)
    expect(result.characters).toBeLessThanOrEqual(MAX_DOCUMENT_CHARACTERS)
    // What a row drops is not counted against the limit: blanks, and white space that is not a blank, which the lines of a cell lose.
    const hollow = await buildSyntheticDocx({ compress: false, bodyXml: `<w:tbl><w:tr>${cell('x'.repeat(20_000))}${cell(' '.repeat(40_000))}</w:tr></w:tbl>` })
    expect((await extractDocumentText('hollow-row.docx', hollow)).characters).toBeLessThan(21_000)
    const broken = (spaces: number) => `<w:tc><w:p><w:r><w:t>a</w:t></w:r><w:r><w:br/></w:r><w:r><w:t xml:space="preserve">${'\u00a0'.repeat(spaces)}</w:t></w:r><w:r><w:br/></w:r><w:r><w:t>b</w:t></w:r></w:p></w:tc>`
    const spaced = await buildSyntheticDocx({ compress: false, bodyXml: `<w:tbl><w:tr>${broken(30_000)}${broken(30_000)}</w:tr></w:tbl>` })
    expect((await extractDocumentText('spaced-row.docx', spaced)).text).toBe('[Table 1 offset 0] [Paragraphs 1-2]\na b | a b')
  })

  it('reads the numbering of a style that is based on a long chain of styles in a time that grows with the chain', async () => {
    const count = 8_000
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${
      Array.from({ length: count }, (_, index) => `<w:style w:type="paragraph" w:styleId="S${index}">${
        index + 1 < count ? `<w:basedOn w:val="S${index + 1}"/>` : '<w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="7"/></w:numPr></w:pPr>'
      }</w:style>`).join('')
    }</w:styles>`
    // Every paragraph uses the style at the top of the chain, and only the last has text, so only the chain is long.
    const docx = await buildSyntheticDocx({
      compress: false,
      extraParts: { 'word/styles.xml': stylesXml },
      bodyXml: `${'<w:p><w:pPr><w:pStyle w:val="S0"/></w:pPr></w:p>'.repeat(count)}<w:p><w:pPr><w:pStyle w:val="S0"/></w:pPr><w:r><w:t>Open the invoice.</w:t></w:r></w:p>`,
    })
    const started = performance.now()
    const result = await extractDocumentText('chain.docx', docx)
    expect(performance.now() - started).toBeLessThan(1500)
    expect(result.text).toBe(`[Paragraph ${count + 1}]\n- Open the invoice.`)
  })

  it('refuses a document that writes a name out at millions of characters, without reading it again for every paragraph', async () => {
    // Three styles that spell the same level out, 5,000 paragraphs that use them in turn, and the numbering that names the level as well. Random
    // text in each part keeps the archive from shrinking more than the extractor allows, as a document made to be slow would.
    const level = '0'.repeat(4_800_000)
    const namespace = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    const numberingXml = `<?xml version="1.0" encoding="UTF-8"?><w:numbering ${namespace}>${noise(120_000)}<w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="3"/></w:num></w:numbering>`
    const styleIds = ['A', 'B', 'C']
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?><w:styles ${namespace}>${noise(350_000)}${
      styleIds.map(id => `<w:style w:type="paragraph" w:styleId="${id}"><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="7"/></w:numPr></w:pPr></w:style>`).join('')
    }</w:styles>`
    const count = 5_000
    const docx = await buildSyntheticDocx({
      extraParts: { 'word/numbering.xml': numberingXml, 'word/styles.xml': stylesXml },
      bodyXml: `${noise(8_000)}<w:tbl><w:tr><w:tc>${Array.from({ length: count }, (_, index) => `<w:p><w:pPr><w:pStyle w:val="${styleIds[index % styleIds.length]}"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>`).join('')}</w:tc></w:tr></w:tbl>`,
    })
    expect(docx.length).toBeLessThan(MAX_DOCUMENT_BINARY_BYTES)
    const started = performance.now()
    await expect(extractDocumentText('millions.docx', docx)).rejects.toMatchObject({ status: 422, message: expect.stringContaining('more than 1,000 characters') })
    // Before names were limited, this held the extraction for more than two seconds.
    expect(performance.now() - started).toBeLessThan(1400)
  })

  it('refuses a document that writes a name of a style, a list or a level out at more than the limit, wherever a name is read, and reads one at the limit', async () => {
    const atLimit = '0'.repeat(MAX_DOCX_NAME_LENGTH)
    const tooLong = '0'.repeat(MAX_DOCX_NAME_LENGTH + 1)
    const namespace = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    const numbering = (inner = '<w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="3"/></w:num>') => `<?xml version="1.0" encoding="UTF-8"?><w:numbering ${namespace}>${inner}</w:numbering>`
    const styles = (inner = '<w:style w:type="paragraph" w:styleId="S"><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="7"/></w:numPr></w:pPr></w:style>') => `<?xml version="1.0" encoding="UTF-8"?><w:styles ${namespace}>${inner}</w:styles>`
    const paragraph = (properties: string) => `<w:p><w:pPr>${properties}</w:pPr><w:r><w:t>Task</w:t></w:r></w:p>`
    const styled = paragraph('<w:pStyle w:val="S"/>')
    const build = (parts: { body?: string; styles?: string; numbering?: string }) => buildSyntheticDocx({
      bodyXml: parts.body ?? styled,
      extraParts: { 'word/numbering.xml': parts.numbering ?? numbering(), 'word/styles.xml': parts.styles ?? styles() },
    })
    const refused: Record<string, { body?: string; styles?: string; numbering?: string }> = {
      'a level that a paragraph gives': { body: paragraph(`<w:numPr><w:ilvl w:val="${tooLong}"/><w:numId w:val="7"/></w:numPr>`) },
      'a list that a paragraph gives': { body: paragraph(`<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${tooLong}"/></w:numPr>`) },
      'a style that a paragraph uses': { body: paragraph(`<w:pStyle w:val="${tooLong}"/>`) },
      'the name of a paragraph style': { styles: styles(`<w:style w:type="paragraph" w:styleId="${tooLong}"/>`) },
      'the style that a style is based on': { styles: styles(`<w:style w:type="paragraph" w:styleId="S"><w:basedOn w:val="${tooLong}"/></w:style>`) },
      'the level that a style gives': { styles: styles(`<w:style w:type="paragraph" w:styleId="S"><w:pPr><w:numPr><w:ilvl w:val="${tooLong}"/><w:numId w:val="7"/></w:numPr></w:pPr></w:style>`) },
      'the list that a style gives': { styles: styles(`<w:style w:type="paragraph" w:styleId="S"><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${tooLong}"/></w:numPr></w:pPr></w:style>`) },
      'an abstract list': { numbering: numbering(`<w:abstractNum w:abstractNumId="${tooLong}"/>`) },
      // A level of that name would be taken for level 0, and would replace what the numbering says of it.
      'a level of an abstract list': { numbering: numbering(`<w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1${tooLong.slice(1)}"><w:start w:val="9"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="3"/></w:num>`) },
      'a numbered list': { numbering: numbering(`<w:num w:numId="${tooLong}"/>`) },
      'the abstract list of a numbered list': { numbering: numbering(`<w:num w:numId="7"><w:abstractNumId w:val="${tooLong}"/></w:num>`) },
      'a level that a numbered list sets for itself': { numbering: numbering(`<w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="3"/><w:lvlOverride w:ilvl="${tooLong}"><w:startOverride w:val="9"/></w:lvlOverride></w:num>`) },
    }
    for (const [what, parts] of Object.entries(refused)) {
      const failure = await extractDocumentText('names.docx', await build(parts)).catch((error: unknown) => error)
      expect(failure, what).toBeInstanceOf(DocumentExtractError)
      expect(failure, what).toMatchObject({ status: 422, message: expect.stringContaining('more than 1,000 characters') })
    }

    // A name of the longest length is a name: the list is numbered from 7 at the level that is written out, as it is at any length.
    const numbered = await extractDocumentText('names.docx', await build({
      body: paragraph(`<w:numPr><w:ilvl w:val="${atLimit}"/><w:numId w:val="${atLimit}"/></w:numPr>`),
      numbering: numbering(`<w:abstractNum w:abstractNumId="${atLimit}"><w:lvl w:ilvl="${atLimit}"><w:start w:val="7"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="${atLimit}"><w:abstractNumId w:val="${atLimit}"/></w:num>`),
    }))
    expect(numbered.text).toBe('[Paragraph 1]\n7. Task')
    // What a document does not use is not read for its names: a table style may be named as it likes, and so may the text of a paragraph.
    const unused = await extractDocumentText('names.docx', await build({
      styles: styles(`<w:style w:type="table" w:styleId="${tooLong}"/><w:style w:type="paragraph" w:styleId="S"><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="7"/></w:numPr></w:pPr></w:style>`),
      body: `<w:p><w:pPr><w:pStyle w:val="S"/></w:pPr><w:r><w:t>${tooLong}</w:t></w:r></w:p>`,
    }))
    expect(unused.text).toContain(`1. ${tooLong}`)
  })

  it('does not read the names in a deleted row, nested or not, and reads those of a row that is kept whatever is deleted around it', async () => {
    const tooLong = '0'.repeat(MAX_DOCX_NAME_LENGTH + 1)
    const names = [
      `<w:pStyle w:val="${tooLong}"/>`,
      `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${tooLong}"/></w:numPr>`,
      `<w:numPr><w:ilvl w:val="${tooLong}"/><w:numId w:val="7"/></w:numPr>`,
    ]
    const table = (row: string) => `<w:tbl><w:tr>${row}</w:tr></w:tbl>`
    const deleted = '<w:trPr><w:del/></w:trPr>'
    const visible = '<w:p><w:r><w:t>Visible</w:t></w:r></w:p>'
    for (const name of names) {
      const named = `<w:p><w:pPr>${name}</w:pPr><w:r><w:t>Task</w:t></w:r></w:p>`
      // What a deleted row holds is not read, and neither is a table in it, and what follows is read.
      const hidden = [table(`${deleted}<w:tc>${named}</w:tc>`), table(`${deleted}<w:tc>${table(`<w:tc>${named}</w:tc>`)}</w:tc>`)]
      for (const body of hidden) {
        const result = await extractDocumentText('deleted.docx', await buildSyntheticDocx({ bodyXml: `${body}${visible}` }))
        expect(result.text, body).toBe('[Paragraph 2]\nVisible')
      }
      // A row that is kept is read, beside a deleted row that is in it and after a deleted row that came before it.
      const kept = [
        table(`<w:tc>${named}</w:tc>`),
        table(`<w:tc>${table(`${deleted}<w:tc>${named}</w:tc>`)}${named}</w:tc>`),
        `${table(`${deleted}<w:tc>${visible}</w:tc>`)}${table(`<w:tc>${named}</w:tc>`)}`,
      ]
      for (const body of kept) {
        const failure = await extractDocumentText('kept.docx', await buildSyntheticDocx({ bodyXml: body })).catch((error: unknown) => error)
        expect(failure, body).toBeInstanceOf(DocumentExtractError)
        expect(failure, body).toMatchObject({ status: 422, message: expect.stringContaining('more than 1,000 characters') })
      }
    }
  })

  it('reads names of the longest length in a time that grows with the document and not with the names that the paragraphs use', async () => {
    // The same level spelled out by three styles, that 5,000 paragraphs use in turn, and by the numbering. Each name is the longest that is read.
    const level = '0'.repeat(MAX_DOCX_NAME_LENGTH)
    const count = 5_000
    const namespace = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    const styleIds = ['A', 'B', 'C']
    const numberingXml = `<?xml version="1.0" encoding="UTF-8"?><w:numbering ${namespace}><w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="3"/></w:num></w:numbering>`
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?><w:styles ${namespace}>${
      styleIds.map(id => `<w:style w:type="paragraph" w:styleId="${id}"><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="7"/></w:numPr></w:pPr></w:style>`).join('')
    }</w:styles>`
    const docx = await buildSyntheticDocx({
      compress: false,
      extraParts: { 'word/numbering.xml': numberingXml, 'word/styles.xml': stylesXml },
      bodyXml: `<w:tbl><w:tr><w:tc>${Array.from({ length: count }, (_, index) => `<w:p><w:pPr><w:pStyle w:val="${styleIds[index % styleIds.length]}"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>`).join('')}</w:tc></w:tr></w:tbl>`,
    })
    const started = performance.now()
    const result = await extractDocumentText('equal-levels.docx', docx)
    expect(performance.now() - started).toBeLessThan(1000)
    // The three styles share one list, and its level is one level.
    expect(result.text).toContain(`${count}. x`)
  })

  it('reads lists that each paragraph names for itself, and a level that says a great deal, at the longest names, in a time that grows with the document', async () => {
    const level = '0'.repeat(MAX_DOCX_NAME_LENGTH)
    const count = 5_000
    const namespace = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
    // Each paragraph is in a list of its own, and takes its level from the style.
    const manyLists = `<?xml version="1.0" encoding="UTF-8"?><w:numbering ${namespace}><w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum>${
      Array.from({ length: count }, (_, index) => `<w:num w:numId="${index + 1}"><w:abstractNumId w:val="3"/></w:num>`).join('')
    }</w:numbering>`
    const style = `<?xml version="1.0" encoding="UTF-8"?><w:styles ${namespace}><w:style w:type="paragraph" w:styleId="S"><w:pPr><w:numPr><w:ilvl w:val="${level}"/></w:numPr></w:pPr></w:style></w:styles>`
    const lists = await buildSyntheticDocx({
      compress: false,
      extraParts: { 'word/numbering.xml': manyLists, 'word/styles.xml': style },
      bodyXml: `<w:tbl><w:tr><w:tc>${Array.from({ length: count }, (_, index) => `<w:p><w:pPr><w:pStyle w:val="S"/><w:numPr><w:numId w:val="${index + 1}"/></w:numPr></w:pPr><w:r><w:t>x</w:t></w:r></w:p>`).join('')}</w:tc></w:tr></w:tbl>`,
    })
    let started = performance.now()
    const listed = await extractDocumentText('many-lists.docx', lists)
    expect(performance.now() - started).toBeLessThan(1000)
    // Every paragraph is the first of its own list.
    expect(listed.text).toContain('1. x\n1. x\n1. x')
    expect(listed.text).not.toContain('2. x')

    // Tens of thousands of things are said about one level, in the abstract list and in the override of a numbered list, and the last of each counts.
    const said = Array.from({ length: 15_000 }, (_, index) => `<w:numFmt w:val="decimal"/><w:start w:val="${index % 50}"/>`).join('')
    const overridden = Array.from({ length: 15_000 }, (_, index) => `<w:startOverride w:val="${index % 50}"/>`).join('')
    const sayingMuch = `<?xml version="1.0" encoding="UTF-8"?><w:numbering ${namespace}><w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="${level}">${said}<w:start w:val="1"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="3"/><w:lvlOverride w:ilvl="${level}">${overridden}<w:startOverride w:val="3"/></w:lvlOverride></w:num></w:numbering>`
    const styled = `<?xml version="1.0" encoding="UTF-8"?><w:styles ${namespace}><w:style w:type="paragraph" w:styleId="S"><w:pPr><w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="7"/></w:numPr></w:pPr></w:style></w:styles>`
    const much = await buildSyntheticDocx({
      compress: false,
      extraParts: { 'word/numbering.xml': sayingMuch, 'word/styles.xml': styled },
      bodyXml: `<w:tbl><w:tr><w:tc>${'<w:p><w:pPr><w:pStyle w:val="S"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>'.repeat(3)}</w:tc></w:tr></w:tbl>`,
    })
    started = performance.now()
    const counted = await extractDocumentText('says-a-great-deal.docx', much)
    expect(performance.now() - started).toBeLessThan(1000)
    expect(counted.text).toContain('3. x\n4. x\n5. x')
  })

  it('keeps reading after a deleted row, however many tables are nested in it', async () => {
    const hidden = (depth: number): string => (depth === 0
      ? '<w:p><w:r><w:t>hidden at the bottom</w:t></w:r></w:p>'
      : `<w:tbl><w:tr><w:trPr><w:del/></w:trPr><w:tc>${hidden(depth - 1)}</w:tc></w:tr></w:tbl>`)
    // A deleted row inside a row that is kept hides only what is in it, and what follows the nested table in the kept row is read.
    const kept = '<w:tbl><w:tr><w:tc><w:tbl><w:tr><w:trPr><w:del/></w:trPr><w:tc><w:p><w:r><w:t>gone</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:t>kept in the row</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
    const docx = await buildSyntheticDocx({ bodyXml: `${hidden(40)}${kept}<w:p><w:r><w:t>Visible after.</w:t></w:r></w:p>` })
    const result = await extractDocumentText('deleted.docx', docx)
    expect(result.text).toContain('kept in the row')
    expect(result.text).toContain('Visible after.')
    expect(result.text).not.toMatch(/gone|hidden/)
  })

  it('keeps the steps of every document that follows a Word table, whatever the format of that document', async () => {
    const word = await extractDocumentText('table.docx', await buildSyntheticDocx({
      bodyXml: wordTable([['#', 'Action', 'System'], ['1', 'Open the invoice.', 'ERP']]),
    }))
    const pdf = await extractDocumentText('steps.pdf', buildSyntheticPdf(['1. Record the variance in the case.']))
    const blueprint = extractLocalBlueprint({
      name: 'Several documents',
      domain: 'Source to pay',
      documents: [
        requirementDocument('table.docx', word.text),
        requirementDocument('notes.md', '1. Check the callback.\n2. Release the payment.'),
        requirementDocument('steps.pdf', pdf.text),
        requirementDocument('table-again.docx', word.text),
        requirementDocument('table-last.docx', word.text),
      ],
    })
    const steps = stepNodes(blueprint)
    expect(steps.map(step => step.label)).toEqual([
      'Open the invoice.', 'Check the callback.', 'Release the payment.', 'Record the variance in the case.', 'Open the invoice.', 'Open the invoice.',
    ])
    for (const step of steps.filter(entry => entry.label === 'Open the invoice.')) {
      expect(step.description).toContain('The System column names ERP.')
      expect(step.description).not.toContain('table-again')
    }
  })

  it('starts a new paragraph in PDF text at a heading in larger text or at a wide gap, and keeps the lines of a wrapped item together', async () => {
    const stream = [
      'BT /F1 12 Tf 72 720 Td (1. Obtain the signed authorization before changing the account) Tj ET',
      'BT /F1 20 Tf 72 650 Td (Dynamics 365 Finance) Tj ET',
      'BT /F1 12 Tf 72 600 Td (2. Check the callback before changing the vendor bank account in Dynamics 365) Tj ET',
      'BT /F1 12 Tf 72 586 Td (Finance and record the variance type.) Tj ET',
      'BT /F1 12 Tf 72 540 Td (3. Record the approval in the case before the change is released to the vendor) Tj ET',
      'BT /F1 12 Tf 72 500 Td (Notes for the approver) Tj ET',
    ].join('\n')
    const { text } = await extractDocumentText('headings.pdf', buildPdfWithContent(stream))
    expect(text).toContain('changing the account\n\nDynamics 365 Finance\n\n2. Check the callback')
    expect(text).toContain('in Dynamics 365\nFinance and record the variance type.\n\n3. Record the approval')
    expect(text).toContain('released to the vendor\n\nNotes for the approver')
    const blueprint = extractLocalBlueprint({ name: 'Headings', domain: 'Source to pay', documents: [requirementDocument('headings.pdf', text)] })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual([
      'Obtain the signed authorization before changing the account',
      'Check the callback before changing the vendor bank account in Dynamics 365 Finance and record the variance type.',
      'Record the approval in the case before the change is released to the vendor',
    ])
  })

  it('reads the layout of a PDF line from its text and not from a large list number, and breaks at a bold heading or a turned line', async () => {
    const stream = [
      'BT /F1 18 Tf 72 720 Td (1.) Tj ET',
      'BT /F1 12 Tf 100 720 Td (Obtain the signed authorization before changing the account) Tj ET',
      'BT /F1 18 Tf 72 694 Td (Dynamics 365 Finance) Tj ET',
      'BT /F1 12 Tf 72 640 Td (2. Check the callback before changing the vendor bank account in Dynamics 365) Tj ET',
      'BT /F2 12 Tf 72 626 Td (Approval Matrix) Tj ET',
      'BT /F1 12 Tf 72 560 Td (3. Record the approval in the case before the change is released to the vendor) Tj ET',
      'BT /F1 12 Tf 0 -1 1 0 560 720 Tm (Dynamics 365 Finance) Tj ET',
    ].join('\n')
    const { text } = await extractDocumentText('layout.pdf', buildPdfWithContent(stream))
    expect(text).toContain('1. Obtain the signed authorization before changing the account\n\nDynamics 365 Finance')
    expect(text).toContain('in Dynamics 365\n\nApproval Matrix')
    expect(text).toContain('released to the vendor\n\nDynamics 365 Finance')
    const blueprint = extractLocalBlueprint({ name: 'Layout', domain: 'Source to pay', documents: [requirementDocument('layout.pdf', text)] })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual([
      'Obtain the signed authorization before changing the account',
      'Check the callback before changing the vendor bank account in Dynamics 365',
      'Record the approval in the case before the change is released to the vendor',
    ])
  })

  it('also measures the line pitch over the whole page, so a block of single-line items does not take its paragraph gaps for the pitch', async () => {
    const lines: Array<[number, string]> = [
      [720, '1. Confirm the revised bank account against the signed bank letter before'],
      [706.8, 'the change is released to the supplier.'],
      [693.6, '2. Check the callback record in the vendor file and the case history for'],
      [680.4, 'any earlier requests from the same supplier.'],
      [661.2, '3. Verify the signed bank letter against the master data of the vendor'],
      [642, '4. Record the callback result in the case before the payment is released'],
      [622.8, '5. Archive the approved form in the shared folder for the audit review'],
      [603.6, 'Records are kept for seven years.'],
    ]
    const stream = lines.map(([y, line]) => `BT /F1 11 Tf 72 ${y} Td (${line}) Tj ET`).join('\n')
    const { text } = await extractDocumentText('pitch.pdf', buildPdfWithContent(stream))
    expect(text).toContain('for the audit review\n\nRecords are kept for seven years.')
    const blueprint = extractLocalBlueprint({ name: 'Pitch', domain: 'Source to pay', documents: [requirementDocument('pitch.pdf', text)] })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual([
      'Confirm the revised bank account against the signed bank letter before the change is released to the supplier.',
      'Check the callback record in the vendor file and the case history for any earlier requests from the same supplier.',
      'Verify the signed bank letter against the master data of the vendor',
      'Record the callback result in the case before the payment is released',
      'Archive the approved form in the shared folder for the audit review',
    ])
  })

  it('measures the line pitch of a PDF near a line, so text set at another line spacing does not hide a paragraph gap', async () => {
    const stream = [
      ...Array.from({ length: 10 }, (_, index) => `BT /F1 14 Tf 72 ${760 - index * 28} Td (Policy line ${index + 1} of the page) Tj ET`),
      'BT /F1 10 Tf 72 470 Td (Notes on bank account changes follow in this section of the guide.) Tj ET',
      'BT /F1 10 Tf 72 458 Td (The controller reviews every request before the vendor is paid.) Tj ET',
      'BT /F1 10 Tf 72 446 Td (1. Confirm the revised bank account against the signed bank letter) Tj ET',
      'BT /F1 10 Tf 72 422 Td (Risk assessment and segregation of duties matrix.) Tj ET',
    ].join('\n')
    const { text } = await extractDocumentText('spacing.pdf', buildPdfWithContent(stream))
    expect(text).toContain('signed bank letter\n\nRisk assessment and segregation of duties matrix.')
    const blueprint = extractLocalBlueprint({ name: 'Spacing', domain: 'Source to pay', documents: [requirementDocument('spacing.pdf', text)] })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual(['Confirm the revised bank account against the signed bank letter'])
  })

  it('measures the typical line pitch of a PDF page by text height, so a page with larger text does not hide a paragraph gap in smaller text', async () => {
    const stream = [
      ...Array.from({ length: 10 }, (_, index) => `BT /F1 14 Tf 72 ${740 - index * 22} Td (Policy line ${index + 1} of the page) Tj ET`),
      'BT /F1 10 Tf 72 500 Td (1. Confirm the revised bank account against the signed bank letter) Tj ET',
      'BT /F1 10 Tf 72 486 Td (and the callback record held in the vendor file.) Tj ET',
      'BT /F1 10 Tf 72 462 Td (Risk assessment and segregation of duties matrix.) Tj ET',
    ].join('\n')
    const { text } = await extractDocumentText('sizes.pdf', buildPdfWithContent(stream))
    expect(text).toContain('held in the vendor file.\n\nRisk assessment and segregation of duties matrix.')
    const blueprint = extractLocalBlueprint({ name: 'Sizes', domain: 'Source to pay', documents: [requirementDocument('sizes.pdf', text)] })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual(['Confirm the revised bank account against the signed bank letter and the callback record held in the vendor file.'])
  })

  it('keeps the wrapped items of a PDF set at wide line spacing together, and breaks where the next line starts in another column', async () => {
    const lines = [
      '1. Check the callback before changing the vendor bank account in Dynamics 365',
      'Finance and record the variance type.',
      '2. Release the payment after the approval is recorded in the case file',
      'and send the confirmation to the supplier.',
      '3. Archive the signed form and the callback record in the shared folder',
      'under the case number.',
      '4. Close the case after the payment is confirmed by the bank statement',
    ]
    const spaced = buildPdfWithContent(lines.map((line, index) => `BT /F1 12 Tf 72 ${(720 - index * 21.6).toFixed(1)} Td (${line}) Tj ET`).join('\n'))
    const spacedBlueprint = extractLocalBlueprint({
      name: 'Spaced',
      domain: 'Source to pay',
      documents: [requirementDocument('spaced.pdf', (await extractDocumentText('spaced.pdf', spaced)).text)],
    })
    expect(stepNodes(spacedBlueprint).map(step => step.label)).toEqual([
      'Check the callback before changing the vendor bank account in Dynamics 365 Finance and record the variance type.',
      'Release the payment after the approval is recorded in the case file and send the confirmation to the supplier.',
      'Archive the signed form and the callback record in the shared folder under the case number.',
      'Close the case after the payment is confirmed by the bank statement',
    ])
    const columns = buildPdfWithContent([
      'BT /F1 9 Tf 50 720 Td (1. Confirm the revised payment instructions with the supplier) Tj ET',
      'BT /F1 9 Tf 320 708 Td (Contact the support team.) Tj ET',
    ].join('\n'))
    const { text } = await extractDocumentText('columns.pdf', columns)
    expect(text).toContain('with the supplier\n\nContact the support team.')
    const columnBlueprint = extractLocalBlueprint({ name: 'Columns', domain: 'Source to pay', documents: [requirementDocument('columns.pdf', text)] })
    expect(stepNodes(columnBlueprint).map(step => step.label)).toEqual(['Confirm the revised payment instructions with the supplier'])
  })

  it.each([
    [12, 24, 14, 'only after the controller approves.'],
    [10, 18, 12, 'unless the order was cancelled.'],
    [12, 24, 0, 'and record the decision.'],
  ] as const)('keeps conditions on short, widely spaced PDF lists (%s, %s, %s)', async (size, pitch, indent, condition) => {
    const first = '1. Release payment for the supplier invoice in the approved batch'
    const lines = [
      'BT /F1 ' + size + ' Tf 72 720 Td (' + first + ') Tj ET',
      'BT /F1 ' + size + ' Tf ' + (72 + indent) + ' ' + (720 - pitch) + ' Td (' + condition + ') Tj ET',
    ]
    if (!indent) lines.push('BT /F1 12 Tf 72 672 Td (2. Save the decision.) Tj ET')
    const { text, structure } = await extractDocumentText('short.pdf', buildPdfWithContent(lines.join('\n')))
    const map = parseRequirementDocument('Short', text, structure)
    expect(initialPassages(map)[0].observation).toMatchObject({
      reason:'continuous',nextLine:condition,gap:pitch/size,indent:Math.round(100*indent/size)/100,
    })
    expect(stepNodes(map)[0].label).toBe(first.slice(3) + ' ' + condition)
    expect(map.sources.some(s => s.text === first + '\n' + condition)).toBe(true)
  })

  it.each([
    ['F1', 86, 696, 'Review controls'],
    ['F1', 86, 680, 'only after an unusually wide gap.'],
    ['F1', 72, 696, 'unrelated paragraph.'],
    ['F1', 280, 696, 'only in another column.'],
    ['F2', 86, 696, 'only in another font.'],
  ] as const)('preserves a separate short PDF paragraph for %s %s %s %s', async (font, x, y, next) => {
    const stream = [
      'BT /F1 12 Tf 72 720 Td (1. Release payment for the supplier invoice in the approved batch) Tj ET',
      'BT /' + font + ' 12 Tf ' + x + ' ' + y + ' Td (' + next + ') Tj ET',
    ].join('\n')
    const { text } = await extractDocumentText('short.pdf', buildPdfWithContent(stream))
    expect(text).toContain('batch\n\n' + next)
  })

  it('uses a measured hanging indent when unrelated long paragraphs skew PDF wrap width', async () => {
    const intro = 'General instructions for reviewing incoming supplier documents and preparing the accounting packet for review.'
    const first = '1. Release payment for the supplier invoice in the approved batch'
    const condition = 'only after the controller approves.'
    const stream = [
      'BT /F1 9 Tf 30 790 Td ('+intro+') Tj ET',
      'BT /F1 12 Tf 72 720 Td ('+first+') Tj ET',
      'BT /F1 12 Tf 86 696 Td ('+condition+') Tj ET',
    ].join('\n')
    const doc = await extractDocumentText('indented.pdf',buildPdfWithContent(stream))
    expect(stepNodes(parseRequirementDocument('Review',doc.text))[0].label).toBe(first.slice(3))
    const draft = parseRequirementDocument('Review',doc.text,doc.structure)
    expect(stepNodes(draft)[0].label).toBe(first.slice(3)+' '+condition)
    const quote = draft.sources.find(s=>s.id===stepNodes(draft)[0].evidenceIds[0])
    expect(quote?.text).toBe(first+'\n'+condition)
  })

  it('keeps PDF observations page-local and ignores repeated pairs within a page', async () => {
    const pair='1. Confirm the purchase price with the buyer before approval\nonly after review.'
    const file = await extractDocumentText('repeat.pdf',buildSyntheticPdf([pair+'\n'+pair,pair]))
    const blueprint=parseRequirementDocument('Review',file.text.replaceAll('\n','\r\n'),file.structure)
    const rows=initialPassages(blueprint)
    expect(rows.map(r=>r.observation?.reason)).toEqual([undefined,undefined,'continuous'])
    expect(passageContext(blueprint.sources,blueprint.sources.find(s=>s.id===stepNodes(blueprint)[2].evidenceIds[0])!)?.observation).toEqual(rows[2].observation)
  })

  it('lets a reviewer separate a same-font PDF heading without dropping the evidence', async () => {
    const action = 'Verify the price and quantity against the original purchase order'
    const buffer = buildSyntheticPdf(['1. ' + action + '\ncontrols\n2. Confirm receipt.'])
    const { text, structure } = await extractDocumentText('controls.pdf', buffer)
    const blueprint = parseRequirementDocument('Review', text, structure)
    const rows = initialPassages(blueprint)
    expect(rows[0].observation).toMatchObject({line:1,sameFont:true,reason:'continuous',size:1})
    expect(rows[1].observation).toBeUndefined()
    const excerpt = blueprint.sources.find(s=>s.id==='requirement-line-2')!
    expect(passageContext(blueprint.sources,excerpt)?.observation).toEqual(rows[0].observation)
    const record=structuredClone(structure.records[0])
    if(!('observations' in record) || !record.observations) throw Error('Missing PDF geometry')
    record.observations[0].line=2
    expect(()=>parseRequirementDocument('Review',text,{format:'pdf',records:[record]})).toThrow('Source structure')
    record.observations[0].line=1
    record.observations[0].reason='gap'
    expect(()=>parseRequirementDocument('Review',text,{format:'pdf',records:[record]})).toThrow('Source structure')
    expect(rows.map(r => r.action)).toEqual([action + ' controls', 'Confirm receipt.'])
    const choices = wrappedActions(rows[0].quote)
    expect(choices).toEqual([action, action + ' controls'])
    rows[0].action = choices[0]
    const saved = reconcileProcedure('Review', text, rows.map(r => ({ ...r, role: 'Buyer' })))
    const after = initialPassages(parseRequirementDocument('Review', saved))
    expect(after.map(r => r.action)).toEqual([action, 'Confirm receipt.'])
    expect(after[0].quote).toContain('1. ' + action + ' controls')
  })

  it('separates outdented and mixed-font section headings from unfinished PDF list items', async () => {
    const stream = [
      'BT /F1 12 Tf 100 720 Td (1. Check purchase order quantities against the original receipt) Tj ET',
      'BT /F1 12 Tf 72 706 Td (Receipt exceptions) Tj ET',
      'BT /F1 12 Tf 72 692 Td (2. Verify the supplier payment details with the account owner) Tj ET',
      'BT /F1 12 Tf 72 678 Td (3.1 ) Tj /F2 12 Tf (Approval matrix) Tj ET',
      'BT /F1 12 Tf 72 664 Td (3. Verify supplier records in the system for) Tj ET',
      'BT /F1 12 Tf 71 650 Td (the requested date.) Tj ET',
    ].join('\n')
    const { text, structure } = await extractDocumentText('sections.pdf', buildPdfWithContent(stream))
    const passages = initialPassages(parseRequirementDocument('Review',text,structure))
    expect(passages.map(row=>row.observation?.reason)).toEqual(['outdent','heading','continuous'])
    expect(text).toContain('receipt\n\nReceipt exceptions')
    expect(text).toContain('owner\n\n3.1 Approval matrix')
    expect(text).toContain('system for\nthe requested date.')
  })

  it('keeps the lines of a PDF item together when a phrase in bold sits in them, and breaks only where the fonts of two lines have nothing in common', async () => {
    const stream = [
      'BT /F1 12 Tf 72 720 Td (1. Verify records in ) Tj /F2 12 Tf (Dynamics 365 Supply Chain Management) Tj ET',
      'BT /F1 12 Tf 72 706 Td (and record the purchase order receipt before paying.) Tj ET',
      'BT /F1 12 Tf 72 678 Td (2. Record the approval for the supplier payment run in ) Tj /F2 12 Tf (the case) Tj ET',
      'BT /F2 12 Tf 72 664 Td (Dynamics 365 Supply Chain Management) Tj /F1 12 Tf ( to record the receipt.) Tj ET',
      'BT /F1 12 Tf 72 636 Td (3. Release the payment to the supplier after the approval.) Tj ET',
      'BT /F2 12 Tf 72 622 Td (Approval Matrix) Tj ET',
    ].join('\n')
    const { text } = await extractDocumentText('emphasis.pdf', buildPdfWithContent(stream))
    expect(text).toContain('Supply Chain Management\nand record the purchase order receipt before paying.\n\n2. Record')
    expect(text).toContain('in the case\nDynamics 365 Supply Chain Management to record the receipt.\n\n3. Release')
    expect(text).toContain('after the approval.\n\nApproval Matrix')
    const blueprint = extractLocalBlueprint({ name: 'Emphasis', domain: 'Source to pay', documents: [requirementDocument('emphasis.pdf', text)] })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual([
      'Verify records in Dynamics 365 Supply Chain Management and record the purchase order receipt before paying.',
      'Record the approval for the supplier payment run in the case Dynamics 365 Supply Chain Management to record the receipt.',
      'Release the payment to the supplier after the approval.',
    ])
  })

  it.each([
    ['smaller print', 9],
    ['print of the same size and font', 12],
  ])('measures the line pitch of a PDF body only among lines of its own kind, so a footer in %s set at tighter spacing does not split it', async (_name, footerSize) => {
    const body = [
      '1. Check the callback before changing the vendor bank account in Dynamics 365',
      'Finance and record the variance type.',
      '2. Submit the updated records to the controller for approval',
      'and wait for a signed authorization before releasing payment.',
    ]
    const footer = ['Confidential: internal use only', 'Process owner: Accounts Payable', 'Page 1 of 1']
    const stream = [
      ...body.map((line, index) => `BT /F1 12 Tf 72 ${720 - index * 24} Td (${line}) Tj ET`),
      ...footer.map((line, index) => `BT /F1 ${footerSize} Tf 72 ${(90 - index * 10.8).toFixed(1)} Td (${line}) Tj ET`),
    ].join('\n')
    const { text } = await extractDocumentText('footer.pdf', buildPdfWithContent(stream))
    expect(text).toContain('Dynamics 365\nFinance and record the variance type.\n2. Submit')
    expect(text).toContain('for approval\nand wait for a signed authorization before releasing payment.\n\nConfidential')
    const blueprint = extractLocalBlueprint({ name: 'Footer', domain: 'Source to pay', documents: [requirementDocument('footer.pdf', text)] })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual([
      'Check the callback before changing the vendor bank account in Dynamics 365 Finance and record the variance type.',
      'Submit the updated records to the controller for approval and wait for a signed authorization before releasing payment.',
    ])
  })

  it('takes the size of a PDF line from the median of its text, so scattered sizes and a large list number do not hide a heading', async () => {
    const words = ['Get', 'the', 'form', 'from', 'the', 'buyer', 'then', 'file', 'it', 'in', 'ERP', 'now']
    const stream = [
      'BT /F1 18 Tf 72 720 Td (Step 1:) Tj ET',
      ...words.map((word, index) => `BT /F1 ${(12 + index * 0.00001).toFixed(5)} Tf ${150 + index * 40} 720 Td (${word}) Tj ET`),
      'BT /F1 18 Tf 72 696 Td (Dynamics 365 Finance approval matrix and thresholds) Tj ET',
    ].join('\n')
    const { text } = await extractDocumentText('scattered.pdf', buildPdfWithContent(stream))
    expect(text).toContain('Get the form from the buyer then file it in ERP now\n\nDynamics 365 Finance approval matrix and thresholds')
    const blueprint = extractLocalBlueprint({ name: 'Scattered', domain: 'Source to pay', documents: [requirementDocument('scattered.pdf', text)] })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual(['Get the form from the buyer then file it in ERP now'])
  })

  it('takes the baseline of a PDF line from most of its text, so a list number set slightly off the line does not hide a paragraph gap', async () => {
    const stream = [
      'BT /F1 12 Tf 72 715 Td (1.) Tj ET',
      'BT /F1 12 Tf 100 720 Td (Obtain the signed authorization before changing the account) Tj ET',
      'BT /F1 12 Tf 72 696 Td (Dynamics 365 Finance approval matrix and thresholds) Tj ET',
    ].join('\n')
    const { text } = await extractDocumentText('baseline.pdf', buildPdfWithContent(stream))
    expect(text).toContain('changing the account\n\nDynamics 365 Finance approval matrix and thresholds')
    const blueprint = extractLocalBlueprint({ name: 'Baseline', domain: 'Source to pay', documents: [requirementDocument('baseline.pdf', text)] })
    expect(stepNodes(blueprint).map(step => step.label)).toEqual(['Obtain the signed authorization before changing the account'])
  })

  it('measures the size of PDF text by its height, so horizontal scaling does not hide a heading', async () => {
    const stream = [
      'BT /F1 12 Tf 150 Tz 72 720 Td (1. Obtain the signed authorization before changing the account) Tj ET',
      'BT /F1 18 Tf 100 Tz 72 700 Td (Dynamics 365 Finance) Tj ET',
    ].join('\n')
    const { text } = await extractDocumentText('scaled.pdf', buildPdfWithContent(stream))
    expect(text).toContain('changing the account\n\nDynamics 365 Finance')
  })

  it('rejects malformed, empty, encrypted, JavaScript-action, and oversized PDF fixtures', async () => {
    await expect(extractDocumentText('empty.pdf', Buffer.alloc(0))).rejects.toThrow(/empty/i)
    await expect(extractDocumentText('fake.pdf', Buffer.from('not a pdf document'))).rejects.toThrow(/%PDF header/i)
    await expect(extractDocumentText('corrupt.pdf', Buffer.from('%PDF-1.4\ncorrupt bytes'))).rejects.toThrow(/malformed|unreadable/i)

    const oversized = Buffer.alloc(MAX_DOCUMENT_BINARY_BYTES + 1, 0x20)
    oversized.write('%PDF-1.4\n', 0, 'latin1')
    await expect(extractDocumentText('huge.pdf', oversized)).rejects.toMatchObject({ status: 413 })

    const encrypted = buildSyntheticPdf(['Secret'], { encrypt: true })
    await expect(extractDocumentText('locked.pdf', encrypted)).rejects.toThrow(/encrypted|password/i)

    const withJs = buildSyntheticPdf(['Step 1'], { openActionJs: 'app.alert(1);' })
    await expect(extractDocumentText('scripted.pdf', withJs)).rejects.toThrow(/JavaScript/i)

    const emptyPages = buildSyntheticPdf([''])
    await expect(extractDocumentText('scan.pdf', emptyPages)).rejects.toThrow(/no extractable text/i)

    const tooManyPages = buildSyntheticPdf(Array.from({ length: MAX_PDF_PAGES + 1 }, (_, i) => `Page ${i + 1} text`))
    await expect(extractDocumentText('long.pdf', tooManyPages)).rejects.toMatchObject({
      status: 413,
      message: expect.stringMatching(/100-page limit/i),
    })

    // Exceeds 50,000-character limit across pages (multi-line text staying within the MediaBox)
    const densePage = Array.from({ length: 40 }, () => 'A'.repeat(60)).join('\n')
    const tooManyChars = buildSyntheticPdf(Array.from({ length: 25 }, () => densePage))
    await expect(extractDocumentText('dense.pdf', tooManyChars)).rejects.toMatchObject({
      status: 413,
      message: expect.stringMatching(/50,000-character/i),
    })
  })

  it('rejects malformed, macro-enabled, DTD/XXE, external-link, and zip-bomb DOCX fixtures', async () => {
    await expect(extractDocumentText('fake.docx', Buffer.from('not a zip'))).rejects.toThrow(/ZIP archive/i)

    const macroDocx = await buildSyntheticDocx({
      bodyXml: '<w:p><w:r><w:t>Hello</w:t></w:r></w:p>',
      contentType: 'application/vnd.ms-word.document.macroEnabled.main+xml',
    })
    await expect(extractDocumentText('macro.docx', macroDocx)).rejects.toThrow(/macro/i)

    const vbaPartDocx = await buildSyntheticDocx({
      bodyXml: '<w:p><w:r><w:t>Hello</w:t></w:r></w:p>',
      extraParts: { 'word/vbaProject.bin': Buffer.from('vba-payload') },
    })
    await expect(extractDocumentText('vba.docx', vbaPartDocx)).rejects.toThrow(/macros/i)

    const dtdZip = new JSZip()
    dtdZip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE foo [<!ENTITY x "boom">]><Types/>')
    dtdZip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships/>')
    dtdZip.file('word/document.xml', '<?xml version="1.0" encoding="UTF-8"?><w:document/>')
    const dtdBuf = await dtdZip.generateAsync({ type: 'nodebuffer' })
    await expect(extractDocumentText('xxe.docx', dtdBuf)).rejects.toThrow(/DTD/i)

    const externalTemplateDocx = await buildSyntheticDocx({
      bodyXml: '<w:p><w:r><w:t>Hello</w:t></w:r></w:p>',
      relsXml: `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="https://evil.example/t.dotm" TargetMode="External"/>
</Relationships>`,
    })
    await expect(extractDocumentText('template-inject.docx', externalTemplateDocx)).rejects.toThrow(/external relationships/i)

    // Single-entry zip bomb: 2 MiB of repeating zeros compresses to ~2 KiB (> 100:1 ratio)
    const zipBomb = await buildSyntheticDocx({
      bodyXml: '<w:p><w:r><w:t>Safe text</w:t></w:r></w:p>',
      extraParts: { 'word/media/bomb.bin': Buffer.alloc(2 * 1024 * 1024, 0) },
    })
    await expect(extractDocumentText('bomb.docx', zipBomb)).rejects.toBeInstanceOf(DocumentExtractError)
    await expect(extractDocumentText('bomb.docx', zipBomb)).rejects.toMatchObject({
      status: 413,
      message: expect.stringMatching(/decompression ratio/i),
    })

    // Multi-small-entry zip bomb: 20 entries x 50 KiB of zeros (each below 64 KiB single-entry threshold, overall ratio >> 100:1)
    const multiParts: Record<string, Buffer> = {}
    for (let i = 0; i < 20; i += 1) multiParts[`word/media/chunk-${i}.bin`] = Buffer.alloc(50 * 1024, 0)
    const multiBomb = await buildSyntheticDocx({
      bodyXml: '<w:p><w:r><w:t>Safe text</w:t></w:r></w:p>',
      extraParts: multiParts,
    })
    await expect(extractDocumentText('multi-bomb.docx', multiBomb)).rejects.toMatchObject({
      status: 413,
      message: expect.stringMatching(/overall decompression ratio/i),
    })

    // Exceeds 50,000-character extracted limit
    const hugeParagraph = `<w:p><w:r><w:t>${'X'.repeat(MAX_DOCUMENT_CHARACTERS + 100)}</w:t></w:r></w:p>`
    const hugeTextDocx = await buildSyntheticDocx({ bodyXml: hugeParagraph })
    await expect(extractDocumentText('long.docx', hugeTextDocx)).rejects.toMatchObject({
      status: 413,
      message: expect.stringMatching(/50,000-character/i),
    })
  })

  it('enforces shared 5-document and 50,000-character limits in SourcesDrawer readRequirementFiles for PDF and DOCX', async () => {
    const pdfFile = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'sop.pdf', { type: 'application/pdf' })
    const docxFile = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], 'policy.docx')
    const [docA, docB] = await readRequirementFiles(
      [pdfFile, docxFile],
      [],
      async file => (file.name.endsWith('.pdf') ? '[Page 1]\nStep one.' : '[Paragraph 1] Policy rule.'),
    )
    expect(docA.title).toBe('sop.pdf')
    expect(docA.text).toBe('[Page 1]\nStep one.')
    expect(docB.title).toBe('policy.docx')
    expect(docB.text).toBe('[Paragraph 1] Policy rule.')

    const badFile = new File(['binary'], 'notes.rtf')
    await expect(readRequirementFiles([badFile], [])).rejects.toThrow(/only \.txt, \.md, \.pdf, and \.docx/i)
  })
})

describe('extraction work that must not grow faster than its input (#113)', () => {
  // What `sanitizeExtractedText` did before it read the text once.
  const sanitizedBefore = (raw: string): string => {
    let out = ''
    for (let i = 0; i < raw.length; i += 1) {
      const code = raw.charCodeAt(i)
      if (code === 0x0d) out += '\n'
      else if (code === 0x09 || code === 0x0a || (code >= 0x20 && code !== 0x7f)) out += raw[i]
    }
    return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  }
  // How the numbering of a style was read before the readings were remembered: up the styles that it is based on, until a style is met twice.
  const numberingBefore = (styles: Map<string, { basedOn?: string; numId?: string; ilvl?: string }>, styleId: string | undefined) => {
    let numId: string | undefined
    let ilvl: string | undefined
    let current = styleId
    const visited = new Set<string>()
    while (current && !visited.has(current)) {
      visited.add(current)
      const entry = styles.get(current)
      if (!entry) break
      if (numId === undefined && entry.numId !== undefined) numId = entry.numId
      if (ilvl === undefined && entry.ilvl !== undefined) ilvl = entry.ilvl
      if (numId !== undefined && ilvl !== undefined) break
      current = entry.basedOn
    }
    return { numId, ilvl }
  }
  // How a paragraph was numbered before the counters of a list were kept by the depth of the level: every counter of every list was read.
  const countersBefore = () => {
    const counters = new Map<string, number>()
    return (numId: string, level: string, start: number): number => {
      const levelNumber = Number.parseInt(level, 10)
      if (Number.isInteger(levelNumber)) {
        for (const key of counters.keys()) {
          if (!key.startsWith(`${numId}:`)) continue
          const deeper = Number.parseInt(key.slice(numId.length + 1), 10)
          if (Number.isInteger(deeper) && deeper > levelNumber) counters.delete(key)
        }
      }
      const counterKey = `${numId}:${level}`
      const value = counters.has(counterKey) ? counters.get(counterKey)! + 1 : start
      counters.set(counterKey, value)
      return value
    }
  }
  // A fixed sequence, so that a failure can be reproduced.
  const sequence = (seed: number) => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }

  it('cleans text as it did when it used patterns for the blanks and the line breaks, on random text of blanks, line breaks, controls and letters', () => {
    const alphabet = [' ', ' ', '\t', '\n', '\n', '\r', 'a', 'b', '\u0000', '\u0001', '\u007f', '\u0085', '\u00a0', '\u2028', '😀']
    const next = sequence(20_261_220)
    for (let round = 0; round < 4000; round += 1) {
      const text = Array.from({ length: Math.floor(next() * 40) }, () => alphabet[Math.floor(next() * alphabet.length)]).join('')
      expect(sanitizeExtractedText(text), JSON.stringify(text)).toBe(sanitizedBefore(text))
    }
  })

  it('cleans a very long run of blanks in a time that grows with its length', () => {
    const started = performance.now()
    for (const blank of [' ', '\t', ' \t']) {
      expect(sanitizeExtractedText(`${blank.repeat(200_000)}x`)).toBe('x')
      expect(sanitizeExtractedText(`a${blank.repeat(200_000)}`)).toBe('a')
      expect(sanitizeExtractedText(`a${blank.repeat(200_000)}\nb`)).toBe('a\nb')
    }
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it('reads the numbering of a style as it did before the readings were remembered, on random chains with cycles, gaps and empty names', () => {
    const next = sequence(1_220_261)
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', '']
    const pick = <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)]
    for (let round = 0; round < 500; round += 1) {
      const styles = new Map<string, { basedOn?: string; numId?: string; ilvl?: string }>()
      for (const name of names) {
        styles.set(name, { basedOn: pick([...names, 'missing', undefined]), numId: pick(['1', '2', '', undefined, undefined]), ilvl: pick(['0', '1', undefined, undefined]) })
      }
      const resolve = styleNumberingResolver(styles)
      // One resolver is asked in any order and more than once, so that what it has remembered is used.
      for (let ask = 0; ask < 30; ask += 1) {
        const styleId = pick([...names, 'missing', undefined])
        expect(resolve(styleId), `round ${round}, style ${String(styleId)}`).toEqual(numberingBefore(styles, styleId))
      }
    }
  })

  it('reads many styles that are based on the same chain in a time that grows with the number of styles, whichever of the numbering and the level each gives', () => {
    // A chain of 4,000 styles whose last gives only the level, and 4,000 styles based on its first that give only the numbering: every one
    // of them has to go to the end of the chain for the level, which is done once.
    const styles = new Map<string, { basedOn?: string; numId?: string; ilvl?: string }>()
    const length = 4_000
    for (let index = 0; index < length; index += 1) styles.set(`c${index}`, index + 1 < length ? { basedOn: `c${index + 1}` } : { ilvl: '0' })
    for (let index = 0; index < length; index += 1) styles.set(`s${index}`, { basedOn: 'c0', numId: '7' })
    const resolve = styleNumberingResolver(styles)
    const started = performance.now()
    const read = Array.from({ length }, (_, index) => resolve(`s${index}`))
    expect(performance.now() - started).toBeLessThan(500)
    expect(read.every(entry => entry.numId === '7' && entry.ilvl === '0')).toBe(true)
    // What was left unread when the walk stopped is read from the style that is asked for later.
    expect(resolve('c1500')).toEqual({ numId: undefined, ilvl: '0' })
  })

  it('stops reading at the first style that gives both the numbering and the level, however long the cycle behind it is', () => {
    // A cycle of 4,000 styles that give no numbering, and 4,000 styles based on it that give both: each is read at the style itself.
    const styles = new Map<string, { basedOn?: string; numId?: string; ilvl?: string }>()
    const length = 4_000
    for (let index = 0; index < length; index += 1) styles.set(`c${index}`, { basedOn: `c${(index + 1) % length}` })
    for (let index = 0; index < length; index += 1) styles.set(`s${index}`, { basedOn: 'c0', numId: '7', ilvl: '0' })
    const resolve = styleNumberingResolver(styles)
    const started = performance.now()
    const read = Array.from({ length }, (_, index) => resolve(`s${index}`))
    expect(performance.now() - started).toBeLessThan(500)
    expect(read.every(entry => entry.numId === '7' && entry.ilvl === '0')).toBe(true)
  })

  it('counts the numbered paragraphs of a list as it did when every counter was read for each paragraph, on random lists and levels', () => {
    const next = sequence(2_026_122)
    const pick = <T>(values: readonly T[]): T => values[Math.floor(next() * values.length)]
    for (let round = 0; round < 300; round += 1) {
      const before = countersBefore()
      const counters = new ListCounters()
      for (let paragraph = 0; paragraph < 80; paragraph += 1) {
        const numId = pick(['1', '2', '10'])
        const level = pick(['0', '1', '2', '3', '01', '001', '1.5', '3x', 'abc', '-1', ''])
        const start = pick([0, 1, 5])
        expect(counters.next(numId, level, start), `round ${round}, paragraph ${paragraph}, list ${numId}, level "${level}"`).toBe(before(numId, level, start))
      }
    }
  })

  it('starts the levels below a paragraph again in a time that does not grow with the spellings of the levels above it that were met', () => {
    const counters = new ListCounters()
    const started = performance.now()
    for (let depth = 0; depth <= 8; depth += 1) {
      for (let zeros = 1; zeros <= 550; zeros += 1) counters.next('7', `${'0'.repeat(zeros)}${depth}`, 1)
    }
    expect(performance.now() - started).toBeLessThan(300)
    // Each spelling is a counter of its own, as it always was, and a paragraph at a level starts the levels below it again.
    expect(counters.next('7', '000', 1)).toBe(2)
    expect(counters.next('7', '001', 1)).toBe(1)
  })
})

describe('POST /api/documents/extract HTTP route (#24)', () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'pbc-doc-extract-'))
  const runtime = createApp(
    { blueprintJsonSchema, getSeedBlueprints, seedScenario, validateBlueprint },
    { dataDirectory: dataDir, env: {} },
  )
  let server: ReturnType<typeof runtime.app.listen>
  let port = 0

  beforeAll(async () => {
    server = runtime.app.listen(0, '127.0.0.1')
    await new Promise<void>(resolve => server.once('listening', resolve))
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected TCP test address.')
    port = address.port
  })

  afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await runtime.close()
    rmSync(dataDir, { recursive: true, force: true })
  })

  const postExtract = (body: unknown) => new Promise<{ status: number; json: () => Promise<unknown> }>((resolve, reject) => {
    const payload = JSON.stringify(body)
    const req = httpRequest({
      host: '127.0.0.1',
      port,
      path: '/api/documents/extract',
      method: 'POST',
      headers: {
        Host: '127.0.0.1:4174',
        Origin: 'http://127.0.0.1:5173',
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      },
    }, res => {
      const chunks: Buffer[] = []
      res.on('data', chunk => chunks.push(Buffer.from(chunk)))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        resolve({ status: res.statusCode ?? 0, json: async () => JSON.parse(text) })
      })
    })
    req.on('error', reject)
    req.end(payload)
  })

  it('extracts PDF and DOCX over HTTP and rejects invalid, malformed, and zip-bomb uploads', async () => {
    const pdf = buildSyntheticPdf(['1. Review goods receipt.\n2. Release vendor payment.'])
    const pdfRes = await postExtract({ filename: 'payment.pdf', contentBase64: pdf.toString('base64') })
    expect(pdfRes.status).toBe(200)
    const pdfBody = await pdfRes.json() as { format: string; text: string; segmentCount: number }
    expect(pdfBody.format).toBe('pdf')
    expect(pdfBody.segmentCount).toBe(1)
    expect(pdfBody.text).toContain('[Page 1]')
    expect(pdfBody.text).toContain('Review goods receipt')

    const docx = await buildSyntheticDocx({ bodyXml: '<w:p><w:r><w:t>1. Approve credit limit increase.</w:t></w:r></w:p>' })
    const docxRes = await postExtract({ filename: 'credit.docx', contentBase64: docx.toString('base64') })
    expect(docxRes.status).toBe(200)
    const docxBody = await docxRes.json() as { format: string; text: string }
    expect(docxBody.format).toBe('docx')
    expect(docxBody.text).toContain('[Paragraph 1]\n1. Approve credit limit increase.')

    // Unsupported extension -> 400
    const badExt = await postExtract({ filename: 'script.docm', contentBase64: Buffer.from('abc').toString('base64') })
    expect(badExt.status).toBe(400)

    // Malformed PDF -> 422
    const badPdf = await postExtract({ filename: 'broken.pdf', contentBase64: Buffer.from('garbage').toString('base64') })
    expect(badPdf.status).toBe(422)

    // Zip bomb DOCX -> 413
    const bomb = await buildSyntheticDocx({
      bodyXml: '<w:p><w:r><w:t>Hi</w:t></w:r></w:p>',
      extraParts: { 'word/media/zero.bin': Buffer.alloc(2 * 1024 * 1024, 0) },
    })
    const bombRes = await postExtract({ filename: 'bomb.docx', contentBase64: bomb.toString('base64') })
    expect(bombRes.status).toBe(413)
  })
})
