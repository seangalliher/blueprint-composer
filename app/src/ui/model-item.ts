import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
export type ModelItem={
  open?:()=>void
  key:string
  title:string
  icon?:LucideIcon
  note?:string
  children?:ModelItem[]
  details?:ReactNode
  area?:string
  rooms?:string[]
}

export function findItem(nodes:ModelItem[],key:string):ModelItem|undefined{
  for(const node of nodes){
    if(node.key===key)return node
    const nested=node.children && findItem(node.children,key)
    if(nested)return nested
  }
}
