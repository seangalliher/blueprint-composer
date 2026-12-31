import type { RouteBook } from '../domain/process-handoffs'

export type Link=RouteBook['items'][number] & {current:boolean}

export function handoffTrace(links:Link[],start:string,choices:string[]){
  const outgoing=new Map<string,Link[]>()
  for(const link of links){
    const id=link.from.process
    const list=outgoing.get(id)??[]
    list.push(link)
    outgoing.set(id,list)
  }
  const visited=new Set<string>()
  const route:Link[]=[]
  let id=start
  while(!visited.has(id)){
    visited.add(id)
    const options=outgoing.get(id)??[]
    const next=options.length===1?options[0]:options.find(l=>l.id===choices[route.length])
    if(!next)return {route,options,reason:options.length?'Choose the next handoff.':'End of the recorded route.'}
    if(!next.current)return {route,options:[],reason:'Review the handoff versions before continuing.'}
    route.push(next)
    id=next.to.process
  }
  return {route,options:[],reason:'Back at a previous process. Rehearsal stopped here.'}
}
