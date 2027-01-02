import { Blocks, Bot, GraduationCap, Network, UserRound, Workflow } from 'lucide-react'
import { matchingObjects, type CompanyObject } from '../domain/object-tree'

export const types=[
  ['Processes','All',Network],
  ['People','People',UserRound],
  ['AI agents','Agents',Bot],
  ['Workflows','Workflows',Workflow],
  ['Apps','Apps',Blocks],
  ['Skills','Skills',GraduationCap],
] as const
export type Lens=typeof types[number][1]

// The model also indexes linked workflows and Cowork tasks. Only a collection's
// workflow definition is a design. Mixed inventories must not count all as designs.
export function workflowCount(items:{kind?:string}[]){
  if(!items.length)return '0'
  const unit=items.every(i=>i.kind==='Workflow')?'design':
    items.every(i=>i.kind==='Linked workflow')?'link':'item'
  return items.length+' '+unit+(items.length===1?'':'s')
}

export function roomLayer(lens:Lens,active?:CompanyObject) {
  const [name,key,Icon]=types.find(([,group])=>active?matchingObjects([active],group).length && group!=='All':group===lens)??types[0]
  return {name,key,Icon}
}
