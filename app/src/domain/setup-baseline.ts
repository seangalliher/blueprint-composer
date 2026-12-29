import { z } from 'zod'
import { compareSetup, coreFoundation, validId } from './core-foundation'
import type { Design, Proposal, CompanyView } from './company-design'

type Scope = Pick<CompanyView['current']['company'], 'id' | 'entity'>

export function eligibleBaseline(company: Scope, draft: Design, base: Proposal) {
  const before = base.draft.core,
    now = draft.core
  return !!(
    base.reviewed &&
    base.company === company.id &&
    company.entity &&
    draft.environment === 'Dynamics 365' &&
    base.draft.environment === 'Dynamics 365' &&
    now &&
    before &&
    now.mode === 'Existing company' &&
    validId(now.environmentId) &&
    before.entity === company.entity &&
    now.entity === company.entity &&
    before.environmentId.toLowerCase() === now.environmentId.toLowerCase() &&
    coreFoundation.safeParse(before).success &&
    coreFoundation.safeParse(now).success &&
    Number.isFinite(Date.parse(base.date))
  )
}

const label=z.string().trim().min(1).max(160).regex(/^[^\p{Cc}\p{Cf}]+$/u)
export const baselineDecision=z.strictObject({
  company:z.uuid(), entity:label, environment:z.guid(),
  version:z.int().positive(), fingerprint:z.string().length(64),
  baseline:z.int().positive(), previous:z.int().nonnegative(),
  approver:label, reference:label, effective:z.iso.date(), confirmed:z.literal(true),
})
export type Approval=z.infer<typeof baselineDecision> & {recorded:string}
export type Register={entries:Approval[];active?:Proposal}

export function baselineReport(company: Scope, draft: Design, base: Proposal, effective?:string) {
  const current = draft.core
  if (!eligibleBaseline(company, draft, base) || !current || !base.draft.core) return
  const targets = compareSetup(company.entity, base.draft, base.draft.core)
  return compareSetup(company.entity, draft, current).map((row, index) => {
    const expected = targets[index].target
    const entry = current.observation?.values[row.key]
    const manual = entry === null || entry?.trim() ? current.observation : undefined
    const imported = row.supplied ? current.ledgerImport : undefined
    const changed = expected !== row.target
    const cutoff = Math.max(Date.parse(base.date), effective ? Date.parse(effective) : 0)
    const day = new Date(cutoff).toISOString().slice(0, 10)
    const recentEntry = manual && manual.date >= day
    const recentRead = imported?.readAt && Date.parse(imported.readAt) >= cutoff
    function classify() {
      if (row.status === 'Conflicting sources') return 'Conflicting evidence'
      if (!expected) return 'No baseline value'
      if (imported && Date.parse(imported.importedAt) > Date.now()) return 'Check import date'
      if (!recentEntry && !recentRead) {
        if (manual || imported?.readAt) return cutoff > Date.parse(base.date) ? 'Evidence predates effective date' : 'Evidence predates review'
        if (imported) return 'Ledger read time unknown'
      }
      if (entry === null) return 'Reported absent · verify'
      if (!row.actual) return 'Unknown'
      if (row.actual === expected) return changed ? 'Design change only' : 'Matches baseline'
      if (!changed) return 'Possible drift'
      return row.target === row.actual ? 'Matches changed design' : 'Competing changes'
    }
    const finding = classify()
    const comparable = [
      'Matches baseline',
      'Design change only',
      'Possible drift',
      'Matches changed design',
      'Competing changes',
    ].includes(finding)
    return {
      key: row.key,
      label: row.label,
      expected,
      target: row.target,
      changed,
      finding,
      comparable,
      manual: manual && { value: entry, date: manual.date, source: manual.source },
      imported: imported && { value: row.supplied, date: imported.importedAt, readAt: imported.readAt, host: imported.host },
    }
  })
}
