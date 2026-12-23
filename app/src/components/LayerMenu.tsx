import { useContext } from 'react'
import { LayerContext, choices, type Lens } from './MapLayers'
export function LayerMenu({ flow = false }: { flow?: boolean }) {
  const value = useContext(LayerContext)
  if (!value) return null
  const { trail } = value
  return (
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
  )
}
