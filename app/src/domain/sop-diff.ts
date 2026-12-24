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
  return { rows, next, unlinked: next.filter((x) => !rows.some((r) => r.match === x)) }
}
