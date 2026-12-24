import type { EvidenceSource, ProcessNode } from './contracts'

// A reviewed table describes the planned work. It cannot authorize an action.
// An inserted agent can inherit the preceding step's evidence, not its role.
export function procedureCategory(
  node: ProcessNode,
  sources: ReadonlyMap<string, EvidenceSource>,
) {
  if ((node.kind !== 'rule' && node.kind !== 'approval') || !node.evidenceIds.includes('local-parser-policy'))
    return
  const evidence = node.evidenceIds
    .map((key) => sources.get(key))
    .find((s) => s && s.id !== 'local-parser-policy' && s.text.trim())
  return evidence?.text.match(/^\| \d+ \| (Approval|Rule|Task) \| /)?.[1]
}
