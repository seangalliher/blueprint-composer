import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { loadExcelJs } from './spreadsheet.js'
import type { Express } from 'express'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { recommend, type CatalogItem } from '../src/domain/catalog-design.js'
import { addReviewAgent } from '../src/domain/review-agents.js'
import { buildStudioDraftPlan } from '../src/domain/studio-draft.js'
import type { ManagedProcess } from '../src/domain/process-catalog.js'
import { parseRequirementDocument } from '../src/domain/blueprint.js'
import type { BlueprintStore } from './store.js'

const url = 'https://download.microsoft.com/download/1effd379-242f-42fe-898c-897d45a54092/Business%20Process%20Catalog%20NOV%202026.xlsx'
const verified = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex') === '98fc2688100afa6fa5f864d0f10161c94cf314352c59ba103cd93c05f309978d'

export async function catalogProcesses(bytes: Buffer) {
  if (!verified(bytes)) throw new Error('Unrecognized release')
  const ExcelJS = await loadExcelJs()
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(new Uint8Array(bytes).buffer)
  const rows: CatalogItem[] = []
  let parent = ''
  let area = ''
  let group = ''
  book.worksheets[0].eachRow(row => {
    const type = row.getCell(6).text
    const id = row.getCell(2).text.trim()
    const name = [7,8,9,10,11,12,13,14].map(i => row.getCell(i).text.trim()).find(Boolean) ?? ''
    if (type === 'End to end') area = name
    if (type === 'Process area') group = name
    if (type === 'Scenario' || type === 'Process') parent = ''
    if (/deprecated|retired/i.test(row.getCell(20).text)) return
    if (type === 'Process' && /^\d{2}\.\d{2}\.\d{3}\.\d{3}$/.test(id) && name && area) {
      rows.push({ id, name, area, group, products: row.getCell(31).text, scenarios: [], activities: [] })
    }
    const current = rows.at(-1)
    if (current && type === 'Scenario' && id.startsWith(current.id.slice(0,10)) && name) {
      parent = id + '.'
      current.scenarios.push(name)
      current.activities!.push([])
    }
    if (current && parent && type === 'System process' && id.startsWith(parent) && name) current.activities!.at(-1)!.push(name)
  })
  return rows
}

export function registerMicrosoftCatalog(app: Express, store: BlueprintStore, folder: string) {
  const path = join(folder, 'microsoft-bpc-2026-11.xlsx')
  let loading: ReturnType<typeof catalogProcesses> | undefined
  async function load() {
    let bytes = await readFile(path).catch(() => Buffer.alloc(0))
    if (!verified(bytes)) {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(45000) })
      if (!response.ok) throw new Error('Download unavailable')
      bytes = Buffer.from(await response.arrayBuffer())
      if (!verified(bytes)) throw new Error('Catalog release changed')
      await writeFile(path, bytes)
    }
    return catalogProcesses(bytes)
  }
  app.post('/api/bpc/load', async (_, res) => {
    try { loading ??= load(); return res.json(await loading) }
    catch { loading = undefined; return res.status(503).json({ message: 'Microsoft catalog unavailable. Check your connection or use a starter.' }) }
  })
  app.post('/api/bpc/start', async (req, res) => {
    const input = z.strictObject({ id: z.string(), owner: z.string().trim().min(1).max(160), separateEvidence: z.boolean().default(false), scenario: z.number().int().min(-1).default(-1), steps: z.string().trim().min(1).max(12000) }).safeParse(req.body)
    const item = input.success && loading && (await loading).find(x => x.id === input.data.id)
    if (!input.success || !item) return res.status(400).json({ message: 'Choose a loaded catalog process and provide steps and an owner.' })
    if (input.data.scenario >= item.scenarios.length) return res.status(400).json({ message: 'Unknown scenario.' })
    let design
    try { design = designProcess(item, input.data) }
    catch { return res.status(422).json({ message: 'Review your steps. Use one short instruction per line, up to 20 lines.' }) }
    store.saveEditedBlueprint(design.blueprint)
    return res.json(store.saveProcess(design.process))
  })
}

export function designProcess(item: CatalogItem, input: { steps: string; owner: string; scenario: number; separateEvidence?: boolean }) {
  const id = 'bpc-' + randomUUID()
  const bpc = { bpcRelease: '2026-11', bpcSequenceId: item.id, bpcAreaTitle: item.area, bpcAreaId: item.area.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/-$/, '') }
  const rec = recommend(item,input.scenario)
  const lines = input.steps.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)
  if (!lines.length || lines.length > 20 || lines.some(x=>x.length>500)) throw Error('Invalid scope')
  const source = lines.map((x,i) => (i+1) + '. ' + x).join('\n')
  const draft = parseRequirementDocument(item.name,source)
  if (draft.nodes.filter(n=>n.id.startsWith('step-')).length !== lines.length) throw Error('Check numbered steps')
  if (input.separateEvidence && lines.length < 2) throw Error('Add a second step for independent review')
  const intake = input.separateEvidence ? addReviewAgent(draft,{ afterNodeId:'step-1', purpose:'summarize-evidence' }) : undefined
  if (intake) {
    const triage = intake.blueprint.nodes.find(n=>n.id===intake.agentId)!
    triage.label = 'Evidence intake · ' + item.name
    triage.description = 'Index the supplied records for ' + rec.scope + ' and list missing evidence before analysis.'
    triage.instructions += ' Inventory the supplied ' + rec.evidence + '. Cite record references and list missing items without deciding the case.'
  }
  const { blueprint, agentId } = addReviewAgent(intake?.blueprint ?? draft,{ afterNodeId:'step-' + lines.length, purpose:'explain-exceptions' })
  blueprint.id = id
  blueprint.bpc = bpc
  blueprint.domain = item.area
  blueprint.summary = rec.scope + ' · ' + item.group
  if (rec.recipes.length) blueprint.sources.push({ id:'cookbook-options', kind:'policy', provenance:'synthetic', title:'Optional evidence recipes', text:rec.recipes.map(r=>r.slug).join('\n') })
  blueprint.sources.push({ id:'catalog-design', kind:'policy', provenance:'synthetic', title:'Proposed workflow · BPC ' + item.id,
    text:[rec.scope, rec.check, 'Suggested data connectors: ' + (rec.connectors.join(', ') || 'Confirm the source system'), 'Human review via Approvals, subject to setup.'].join('\n') })
  blueprint.assumptions.push('The catalog design proposes roles and connectors for review. No connector, approval or transaction is bound.')
  const agent = blueprint.nodes.find(n=>n.id===agentId)!
  agent.label = rec.agent + ' · ' + item.name
  agent.description = 'Use supplied evidence for ' + rec.scope + '. ' + rec.check + '. Cite references and list missing facts for ' + input.owner + '.'
  agent.instructions += ' ' + rec.check + ' using only the supplied case. Identify gaps in ' + rec.evidence + '.'
  agent.evidenceIds.push('catalog-design')
  const gate = blueprint.nodes.find(n=>n.id==='document-approval')!
  gate.label = 'Review ' + rec.approval
  gate.lane = input.owner
  gate.description = 'Approve the review brief or return it for correction. Rejection and timeout stop the workflow. No transaction is authorized.'
  gate.evidenceIds.push('catalog-design')
  const process: ManagedProcess = {id, blueprintId:id, version:1, name:item.name, businessArea:item.area, bpc, ownerRole:input.owner, workflows:[],
    outcome:{ description:'Resolve evidence gaps for ' + rec.scope, metric:'Time to a reviewed recommendation', direction:'reduce' } }
  buildStudioDraftPlan(process,blueprint,{ pinModels:false })
  return { process, blueprint }
}
