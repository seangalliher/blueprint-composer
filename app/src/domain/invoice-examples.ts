import { generateExamples } from '../../skills/composer-invoice-samples/scripts/examples'
export * from '../../skills/composer-invoice-samples/scripts/examples'

// Only accept complete outputs of the bundled generator. Compare against the
// regenerated tree, so unknown fields and free text cannot reach the workspace.
function same(value:unknown, expected:unknown):boolean {
  if (value === expected) return true
  if (!expected || typeof expected !== 'object' || !value || typeof value !== 'object') return false
  if (Array.isArray(expected) !== Array.isArray(value)) return false
  return Object.keys(value).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key,part]) => Object.hasOwn(value,key) && same((value as Record<string,unknown>)[key],part))
}
export function readExamples(text:string) {
  if (text.length>64000) throw Error('Example file is too large')
  const candidate = JSON.parse(text)
  const generated = generateExamples(candidate.config)
  if (!same(candidate,generated)) throw Error('Expected an unchanged example file')
  return generated
}
