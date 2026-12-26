import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS, formatMoneyUsd, projectBlueprintCreditOutcomes } from '../src/domain/credit-simulation'
import type { ManagedProcess } from '../src/domain/process-catalog'
import { buildBlueprintDocxReport } from '../src/domain/report-docx'
import { getSeedBlueprints } from '../src/domain/seeds'
import { extractDocxText } from './document-extract'

const GENERATED_AT = '2026-10-15T12:00:00.000Z'

describe('accessible Word DOCX blueprint report export (#51)', () => {
  it('exports a valid, accessible DOCX with real headings, table header rows, boundary text, and no optional sections by default', async () => {
    const blueprint = getSeedBlueprints()[0]
    const bytes = await buildBlueprintDocxReport(blueprint, { generatedAt: GENERATED_AT })
    expect(bytes.byteLength).toBeGreaterThan(500)

    // Verify raw OOXML structure: real Heading1/Heading2 styles, tblHeader, tblCaption, tblDescription, language.
    const zip = await JSZip.loadAsync(bytes)
    const documentXml = await zip.file('word/document.xml')!.async('string')
    const stylesXml = await zip.file('word/styles.xml')!.async('string')
    expect(stylesXml).toContain('w:styleId="Heading1"')
    expect(stylesXml).toContain('w:styleId="Heading2"')
    expect(stylesXml).toContain('w:outlineLvl w:val="0"')
    expect(stylesXml).toContain('w:lang w:val="en-US"')
    expect(documentXml).toContain('w:pStyle w:val="Heading1"')
    expect(documentXml).toContain('w:pStyle w:val="Heading2"')
    expect(documentXml).toContain('<w:tblHeader/>')
    expect(documentXml).toContain('<w:tblCaption ')
    expect(documentXml).toContain('<w:tblDescription ')
    expect(documentXml).toContain('</w:tblPr><w:tblGrid><w:gridCol ')
    expect(documentXml.indexOf('<w:tblBorders>')).toBeLessThan(documentXml.indexOf('<w:tblCaption '))
    expect(documentXml).toContain('w:header="720" w:footer="720" w:gutter="0"')
    expect(stylesXml).toContain('<w:pBdr><w:top w:val="single" w:sz="6" w:space="6" w:color="666666"/><w:left ')
    expect(stylesXml.indexOf('<w:left ', stylesXml.indexOf('<w:pBdr>'))).toBeLessThan(stylesXml.indexOf('<w:bottom ', stylesXml.indexOf('<w:pBdr>')))
    for (const match of stylesXml.matchAll(/<w:rPr>([\s\S]*?)<\/w:rPr>/g)) {
      const rPr = match[1]
      const colorIndex = rPr.indexOf('<w:color ')
      const szIndex = rPr.indexOf('<w:sz ')
      if (colorIndex !== -1 && szIndex !== -1) {
        expect(colorIndex).toBeLessThan(szIndex)
      }
    }

    // Round-trip through our own defensive DOCX extractor (proving macro-free, valid CRC, valid UTF-8 XML).
    const extracted = await extractDocxText(Buffer.from(bytes))
    expect(extracted.text).toContain(blueprint.name)
    expect(extracted.text).toContain('Review is not business approval')
    expect(extracted.text).toContain('Process Steps')
    expect(extracted.text).toContain('Evidence Sources')

    // Optional sections MUST be absent when not requested.
    expect(extracted.text).not.toContain('Decision Lab Economics & Copilot Credit Projection')
    expect(extracted.text).not.toContain('Copilot Studio Draft State')
  })

  it('includes Decision Lab economics matching projectBlueprintCreditOutcomes and verified Copilot Studio draft state when chosen', async () => {
    const blueprint = getSeedBlueprints()[1] // invoice-exception-triage
    const assumptions = {
      ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
      monthlyCases: 500,
      humanHourlyRateUsd: 75,
      actionAccess: 'connector' as const,
    }
    const expected = projectBlueprintCreditOutcomes(blueprint, assumptions)
    const processRecord: ManagedProcess = {
      id: `process-${blueprint.id}`,
      version: 2,
      name: blueprint.name,
      businessArea: 'Source to pay',
      ownerRole: 'AP Controller',
      blueprintId: blueprint.id,
      outcome: { description: 'Triage invoice exceptions', metric: 'Cycle time', direction: 'reduce' },
      bpc: blueprint.bpc,
      workflows: [{
        name: 'Invoice Exception Review Draft',
        url: 'https://copilotstudio.preview.microsoft.com/environments/11111111-1111-4111-8111-111111111111/flows/22222222-2222-4222-8222-222222222222',
        blueprintVersion: blueprint.version,
        linkedAt: GENERATED_AT,
        lifecycle: 'draft',
        verification: 'service-verified',
        serviceRevision: 'rev-42',
        ownedFieldsHash: 'a'.repeat(64),
      }],
    }

    const bytes = await buildBlueprintDocxReport(blueprint, {
      generatedAt: GENERATED_AT,
      includeEconomics: true,
      creditAssumptions: assumptions,
      includeDraftState: true,
      process: processRecord,
    })

    const extracted = await extractDocxText(Buffer.from(bytes))
    expect(extracted.text).toContain('Decision Lab Economics & Copilot Credit Projection')
    expect(extracted.text).toContain('not measured tenant usage')
    expect(extracted.text).toContain('Direct connector')
    expect(extracted.text).toContain('ERP MCP · 2 calls')
    expect(extracted.text).toContain(expected.monthlyCredits.toLocaleString('en-US'))
    expect(expected.monthlyCreditCost.state).toBe('known')
    expect(extracted.text).toContain(formatMoneyUsd(expected.monthlyCreditCost))
    expect(extracted.text).toContain('$75.00/hr')
    expect(extracted.text).toContain('Copilot Studio Draft State')
    expect(extracted.text).toContain('service-verified')
    expect(extracted.text).toContain('rev-42')
    expect(extracted.text).toContain('Invoice Exception Review Draft')
  })

  it('states the capacity from the minutes of each path before they are rounded, so that a month at a high volume has the right sign', async () => {
    const blueprint = getSeedBlueprints()[0]
    // The review takes 4.004 minutes, which is shown as 4 for a case, against a baseline of 4.002, a million times a month.
    const assumptions = { ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS, monthlyCases: 1_000_000, reviewMinutesPerApproval: 4.004, baselineManualMinutesPerCase: 4.002, outcomeMix: { normal: 1, missing: 0, rejected: 0, repeat: 0 } }
    const projection = projectBlueprintCreditOutcomes(blueprint, assumptions)
    expect(projection.expectedHumanMinutesPerCase).toBe(4)
    expect(projection.monthlyHumanHoursFreed).toBeLessThan(0)
    const bytes = await buildBlueprintDocxReport(blueprint, { generatedAt: GENERATED_AT, includeEconomics: true, creditAssumptions: assumptions })
    const extracted = await extractDocxText(Buffer.from(bytes))
    expect(extracted.text).toContain(`${Math.abs(projection.monthlyHumanHoursFreed).toFixed(1)} hrs additional effort required`)
    expect(extracted.text).not.toContain('hrs freed')
  })

  it('handles unknown credit pricing, negative capacity delta, unbound draft context, newer/older workflow versions, and XML 1.0 forbidden chars honestly', async () => {
    const base = getSeedBlueprints()[0]
    const blueprint = {
      ...base,
      version: 2,
      name: `Export\u0000Test\ufffe\uffff ${base.name}`,
    }

    // 1. Unknown credit price + negative capacity delta + unbound template draft state.
    const unboundBytes = await buildBlueprintDocxReport(blueprint, {
      generatedAt: GENERATED_AT,
      includeEconomics: true,
      creditAssumptions: {
        ...DEFAULT_CREDIT_SIMULATION_ASSUMPTIONS,
        creditPriceUsd: null,
        billingMode: 'payg',
        baselineManualMinutesPerCase: 0,
      },
      includeDraftState: true,
    })
    const unboundZip = await JSZip.loadAsync(unboundBytes)
    const unboundXml = await unboundZip.file('word/document.xml')!.async('string')
    expect(unboundXml).not.toContain('\ufffe')
    expect(unboundXml).not.toContain('\uffff')
    const unboundExtracted = await extractDocxText(Buffer.from(unboundBytes))
    expect(unboundExtracted.text).toContain('Not configured (unknown)')
    expect(unboundExtracted.text).not.toContain('PAYG default')
    expect(unboundExtracted.text).toContain('additional effort required')
    expect(unboundExtracted.text).toContain('Draft state unavailable')

    // 2. Linked workflows with both older (v1) and newer (v3) blueprint versions relative to exported v2.
    const versionedBytes = await buildBlueprintDocxReport(blueprint, {
      generatedAt: GENERATED_AT,
      includeDraftState: true,
      workflows: [
        {
          name: 'Older Draft',
          url: 'https://copilotstudio.preview.microsoft.com/environments/11111111-1111-4111-8111-111111111111/flows/22222222-2222-4222-8222-222222222221',
          blueprintVersion: 1,
          linkedAt: GENERATED_AT,
          lifecycle: 'draft',
          verification: 'service-verified',
        },
        {
          name: 'Newer Draft',
          url: 'https://copilotstudio.preview.microsoft.com/environments/11111111-1111-4111-8111-111111111111/flows/22222222-2222-4222-8222-222222222223',
          blueprintVersion: 3,
          linkedAt: GENERATED_AT,
          lifecycle: 'draft',
          verification: 'service-verified',
        },
      ],
    })
    const versionedExtracted = await extractDocxText(Buffer.from(versionedBytes))
    expect(versionedExtracted.text).toContain('v1 (older blueprint version)')
    expect(versionedExtracted.text).toContain('v3 (newer blueprint version)')
  })

  it('preserves explicitly selected retired model IDs and native-authoring blocker warnings when effectiveModel is null', async () => {
    const base = getSeedBlueprints().find(item => item.nodes.some(node => node.kind === 'agent'))!
    const blueprint = {
      ...base,
      nodes: base.nodes.map(node => node.kind === 'agent'
        ? { ...node, agentModel: { mode: 'selected' as const, complexity: 'auto' as const, modelId: 'gpt-5-chat' } }
        : node),
    }
    const bytes = await buildBlueprintDocxReport(blueprint, { generatedAt: '2026-12-01T12:00:00.000Z' })
    const extracted = await extractDocxText(Buffer.from(bytes))
    expect(extracted.text).toContain('gpt-5-chat')
    expect(extracted.text).toContain('Selected by the author')
    expect(extracted.text).toContain('Native authoring is blocked')
  })
})
