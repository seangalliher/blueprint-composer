import { z } from 'zod'
import { observedStart } from './observed-start'

const id = z.int().positive().max(200)
const predecessor = z.object({
  id, states:z.array(z.enum(['Succeeded','Failed','TimedOut','Skipped'])).min(1).max(4),
}).strict()
const step = z.strictObject({
  id,
  label:z.string().min(1).max(120),
  role:z.enum(['Decision','Choice','For each','Repeat until','Group','Action','Connector','Child workflow','Wait','End','Other','Inline agent','Finance read','ERP MCP']),
  parent:id.optional(),
  branch:z.string().regex(/^(Yes|No|Case [1-9][0-9]*|Default|Inside)$/).optional(),
  after:z.array(predecessor).max(199),
})
export const currentState = z.strictObject({
  workflowId:z.guid(), environmentId:z.guid(), start:observedStart,
  steps:z.array(step).min(1).max(200),
})
export type CurrentState = z.infer<typeof currentState>
