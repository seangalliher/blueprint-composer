export function systemFor(entity) {
  if (entity.type === 'Acquisition') return 'Legacy ERP'
  if (entity.type === 'Joint venture') return 'Partner ERP'
  if (entity.type === 'Copy') return 'System unassigned'
  return 'Dynamics 365 Finance'
}
export function coreStatus(entity, snapshot, limit) {
  if (entity.type !== 'Subsidiary' || !snapshot)
    return 'No evidence for this target'
  return limit === entity.limit ? 'Matches sample setup' : 'Policy difference'
}
