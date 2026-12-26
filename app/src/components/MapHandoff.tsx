import { useState } from 'react'
import { handoff, type Handoff } from '../domain/workflow-baseline'

export function MapHandoff({entry,step,editable,busy,submit}:{
  entry?:Handoff & {recordedAt:string};step:number;editable:boolean;busy:boolean;submit:(value:Handoff|null)=>void
}) {
  const [editing,edit]=useState(false)
  const [role,setRole]=useState(entry?.role ?? '')
  const [note,setNote]=useState(entry?.note ?? '')
  const [status,set]=useState<Handoff['status']>(entry?.status ?? 'question')
  const [remove,ask]=useState(false)
  if(!editable && !entry)return null
  const input=handoff.safeParse({role,note,status})
  return <div className="cs-handoff">
    {entry && <div>
      <strong>{entry.status==='question'?'Open question':'Owner confirmed'} · {entry.role}</strong>
      <p>{entry.note}</p>
      <small>Local note · {new Date(entry.recordedAt).toLocaleString()} · No run evidence</small>
    </div>}
    {editable && (!editing ? <>
      <button disabled={busy} onClick={()=>edit(true)}>{entry?'Edit handoff':'Add a handoff'}</button>
      {entry && (remove ? <>
        <button disabled={busy} onClick={()=>submit(null)}>Confirm removal of this handoff</button>
        <button onClick={()=>ask(false)}>Keep handoff</button>
      </> : <button disabled={busy} onClick={()=>ask(true)}>Remove handoff</button>)}
    </> : <>
      <strong>Outside Studio · Step {step}</strong>
      <p>Describe the work between systems. Use roles and leave out names, email, credentials and case details.</p>
      <label>Responsible role<input maxLength={80} value={role} placeholder="Buyer" onChange={e=>setRole(e.target.value)}/></label>
      <label>What happens next?<input maxLength={320} value={note} placeholder="Who checks the revised delivery date?"
        onChange={e=>setNote(e.target.value)}/></label>
      <label>Review status<select value={status} onChange={e=>set(e.target.value as Handoff['status'])}>
        <option value="question">Open question</option><option value="confirmed">Confirmed with process owner</option>
      </select></label>
      {!input.success && role.trim() && note.trim() && <p role="alert">Use plain text without account details or credentials.</p>}
      <button disabled={busy || !input.success} onClick={()=>{if(input.success)submit(input.data)}}>Save local handoff</button>
      <button disabled={busy} onClick={()=>{setRole(entry?.role ?? '');setNote(entry?.note ?? '');set(entry?.status ?? 'question');edit(false)}}>Cancel handoff</button>
    </>)}
  </div>
}
