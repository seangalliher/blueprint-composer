import { ArrowRight, Boxes, BriefcaseBusiness, Building2, CalendarRange, ChartNoAxesCombined,
  ClipboardList, Factory, FileText, HandCoins, Headset, Lightbulb, PackageOpen, PenTool, ReceiptText,
  ShoppingCart, Truck, Users, Wrench, type LucideIcon } from 'lucide-react'
import { BPC_END_TO_END_AREAS } from '../domain/bpc-taxonomy'
import type { libraryTiles } from '../domain/library-areas'
import './library-map.css'

const icons: Record<string,LucideIcon> = {
  'acquire-to-dispose':Building2, 'administer-to-operate':ClipboardList,
  'case-to-resolution':Headset, 'concept-to-market':Lightbulb, 'design-to-retire':PenTool,
  'forecast-to-plan':ChartNoAxesCombined, 'hire-to-retire':Users, 'inventory-to-deliver':Truck,
  'order-to-cash':ShoppingCart, 'plan-to-produce':Factory, 'project-to-profit':BriefcaseBusiness,
  'prospect-to-quote':HandCoins, 'record-to-report':ReceiptText, 'rent-to-return':CalendarRange,
  'service-to-deliver':Wrench, 'source-to-pay':PackageOpen,
}
const areaFor=(name:string)=>BPC_END_TO_END_AREAS.find(a=>a.bpcAreaTitle===name)

export function LibraryProcessMap({area,group,tiles,choose,loaded}:{
  area:string; group:string; tiles: ReturnType<typeof libraryTiles>
  choose:(area:string,group?:string)=>void; loaded:boolean
}) {
  const source=areaFor(area)
  return <section className="library-map" aria-label="Blueprint process map">
    {area && <div role="navigation" className="process-path" aria-label="Process path">
      <button className="pf-link" onClick={()=>choose('')}>All processes</button>
      {group && <><span>/</span><button className="pf-link" onClick={()=>choose(area)}>{area}</button></>}
    </div>}
    <div className="pf-between">
      <h3 id="map-level" tabIndex={-1}>{group||area||'End-to-end processes'}</h3>
      {source && <a href={source.learnUrl} target="_blank" rel="noreferrer">Microsoft Learn ↗</a>}
    </div>
    {!group && tiles.length>0 && <>
      {area && <small>Process areas</small>}
      <div className="library-grid">
        {tiles.map(tile=>{
          const category=areaFor(area||tile.name)
          const Icon=area ? FileText : (category && icons[category.bpcAreaId]) || Boxes
          return <button key={tile.name} className="library-node"
            data-hue={category ? BPC_END_TO_END_AREAS.indexOf(category)%5 : 0}
            onClick={()=>area ? choose(area,tile.name) : choose(tile.name)}>
            <Icon aria-hidden="true"/><strong>{tile.name}</strong><ArrowRight aria-hidden="true"/>
            <small><span>{tile.blueprints} blueprint{tile.blueprints===1?'':'s'}</span>
              {loaded && <span>{tile.references} reference{tile.references===1?'':'s'}</span>}</small>
          </button>
        })}
      </div>
    </>}
  </section>
}
