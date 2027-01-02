import {it,expect} from 'vitest'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {BlueprintStore} from './store.js'

it('separates enterprise goals from each company and refuses stale edits',()=>{
  const path=mkdtempSync(join(tmpdir(),'scope-test-'))
  let db=new BlueprintStore(path,[])
  try{
    const parent=db.saveCompany({name:'Parent',entity:'HQ',version:1})
    const local=db.saveCompany({name:'West',entity:'CA',version:1})
    const direction={version:0,strategy:'Increase delivery reliability',objectives:[{
      id:randomUUID(),name:'Respond faster',owner:'Group operations',
      results:[{id:randomUUID(),metric:'Hours',target:24,baseline:36,period:'FY27'}],
    }]}
    expect(db.enterpriseDirection()).toBeNull()
    const saved=db.saveEnterpriseDirection(direction)
    expect(saved.version).toBe(1)
    expect(()=>db.saveEnterpriseDirection(direction)).toThrow()
    expect(()=>db.saveEnterpriseDirection({...saved,companyId:parent.id})).toThrow()
    expect(()=>db.saveEnterpriseDirection({...saved,strategy:' '})).toThrow()
    expect(db.companyModel(parent.id)).toBeNull()
    db.saveCompanyModel({companyId:local.id,companyVersion:local.version,version:0,
      strategy:'Regional goal',capabilities:[],objectives:[{
        ...direction.objectives[0],results:[{...direction.objectives[0].results[0],target:12,capabilities:[]}]
      }]})
    db.close()
    db=new BlueprintStore(path,[])
    const scope=db.enterpriseScope()
    expect(scope.direction).toEqual(saved)
    expect(scope.companies.find(c=>c.id===local.id)?.model?.objectives[0].results[0].target).toBe(12)
    expect(scope.companies.find(c=>c.id===parent.id)?.model).toBeNull()
    db.saveEnterpriseDirection({...saved,strategy:'New group direction'})
    expect(db.companyModel(local.id)?.strategy).toBe('Regional goal')
  }finally{db.close();rmSync(path,{recursive:true,force:true})}
})
