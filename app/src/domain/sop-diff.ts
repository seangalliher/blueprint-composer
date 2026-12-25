import { parseRequirementDocument } from './blueprint'
import type { Blueprint } from './contracts'

export function storedProcedure(b: Blueprint) {
  return b.sources.find(
    (s) => s.id === 'requirement-document' && s.kind === 'requirement' && s.provenance === 'user',
  )
}
export function instructions(b: Blueprint) {
  return b.nodes
    .filter((n) => /^step-\d+$/.test(n.id))
    .map((n) => {
      const ref = b.sources.find((s) => s.id === n.evidenceIds[0] && /^requirement-line-\d+$/.test(s.id))
      return { id: n.id, action: n.label, role: n.lane, line: ref?.title, quote: ref?.text }
    })
}
export type Instruction = ReturnType<typeof instructions>[number]
export function compareProcedure(local: Blueprint, incoming?: Blueprint, supplied?: Blueprint) {
  const saved = storedProcedure(supplied ?? local)
  if (!saved) throw Error('No saved procedure.')
  const baseline = instructions(parseRequirementDocument(saved.title, saved.text, saved.structure))
  const next = incoming ? instructions(incoming) : baseline
  if (!baseline.length || !next.length)
    throw Error(
      'Use a procedure with numbered steps, bullets or a step table. Check unstructured passages separately.',
    )
  const key = (s: Instruction) => JSON.stringify([s.action, s.role])
  const current = instructions(local)
  const rows = baseline.map((old, i) => {
    const candidates = next.filter((x) => key(x) === key(old))
    const match = !incoming
      ? old
      : candidates.length === 1 &&
          baseline.filter((x) => key(x) === key(old)).length === 1 &&
          !/^Review source requirement on line /.test(old.action)
        ? candidates[0]
        : undefined
    const design = supplied
      ? baseline.filter((x) => x.action === old.action).length === 1 &&
        current.filter((x) => x.action === old.action).length === 1 &&
        !/^Review source requirement on line /.test(old.action)
        ? current.find((x) => x.action === old.action)
        : undefined
      : current.find((x) => x.id === old.id && x.quote === old.quote && x.quote !== undefined)
    return {
      old,
      design,
      localChange: !design || key(design) !== key(old),
      match,
      moved: !!match && next.indexOf(match) !== i,
    }
  })
  // Editor insertions have UUIDs, not the parser's numbered source IDs.
  // Include ambiguous or detached numbered steps too. A matching label or
  // an excerpt attached to a new task does not make it a source instruction.
  const paired = new Set(rows.map(r => r.design?.id))
  const boilerplate = new Set(['document-start', 'document-approval', 'document-end', 'document-revise'])
  const names = new Map(local.nodes.map(n => [n.id, n.label]))
  const unmatched = local.nodes.filter(n => !boilerplate.has(n.id) && !paired.has(n.id))
    .map(n => ({
      id:n.id, action:n.label, role:n.lane, kind:n.kind,
      follows:local.edges.filter(e => e.to===n.id).map(e => ({
        step:names.get(e.from) ?? 'Unknown step', branch:e.label,
      })),
      precedes:local.edges.filter(e => e.from===n.id).map(e => names.get(e.to) ?? 'Unknown step'),
    }))
  return { rows, next, unmatched, unlinked: next.filter((x) => !rows.some((r) => r.match === x)) }
}
