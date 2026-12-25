import { z } from 'zod'
import { illustrative, inputs, levers } from './process-comparison.js'

const key=z.enum(levers as [keyof typeof inputs,...(keyof typeof inputs)[]])
const token=z.string().min(1).max(500)
const revision=z.number().int().positive()
export const comparisonInput=z.strictObject({
  model:z.literal(1),
  companyId:token,
  processId:token,
  processVersion:revision,
  blueprintId:token,
  blueprintVersion:revision,
  name:z.string().trim().min(1).max(80).regex(/^[^\p{Cc}]+$/u),
  estimates:z.record(key,z.number().finite().nonnegative()),
  edited:z.array(key).max(levers.length),
})
export const savedComparison=comparisonInput.extend({
  id:z.uuid(),
  savedAt:z.iso.datetime(),
})
export type ComparisonInput=z.infer<typeof comparisonInput>
export type SavedComparison=z.infer<typeof savedComparison>

export function validEstimates({estimates,edited}:ComparisonInput) {
  return new Set(edited).size===edited.length && Number.isInteger(estimates.cases) &&
    estimates.cases>=1 && levers.every(k=>estimates[k]<=inputs[k][2] &&
      (edited.includes(k)||estimates[k]===illustrative[k]))
}
