import {generateKeyPairSync,randomUUID,sign} from 'node:crypto'
import {it,expect,vi} from 'vitest'
import {getSeedBlueprints} from '../src/domain/seeds.js'
import {initialProcessCatalog} from '../src/domain/process-catalog.js'
import type {SavedImpact} from '../src/domain/operating-impact.js'
import * as policy from './reviewer-key.js'
import {periodScope,receiptScope,reconcileReceipt} from './operating-receipt.js'

it('binds case activity to the exact deployed version and counts repeated visits without returning aliases',async()=>{
  const blueprint=getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!
  const company=randomUUID(),environment=randomUUID(),workflow=randomUUID()
  const linkedAt='2024-12-31T00:00:00Z'
  const link={name:'Review',url:'https://copilotstudio.microsoft.com/environments/'+environment+'/flows/'+workflow,
    linkedAt,verification:'service-verified' as const,lifecycle:'published' as const,
    serviceRevision:'revision-2',blueprintVersion:blueprint.version}
  const p={...initialProcessCatalog([blueprint])[0],workflows:[link]}
  const design={process:p,blueprint,processSaved:linkedAt,blueprintSaved:linkedAt}
  const before=periodScope(design,[],'2025-01-02',2)
  const after=periodScope(design,[],'2025-01-05',2)
  expect(after.links).toHaveLength(1)
  expect(periodScope(design,[{process:p.id,environment,workflow,checkedAt:linkedAt,status:'drifted',
    lifecycle:'published',revision:'changed'}],after.end,2).links).toEqual([])
  const totals={eligible:1,cases:1,reopened:0,minutes:2,source:'Register'}
  const row={process:p.id,previous:0,recorded:'2025-01-06T00:00:00Z',afterReport:{company,target:'East'},
    baseline:{population:'All',before:totals},after:totals} as SavedImpact
  const scope=receiptScope(row,before,after)
  const {privateKey,publicKey}=generateKeyPairSync('ed25519')
  const authority=vi.spyOn(policy,'operatingReviewerKey').mockResolvedValue(publicKey.export({type:'spki',format:'der'}).toString('base64'))
  try{
    const period=(day:string,run:string,id:string)=>({complete:true,source:'Ledger',cases:[
      {id,day,staffSeconds:120,reopened:false,steps:[0,0],execution:{link:0,run}}]})
    const receipt=(run:string)=>{
      const message=JSON.stringify({purpose:'composer.operating-results.v1',issuedAt:row.recorded,scope,
        before:period(before.end,'baseline-alias','a'),after:period(after.end,run,'b')})
      return {message,signature:sign(null,Buffer.from(message),privateKey).toString('base64')}
    }
    const signed=receipt('follow-up-alias')
    const result=await reconcileReceipt(scope,row,signed)
    expect(result).toMatchObject({status:'matched',after:{linked:1,visits:[{step:blueprint.nodes[0].id,count:2}],
      deployments:[{count:1,environmentId:environment,workflowId:workflow,revision:'revision-2'}]}})
    expect(JSON.stringify(result)).not.toContain('follow-up-alias')
    expect(await reconcileReceipt(scope,row,receipt('baseline-alias'))).toBeUndefined()
    expect(await reconcileReceipt({...scope,after:{...after,links:[]}},row,signed)).toBeUndefined()
    expect(await reconcileReceipt(scope,{...row,after:{...totals,minutes:null}},signed)).toMatchObject({status:'missing'})
  }finally{authority.mockRestore()}
})
