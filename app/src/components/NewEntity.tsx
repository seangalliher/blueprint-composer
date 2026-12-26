import { ProposalComparison } from './ProposalComparison'
import { useState } from 'react'
import { validId, type CoreFoundation } from '../domain/core-foundation'
import { type CompanyView, entityConflicts } from '../domain/company-design'
import { emptyProfile, profileFields, discoveryFile, discoveryPrompt } from '../domain/entity-intent'
import { downloadText, requestJson } from '../ui/workbench'

export function NewEntity({core,name,country,change}: {
  core: CoreFoundation
  name: string
  country: string
  change: (next: CoreFoundation) => void
}) {
  if (!validId(core.environmentId) || !/^[A-Z]{2}$/.test(country))
    return <p>Enter an environment ID and a two-letter country code in Configuration to prepare a legal entity.</p>
  const profile = core.profile
  if (!profile) return <button type="button" onClick={() => change({...core,profile:{...emptyProfile(),legalName:name}})}>Prepare legal entity</button>
  return <section>
    <h3>Proposed legal entity · {core.entity} · {country}</h3>
    <p>Saved in local revision history. Use a business address and leave out personal contacts, tax IDs and banking details.</p>
    {[0,4].map((start,i) => <div key={start}>
      <h4>{i ? 'Registered business address' : 'Company details'}</h4>
      <div className="entity-fields">
        {profileFields.slice(start,i ? undefined : 4).map(([key,label]) => <label key={key}>{label}
          <input autoComplete="off" maxLength={160} value={profile[key]} onChange={e => change({...core, profile:{...profile,[key]:e.target.value}})} />
        </label>)}
      </div>
    </div>)}
    <p>Use Review to prepare a read-only Finance check. Saving creates no ERP records.</p>
    <button type="button" onClick={() => {
      if (confirm('Remove private details from this draft? Saved revisions remain unchanged.')) change({...core,profile:undefined})
    }}>Remove proposed details</button>
  </section>
}

function proposal(view:CompanyView) {
  const rev = view.history[0]
  const company = view.current.company
  if (!rev || rev.company !== company.id || rev.fingerprint !== view.fingerprint ||
      (view.duplicate && entityConflicts(rev.draft,view.peers).length)) return
  return discoveryFile(rev.draft,company.entity,rev.version)
}
export function DiscoveryHandoff({view,dirty}:{view:CompanyView;dirty:boolean}) {
  const [message,set] = useState('')
  const file = !dirty && proposal(view)
  if (!file) return <p>Complete and save the legal entity details and ledger references, then resolve any target conflicts to download a private proposal.</p>
  const json = JSON.stringify(file,null,2)
  async function download(){
    try {
      const fresh = await requestJson<CompanyView>('/api/company-design/'+view.current.company.id)
      if (JSON.stringify(proposal(fresh),null,2) !== json) {
        set('The target or revision changed. Reopen the company model to review it.')
        return
      }
      downloadText('private-finance-proposal.json',json)
      set('Private download requested. Keep this file out of shared libraries.')
    } catch {set('Could not verify the current revision. Reopen the company model.')}
  }
  return <section className="entity-review">
    <h3>Read-only Finance check · v{file.revision}</h3>
    <p>This file includes your business address and environment ID. Attach it only in an authorized ERP MCP client with read-only access and use the prompt below. Composer has not contacted Finance.</p>
    <details><summary>Preview private proposal</summary><pre>{json}</pre></details>
    <button type="button" onClick={download}>Download private proposal</button>
    <details><summary>Read-only prompt</summary>
      <p>{discoveryPrompt}</p>
      <button type="button" onClick={async () => {
        try {await navigator.clipboard.writeText(discoveryPrompt); set('Prompt copied.')}
        catch {set('Select and copy the prompt above.')}
      }}>Copy read-only prompt</button>
    </details>
    <ProposalComparison key={view.current.company.id+'-'+file.revision} proposal={file} current={async()=>{
      const fresh = await requestJson<CompanyView>('/api/company-design/'+view.current.company.id)
      return JSON.stringify(proposal(fresh),null,2) === json
    }}/>
    <p role="status">{message}</p>
  </section>
}
