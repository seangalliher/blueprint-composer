import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'

type Process = Pick<ManagedProcess,'id'|'name'|'businessArea'|'blueprintId'|'workflows'>
export type Space = {
  id:string; name:string; number:number; matched:boolean; revision?:number
  agents:number; links:number
}
export type Floor = { name:string; level:number; rooms:Space[] }

// Input is already scoped to a single company. No workflow URLs, instructions or
// connection details belong in a scene. Assign addresses before applying search.
export function companyFloors(areas:string[],local:Process[],matches:Set<string>,designs:Blueprint[]):Floor[] {
  const revisions=new Map(designs.map(d=>[d.id,d]))
  const floors=areas.map((name,i):Floor=>({name,level:i+1,rooms:[]}))
  const byArea=new Map(floors.map(f=>[f.name,f]))
  for(const p of local) {
    const floor=byArea.get(p.businessArea)
    if(!floor) continue
    const design=revisions.get(p.blueprintId)
    floor.rooms.push({id:p.id,name:p.name,number:floor.rooms.length+1,matched:matches.has(p.id),
      revision:design?.version,agents:design?.nodes.filter(n=>n.kind==='agent').length ?? 0,links:p.workflows.length})
  }
  return floors
}

// Every business area owns a slab. Filtering never moves a process into another room.
export function roomCenters(floor:Floor) {
  const columns=Math.min(3,floor.rooms.length)
  const rows=Math.ceil(floor.rooms.length/3)
  return floor.rooms.map((room,j)=>({
    room,x:(j%3-(columns-1)/2)*3.8,z:(Math.floor(j/3)-(rows-1)/2)*3,
  }))
}

// Keep large organizations navigable without shrinking every room to a pixel.
export function sceneWindow(floors:Floor[],selected?:string) {
  const hits=floors.filter(f=>f.rooms.some(r=>r.matched))
  const focus=hits.find(f=>f.rooms.some(r=>r.matched && r.id===selected)) ?? hits[0]
  if(!focus) return []
  const start=Math.max(0,Math.min(floors.length-3,focus.level-2))
  return floors.slice(start,start+3).map(f=>{
    const room=f.rooms.find(r=>r.matched && r.id===selected) ?? f.rooms.find(r=>r.matched)
    const offset=Math.floor(((room?.number??1)-1)/6)*6
    return {...f,rooms:f.rooms.slice(offset,offset+6)}
  })
}
