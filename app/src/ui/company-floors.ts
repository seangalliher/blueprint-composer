import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'

type Process = Pick<ManagedProcess,'id'|'name'|'businessArea'|'blueprintId'|'workflows'>
export type Space = {
  id:string; name:string; number:number; matched:boolean; revision?:number
  agents:number; links:number; clash?:boolean
}
export type Floor = { name:string; level:number; rooms:Space[]; highlighted?:boolean }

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

// Keep the normal window when possible. Preserve addresses when a handoff
// crosses the window boundary, including between rooms on the same floor.
function windowOf<T>(items:T[],start:number,size:number,focus:number,priority:(item:T)=>number) {
  if(items.length<=size)return items
  const rank=items.map((item,i)=>({item,i,priority:priority(item),inside:i>=start && i<start+size}))
  return rank.sort((a,b)=>a.priority-b.priority || Number(b.inside)-Number(a.inside) || Math.abs(a.i-focus)-Math.abs(b.i-focus) || a.i-b.i)
    .slice(0,size).sort((a,b)=>a.i-b.i).map(x=>x.item)
}

export function sceneWindow(floors:Floor[],selected?:string,partners:ReadonlySet<string>=new Set()) {
  const hits=floors.filter(f=>f.rooms.some(r=>r.matched))
  const focus=hits.find(f=>f.rooms.some(r=>r.matched && r.id===selected)) ?? hits[0]
  if(!focus) return []
  const rank=(r:Space)=>!r.matched?3:r.id===selected?0:partners.has(r.id)?1:2
  const start=Math.max(0,Math.min(floors.length-3,floors.indexOf(focus)-1))
  const levels=windowOf(floors,start,3,floors.indexOf(focus),f=>f===focus?0:f.rooms.reduce((best,r)=>Math.min(best,rank(r)),3))
  return levels.map(f=>{
    const room=f.rooms.find(r=>r.matched && r.id===selected) ?? f.rooms.find(r=>r.matched)
    const offset=Math.floor(((room?.number??1)-1)/6)*6
    return {...f,rooms:windowOf(f.rooms,offset,6,(room?.number??1)-1,rank)}
  })
}
