import { recommendAgentModel } from './agent-models'
import { requireValidBlueprint } from './blueprint'
import type { Blueprint, EvidenceSource, NodeKind } from './contracts'
import { accessLabel, DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS, formatMoneyUsd, projectBlueprintCreditOutcomes, type CreditSimulationAssumptions } from './credit-simulation'
import type { ManagedProcess, WorkflowLink } from './process-catalog'
import { orderSteps } from './report'

export interface BlueprintDocxReportOptions {
  generatedAt: string
  includeEconomics?: boolean
  creditAssumptions?: CreditSimulationAssumptions
  includeDraftState?: boolean
  process?: ManagedProcess
  workflows?: readonly WorkflowLink[]
}

const kindLabels: Record<NodeKind, string> = {
  trigger: 'Trigger',
  read: 'Read',
  agent: 'Agent review',
  rule: 'Rule',
  decision: 'Decision',
  approval: 'Approval',
  action: 'Action',
  end: 'End',
}

const generatorLabels: Record<Blueprint['generator'], string> = {
  curated: 'Curated sample',
  'local-parser': 'Extracted from numbered and bulleted requirement lines',
  'copilot-studio': 'Interpreted by a Copilot Studio agent from the provided documents',
  'copilot-host': 'Interpreted by a Copilot host helper agent from the provided documents',
}

const provenanceLabels: Record<EvidenceSource['provenance'], string> = {
  public: 'Public source',
  synthetic: 'Synthetic example',
  user: 'Provided by the author',
}

const MAX_QUOTE = 800

function xmlEscape(value: string): string {
  // Strip XML 1.0 forbidden characters (control chars, lone surrogates, U+FFFE, U+FFFF) before escaping.
  let safe = ''
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (
      code === 0x09
      || code === 0x0a
      || code === 0x0d
      || (code >= 0x20 && code !== 0x7f && (code < 0xd800 || (code > 0xdfff && code <= 0xfffd)))
    ) {
      safe += value[i]
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < value.length) {
      const low = value.charCodeAt(i + 1)
      if (low >= 0xdc00 && low <= 0xdfff) {
        safe += value[i] + value[i + 1]
        i += 1
      }
    }
  }
  return safe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function shorten(value: string, limit: number): string {
  const text = value.trim().replace(/\s+/g, ' ')
  return text.length <= limit ? text : `${text.slice(0, limit).trimEnd()}...`
}

function paragraph(text: string, style?: 'Heading1' | 'Heading2' | 'Heading3' | 'BoundaryBox'): string {
  const pStyle = style ? `<w:pPr><w:pStyle w:val="${style}"/>${style.startsWith('Heading') ? '<w:keepNext/>' : ''}</w:pPr>` : ''
  const lines = text.split('\n')
  const runs = lines.map((line, index) => (
    `${index > 0 ? '<w:r><w:br/></w:r>' : ''}<w:r><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r>`
  )).join('')
  return `<w:p>${pStyle}${runs}</w:p>`
}

function bulletParagraph(text: string): string {
  return `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:ind w:left="360"/></w:pPr><w:r><w:t xml:space="preserve">- ${xmlEscape(text)}</w:t></w:r></w:p>`
}

function table(caption: string, description: string, headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const headerCells = headers.map(header => (
    `<w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="E8EEF5"/></w:tcPr><w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${xmlEscape(header)}</w:t></w:r></w:p></w:tc>`
  )).join('')
  const headerRow = `<w:tr><w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>${headerCells}</w:tr>`
  const bodyRows = rows.map(row => {
    const cells = row.map(cell => {
      const lines = cell.split('\n')
      const runs = lines.map((line, index) => (
        `${index > 0 ? '<w:r><w:br/></w:r>' : ''}<w:r><w:t xml:space="preserve">${xmlEscape(line)}</w:t></w:r>`
      )).join('')
      return `<w:tc><w:p>${runs}</w:p></w:tc>`
    }).join('')
    return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`
  }).join('')
  // ECMA-376 CT_TblPr order: tblW -> tblBorders -> tblCaption -> tblDescription, followed by required w:tblGrid.
  const colWidth = Math.max(720, Math.floor(10_080 / Math.max(1, headers.length)))
  const tblGrid = `<w:tblGrid>${headers.map(() => `<w:gridCol w:w="${colWidth}"/>`).join('')}</w:tblGrid>`
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/><w:left w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/></w:tblBorders><w:tblCaption w:val="${xmlEscape(caption)}"/><w:tblDescription w:val="${xmlEscape(description)}"/></w:tblPr>${tblGrid}${headerRow}${bodyRows}</w:tbl>`
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`

const ROOT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`

const DOCUMENT_RELS_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>
        <w:sz w:val="22"/>
        <w:lang w:val="en-US"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="1B365D"/><w:sz w:val="36"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="1B365D"/><w:sz w:val="28"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="24"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="ListParagraph">
    <w:name w:val="List Paragraph"/>
    <w:basedOn w:val="Normal"/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="BoundaryBox">
    <w:name w:val="Boundary Box"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:pBdr><w:top w:val="single" w:sz="6" w:space="6" w:color="666666"/><w:left w:val="single" w:sz="12" w:space="8" w:color="1B365D"/><w:bottom w:val="single" w:sz="6" w:space="6" w:color="666666"/><w:right w:val="single" w:sz="6" w:space="6" w:color="666666"/></w:pBdr></w:pPr>
  </w:style>
</w:styles>`

/**
 * Generates an accessible, macro-free OOXML Word (.docx) blueprint report entirely locally using `jszip`
 * (MIT/GPLv3 dual-licensed, Apache-2.0 compatible). Optional economics and Copilot Studio draft state
 * sections are omitted unless explicitly enabled by the user.
 */
export async function buildBlueprintDocxReport(
  blueprint: Blueprint,
  options: BlueprintDocxReportOptions,
): Promise<Uint8Array> {
  requireValidBlueprint(blueprint)
  const steps = orderSteps(blueprint)
  const byId = new Map(blueprint.nodes.map(node => [node.id, node]))
  const stepNumber = new Map(steps.map((step, index) => [step.id, index + 1]))
  const sourceNumber = new Map(blueprint.sources.map((source, index) => [source.id, index + 1]))
  const lanes = [...new Set(steps.map(step => step.lane))]
  const agents = steps.filter(step => step.kind === 'agent')
  const controls = steps.filter(step => step.kind === 'decision' || step.kind === 'approval' || step.kind === 'rule')

  const parts: string[] = []
  const bpcLine = blueprint.bpc
    ? `${blueprint.bpc.bpcAreaTitle}${blueprint.bpc.bpcSequenceId ? ` (${blueprint.bpc.bpcSequenceId})` : ''} / BPC ${blueprint.bpc.bpcRelease}`
    : blueprint.domain

  parts.push(paragraph(blueprint.name, 'Heading1'))
  parts.push(paragraph(`Domain: ${bpcLine} | Blueprint ${blueprint.id} v${blueprint.version} | Status: ${blueprint.reviewStatus === 'reviewed' ? 'Reviewed' : 'Draft'} | Origin: ${generatorLabels[blueprint.generator]}`))
  parts.push(paragraph(blueprint.summary))
  parts.push(paragraph(
    'Boundary notice: Review is not business approval. Nothing in this blueprint has been executed or published automatically, and the listed evidence sources are not independently verified by this report.',
    'BoundaryBox',
  ))

  parts.push(paragraph('Roles and Lanes', 'Heading2'))
  for (const lane of lanes) parts.push(bulletParagraph(lane))

  parts.push(paragraph('Process Steps', 'Heading2'))
  parts.push(table(
    'Process steps in flow order',
    'Ordered table of blueprint steps with type, role/lane, description, linked source references, and next step transitions.',
    ['#', 'Step', 'Kind', 'Role / Lane', 'What Happens', 'Sources', 'Next'],
    steps.map((step, index) => {
      const edges = blueprint.edges.filter(edge => edge.from === step.id)
      const nextText = edges.length
        ? edges.map(edge => `${edge.label ? `${edge.label}: ` : ''}${stepNumber.get(edge.to)}. ${byId.get(edge.to)!.label}`).join('\n')
        : 'End of process'
      const citations = step.evidenceIds.map(id => `[${sourceNumber.get(id)}]`).join(' ')
      return [String(index + 1), step.label, kindLabels[step.kind], step.lane, step.description, citations, nextText]
    }),
  ))

  parts.push(paragraph('Decisions, Approvals, and Rules', 'Heading2'))
  if (controls.length > 0) {
    parts.push(table(
      'Governance and deterministic controls',
      'Decisions, approvals, and deterministic rule gates in this blueprint.',
      ['Step', 'Kind', 'Role / Lane', 'Control Details'],
      controls.map(step => [step.label, kindLabels[step.kind], step.lane, step.description]),
    ))
  } else {
    parts.push(paragraph('No decisions, approvals, or rules are modeled in this blueprint.'))
  }

  parts.push(paragraph('Agent Review Steps', 'Heading2'))
  if (agents.length > 0) {
    parts.push(table(
      'Inline agent review steps',
      'Copilot Studio inline agent steps with model selections, complexity, and warnings.',
      ['Agent Step', 'Role / Lane', 'Model Choice', 'Instructions Summary'],
      agents.map(step => {
        const rec = recommendAgentModel(blueprint, step, undefined, options.generatedAt)
        const modelLabel = rec.effectiveModel?.label ?? (rec.selection.mode === 'selected' ? rec.selection.modelId : 'Unavailable')
        const modeLabel = rec.selection.mode === 'selected' ? 'Selected by the author' : 'Recommended starting point'
        const warningText = rec.warnings.length ? ` — ${rec.warnings.join('; ')}` : ''
        return [step.label, step.lane, `${modelLabel} (${modeLabel})${warningText}`, shorten(step.instructions ?? step.description, 400)]
      }),
    ))
  } else {
    parts.push(paragraph('This blueprint has no agent review steps.'))
  }

  if (options.includeEconomics) {
    const assumptions = options.creditAssumptions ?? DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS
    const projection = projectBlueprintCreditOutcomes(blueprint, assumptions)
    const monthlyHoursDelta = projection.monthlyHumanHoursFreed
    const capacityImpactText = monthlyHoursDelta >= 0
      ? `${monthlyHoursDelta.toFixed(1)} hrs freed`
      : `${Math.abs(monthlyHoursDelta).toFixed(1)} hrs additional effort required`
    const billingModeText = projection.assumptions.billingMode === 'payg' ? 'Pay-as-you-go' : 'Prepaid capacity pack'
    const creditPriceText = projection.assumptions.creditPriceUsd !== null
      ? `$${projection.assumptions.creditPriceUsd.toFixed(4)}`
      : 'Not configured (unknown)'
    const netSavingsText = projection.monthlyNetSavings.state === 'known'
      ? formatMoneyUsd(projection.monthlyNetSavings)
      : projection.monthlyNetSavings.reason
    parts.push(paragraph('Decision Lab Economics & Copilot Credit Projection (Optional)', 'Heading2'))
    parts.push(paragraph(
      'Projection notice: The figures below are modeled projections from stated assumptions, not measured tenant usage, invoice charges, or realized ROI.',
      'BoundaryBox',
    ))
    parts.push(table(
      'Stated simulation assumptions',
      'Assumptions used alongside the modeled Copilot Credit and ROI projection.',
      ['Assumption', 'Value'],
      [
        ['Monthly cases', projection.assumptions.monthlyCases.toLocaleString('en-US')],
        ['Billing mode', billingModeText],
        ['Read steps', accessLabel(projection.assumptions.readAccess, projection.assumptions.erpMcpToolCallsPerReadStep)],
        ['Action steps', accessLabel(projection.assumptions.actionAccess, projection.assumptions.erpMcpToolCallsPerActionStep)],
        ['USD per Copilot Credit', creditPriceText],
        ['Baseline manual minutes per case', `${projection.assumptions.baselineManualMinutesPerCase} min`],
        ['Human hourly rate', projection.assumptions.humanHourlyRateUsd !== null ? `$${projection.assumptions.humanHourlyRateUsd.toFixed(2)}/hr` : 'Not specified (capacity hours only)'],
        ['Outcome mix', `Normal ${(projection.assumptions.outcomeMix.normal * 100).toFixed(0)}% / Missing ${(projection.assumptions.outcomeMix.missing * 100).toFixed(0)}% / Rejected ${(projection.assumptions.outcomeMix.rejected * 100).toFixed(0)}% / Repeat ${(projection.assumptions.outcomeMix.repeat * 100).toFixed(0)}%`],
      ],
    ))
    parts.push(table(
      'Modeled Copilot Credit, ERP MCP, and ROI summary',
      'Projected monthly Copilot Credits, Dynamics 365 ERP MCP calls, spend, and capacity impact.',
      ['Metric', 'Modeled Projection'],
      [
        ['Weighted credits per case', projection.expectedCreditsPerCase.toFixed(2)],
        ['Monthly Copilot Credits', projection.monthlyCredits.toLocaleString('en-US')],
        ['Monthly Copilot Credit cost', projection.monthlyCreditCost.state === 'known' ? formatMoneyUsd(projection.monthlyCreditCost) : projection.monthlyCreditCost.reason],
        ['Monthly Dynamics 365 ERP MCP calls', projection.monthlyMcpToolCalls.toLocaleString('en-US')],
        ['Monthly human capacity impact', capacityImpactText],
        ['Projected monthly net savings', netSavingsText],
        ['Projected ROI', projection.modeledRoiPercent !== null ? `${projection.modeledRoiPercent.toFixed(0)}%` : 'Rate not supplied'],
      ],
    ))
  }

  if (options.includeDraftState) {
    const hasProcessContext = options.process !== undefined || options.workflows !== undefined
    const links = options.workflows ?? options.process?.workflows ?? []
    parts.push(paragraph('Copilot Studio Draft State (Optional)', 'Heading2'))
    if (!hasProcessContext) {
      parts.push(paragraph('Draft state unavailable: this blueprint was exported from an unbound template context without a linked process record.'))
    } else {
      if (options.process) {
        parts.push(paragraph(`Linked process: ${options.process.name} (${options.process.id} v${options.process.version}) | Owner: ${options.process.ownerRole}`))
      }
      if (links.length > 0) {
        parts.push(table(
          'Registered Copilot Studio drafts',
          'Copilot Studio draft links associated with this process, including verification state and verified service revision.',
          ['Workflow Name', 'Blueprint Version', 'Lifecycle', 'Verification', 'Service Revision', 'Linked At'],
          links.map(link => {
            const versionTag = link.blueprintVersion === blueprint.version
              ? ' (current)'
              : link.blueprintVersion > blueprint.version
                ? ' (newer blueprint version)'
                : ' (older blueprint version)'
            return [
              link.name,
              `v${link.blueprintVersion}${versionTag}`,
              link.lifecycle,
              link.verification,
              link.serviceRevision ?? 'Not recorded',
              link.linkedAt,
            ]
          }),
        ))
      } else {
        parts.push(paragraph('No Copilot Studio workflow draft is currently registered for this process.'))
      }
    }
  }

  parts.push(paragraph('Assumptions and Open Questions', 'Heading2'))
  for (const assumption of blueprint.assumptions) parts.push(bulletParagraph(assumption))

  parts.push(paragraph('Evidence Sources', 'Heading2'))
  blueprint.sources.forEach((source, index) => {
    parts.push(paragraph(`[${index + 1}] ${source.title}`, 'Heading3'))
    parts.push(paragraph(`ID: ${source.id} | Kind: ${source.kind} | Provenance: ${provenanceLabels[source.provenance]}${source.url ? ` | URL: ${source.url}` : ''}`))
    parts.push(paragraph(shorten(source.text, MAX_QUOTE)))
  })

  parts.push(paragraph('About This Report', 'Heading2'))
  parts.push(paragraph(
    `Generated ${options.generatedAt} by Process Blueprint Composer from blueprint ${blueprint.id} version ${blueprint.version}. It describes what the blueprint says and the sources linked to each step. It does not verify the sources, and it is not an approval, an audit, or a record that any step ran.`,
  ))

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${parts.join('\n    ')}
    <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>
  </w:body>
</w:document>`

  const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${xmlEscape(blueprint.name)} — Blueprint Report</dc:title>
  <dc:creator>Process Blueprint Composer</dc:creator>
  <dc:language>en-US</dc:language>
  <dcterms:created xsi:type="dcterms:W3CDTF">${xmlEscape(options.generatedAt)}</dcterms:created>
</cp:coreProperties>`

  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  zip.file('[Content_Types].xml', CONTENT_TYPES_XML)
  zip.file('_rels/.rels', ROOT_RELS_XML)
  zip.file('word/_rels/document.xml.rels', DOCUMENT_RELS_XML)
  zip.file('word/styles.xml', STYLES_XML)
  zip.file('word/document.xml', documentXml)
  zip.file('docProps/core.xml', coreXml)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
