import {useState} from 'react'
import {companyLabel, type Company} from '../domain/companies'
import {groupKey, type HomeGroup} from '../domain/home-scope'
import {Modal} from '../ui/Controls'
import {requestJson} from '../ui/workbench'

export type ScopeProps = {
  scope:string
  groups:HomeGroup[]
  chooseScope:(id:string, groups?:HomeGroup[])=>void
}

export function HomeScope({scope,groups,chooseScope,companies}:ScopeProps & {companies:Company[]}) {
  const [editing,edit]=useState<HomeGroup|null>()
  const selected=groups.find(g=>groupKey(g)===scope)
  const available=scope==='enterprise'||selected||companies.some(c=>c.id===scope)
  return <div className="home-scope">
    <label>Working with
      <select value={scope} onChange={e=>chooseScope(e.target.value)}>
        {!available&&<option disabled value={scope}>Selection changed</option>}
        <option value="enterprise">Entire enterprise</option>
        {!!groups.length&&<optgroup label="Company groups">
          {groups.map(g=><option key={g.id} value={groupKey(g)}>{g.name} ({g.members.length})</option>)}
        </optgroup>}
        <optgroup label="Companies">
          {companies.map(c=><option key={c.id} value={c.id}>{companyLabel(c)}</option>)}
        </optgroup>
      </select>
    </label>
    {selected&&<button onClick={()=>edit(selected)}>Edit group</button>}
    <button onClick={()=>edit(null)}>New group</button>
    {!available&&<p role="status">Choose a current company or group to continue.</p>}
    {editing!==undefined&&<GroupEditor group={editing} companies={companies}
      close={()=>edit(undefined)} save={chooseScope}/>}
  </div>
}

function GroupEditor({group,companies,close,save}:{
  group: HomeGroup|null; companies:Company[]; close:()=>void; save:ScopeProps['chooseScope']
}) {
  const [name,rename]=useState(group?.name??'')
  const [members,select]=useState(group?.members??[])
  const [query,search]=useState('')
  const [busy,wait]=useState(false)
  const [removing,confirm]=useState(false)
  const [error,warn]=useState(false)
  const matches=companies.filter(c=>(companyLabel(c)+' '+c.entity).toLowerCase().includes(query.trim().toLowerCase()))
  async function submit(){
    if(busy)return
    wait(true)
    warn(false)
    try {
      const result=await requestJson<{groups:HomeGroup[];saved?:HomeGroup}>('/api/home-groups',{
        method:'POST',body:JSON.stringify(removing?{id:group?.id,version:group?.version,remove:true}:{...group,name,members})
      })
      save(result.saved?groupKey(result.saved):'enterprise',result.groups)
      close()
    } catch {warn(true);wait(false)}
  }
  return <Modal title={group?'Edit company group':'New company group'} titleId="home-group-title" onClose={()=>{if(!busy) close()}}>
    <form className="group-editor" onSubmit={e=>{e.preventDefault();void submit()}}>
      {removing?<p>Remove “{group?.name}” and return to the entire enterprise? All companies and designs will remain.</p>:<>
        <p>Group companies for this workspace. Companies can belong to more than one group. Membership does not change access or ownership.</p>
        <label>Group name<input required maxLength={80} value={name} onChange={e=>rename(e.target.value)}/></label>
        <label>Find companies<input type="search" value={query} onChange={e=>search(e.target.value)}/></label>
        <fieldset><legend>{members.length} selected</legend>
          {matches.map(c=><label key={c.id}><input type="checkbox" checked={members.includes(c.id)}
            onChange={e=>select(e.target.checked?[...members,c.id]:members.filter(id=>id!==c.id))}/>{companyLabel(c)}</label>)}
          {!matches.length&&<p>No matching companies.</p>}
        </fieldset>
      </>}
      {error&&<p role="alert">Could not save. Check the name is unique and refresh Home before retrying.</p>}
      <div className="pf-actions">
        {group&&!removing&&<button type="button" disabled={busy} onClick={()=>confirm(true)}>Remove group</button>}
        <button type="button" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" disabled={busy||(!removing&&(!members.length||!name.trim()))} className="pf-primary">{removing?'Confirm removal':'Save group'}</button>
      </div>
    </form>
  </Modal>
}
