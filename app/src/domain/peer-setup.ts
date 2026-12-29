import { ledgerTime } from './ledger-evidence'
import { compareSetup, coreFoundation, validId } from './core-foundation'
import type { CompanyView, Proposal } from './company-design'
import { settingUsage } from './setup-plan'

export function snapshot(company: { id: string; entity: string }, proposal?: Proposal) {
  const draft = proposal?.draft,
    core = draft?.core
  if (
    !proposal ||
    proposal.company !== company.id ||
    !company.entity.trim() ||
    draft?.environment !== 'Dynamics 365' ||
    !core ||
    core.mode !== 'Existing company' ||
    core.entity !== company.entity ||
    !validId(core.environmentId) ||
    !coreFoundation.safeParse(core).success
  )
    return
  const fields = compareSetup(company.entity, draft, core)
    .filter((row) => row.key !== 'entity')
    .map((row) => {
      const entry = core.observation?.values[row.key]
      const manual = entry === null || entry?.trim() ? core.observation : undefined
      const imported = row.supplied ? core.ledgerImport : undefined
      const sources = [
        manual && manual.source + ' · ' + manual.date,
        imported && ledgerTime(imported) + ' · Imported ' + imported.importedAt + ' · ' + imported.host,
      ].filter(Boolean)
      const gap =
        row.status === 'Conflicting sources'
          ? 'Conflicting sources'
          : imported && Date.parse(imported.importedAt) > Date.now()
            ? 'Check import date'
            : imported && !imported.readAt && !manual
              ? 'Ledger read time unknown'
              : entry === null
                ? 'Reported absent'
                : !row.actual
                  ? 'Unknown'
                  : ''
      return { key: row.key, label: row.label, sources, gap, value: gap ? '' : (row.actual ?? '') }
    })
  return {
    id: company.id,
    entity: company.entity,
    environment: core.environmentId.toLowerCase(),
    version: proposal.version,
    reviewed: proposal.reviewed,
    fields,
  }
}

export function peerSetup(view: CompanyView) {
  const saved = view.history[0]
  const record = snapshot(view.current.company, saved)
  if (!record) return
  const usage = settingUsage(view.current.processes, saved.draft.requirements, view.linkedRequirements)
  return { ...record, usage }
}

type RecordView = NonNullable<ReturnType<typeof snapshot>>
export function comparePeers(a: RecordView, b: RecordView) {
  const same = a.environment === b.environment
  if (a.id === b.id || (same && a.entity.trim().toUpperCase() === b.entity.trim().toUpperCase())) return
  const rows = a.fields.map((left, i) => {
    const right = b.fields[i]
    const available = !!left.value && !!right.value
    const codes = left.key === 'currency' ? /^[A-Z]{3}$/ : left.key === 'country' ? /^[A-Z]{2,3}$/ : undefined
    const direct =
      codes?.test(left.value) && codes.test(right.value) && left.value.length === right.value.length
    const equal = left.value === right.value
    const mapping = available && !direct
    const result = !available
      ? 'Insufficient evidence'
      : direct
        ? equal
          ? 'Same code'
          : 'Different codes'
        : equal
          ? 'Same text'
          : 'Different text'
    return { left, right, mapping, result, available }
  })
  return { same, rows, coverage: rows.filter((r) => r.available).length }
}
