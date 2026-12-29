import {expect,it} from 'vitest'
import {initialShift,exportShift} from './production-calendar'
import {emptyPlant,reviewPlants,type Observations} from './plant-review'

const plants=['east','west'].map(id=>({...emptyPlant,id,site:id+' assembly',station:'Assembly 1'}))
const targets=plants.map(p=>({id:p.id,name:p.id,entity:p.id,version:1,mode:'Existing company' as const,environment:'one'}))
const input:Observations={calendar:'Factory day',checked:'2025-01-01',day:'2025-02-01',plants,shared:'08:00-12:00,13:00-15:00'}
const check=(edit:Partial<Observations>={})=>reviewPlants(initialShift,{...input,...edit},targets)
it('traces one reported shift to two entities and compares normalized intervals',()=>{
  expect(check().affected).toBe(2)
  expect(check().rows.map(r=>r.shortage)).toEqual([90,90])
  const repeat=()=>check({shared:'13:00-17:00,09:00-12:00,08:00-09:00'})
  expect(repeat().affected).toBe(0)
  const late=check({shared:'10:00-14:00,15:00-19:00'})
  expect(late.affected).toBe(2)
  expect(late.rows[0].shortage).toBe(0)
  expect(repeat().rows.every(r=>r.finding==='Matches shift design')).toBe(true)
  expect(exportShift(initialShift)).not.toMatch(/assembly|east|west|Factory day|2025/)
})
it('limits exceptions to the exact reported pattern and working date',()=>{
  const second={...plants[1],mode:'local' as const,hours:'10:00-18:00',reference:'Decision 42',
    approved:'10:00-18:00',from:'2025-02-01',through:'2025-02-03'}
  const compare=(edit:Partial<typeof second>)=>check({plants:[plants[0],{...second,...edit}]})
  expect(compare({}).affected).toBe(1)
  expect(compare({}).rows[1].finding).toBe('Matches reported site exception')
  expect(compare({hours:'09:00-17:00'}).rows[1].finding).toBe('Outside approved hours')
  expect(compare({from:'2025-01-01',through:'2025-01-31'}).rows[1].finding).toBe('Expired exception')
  expect(compare({from:'2025-02-02'}).rows[1].finding).toBe('Exception not yet effective')
  expect(()=>compare({reference:''})).toThrow()
})
it('refuses invalid mappings, ambiguous intervals and unavailable evidence',()=>{
  for(const mode of ['denied','partial','missing'] as const){
    const result=check({plants:[plants[0],{...plants[1],mode}]})
    expect(result.covered).toBe(1)
    expect(result.rows[1].shortage).toBeUndefined()
    expect(result.rows[1].minutes).toBeUndefined()
  }
  for(const shared of ['08:00-10:00,09:50-12:00','08:00-08:00','21:00-01:00','08:60-09:00',''])
    expect(()=>check({shared})).toThrow()
  for(const patch of [{entity:'EAST'},{environment:'two'},{id:'other'}])
    expect(()=>reviewPlants(initialShift,input,[targets[0],{...targets[1],...patch}])).toThrow()
  expect(()=>check({checked:'2099-01-01'})).toThrow()
})
