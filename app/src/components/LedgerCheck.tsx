import { useState } from 'react'
import { comparisons, ledgerSelection } from '../domain/ledger-check'
import type { CompanyView } from '../domain/company-design'
import { fetchStudioConnectionStatus } from '../ui/studio-mcp-client'
import { downloadText, requestJson } from '../ui/workbench'

type Finding = {
  outcome: string
  disabled: boolean
  comparison?: Record<string,boolean>
  checkedAt?: string
  runId?: string
  revision?: string
}

export function LedgerCheck({ view, lock }: { view: CompanyView; lock: (value:boolean)=>void }) {
  const selection = ledgerSelection(view)
  const [target, choose] = useState<{environment:string; account:string; signInKey:string; host:string}>()
  const [review, confirm] = useState<{id:string;name:string}>()
  const [draft, save] = useState<{id:string;url:string}>()
  const [result, show] = useState<Finding>()
  const [message, say] = useState('')
  const [stopped, stop] = useState(false)
  if (!selection) return <p>For a sandbox comparison, save an existing company with a unique target, a short alphanumeric code and simple chart and calendar names.</p>
  const path = '/api/guide/ledger-'
  async function act() {
    if (!selection || stopped || result) return
    lock(true)
    say('Checking the selected sandbox…')
    try {
      if (!target) {
        const s = await fetchStudioConnectionStatus()
        const env = s.environment
        if (!s.ready || !s.environmentAllowed || !s.account || !s.signInKey ||
            env?.type?.toLowerCase() !== 'sandbox' || env.id.toLowerCase() !== selection.environment.toLowerCase() ||
            !/^[a-zA-Z0-9-]{1,63}$/.test(env.name)) {
          say('Choose the matching Studio sandbox in Connections. This preview needs a sandbox named after its Finance host.')
          return
        }
        choose({environment:env.id,account:s.account,signInKey:s.signInKey,host:env.name.toLowerCase()+'.operations.dynamics.com'})
        say('Verify this Finance hostname independently before validating. Validation sends the displayed settings to Studio.')
      } else if (!review) {
        say('Checking Finance fields and validating the comparison in Studio…')
        confirm(await requestJson<{id:string;name:string}>(path+'validate',{
          method:'POST',body:JSON.stringify({...target,selection}),signal:AbortSignal.timeout(180000),
        }))
        say('Validated. Create a manual workflow in this sandbox only if the target and settings are correct.')
      } else if (!draft) {
        say('Creating and verifying one Studio draft…')
        save(await requestJson<{id:string;url:string}>(path+'create',{
          method:'POST',body:JSON.stringify({id:review.id}),signal:AbortSignal.timeout(180000),
        }))
        say('Draft verified. Running may consume credits. Studio retains run history including the selected fields. Composer will activate once and attempt to disable the workflow afterward.')
      } else {
        say('Checking Finance and waiting for deactivation…')
        const options = { method:'POST',body:JSON.stringify({id:draft.id}) }
        // A lost acknowledgement must never turn into another execution.
        await requestJson(path+'test', options).catch(()=>undefined)
        let finding: Finding | undefined
        const until = Date.now()+480000
        while (Date.now()<until) {
          const status = await requestJson<{pending:boolean;url:string;message?:string;result?:Finding}>('/api/guide/result',options)
          if (status.url !== draft.url) throw Error('Different workflow returned.')
          if (!status.pending) {
            if (!status.result) throw Error(status.message || 'Unknown result.')
            finding = status.result
            break
          }
          await new Promise(resolve=>setTimeout(resolve,2500))
        }
        if (!finding) throw Error('The check is taking longer than expected.')
        show(finding)
        say(finding.outcome + (finding.disabled ? ' Workflow disabled.' : ' Check deactivation in Studio.'))
      }
    } catch (e) {
      stop(!!review)
      say((e instanceof Error ? e.message : 'Check the sandbox connection.') +
        (review ? ' Inspect Studio for this workflow and confirm it is disabled before any further attempt.' : ''))
    } finally { lock(false) }
  }
  return <details className="ledger-check">
    <summary>Compare an existing company with Finance</summary>
    <p>One manual Studio workflow reads the legal entity and ledger for {selection.entity} only. No ERP changes, agents or messages. Results stay here until you leave Review.</p>
    <p>Company design v{selection.version} · {target?.account} · {target?.host} · {selection.environment}</p>
    <ul>{comparisons.map(([,key,label]) => <li key={key}>
      {label} · {selection[key]} {result?.comparison && <strong>{result.comparison[key] === true ? 'Matches' :
        result.comparison[key] === false ? 'Differs' : 'Unknown'}</strong>}
    </li>)}</ul>
    {review && <p>{review.name}</p>}
    {draft && <a target="_blank" rel="noreferrer" href={draft.url}>Open workflow in Studio</a>}
    <p role="status">{message}</p>
    {!stopped && !result && <button type="button" onClick={act}>
      {!target ? 'Review ledger target' : !review ? 'Validate comparison' : !draft ? 'Create comparison draft' : 'Activate, check once and disable'}
    </button>}
    {result?.comparison && <button type="button" onClick={()=>downloadText('private-ledger-check.json',JSON.stringify({
      schema:'composer.ledger.check.v1',selection,host:target?.host,workflow:draft?.url,result,
    },null,2))}>Download private comparison</button>}
  </details>
}
