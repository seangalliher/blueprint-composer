import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { financeVault } from './finance-vault.js'
import type { DeviceCodeRequest, PublicClientApplication } from '@azure/msal-node'
import { invoiceKeys, directReceipt, type DirectReceipt, registration, type Registration, type ErpResult } from '../src/domain/erp-mcp.js'
import { ledgerScope, type LedgerScope } from '../src/domain/ledger-check.js'
import { creationScope, type Attempt, type CreationScope, type LedgerInspection } from '../src/domain/finance-creation.js'
import { UnconfirmedCreation, PrerequisiteFailure, FinanceReadTimeout, FinanceUnavailable, checkInvoiceCollisions, reviewInvoiceRecords, readPrerequisites, readVisibility, compareFinance, inspectCreation, inspectLedger } from './erp-read.js'

const scope = ledgerScope.refine(s=>s.preflight || s.afterSetup)
type Creation={
  profile:(scope:CreationScope)=>unknown
  previous:(scope:CreationScope,target:Registration)=>Attempt|undefined
  save:(entry:Attempt)=>void
  enabled:(scope:CreationScope,target:Registration,username:string)=>boolean
  ledger?:{
    previous:Creation['previous']
    save:Creation['save']
    enabled:Creation['enabled']
    inspect?:typeof inspectLedger
    inspected?:(scope:CreationScope,target:Registration,observation:LedgerInspection)=>void
  }
  inspect?:typeof inspectCreation
}
export function creationEnabled(directory:string,scope:CreationScope,target:Registration,username:string,ledger=false){
  try{
    const path=join(directory,ledger?'erp-sandbox-ledger.json':'erp-sandbox-create.json')
    const stat=lstatSync(path)
    if(!stat.isFile() || stat.size>4096)return false
    const permit=z.strictObject({target:registration,entity:z.literal(scope.entity),company:z.literal(scope.id),
      revision:z.literal(scope.version),account:z.literal(username),expires:z.iso.datetime()}).parse(JSON.parse(readFileSync(path,'utf8')))
    const remaining=Date.parse(permit.expires)-Date.now()
    return isDeepStrictEqual(permit.target,target) && remaining>0 && remaining<=3600000
  }catch{return false}
}
type History={
  save:(receipt:DirectReceipt)=>void
  eligibleInvoice?:(scope:LedgerScope,target:Registration)=>boolean
  latest:(scope:LedgerScope,target:Registration)=>DirectReceipt|undefined
}
const command = z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('prepare'),scope}),
  z.strictObject({action:z.literal('latest'),scope:ledgerScope.safeExtend({afterSetup:z.literal(true)})}),
  z.strictObject({action:z.literal('connect'),scope,key:z.string().length(64)}),
  z.strictObject({action:z.enum(['status','cancel']),id:z.uuid()}),
  z.strictObject({action:z.literal('ledger'),initial:z.enum(['blank','unseen']),id:z.uuid(),approval:z.uuid(),code:ledgerScope.shape.entity,ownerConfirmed:z.literal(true)}),
  z.strictObject({action:z.literal('invoiceCollisions'),id:z.uuid(),confirmation:z.uuid()}),
  z.strictObject({action:z.literal('invoiceRecords'),id:z.uuid(),confirmation:z.uuid(),keys:invoiceKeys,identity:z.union([z.literal(true),z.literal('withMarker'),z.literal('withReceipt')]).optional()}),
  z.strictObject({action:z.literal('inspectLedger'),id:z.uuid(),confirmation:z.uuid()}),
  z.strictObject({action:z.literal('create'),id:z.uuid(),approval:z.uuid(),code:ledgerScope.shape.entity,ownerConfirmed:z.literal(true)}),
  z.strictObject({action:z.literal('inspect'),id:z.uuid(),confirmation:z.uuid()}),
  z.strictObject({action:z.enum(['check','compare','prerequisites']),id:z.uuid(),confirmation:z.uuid()}),
])

export function readRegistration(directory:string) {
  const path = join(directory,'erp-mcp.json')
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.size > 4096) throw Error()
  return registration.parse(JSON.parse(readFileSync(path,'utf8')))
}

type LoginResult={username:string;tenant:string;token:string;expiresAt?:number;current?:()=>boolean}
type Cache=NonNullable<ReturnType<ReturnType<typeof financeVault>['open']>>
export async function signIn(target:Registration, show:(code:string)=>void, signal:AbortSignal,
  saved?:Cache, client?:Pick<PublicClientApplication,'acquireTokenSilent'|'acquireTokenByDeviceCode'|'getTokenCache'>):Promise<LoginResult> {
  const {PublicClientApplication,InteractionRequiredAuthError} = await import('@azure/msal-node')
  signal.throwIfAborted()
  const app = client??new PublicClientApplication({
    auth:{clientId:target.clientId, authority:'https://login.microsoftonline.com/'+target.tenantId},
    system:{loggerOptions:{loggerCallback:()=>undefined,piiLoggingEnabled:false}},
  })
  const request:DeviceCodeRequest = {
    scopes:['https://'+target.host+'/mcp/mcp.tools'], timeout:300,
    deviceCodeCallback:({userCode})=>show(userCode),
  }
  signal.addEventListener('abort',()=>{request.cancel=true},{once:true})
  const tenant=target.tenantId.toLowerCase()
  function guard(){
    signal.throwIfAborted()
    if(saved && !saved.valid())throw Error()
  }
  try {
    guard()
    const cache=saved && app.getTokenCache()
    let result, expected:string|undefined
    if(saved?.cache && cache){
      cache.deserialize(saved.cache)
      const accounts=await cache.getAllAccounts()
      const [account]=accounts
      if(accounts.length!==1 || !account.homeAccountId || account.tenantId.toLowerCase()!==tenant)throw Error()
      expected=account.homeAccountId
      guard()
      try{result=await app.acquireTokenSilent({scopes:request.scopes, account})}
      catch(error){if(!(error instanceof InteractionRequiredAuthError))throw error}
    }
    guard()
    result??=await app.acquireTokenByDeviceCode(request)
    guard()
    if(!result?.account || result.account.tenantId.toLowerCase()!==tenant || result.tenantId.toLowerCase()!==tenant ||
      !result.account.username.trim() || !result.accessToken || (expected && expected!==result.account.homeAccountId))throw Error()
    const expiresAt=result.expiresOn?.getTime()
    if(saved && cache){
      const accounts=await cache.getAllAccounts()
      guard()
      if(!expiresAt || expiresAt<=Date.now() || accounts.length!==1 || !accounts[0].homeAccountId ||
        accounts[0].homeAccountId!==result.account.homeAccountId || accounts[0].tenantId.toLowerCase()!==tenant)throw Error()
      saved.save(cache.serialize())
    }
    return {username:result.account.username,tenant:result.tenantId,token:result.accessToken,expiresAt,current:saved?.valid}
  }catch{throw Error('Finance sign-in unavailable.')}
}

type Job = {
  pending?:{action:'ledger'|'create';initial?:LedgerInspection['finding'];approval:string;record:Record<string,string>;expires:number}
  id:string; scope:LedgerScope; target:Registration; controller:AbortController
  code?:string; confirmation?:string; auth?:Awaited<ReturnType<typeof signIn>>; busy?:boolean; expires:number
}
const stopped = (reason:string):ErpResult=>({state:'stopped',reason})
const stale = 'The check expired or the design or registration changed. Review the connection again.'

export function erpSession(select:(id:string,afterSetup?:boolean)=>LedgerScope|undefined, load:()=>Registration, login=signIn, read=readVisibility, shutdown?:AbortSignal, history?:History, compare=compareFinance, creation?:Creation, references=readPrerequisites, invoiceRead=reviewInvoiceRecords, collisionRead=checkInvoiceCollisions) {
  let current:Job|undefined
  function end(job:Job) {
    if (job===current) current=undefined
    job.auth=undefined
    job.code=undefined
    job.confirmation=undefined
    job.controller.abort()
  }
  shutdown?.addEventListener('abort',()=>{if (current) end(current)},{once:true})
  function valid(job:Job) {
    return current===job && (!job.auth?.current || job.auth.current()) && (!job.auth?.expiresAt || job.auth.expiresAt>Date.now()) && Date.now()<job.expires && isDeepStrictEqual(select(job.scope.id,job.scope.afterSetup),job.scope)
      && isDeepStrictEqual(load(),job.target)
  }
  return async (input:unknown):Promise<ErpResult>=>{
    if (shutdown?.aborted) return stopped(stale)
    const parsed = command.safeParse(input)
    if (!parsed.success) return stopped('Invalid check request.')
    const cmd = parsed.data
    if ('scope' in cmd) {
      try {
        const target = registration.parse(load())
        if (!isDeepStrictEqual(select(cmd.scope.id,cmd.scope.afterSetup),cmd.scope) || cmd.scope.environment.toLowerCase()!==target.environment.toLowerCase()) return stopped(stale)
        if(cmd.action==='latest'){
          const receipt=history?.latest(cmd.scope,target)
          return receipt ? {state:'compared',receipt} : {state:'none'}
        }
        if(cmd.scope.afterSetup && !history) return stopped('Comparison history is unavailable.')
        const key = createHash('sha256').update(JSON.stringify([target,cmd.scope])).digest('hex')
        if (cmd.action==='prepare') return {state:'review',target,key}
        if (key!==cmd.key) return stopped(stale)
        if (current?.auth?.current && !current.auth.current() && !current.busy)end(current)
        if (current && current.expires>Date.now()) return stopped('Another Finance check is open. Cancel it or wait up to five minutes.')
        if (current) end(current)
        const job:Job={id:randomUUID(),scope:cmd.scope,target,controller:new AbortController(),expires:Date.now()+300000}
        current=job
        const timer=setTimeout(()=>end(job),300000)
        timer.unref()
        job.controller.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true})
        void login(target,code=>{
          if (valid(job)) job.code=z.string().regex(/^[A-Z0-9-]{6,20}$/).parse(code)
        },job.controller.signal).then(auth=>{
          if (!valid(job) || auth.tenant.toLowerCase()!==target.tenantId.toLowerCase() || !auth.username.trim() || !auth.token) return end(job)
          job.code=undefined
          job.auth=auth
        }).catch(()=>end(job))
        return {state:'waiting',id:job.id}
      } catch {
        return stopped('Open Settings → Connections → Dynamics 365 Finance to review the sandbox mapping (erp-mcp.json). A dedicated Finance sandbox registration is required.')
      }
    }
    const job=current
    if (!job || job.id!==cmd.id) return stopped('Session unavailable. Check sign-in and the saved sandbox settings.')
    try {
      if (cmd.action==='cancel') {
        end(job)
        return stopped('Finance session closed.')
      }
      if (!valid(job)) {
        end(job)
        return stopped(stale)
      }
      if (job.busy) return stopped('Check already running.')
      if (job.pending && cmd.action!==job.pending.action)return stopped('Finish or cancel the pending review.')
      if (cmd.action==='status') {
        if (!job.auth) return {state:'waiting',id:job.id,code:job.code}
        job.confirmation ??= randomUUID()
        return {state:'confirm',id:job.id,username:job.auth.username,confirmation:job.confirmation}
      }
      if(cmd.action==='inspect' || cmd.action==='create' || cmd.action==='inspectLedger' || cmd.action==='ledger'){
        const ledger=cmd.action==='ledger' || cmd.action==='inspectLedger'
        if(!job.auth || !creation || !job.scope.afterSetup)throw Error()
        const selection=creationScope.parse(job.scope)
        const {username,token}=job.auth
        const operation=ledger?creation.ledger:creation
        if(!operation)throw Error()
        if(ledger){
          const prior=creation.previous(selection,job.target)
          if(prior?.state!=='confirmed' || prior.tenant!==job.target.tenantId || prior.host!==job.target.host || !isDeepStrictEqual(prior.selection,selection)){
            end(job)
            return stopped('Ledger setup requires confirmed company creation for this exact revision.')
          }
        }
        const pending=job.pending
        const permitted=()=>operation.enabled(selection,job.target,username)
        if(cmd.action==='inspect' || cmd.action==='inspectLedger'){
          if(cmd.confirmation!==job.confirmation)throw Error()
        }else if(!pending || cmd.approval!==pending.approval || cmd.code!==selection.entity ||
          pending.expires<=Date.now() || !permitted())throw Error()
        job.busy=true
        job.confirmation=undefined
        job.pending=undefined
        const inspecting=cmd.action==='inspect' || cmd.action==='inspectLedger'
        // Only an acknowledgement already durable before this read can be reconciled.
        const before=inspecting ? operation.previous(selection,job.target) : undefined
        const checked=await (operation.inspect??(ledger?inspectLedger:inspectCreation))(job.target,selection,creation.profile(selection),
          token,job.controller.signal,()=>valid(job) &&
            (cmd.action!=='ledger' || (!!pending && pending.expires>Date.now() && permitted())))
        if(!valid(job))throw Error()
        const prior=operation.previous(selection,job.target)
        if(before?.state==='acknowledged' && checked.matches && !checked.blockers.length &&
          before.host===job.target.host && before.tenant===job.target.tenantId &&
          isDeepStrictEqual(before.selection,selection) && isDeepStrictEqual(before,prior)){
          operation.save({...before,state:'confirmed',reconciledAt:new Date().toISOString()})
          end(job)
          return {state:'reconciled',entity:selection.entity,ledger}
        }
        const finding='ledgerFinding' in checked ? checked.ledgerFinding : undefined
        if(cmd.action==='inspectLedger' && finding && prior?.state!=='confirmed' && isDeepStrictEqual(before,prior)){
          creation.ledger?.inspected?.(selection,job.target,{finding,checkedAt:new Date().toISOString()})
        }
        const plan={ledger,record:checked.record,matches:checked.matches,blockers:[...checked.blockers],attempt:prior,
          ...(ledger && finding==='blank' ? {blankLedger:true} : {})}
        if(prior)plan.blockers.push(prior.state==='confirmed'?'Submission already confirmed. No repeat submission.':
          prior.state==='acknowledged'?'Could not verify the acknowledged submission for this revision. No repeat submission.':
          'No saved acknowledgement. A matching record alone cannot establish who created it. No repeat submission.')
        if(!plan.matches && !(ledger && plan.blockers.length) && !permitted())plan.blockers.push('A separate sandbox permission for this account, company and revision is required.')
        if(cmd.action==='inspect' || cmd.action==='inspectLedger'){
          if(plan.matches || plan.blockers.length){
            end(job)
            return {state:'planned',plan,username}
          }
          const approval=randomUUID()
          job.pending={action:ledger?'ledger':'create',initial:finding,approval,record:checked.record,expires:Date.now()+120000}
          job.busy=false
          return {state:'planned',plan,id:job.id,username,approval}
        }
        if(!pending || plan.matches || plan.blockers.length || !isDeepStrictEqual(pending.record,checked.record))throw Error()
        if(cmd.action==='ledger' && (cmd.initial!==pending.initial || pending.initial!==finding))throw Error()
        const entry:Attempt={selection,host:job.target.host,tenant:job.target.tenantId,started:new Date().toISOString(),state:'pending'}
        let reserved=false, received=false, acknowledged=false
        try{
          await checked.submit(()=>{
            if(!valid(job) || !permitted() || pending.expires<=Date.now())throw Error()
            operation.save(entry)
            reserved=true
          })
          received=true
          operation.save({...entry,state:'acknowledged'})
          acknowledged=true
          if(await checked.observe()!=='same' || !valid(job))throw Error()
          operation.save({...entry,state:'confirmed'})
          end(job)
          return {state:'created',entity:selection.entity,ledger}
        }catch(error){
          end(job)
          if(acknowledged)return stopped('Finance acknowledged the submission. Inspect again to verify it without resubmitting.')
          if(reserved){
            const failure=received?'receipt':error instanceof UnconfirmedCreation?error.failure:undefined
            try{operation.save({...entry,state:'uncertain',failure})}catch{ /* The durable reservation remains. */ }
            return stopped('Submission is unconfirmed. Inspect Finance again. Another submission is blocked.')
          }
          return stopped('No request submitted. Check the saved design, permission and earlier attempts.')
        }
      }
      if (!job.auth || (cmd.action!=='prerequisites' && cmd.action!=='invoiceRecords' && cmd.action!=='invoiceCollisions' && cmd.action!==(job.scope.afterSetup?'compare':'check')) || cmd.confirmation!==job.confirmation) {
        end(job)
        return stopped('Review the signed-in account before checking a company.')
      }
      job.confirmation=undefined
      job.busy=true
      if(cmd.action==='invoiceRecords' || cmd.action==='invoiceCollisions'){
        const eligible=()=>valid(job) && !!job.scope.afterSetup && history?.eligibleInvoice?.(job.scope,job.target)===true
        if(!eligible()){end(job);return stopped('Review the company and refresh its Finance comparison first.')}
        if(cmd.action==='invoiceCollisions'){
          const visible=await collisionRead(job.target,job.scope,job.auth.token,job.controller.signal,eligible)
          const fresh=eligible()
          end(job)
          return fresh?{state:'invoiceCollisions',visible,checkedAt:new Date().toISOString()}:stopped(stale)
        }
        const result=await invoiceRead(job.target,job.scope,cmd.keys,job.auth.token,job.controller.signal,eligible,undefined,cmd.identity??false)
        const fresh=eligible()
        end(job)
        return fresh?{state:'invoiceRecords',result,checkedAt:new Date().toISOString()}:stopped(stale)
      }
      if(cmd.action==='prerequisites'){
        const observed=await references(job.target,job.scope,job.auth.token,job.controller.signal,()=>valid(job))
        const fresh=valid(job)
        end(job)
        return fresh ? {state:'references',observed,checkedAt:new Date().toISOString()} : stopped(stale)
      }
      if(job.scope.afterSetup && history){
        const comparison=await compare(job.target,job.scope,job.auth.token,job.controller.signal,()=>valid(job))
        const receipt=directReceipt.parse({target:job.target,selection:job.scope,checkedAt:new Date().toISOString(),comparison})
        if(!valid(job)){end(job);return stopped(stale)}
        history.save(receipt)
        end(job)
        return {state:'compared',receipt}
      }
      const visible=await read(job.target,job.scope.entity,job.auth.token,job.controller.signal)
      const fresh=valid(job)
      end(job)
      return fresh ? {state:'checked',visible,checkedAt:new Date().toISOString()} : stopped(stale)
    } catch (error) {
      end(job)
      if (cmd.action==='prerequisites' && error instanceof PrerequisiteFailure) return stopped(error.message)
      if (error instanceof FinanceReadTimeout)
        return stopped('Finance did not finish the prerequisite check within 90 seconds. No result was verified. No changes were submitted.')
      if (error instanceof FinanceUnavailable)
        return stopped('Finance is unavailable (HTTP 503). No result was verified. Check the Finance URL and sandbox status before starting a new check.')
      return stopped('Could not confirm the Finance result. Check the Finance registration, access and tool contract.')
    }
  }
}
