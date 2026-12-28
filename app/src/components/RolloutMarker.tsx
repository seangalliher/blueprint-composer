import type {rolloutMarker} from '../domain/operating-peers'

export function RolloutMarker({marker}:{marker:ReturnType<typeof rolloutMarker>}) {
  if(!marker)return <p>Adoption date unknown</p>
  const {began,planned,adopted,shift}=marker
  return <>
    {began && <p>Rollout began {began}</p>}
    {planned && <p>Planned adoption {planned}</p>}
    <strong>Reported full adoption {adopted}</strong>
    {shift!==null && <p>{shift===0?'On schedule':
      Math.abs(shift)+(Math.abs(shift)===1?' day':' days')+(shift>0?' late':' early')}</p>}
  </>
}
