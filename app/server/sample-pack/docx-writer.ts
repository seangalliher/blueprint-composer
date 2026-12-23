import JSZip from 'jszip'
import { fencedPayload, inlineRuns, type Block } from './blocks.js'

const FIXED_DATE = new Date(Date.UTC(2026, 0, 1))
const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

const escapeXml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function runXml(text: string, options: { bold?: boolean; mono?: boolean } = {}): string {
  const props = `${options.mono ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>' : ''}${options.bold ? '<w:b/>' : ''}`
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`
}

const inlineXml = (text: string) => inlineRuns(text).map(run => runXml(run.text, { bold: run.bold })).join('')

const paragraphXml = (content: string, pPr = '') => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}${content}</w:p>`

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${WORD_NS}">
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr></w:style>
  <w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr></w:style>
</w:styles>`

/** Word keeps list numbers out of the text: they come from a numbering part, which is what real documents look like. */
function numberingXml(numberedLists: number): string {
  const abstract = (id: number, format: string, text: string) => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>`
  const nums = ['<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>']
  for (let index = 0; index < numberedLists; index++) {
    nums.push(`<w:num w:numId="${index + 2}"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`)
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="${WORD_NS}">${abstract(0, 'decimal', '%1.')}${abstract(1, 'bullet', '\u2022')}${nums.join('')}</w:numbering>`
}

const TEXT_WIDTH = 9360

function tableXml(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const weights = header.map((title, index) => (index === 0 && title.length <= 3 ? 0.07 : 1))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const widths = weights.map(weight => Math.round((TEXT_WIDTH * weight) / total))
  const cell = (text: string, bold: boolean, width: number) => `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/></w:tcPr>${paragraphXml(runXml(text, { bold }))}</w:tc>`
  const row = (cells: readonly string[], bold: boolean) => `<w:tr>${cells.map((text, index) => cell(text, bold, widths[index])).join('')}</w:tr>`
  const grid = widths.map(width => `<w:gridCol w:w="${width}"/>`).join('')
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${row(header, true)}${rows.map(cells => row(cells, false)).join('')}</w:tbl>${paragraphXml('')}`
}

export async function buildDocx(blocks: readonly Block[]): Promise<Buffer> {
  let numberedLists = 0
  const body = blocks.map(block => {
    switch (block.type) {
      case 'heading':
        return paragraphXml(runXml(block.text), `<w:pStyle w:val="Heading${block.level}"/>`)
      case 'paragraph':
        return paragraphXml(inlineXml(block.text))
      case 'numbered': {
        const numId = 2 + numberedLists++
        return block.items.map(item => paragraphXml(inlineXml(item), `<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numId}"/></w:numPr>`)).join('')
      }
      case 'bullets':
        return block.items.map(item => paragraphXml(inlineXml(item), '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>')).join('')
      case 'table':
        return tableXml(block.header, block.rows)
      case 'code':
        return fencedPayload(block.lines).map(line => paragraphXml(runXml(line, { mono: true }))).join('')
    }
  }).join('')

  const zip = new JSZip()
  const add = (name: string, content: string) => zip.file(name, content, { date: FIXED_DATE, createFolders: false })
  add('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
</Types>`)
  add('_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`)
  add('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
</Relationships>`)
  add('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${WORD_NS}"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`)
  add('word/styles.xml', STYLES)
  add('word/numbering.xml', numberingXml(numberedLists))
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 }, platform: 'UNIX' })
}
