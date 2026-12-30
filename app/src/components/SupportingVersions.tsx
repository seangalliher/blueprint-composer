import {useState} from 'react'
import {supportLimit,type Report} from '../domain/operating-history'

export function VersionFields({changed}:{changed:()=>void}){
  const [rows,set]=useState<number[]>([])
  const [next,count]=useState(1)
  return <div>
    {rows.length>0 && <p>Use one entry per agent or workflow from the source reference.
      If a version changed, record separate date ranges. Leave out credentials and personal data.</p>}
    {rows.map((id,index)=><fieldset key={id}>
      <legend>Supporting automation {index+1}</legend>
      <label>Type<select name="automationType" required defaultValue="">
        <option value="">Choose type</option><option>Agent</option><option>Workflow</option>
      </select></label>
      <label>Component name<input name="automationName" maxLength={160} required/></label>
      <label>Reported version<input name="automationVersion" maxLength={160} required/></label>
      <button className="button button-secondary" type="button" onClick={()=>{
        set(rows.filter(row=>row!==id))
        changed()
      }}>Remove entry {index+1}</button>
    </fieldset>)}
    <button className="button button-secondary" type="button" disabled={rows.length>=supportLimit} onClick={()=>{
      set([...rows,next])
      count(next+1)
      changed()
    }}>Add agent or workflow version</button>
  </div>
}

export function SupportingVersions({entries}:{entries:Report['supportingVersions']}){
  if(!entries?.length)return <p>No component versions reported.</p>
  return <>
    <p>Owner-reported versions · Execution unverified</p>
    <ul>{entries.map((entry,index)=><li key={index}>{entry.kind} · {entry.name} · {entry.version}</li>)}</ul>
  </>
}
