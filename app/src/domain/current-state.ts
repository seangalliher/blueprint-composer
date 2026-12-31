import { z } from 'zod'
import { observedStart } from './observed-start'

const id = z.int().positive().max(200)
const predecessor = z.object({
  id, states:z.array(z.enum(['Succeeded','Failed','TimedOut','Skipped'])).min(1).max(4),
}).strict()
const step = z.strictObject({
  id,
  label:z.string().min(1).max(120),
  role:z.enum(['Decision','Choice','For each','Repeat until','Group','Action','Connector','Child workflow','Wait','End','Other','Inline agent','Agent call','Agent call and wait','Finance read','ERP MCP']),
  parent:id.optional(),
  branch:z.string().regex(/^(Yes|No|Case [1-9][0-9]*|Default|Inside)$/).optional(),
  after:z.array(predecessor).max(199),
})
export const currentState = z.strictObject({
  workflowId:z.guid(), environmentId:z.guid(), start:observedStart,
  steps:z.array(step).min(1).max(200),
}).refine(({steps})=>{
  const seen=new Map<number,z.infer<typeof step>>()
  let edges=0
  for(const row of steps) {
    if(seen.has(row.id) || !!row.parent!==!!row.branch || (row.parent && !seen.has(row.parent)))return false
    edges+=row.after.length
    if(edges>1000 || new Set(row.after.map(p=>p.id)).size!==row.after.length)return false
    for(const p of row.after) {
      const previous=seen.get(p.id)
      if(!previous || previous.parent!==row.parent || previous.branch!==row.branch)return false
    }
    seen.set(row.id,row)
  }
  return true
},'Invalid workflow path')
export type CurrentState = z.infer<typeof currentState>
