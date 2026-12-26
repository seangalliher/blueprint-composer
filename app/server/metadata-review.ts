import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'

// No transport or production allow-list. A future integration must supply its
// own trusted review, independent of the descriptor provided by the server.
const key=z.string().min(1).max(200).refine(v=>v===v.trim() && !/[\p{Cc}]/u.test(v))
const provider=z.enum(['Dataverse','ERP','FinOpsConnector'])
const descriptor=z.strictObject({
  provider,server:key,version:key,tool:key,inputShape:key,outputShape:key,
})
const scope=z.strictObject({
  tenant:key,principal:key,workspace:key,environment:key,company:key,process:key,
  revision:z.int().positive(),step:key,request:z.uuid(),
})
const logical=z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_.]{0,159}$/)
const identity=z.strictObject({id:logical,kind:z.enum(['table','app','entity'])})
const permit=z.strictObject({
  target:scope,contract:descriptor,purpose:z.literal('metadata'),
  issued:z.iso.datetime(),expires:z.iso.datetime(),
  selection:identity.optional(),
})
const status=z.strictObject({target:scope,contract:descriptor,permitted:z.boolean()})
const row=identity.extend({label:key})
const page=z.strictObject({
  request:z.uuid(),cursor:key.nullable(),next:key.nullable(),truncated:z.boolean(),
  items:z.array(row).max(100),
})
type Permit=z.infer<typeof permit>
type Candidate=z.infer<typeof row>
const allowed={
  Dataverse:['search','describe'],
  ERP:['data_find_entity_type','data_get_entity_metadata'],
  FinOpsConnector:['GetTables'],
}

function ready(review:Permit,current:unknown,now:number) {
  const check=status.safeParse(current)
  return check.success && check.data.permitted &&
    isDeepStrictEqual(review.target,check.data.target) &&
    isDeepStrictEqual(review.contract,check.data.contract) &&
    Date.parse(review.issued)<=now && now<Date.parse(review.expires)
}

export function beginMetadataReview(trusted:unknown,current:unknown,now:number) {
  const result=permit.safeParse(trusted)
  if(!result.success || !Number.isSafeInteger(now) || !ready(result.data,current,now))return
  const {contract,target,selection,issued,expires}=result.data
  const {provider,tool}=contract
  if(!allowed[provider].includes(tool))return
  const single=tool==='describe' || tool==='data_get_entity_metadata'
  if(single!==!!selection || (selection && (provider==='ERP')!==(selection.kind==='entity')))return

  const rows=new Map<string,Candidate>()
  const seen=new Set<string>()
  let cursor:string|null=null
  let closed=false
  const stop=()=>{
    closed=true
    rows.clear()
    return {state:'unavailable' as const}
  }
  return {
    accept(raw:unknown,latest:unknown,at:number) {
      if(closed || !Number.isSafeInteger(at) || at<now || !ready(result.data,latest,at))return stop()
      now=at
      const parsed=page.safeParse(raw)
      if(!parsed.success)return stop()
      const {data}=parsed
      if(data.request!==target.request || cursor!==data.cursor || (data.next && seen.has(data.next)))return stop()
      if(selection && (data.next || data.items.length!==1 || data.items[0].id!==selection.id ||
        data.items[0].kind!==selection.kind))return stop()
      for(const item of data.items) {
        if(provider==='Dataverse' ? item.kind==='entity' : item.kind!=='entity')return stop()
        const id=item.kind+'/'+item.id
        const prior=rows.get(id)
        if(prior && !isDeepStrictEqual(prior,item))return stop()
        rows.set(id,item)
      }
      if(data.next && !data.truncated && seen.size<9) {
        seen.add(data.next)
        cursor=data.next
        return {state:'more' as const,cursor}
      }
      closed=true
      const partial=data.truncated || !!data.next
      return {state:partial?'partial' as const:'review' as const,
        source:{provider,tool,version:contract.version,issued,expires,checkedAt:new Date(at).toISOString()},
        candidates:[...rows.values()]}
    },
  }
}
