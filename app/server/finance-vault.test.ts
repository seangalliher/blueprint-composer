import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {InteractionRequiredAuthError} from '@azure/msal-node'
import {afterEach,expect,it,vi} from 'vitest'
import {signIn,erpSession} from './erp-mcp.js'
import {financeVault,sandboxBinding,windowsProtection} from './finance-vault.js'

const dirs:string[]=[]
afterEach(()=>{for(const dir of dirs.splice(0))rmSync(dir,{recursive:true,force:true})})
const target={tenantId:randomUUID(),clientId:randomUUID(),environment:randomUUID(),
  sandbox:true as const,companyId:'BASE',host:'test.operations.dynamics.com'}
function fixture(protect:typeof windowsProtection=(_,b)=>Buffer.from(b)){
  const dir=mkdtempSync(join(tmpdir(),'composer-credential-test-'))
  dirs.push(dir)
  let pinned=true
  const create=()=>financeVault(dir,sandboxBinding(target),protect,()=>pinned)
  const first=create()
  const account={tenantId:target.tenantId,homeAccountId:randomUUID(),username:'sample@example.invalid'}
  const auth={accessToken:'synthetic-access',account,tenantId:target.tenantId,expiresOn:new Date(Date.now()+3_600_000)}
  const cache={serialize:vi.fn(()=>'synthetic-msal'),deserialize:vi.fn(),getAllAccounts:vi.fn(async()=>[account])}
  const mock={getTokenCache:()=>cache,acquireTokenByDeviceCode:vi.fn(async()=>auth),acquireTokenSilent:vi.fn(async()=>auth)}
  const client=mock as unknown as Parameters<typeof signIn>[4]
  const login=(saved=first.open(target))=>signIn(target,vi.fn(),new AbortController().signal,saved,client)
  return {dir,first,create,account,auth,mock,cache,login,unpin:()=>{pinned=false}}
}
it('requires a separate local opt-in and an exact registration',()=>{
  const {first,unpin,dir}=fixture()
  expect(first.open(target)).toBeUndefined()
  first.enable(target)
  for(const change of [{host:'other.operations.dynamics.com'},{tenantId:randomUUID()},{clientId:randomUUID()},
    {companyId:'OTHR'},{environment:randomUUID()}]){
    expect(first.open({...target,...change})).toBeUndefined()
    expect(()=>first.enable({...target,...change})).toThrow()
  }
  const next={...target,clientId:randomUUID()}
  expect(financeVault(dir,sandboxBinding(next),windowsProtection,()=>true).open(next)).toBeUndefined()
  const session=first.open(target)!
  unpin()
  expect(session.valid()).toBe(false)
  expect(()=>session.save('late')).toThrow()
})
it('reopens the cache in a fresh instance, renews silently, and drops pending grants on forget',async()=>{
  const {first,create,mock,cache,login}=fixture()
  first.enable(target)
  const initial=await login()
  const next=create()
  cache.serialize.mockReturnValue('renewed')
  await login(next.open(target))
  expect(cache.deserialize).toHaveBeenCalledWith('synthetic-msal')
  expect(mock.acquireTokenByDeviceCode).toHaveBeenCalledTimes(1)
  expect(mock.acquireTokenSilent).toHaveBeenCalledWith({account:expect.objectContaining({username:initial.username}),
    scopes:['https://'+target.host+'/mcp/mcp.tools']})
  expect(first.open(target)?.cache).toBe('renewed')
  const stale=next.open(target)!
  first.forget()
  expect(initial.current?.()).toBe(false)
  expect(next.open(target)).toBeUndefined()
  first.enable(target)
  expect(()=>stale.save('late')).toThrow()
  expect(next.open(target)?.cache).toBeUndefined()
})
it('does not resume after sign-out during silent renewal or restore a stale cache',async()=>{
  const {first,login,mock,auth}=fixture()
  first.enable(target)
  await login()
  mock.acquireTokenSilent.mockImplementationOnce(async()=>{first.forget();return auth})
  await expect(login()).rejects.toThrow('Finance sign-in unavailable.')
  expect(first.status()).toBeUndefined()
})
it('requires Microsoft interaction for reauthentication, rejects another account and never exposes service errors',async()=>{
  const {first,mock,login,auth,account,cache}=fixture()
  first.enable(target)
  await login()
  mock.acquireTokenSilent.mockRejectedValueOnce(new Error('private'))
  await expect(login()).rejects.toThrow(/^Finance sign-in unavailable\.$/)
  expect(mock.acquireTokenByDeviceCode).toHaveBeenCalledTimes(1)
  mock.acquireTokenSilent.mockRejectedValueOnce(new InteractionRequiredAuthError('interaction_required'))
  mock.acquireTokenByDeviceCode.mockResolvedValueOnce({...auth,account:{...account,homeAccountId:randomUUID()}})
  await expect(login()).rejects.toThrow()
  expect(mock.acquireTokenByDeviceCode).toHaveBeenCalledTimes(2)
  cache.getAllAccounts.mockResolvedValueOnce([account,account])
  await expect(login()).rejects.toThrow()
  expect(mock.acquireTokenSilent).toHaveBeenCalledTimes(2)
})
it('keeps single-use confirmation and rejects an already confirmed job after forgetting',async()=>{
  const {first,login}=fixture()
  first.enable(target)
  const scope={id:randomUUID(),version:1,entity:'DEMO',environment:target.environment,preflight:true as const,
    fingerprint:'f'.repeat(64),country:'US',currency:'USD',calendar:'Fiscal',ledger:'Shared'}
  const auth=await login()
  const read=vi.fn(async()=>false)
  const check=erpSession(()=>scope,()=>target,async()=>auth,read)
  const review=await check({action:'prepare',scope})
  if(review.state!=='review')throw Error()
  const start=await check({action:'connect',key:review.key,scope})
  if(start.state!=='waiting')throw Error()
  const result=await check({action:'status',id:start.id})
  if(result.state!=='confirm')throw Error()
  first.forget()
  expect((await check({action:'check',id:start.id,confirmation:result.confirmation})).state).toBe('stopped')
  expect(read).not.toHaveBeenCalled()
})
it.runIf(process.platform==='win32')('protects the MSAL cache with current-user DPAPI and fails on changed entropy',()=>{
  execFileSync(process.execPath,['windows/build-protection.mjs'],{windowsHide:true,timeout:35_000})
  const {first,dir,create}=fixture(windowsProtection)
  first.enable(target)
  const plain='synthetic-only-'+randomUUID()
  first.open(target)!.save(plain)
  expect(readFileSync(join(dir,`finance-${sandboxBinding(target)}.sqlite`)).includes(plain)).toBe(false)
  expect(create().open(target)?.cache).toBe(plain)
  const bytes=windowsProtection('Protect',Buffer.from(plain),'0'.repeat(64))
  expect(()=>windowsProtection('Unprotect',bytes,'1'.repeat(64))).toThrow('Windows protection failed')
  first.forget()
  expect(first.status()).toBeUndefined()
},130000)
