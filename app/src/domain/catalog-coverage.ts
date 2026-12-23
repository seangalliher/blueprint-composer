import type { Blueprint } from './contracts'
import type { ManagedProcess } from './process-catalog'

export const workbook =
  'https://download.microsoft.com/download/1effd379-242f-42fe-898c-897d45a54092/Business%20Process%20Catalog%20NOV%202026.xlsx'
export const catalogRelease = '2026-11'
export const mappings = [
  {
    id: '75.50.020.000',
    seed: 'invoice-exception-triage',
    title: 'Vendor invoice exceptions',
    area: 'Source to pay',
    role: 'Accounts payable',
    agent: 'Explain invoice discrepancies',
    skill: 'Three-way invoice match',
    app: 'Invoice review desk',
    flows: ['Gather invoice evidence', 'Review discrepancies'],
    inputs: 'Invoice lines, purchase orders, receipts and tolerance policy',
    related: ['75.40.010.000'],
  },
  {
    id: '70.60.070.000',
    seed: 'quality-hold-recovery',
    title: 'Quality hold recovery',
    area: 'Plan to produce',
    role: 'Quality and finance',
    agent: 'Trace affected commitments and explain recovery options',
    skill: 'Lot trace and supply allocation',
    app: 'Quality incident review',
    flows: ['Trace affected orders', 'Approve a recovery plan'],
    inputs: 'Held batch, inventory dimensions, affected commitments and spending limits',
    related: ['70.60.040.000', '60.50.050.000'],
  },
]
export function coverage(blueprints: Blueprint[], processes: ManagedProcess[]) {
  const linked = new Map<string, ManagedProcess[]>()
  for (const p of processes) linked.set(p.blueprintId, [...(linked.get(p.blueprintId) ?? []), p])
  const entries = new Map<string, Blueprint[]>()
  for (const b of blueprints) {
    const id = b.bpc?.bpcSequenceId
    if (id && b.bpc?.bpcRelease === catalogRelease) entries.set(id, [...(entries.get(id) ?? []), b])
  }
  return (id: string) => {
    const match = mappings.find((m) => m.id === id)
    const designs = entries.get(id) ?? []
    const reviewed = designs.filter((b) => b.reviewStatus === 'reviewed')
    const drafts = designs.length - reviewed.length
    const records = designs.flatMap((b) => linked.get(b.id) ?? [])
    const status =
      [
        match ? 'Curated starter' : '',
        reviewed.length ? reviewed.length + ' reviewed' : '',
        drafts ? drafts + ' draft' + (drafts === 1 ? '' : 's') : '',
      ]
        .filter(Boolean)
        .join(' · ') || 'No coverage'
    return { match, designs, records, status }
  }
}
