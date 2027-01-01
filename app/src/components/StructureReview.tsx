import { structureReview } from '../domain/structure-review'

export function StructureReview({plan,recorded}:{plan:string;recorded?:string|null}){
  const {rows}=structureReview(plan,recorded)
  if(!rows.length)return null
  return <details className="structure-review">
    <summary>Review account structures · {rows.length}</summary>
    <ul>{rows.map(row=><li key={row.name}><strong>{row.name}</strong> · {row.status}</li>)}</ul>
    {rows.some(row=>row.status==='Review name') && <p>Check for repeated names or differences in capitalization.</p>}
    <p>These are design values and manual observations. The initial ledger check does not verify active structures or their assignment to this company.</p>
  </details>
}
