import type { Blueprint } from './contracts'
import { BPC_END_TO_END_AREAS } from './bpc-taxonomy'
import type { CatalogItem } from './catalog-design'
import { catalogRelease, mappings } from './catalog-coverage'

type Location = { area: string; group?: string }

export function libraryLocation(b: Pick<Blueprint,'id'|'bpc'|'domain'>, rows: CatalogItem[]): Location {
  const mapping = mappings.find(m=>m.seed===b.id)
  const id = mapping?.id ?? (b.bpc?.bpcRelease===catalogRelease ? b.bpc.bpcSequenceId : undefined)
  const row = id && rows.find(x=>x.id===id)
  if (row) return {area: row.area, group: row.group}
  return {area: mapping?.area ?? b.bpc?.bpcAreaTitle ?? b.domain, group:b.bpc?.bpcGroup}
}

// Count the available library entries separately from the Microsoft references.
export function libraryTiles(designs: Location[], rows: CatalogItem[], area: string, includeEmpty:boolean) {
  const names = new Set<string>()
  if (!area && includeEmpty) for(const a of BPC_END_TO_END_AREAS) names.add(a.bpcAreaTitle)
  for (const item of [...designs,...rows]) {
    if (!area) names.add(item.area)
    else if (item.area===area && item.group) names.add(item.group)
  }
  return [...names].sort((a,b)=>a.localeCompare(b)).map(name=>{
    const included=(x:Location)=>area ? x.area===area && x.group===name : x.area===name
    return {name,blueprints:designs.filter(included).length,references:rows.filter(included).length}
  })
}
