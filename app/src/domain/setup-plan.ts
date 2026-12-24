import { entityConflicts, type CompanyView, type Design } from './company-design'
import {
  compareSetup,
  coreFoundation,
  emptyFoundation,
  type Setting,
} from './core-foundation'

const checklist: { key: Setting; requires: Setting[]; shared?: boolean }[] = [
  { key: 'entity', requires: [] },
  { key: 'country', requires: [] },
  { key: 'organization', requires: ['entity', 'country'] },
  { key: 'currency', requires: ['country'] },
  { key: 'calendar', requires: [], shared: true },
  { key: 'ledger', requires: [], shared: true },
  { key: 'dimensions', requires: ['ledger'], shared: true },
  { key: 'structures', requires: ['dimensions', 'ledger'], shared: true },
  { key: 'companyLedger', requires: ['entity', 'currency', 'calendar', 'ledger', 'structures'] },
  { key: 'procurement', requires: ['organization', 'structures'] },
  { key: 'payables', requires: ['companyLedger'] },
  { key: 'matching', requires: ['payables', 'procurement'] },
  { key: 'tolerance', requires: ['matching'] },
]
export function setupPlan(
  entity: string,
  draft: Design,
  scope?: Pick<CompanyView, 'duplicate' | 'peers'>,
) {
  if (draft.environment !== 'Dynamics 365') return null
  const core = draft.core ?? emptyFoundation(entity)
  const conflicts = entity && scope?.duplicate ? entityConflicts(draft, scope.peers) : []
  const blocked =
    conflicts.length > 0 ||
    !entity ||
    entity !== core.entity ||
    !core.environmentId ||
    !coreFoundation.safeParse(core).success
  const rows = compareSetup(entity, draft, core)
  const byKey = new Map(rows.map((row) => [row.key, row]))
  const satisfied = new Set<Setting>()
  const steps = checklist.map(({ key, requires, shared }) => {
    const row = byKey.get(key)!
    const waiting = requires
      .filter((k) => !satisfied.has(k))
      .map((k) => byKey.get(k)!.label)
    const reusable =
      !blocked && !waiting.length && row.status === 'Matches entry'
    if (reusable) satisfied.add(key)
    const action = blocked
      ? 'Confirm target and evidence'
      : row.status === 'Conflicting sources'
        ? 'Resolve conflicting sources'
        : row.status === 'Matches import'
          ? 'Confirm in Finance'
      : !row.target
        ? 'Define target'
        : row.status === 'Different'
          ? 'Resolve difference'
          : row.status === 'Reported absent'
            ? 'Plan missing setup'
            : waiting.length
              ? 'Review prerequisites'
              : reusable
                ? 'Review for reuse'
                : core.mode === 'New company'
                  ? 'Plan manual setup'
                  : 'Collect evidence'
    return {
      id: 'foundation.' + key,
      definitionVersion: ['organization', 'structures', 'payables'].includes(key) ? 2 : 1,
      label: row.label,
      shared: !!shared,
      waiting,
      action,
      status: blocked ? 'Unverified' : row.status,
    }
  })
  return { blocked, conflicts, steps, canDeploy: false as const }
}
