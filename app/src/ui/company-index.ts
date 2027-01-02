import { assetLinks, indexLocalAssets, indexObjects } from '../domain/object-tree'
import type { Directory } from '../domain/companies'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint, BootstrapData } from '../domain/contracts'
import type { AssetList } from '../domain/existing-assets'
import { current, type Strategy } from '../domain/strategy'

export function companyIndex(org:Directory['companies'][number]|undefined,local:ManagedProcess[],
  designs:Blueprint[],plans:Strategy[],adoptions:Directory['adoptions'],origins?:BootstrapData['origins'],assets?:AssetList) {
  const lookup=indexLocalAssets(assets)
  const revisions=new Map(designs.map(b=>[b.id,b]))
  const reviewers=new Map(adoptions.filter(a=>a.companyId===org?.id).map(a=>[a.processId,a]))
  const strategies=new Map(plans.map(s=>[s.processId,s]))
  return indexObjects(org ? local.map(p=>{
    const b=revisions.get(p.blueprintId)
    const s=strategies.get(p.id)
    const adoption=reviewers.get(p.id)
    const reviewer=adoption?.blueprintId===p.blueprintId?adoption.reviewer:undefined
    const collection=b && origins?.[b.id]?.collection
    return {p,b,s,reviewer,valid:!!(s && b && current(s,p,b)),name:org.name,companyId:org.id,
      collection,links:collection?assetLinks(collection):[],existing:lookup(p,b,org)}
  }):[],org?.id??'')
}
