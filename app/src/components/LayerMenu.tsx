import { useContext } from 'react'
import { LayerContext, choices, type Lens } from './MapLayers'
import { ControlExample } from './ControlExample'
import type { Blueprint } from '../domain/contracts'

export function LayerMenu({ flow = false, blueprint, selected }: { flow?: boolean; blueprint:Blueprint; selected:string }) {
  const value = useContext(LayerContext)
  if (!value) return null
  const { trail } = value
  const node=blueprint.nodes.find(n=>n.id===selected)
  return (<>
    <select
      className="map-lens"
      aria-label="Diagram overlay"
      value={trail.lens ?? ''}
      onChange={(e) => trail.update({ lens: (e.target.value || undefined) as Lens | undefined })}
    >
      <option value="">{flow ? 'All steps' : 'More layers'}</option>
      {choices.map((item) => (
        <option key={item}>{item}</option>
      ))}
    </select>
    {trail.lens==='Controls' && value.context.collection?.id==='vendor-invoice-exceptions' && node &&
      <ControlExample key={node.id} node={node}/>}
    </>
  )
}
