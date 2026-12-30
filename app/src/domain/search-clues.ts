import { z } from 'zod'

// Disconnected fixture for AD-0077. No client, file input or live permission path.
// Accept only the two authored excerpts so no provider text becomes UI or evidence.
const media='application/vnd.ms-workiq.retrieval'
const source='https://example.invalid/sites/finance/procedure'
const excerpt=[
  'Ask Accounts payable to review invoice A.',
  'For invoice A, prepare a note after review.',
] as const
const hit=z.strictObject({
  id:z.enum(['first','second']),resourceId:z.literal('sample-procedure'),
  webUrl:z.literal(source),entityType:z.literal('Files'),contentProtection:z.literal('allowed'),
  markdown:z.enum(excerpt),
})
const response=z.strictObject({
  content:z.tuple([]),
  structuredContent:z.strictObject({
    [media]:z.strictObject({results:z.array(hit).max(2),resultCount:z.int().min(0).max(2)}),
  }),
})
const approval=z.strictObject({
  provider:z.literal('Synthetic Work IQ'),schema:z.literal('fixture-1'),tool:z.literal('retrieve'),
  organizationApproved:z.literal(true),sourceAllowed:z.literal(true),retention:z.literal('memory only'),
  strategy:z.literal('grounding'),source:z.literal(source),purpose:z.literal('Ask about the review gap'),
  user:z.literal('sample-reader'),company:z.literal('sample-west'),invoice:z.literal('A'),
  tenant:z.literal('example.invalid'),window:z.literal('sample-batch'),minimized:z.literal(true),
})

export function syntheticSearch() {
  const scope=approval.parse({
    provider:'Synthetic Work IQ',schema:'fixture-1',tool:'retrieve',strategy:'grounding',
    organizationApproved:true,sourceAllowed:true,retention:'memory only',source,
    purpose:'Ask about the review gap',user:'sample-reader',company:'sample-west',invoice:'A',
    tenant:'example.invalid',window:'sample-batch',minimized:true,
  })
  const results=excerpt.map((markdown,index)=>({
    id:index?'second':'first',resourceId:'sample-procedure',webUrl:source,
    entityType:'Files',contentProtection:'allowed',markdown,
  }))
  return {scope,reply:{content:[],structuredContent:{[media]:{results,resultCount:results.length}}}}
}

export function assessClues(before:unknown,after:unknown,reply:unknown) {
  if(!approval.safeParse(before).success || !approval.safeParse(after).success)return
  const parsed=response.safeParse(reply)
  if(!parsed.success)return
  const {results,resultCount}=parsed.data.structuredContent[media]
  if(resultCount!==results.length || new Set(results.map(r=>r.id)).size!==resultCount)return
  const sources=new Set(results.map(r=>r.resourceId))
  return {
    hits:resultCount,sources:sources.size,
    question:resultCount?'Did Accounts payable review invoice A outside Studio? Where was the decision recorded?':undefined,
  }
}
