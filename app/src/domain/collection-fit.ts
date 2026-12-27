import type { Directory } from './companies'
import type { Blueprint, BootstrapData } from './contracts'
import type { ManagedProcess } from './process-catalog'
import { templateLayers, compareDefinitions } from './template-layers'

export function collectionFit(
  company: string, source: Blueprint, directory: Directory, records: ManagedProcess[],
  designs: Blueprint[], origins: BootstrapData['origins'],
) {
  const collection = origins?.[source.id]?.collection
  if (!collection) return
  const incoming = templateLayers([{name:source.name, blueprint:source, collection}]).groups[0]
  if (!incoming) return { invalid: true as const }
  const uses = directory.adoptions.filter(a=>a.companyId===company && a.blueprintId!==source.id)
    .filter(a=>origins?.[a.blueprintId]?.collection?.id===collection.id)
    .map(a=>{
      const p=records.find(item=>item.id===a.processId)
      const blueprint=designs.find(item=>item.id===a.blueprintId)
      const local=origins?.[a.blueprintId]?.collection
      const name=p?.name ?? 'Unavailable process'
      const linked=p && blueprint && p.blueprintId===blueprint.id && local &&
        templateLayers([{name,blueprint,collection:local}]).groups[0]
      return {id:a.processId,name,owner:p?.ownerRole,revision:local?.revision,
        comparison:linked ? compareDefinitions(incoming.collection,linked.collection) : undefined}
    })
  return {invalid:false as const,collection:incoming.collection,uses}
}
