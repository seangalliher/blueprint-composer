import { describe, expect, it } from 'vitest'
import { companyFloors, roomCenters, sceneWindow } from './company-floors'

describe('company cutaway',()=>{
  const areas=['Sales','Supply','Finance','Operations','Support']
  const local=areas.flatMap((businessArea,index)=>Array.from({length:index===4?19:2},(_,i)=>({
    businessArea,id:businessArea+i,name:'Same title',blueprintId:'missing',workflows:[],privateData:'do not render',
  })))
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
