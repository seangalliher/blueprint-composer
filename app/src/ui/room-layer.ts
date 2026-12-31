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

export function roomLayer(lens:Lens,active?:CompanyObject) {
  const [name,key,Icon]=types.find(([,group])=>active?matchingObjects([active],group).length && group!=='All':group===lens)??types[0]
  return {name,key,Icon}
}
