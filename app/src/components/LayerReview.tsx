import { useState } from 'react'
import { dependentLayers, layerLabels, type templateLayers } from '../domain/template-layers'

type Bundle=ReturnType<typeof templateLayers>['groups'][number]
function LayerReview({collection,processes}:Bundle) {
  type Layer=keyof typeof layerLabels
  const [key,pick]=useState<Layer>('app')
  const assets=collection.assets
  const affected=dependentLayers(collection,key)
  const separate=(Object.keys(layerLabels) as Layer[]).filter(k=>k!==key && !affected.includes(k))
  return <details>
    <summary>What if a dependency is unavailable?</summary>
    <label>Unavailable item
      <select value={key} onChange={e=>pick(e.target.value as Layer)}>
        {(Object.keys(layerLabels) as Layer[]).filter(k=>k!=='process').map(k=>
          <option key={k} value={k}>{layerLabels[k]} · {assets[k].name}</option>)}
      </select>
    </label>
    <div role="status">
      <p><b>Processes to review</b> · {processes.join(', ')}</p>
      <p><b>Depends on this item</b> · {affected.filter(k=>k!=='process').map(k=>layerLabels[k]+' · '+assets[k].name).join(', ') || 'Only the process itself'}</p>
      {!!separate.length && <p><b>Can review separately</b> · {separate.map(k=>layerLabels[k]).join(', ')}</p>}
    </div>
    <small>Based on this collection’s requirements. No connection or deployment checks.</small>
  </details>
}

export function CollectionRequirements({collection:c,processes}:Bundle) {
  return <>
    <ul>
      <li>Company inputs · {c.assets.company.source === 'manual' ? 'Manual' : 'Dynamics 365'} · {c.assets.company.inputs.join(', ')}</li>
      <li>Workflow · {c.assets.workflow.name}</li>
      <li>App · {c.assets.app.name}</li>
      <li>Agent · {c.assets.agent.name}</li>
      <li>Skill · {c.assets.skill.name}</li>
      <li>Business skill · {c.assets.businessSkill.name}</li>
    </ul>
    <LayerReview collection={c} processes={processes}/>
  </>
}
