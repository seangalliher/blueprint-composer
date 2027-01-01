import { expect,it } from 'vitest'
import { mkdtempSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlueprintStore } from './store.js'
import { financeOrigin } from '../src/domain/core-finance-starter.js'

it('starts from a company blueprint without process adoption and preserves its source across edits and restart',()=>{
  const path=mkdtempSync(join(tmpdir(),'starter-'))
  let store=new BlueprintStore(path,[])
  const request={...financeOrigin,name:'North',entity:'n101',paths:['Source to pay','Record to report'],
    owner:'Controller',country:'us',currency:'usd',calendar:'Fiscal',ledger:'Shared'}
  try {
    for(const edit of [{version:2},{id:'unexpected'},{paths:[]},{reviewed:true},{core:{environmentId:'test'}}])
      expect(()=>store.startFinanceCompany({...request,...edit})).toThrow()
    expect(store.directory().companies).toHaveLength(0)
    const company=store.startFinanceCompany(request)
    expect(company.entity).toBe('N101')
    expect(()=>store.startFinanceCompany({...request,name:'Other',entity:'N101'})).toThrow()
    expect(store.directory().companies).toHaveLength(1)
    const view=store.companyDesign(company.id)
    expect(view.current.processes).toHaveLength(0)
    const first=view.history[0]
    expect(first).toMatchObject({origin:financeOrigin,reviewed:false,version:1,draft:{
      financeAreas:['Record to report','Source to pay'],core:{mode:'New company',entity:'N101',environmentId:''}}})
    const input={company:company.id,previous:1,reviewed:false,fingerprint:view.fingerprint,draft:{...first.draft,ledger:'Group'}}
    expect(()=>store.saveCompanyDesign({...input,origin:financeOrigin})).toThrow()
    store.saveCompanyDesign(input)
    store.close()
    store=new BlueprintStore(path,[])
    const saved=store.companyDesign(company.id)
    expect(saved.history.map(r=>[r.origin,r.draft.ledger])).toEqual([[financeOrigin,'Group'],[financeOrigin,'Shared']])
  } finally {store.close();rmSync(path,{recursive:true,force:true})}
})
