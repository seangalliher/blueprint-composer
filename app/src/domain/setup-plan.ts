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
  // The checklist is in prerequisite order. Keep one shortest explanation
  // per ancestor, including shared dependencies reached down two branches.
  const paths = new Map<Setting, Map<Setting, string[]>>()
  const steps = checklist.map(({ key, requires, shared }) => {
    const row = byKey.get(key)!
    const ancestors = new Map<Setting, string[]>()
    for (const parent of requires) {
      ancestors.set(parent, [byKey.get(parent)!.label, row.label])
      for (const [ancestor, chain] of paths.get(parent)!) {
        if ((ancestors.get(ancestor)?.length ?? Infinity) > chain.length + 1)
          ancestors.set(ancestor, [...chain, row.label])
      }
    }
    paths.set(key, ancestors)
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
      key,
      ancestors,
      reusable,
      definitionVersion: ['organization', 'structures', 'payables'].includes(key) ? 2 : 1,
      label: row.label,
      shared: !!shared,
      waiting,
      action,
      status: blocked ? 'Unverified' : row.status,
    }
  })
  const traced = steps.map(step => ({
    ...step,
    firstChecks: blocked ? [] : steps.flatMap(source => {
      const chain = step.ancestors.get(source.key)
      if (!chain || source.reusable || source.waiting.length) return []
      const { target, actual } = byKey.get(source.key)!
      return [{ chain, action: source.action, status: source.status, target, actual }]
    }),
  }))
  return { blocked, conflicts, steps: traced, canDeploy: false as const }
}
