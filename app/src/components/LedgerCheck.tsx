import { readSavedFinance } from '../ui/finance-results'
import { FinanceHistory } from './FinanceHistory'
import { useEffect, useMemo, useState } from 'react'
import { companyNextStep, comparisons, ledgerSelection, prerequisites, type FinanceReceipt, type LedgerScope } from '../domain/ledger-check'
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
  const before = useMemo(()=>ledgerSelection(view),[view])
  const after = useMemo(()=>ledgerSelection(view,true),[view])
  const [compare, choose] = useState(false)
  const [started, freeze] = useState(false)
  if (!before) return <p>For a sandbox comparison, save a company with a unique target, a short alphanumeric code and simple chart and calendar names.</p>
  const selection = compare && after ? after : before
  return <details className="ledger-check">
    <summary>{before.preflight ? 'Check a proposed company in Finance' : 'Compare an existing company with Finance'}</summary>
    {after && <label>When are you checking Finance?
      <select value={selection.afterSetup ? 'after' : 'before'} disabled={started}
        onChange={event=>choose(event.target.value==='after')}>
        <option value="before">Before setup · check availability</option>
        <option value="after">After setup · compare the company and ledger</option>
      </select>
    </label>}
    {selection.afterSetup && <p>Use this after an administrator sets up the company. This compares four values with the saved proposal. It cannot confirm who created the company, verify its address or clear a preflight warning.</p>}
    <LedgerSession key={selection.afterSetup?'after':'default'} view={view} selection={selection} lock={lock} freeze={freeze} />
  </details>
}

function LedgerSession({view,selection,lock,freeze}:{
  view:CompanyView; selection:LedgerScope; lock:(value:boolean)=>void; freeze:(value:boolean)=>void
}) {
  const [previous, remember] = useState<FinanceReceipt>()
  const [unavailable, failed] = useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    const {signal}=controller
    if (selection) readSavedFinance(selection,signal)
      .then(data=>{if(!signal.aborted) remember(data)})
      .catch(()=>{if(!signal.aborted) failed(true)})
    return ()=>controller.abort()
  },[selection])
  const [target, choose] = useState<{environment:string; account:string; signInKey:string; host:string}>()
  const [review, confirm] = useState<{id:string;name:string}>()
  const [draft, save] = useState<{id:string;url:string}>()
  const [result, show] = useState<Finding>()
  const [message, say] = useState('')
  const [stopped, stop] = useState(false)
  const path = '/api/guide/ledger-'
  const preflight = selection.preflight
  const flags = result?.comparison ?? (!result && !review ? previous?.comparison : undefined)
  function visible(key:string, conflict=false) {
    if (!flags || typeof flags[key] !== 'boolean') return null
    return <strong>{flags[key] ? conflict ? 'Already visible · stop' : 'Found' :
      conflict ? 'No record visible · verify separately' : 'Not confirmed · check reference'}</strong>
  }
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
          method:'POST',body:JSON.stringify({...target,selection}),
        },180000))
        freeze(true)
        say('Validated. Create a manual workflow in this sandbox only if the target and settings are correct.')
      } else if (!draft) {
        say('Creating and verifying one Studio draft…')
        save(await requestJson<{id:string;url:string}>(path+'create',{
          method:'POST',body:JSON.stringify({id:review.id}),
        },180000))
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
  return <>
    <p>{preflight ? 'Check for a conflicting code and look up the three shared ledger settings. The workflow sends no address or legal name. Check similar names and addresses separately before creation.' :
      'One manual Studio workflow reads the legal entity and ledger for '+selection.entity+' only.'}
      {' '}No ERP changes, agents or messages. Completed checks are saved locally.</p>
    {(!target || result) && <FinanceHistory key={JSON.stringify(selection)} selection={selection}/>}
    {unavailable && <p>Could not load the last saved check.</p>}
    {previous && !review && <section>
      <h4>Last completed check · {new Date(previous.checkedAt).toLocaleString()}</h4>
      <p>{previous.host} · Historical result. Recheck before making decisions.</p>
      <a href={previous.workflow} target="_blank" rel="noreferrer">View saved workflow</a>
      <button type="button" onClick={()=>downloadText('saved-finance-check.json',JSON.stringify({
        schema:'composer.finance.receipt.v1',...previous,
      },null,2))}>Download saved check</button>
    </section>}
    <p>Company design v{selection.version} · {target?.account} · {target?.host} · {selection.environment}</p>
    {preflight ? <ul>{prerequisites.map(([,key,label,,,source])=><li key={key}>
      {label} · {selection[source]} {visible(key,source==='entity')}
    </li>)}</ul> : <ul>{comparisons.map(([,key,label]) => <li key={key}>
      {label} · {selection[key]} {flags && <strong>{flags[key] === true ? 'Matches' :
        flags[key] === false ? 'Differs' : 'Unknown'}</strong>}
    </li>)}</ul>}
    {preflight && flags && <section>
      <h4>Next step</h4>
      <p>{companyNextStep(flags,!!view.history[0]?.draft.core?.profile)}</p>
      <details>
        <summary>How company setup proceeds</summary>
        <ol>
          <li>Verify the legal entity code, name and address. After authorized creation, read the entity back and check whether it already has a ledger.</li>
          <li>Confirm the chart, fiscal calendar and accounting currency before any transactions. Verify the ledger and generated periods.</li>
          <li>Check accounts, dimensions and active account structures before journals and posting rules.</li>
          <li>Confirm sites and warehouses, then validate purchasing and payables controls before enabling invoice workflows.</li>
        </ol>
        <p>After an interruption, check the last saved record in Finance before repeating a step.</p>
      </details>
    </section>}
    {review && <p>{review.name}</p>}
    {draft && <a target="_blank" rel="noreferrer" href={draft.url}>Open workflow in Studio</a>}
    <p role="status">{message}</p>
    {!stopped && !result && <button type="button" onClick={act}>
      {!target ? 'Review ledger target' : !review ? (preflight ? 'Validate preflight' : 'Validate comparison') :
        !draft ? (preflight ? 'Create preflight draft' : 'Create comparison draft') : 'Activate, check once and disable'}
    </button>}
    {result?.comparison && <button type="button" onClick={()=>downloadText('private-ledger-check.json',JSON.stringify({
      schema:'composer.ledger.check.v1',selection,host:target?.host,workflow:draft?.url,result,
    },null,2))}>Download private comparison</button>}
  </>
}
