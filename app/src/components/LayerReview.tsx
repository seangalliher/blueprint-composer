import { useState } from 'react'
import type { collectionFit } from '../domain/collection-fit'
import { dependentLayers, layerLabels, type templateLayers } from '../domain/template-layers'

function value(input:unknown) {
  if (input===undefined) return 'Unassigned'
  if (Array.isArray(input)) return input.join(', ') || 'None'
  return input==='dynamics365'?'Dynamics 365':String(input)
}

export function CompanyFit({fit}: {fit:ReturnType<typeof collectionFit>}) {
  if (!fit) return null
  if (fit.invalid) return <p role="alert">A required step is missing or incompatible. Repair the shared blueprint before adding it.</p>
  const {collection,uses}=fit
  const review=uses.filter(u=>!u.comparison?.identical)
  const labels=(keys:(keyof typeof layerLabels)[])=>keys.map(k=>layerLabels[k]).join(', ')
  return <div className="company-fit">
    <strong>Collection v{collection.revision} · {uses.length===0 ? 'New to this company' :
      review.length ? 'Review differences' : 'Matching definitions'}</strong>
    {!uses.length ? <p>No other process here references this collection.</p> :
      uses.map(({id,name,owner,revision,comparison:c})=><details key={id}>
        <summary>{name} · v{revision} · {!c?'Check step links':c.identical?'Matches':'Differs'}</summary>
        <p>Process owner · {owner || 'Unassigned'}</p>
        {!c ? <p>Local steps or requirements are missing or incompatible. Check this process before reusing a component.</p> : <>
          {c.titleChanged && <p>The collection name differs.</p>}
          {c.examplesChanged && <p>Test examples differ.</p>}
          {!!c.changed.length && <p>Different definitions · {labels(c.changed)}</p>}
          {c.differences.map(d=><div className="fit-change" key={d.layer+'.'+d.field}>
            <b>{layerLabels[d.layer]} {d.field.replace(/([A-Z])/g,' $1').toLowerCase()}</b>
            <div>Here · {value(d.local)}</div>
            <div>Incoming · {value(d.incoming)}</div>
          </div>)}
          {!!c.review.length && <p>Depends on a change · {labels(c.review)}</p>}
          {!!c.same.length && <p>Matching definitions · {labels(c.same)}</p>}
        </>}
      </details>)}
    {!!uses.length && <small>Comparing design definitions only. Local changes and live connections stay separate.</small>}
  </div>
}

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
