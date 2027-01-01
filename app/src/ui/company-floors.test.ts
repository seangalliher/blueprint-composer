import { describe, expect, it } from 'vitest'
import { companyFloors, roomCenters, sceneWindow } from './company-floors'

describe('company cutaway',()=>{
  const areas=['Sales','Supply','Finance','Operations','Support']
  const local=areas.flatMap((businessArea,index)=>Array.from({length:index===4?19:2},(_,i)=>({
    businessArea,id:businessArea+i,name:'Same title',blueprintId:'missing',workflows:[],privateData:'do not render',
  })))
  it('retains the planned ledger floor without inventing a room when the first process is added',()=>{
    const invoice={...local[0],businessArea:'Source to pay',id:'invoice'}
    const floors=companyFloors(['Record to report','Source to pay'],[invoice],new Set([invoice.id]),[])
    const rendered=sceneWindow(floors,invoice.id)
    expect(rendered.map(f=>[f.level,f.name,roomCenters(f).length])).toEqual([
      [1,'Record to report',0],[2,'Source to pay',1],
    ])
    expect(rendered[1].rooms[0]).toMatchObject({id:'invoice',number:1})
  })
  it('keeps room numbers and levels when filtering duplicate titles and showing an incomplete design',()=>{
    const floors=companyFloors(areas,local,new Set(['Finance1']),[])
    const visible=sceneWindow(floors,'Sales1')
    expect(visible.map(f=>f.name)).toEqual(['Supply','Finance','Operations'])
    expect(visible[1].rooms[1]).toEqual({id:'Finance1',name:'Same title',number:2,matched:true,agents:0,links:0,revision:undefined})
    expect(visible[1].rooms[0].matched).toBe(false)
    expect(JSON.stringify(visible)).not.toContain('do not render')
    expect(sceneWindow(companyFloors(areas,local,new Set(),[]))).toEqual([])
  })
  it('gives two processes in Finance distinct stable rooms on one floor',()=>{
    const floors=companyFloors(areas,local,new Set(['Finance1','Finance0']),[])
    const visible=sceneWindow(floors,'Finance1').filter(f=>f.name==='Finance')
    expect(visible.map(f=>f.level)).toEqual([3])
    const places=roomCenters(visible[0])
    expect(places.map(p=>p.room.id)).toEqual(['Finance0','Finance1'])
    expect(places[0].x).not.toBe(places[1].x)
    const filtered=companyFloors(areas,local,new Set(['Finance1']),[])
    expect(roomCenters(filtered[2])[1]).toEqual(places[1])
  })
  it('keeps distant handoffs in view without renumbering floors or rooms',()=>{
    const floors=companyFloors(areas,local,new Set(local.map(p=>p.id)),[])
    const partners=new Set(['Sales1','Support0'])
    const levels=sceneWindow(floors,'Support18',partners)
    expect(levels.map(f=>f.level)).toEqual([1,4,5])
    expect(levels[2].rooms.map(r=>r.number)).toEqual([1,15,16,17,18,19])
    expect(levels[0].rooms[1].id).toBe('Sales1')
    expect(floors[4].rooms).toHaveLength(19)
    expect(sceneWindow(floors,'Sales1',new Set(['Support18']))[2].rooms.at(-1)?.id).toBe('Support18')
  })
  it('brings sparse search hits together and ignores filtered partners',()=>{
    const floors=companyFloors(areas,local,new Set(['Sales1','Support1','Support18']),[])
    const levels=sceneWindow(floors,'Sales1',new Set(['Operations0']))
    expect(levels.flatMap(f=>f.rooms.filter(r=>r.matched).map(r=>r.id))).toEqual(['Sales1','Support1','Support18'])
    expect(levels.map(f=>f.level)).toEqual([1,2,5])
  })
  it('keeps every selected room reachable in a bounded window',()=>{
    const floors=companyFloors(areas,local,new Set(local.map(p=>p.id)),[])
    for(const p of local){
      const window=sceneWindow(floors,p.id)
      expect(window.length).toBeLessThanOrEqual(3)
      expect(window.every(f=>f.rooms.length<=6)).toBe(true)
      expect(window.flatMap(f=>f.rooms).map(r=>r.id)).toContain(p.id)
    }
    expect(floors[4].rooms).toHaveLength(19)
  })
})
