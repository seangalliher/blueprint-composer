import type { Blueprint } from '../domain/contracts'
import { initialProcessCatalog, type ManagedProcess, type WorkflowLink } from '../domain/process-catalog'
import { getSeedBlueprints } from '../domain/seeds'

export function organizationRecords(records: ManagedProcess[], blueprints: Blueprint[]) {
  const seeds = initialProcessCatalog(blueprints)
  return records.filter(p => !seeds.some(s => s.id === p.id && p.version === 1 && !p.workflows.length &&
    p.name === s.name && p.ownerRole === s.ownerRole && p.businessArea === s.businessArea &&
    p.blueprintId === s.blueprintId && blueprints.some(b => b.id === p.blueprintId && b.version === 1 && b.generator === 'curated')))
}

export function sampleLink(name: string, version: number, index: number, published = false): WorkflowLink {
  return { name, lifecycle: published ? 'published' : 'draft', verification: 'user-linked',
    linkedAt: new Date().toISOString(), blueprintVersion: version,
    url: 'https://copilotstudio.microsoft.com/environments/00000000-0000-4000-8000-000000000000/flows/00000000-0000-4000-8000-' + String(index).padStart(12, '0') }
}

export function sampleOrganization() {
  const blueprints = getSeedBlueprints()
  const processes = initialProcessCatalog(blueprints)
  const invoice = processes.find(p => p.blueprintId === 'invoice-exception-triage')!
  invoice.name = 'Vendor invoice exceptions'
  invoice.workflows = [sampleLink('Review invoice discrepancies', 1, 1, true)]
  for (const b of blueprints.slice(3)) {
    const area = b.bpc?.bpcAreaTitle
    if (!area || !['Order to cash', 'Source to pay', 'Record to report', 'Plan to produce', 'Hire to retire'].includes(area)) continue
    processes.push({ id: 'sample-' + b.id, name: b.name, version: 1, businessArea: area,
      blueprintId: b.id, ownerRole: b.nodes.find(n => n.kind === 'approval')?.lane ?? area + ' team',
      outcome: { description: b.summary.slice(0, 490), metric: 'Minutes per review', direction: 'reduce' },
      workflows: [sampleLink(b.name + ' review', b.version, processes.length + 1, processes.length % 2 === 0)] })
  }
  for (const [base, name, ownerRole] of [
    [invoice, 'Freight invoice exceptions', 'Logistics controller'],
    [processes[0], 'Supplier quality holds', 'Supplier quality lead'],
    [processes[3], 'Export credit holds', 'International credit manager'],
  ] as const) {
    processes.push({ ...base, id: base.id + '-regional', name, ownerRole, workflows: [] })
  }
  return { processes, blueprints }
}

export function summarizeAreas(records: ManagedProcess[]) {
  return [...new Set(records.map(r => r.businessArea))].map(name => {
    const rows = records.filter(r => r.businessArea === name)
    return { name, rows, workflows: rows.flatMap(p => p.workflows).length,
      published: rows.filter(r => r.workflows.some(w => w.lifecycle === 'published')).length,
      uncovered: rows.filter(r => !r.workflows.length).length }
  }).sort((a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name))
}

export function invoiceRehearsal(priorNote: boolean, ordered: number, received: number) {
  if (priorNote) return { title: 'Duplicate note prevented', detail: 'An existing resolution note was found. The agent and approval step were skipped.' }
  if (!Number.isFinite(ordered) || !Number.isFinite(received) || ordered <= 0 || received < 0 || received > ordered) return { title: 'Check the quantities', detail: 'Use a positive order quantity and a receipt between zero and the order quantity.' }
  if (ordered > received) return { title: 'AP review needed', detail: 'The receipt is short by ' + (ordered - received) + ' units. Ask Receiving to confirm delivery before AP decides.' }
  return { title: 'Receipt matched', detail: 'The quantities agree. Continue the other invoice controls before any payment decision.' }
}
