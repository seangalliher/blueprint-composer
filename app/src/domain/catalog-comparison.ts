import { inactiveCatalogStatus, type CatalogParseResult } from './catalog'
import type { CatalogItem } from './catalog-design'
import type { Blueprint } from './contracts'
import { catalogRelease } from './catalog-coverage'

export const categories=['Conflict','Inactive','Revised','New','Missing','Same title'] as const
type Category=typeof categories[number]
const processId=/^\d{2}\.\d{2}\.(?!000\.)\d{3}\.000$/
type Design=Pick<Blueprint,'name'|'version'|'bpc'>
export function compareCatalog(baseline:CatalogItem[],file:CatalogParseResult,designs:Design[]){
  const before=new Map(baseline.map(row=>[row.id,row]))
  const after=new Map(file.entries.map(row=>[row.id,row]))
  const ambiguous=new Set(file.duplicateIds)
  const seen=new Set<string>()
  for(const row of file.entries){
    if(seen.has(row.id))ambiguous.add(row.id)
    seen.add(row.id)
  }
  const candidates=[...new Set([...after.keys(),...ambiguous])].filter(id=>processId.test(id))
  if(!candidates.length)return []
  const local=new Map<string,Design[]>()
  for(const b of designs){
    const id=b.bpc?.bpcSequenceId
    if(id && b.bpc?.bpcRelease===catalogRelease)local.set(id,[...(local.get(id)??[]),b])
  }
  return [...new Set([...before.keys(),...candidates])].map(id=>{
    const original=before.get(id), candidate=after.get(id)
    const parent=candidate?.parentId
    const group=parent?after.get(parent):undefined
    const area=group?.parentId?after.get(group.parentId):undefined
    const conflict=ambiguous.has(id) || !!parent && (!group || parent===id || ambiguous.has(parent) ||
      !!group.parentId && (!area || group.parentId===id || group.parentId===parent || ambiguous.has(group.parentId)))
    const changed=original && candidate && (original.name!==candidate.title ||
      group && group.title!==original.group || area && area.title!==original.area)
    const kind:Category=conflict?'Conflict':!candidate?'Missing':inactiveCatalogStatus(candidate.status)?'Inactive':
      !original?'New':changed?'Revised':'Same title'
    return {id,kind,original,candidate:ambiguous.has(id)?undefined:candidate,group,area,linked:local.get(id)??[]}
  }).sort((a,b)=>categories.indexOf(a.kind)-categories.indexOf(b.kind)||a.id.localeCompare(b.id))
}
