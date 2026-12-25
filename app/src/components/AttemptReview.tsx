import { useEffect, useRef, useState } from 'react'
import { attemptReview, historyPath, revisionKey, type Design } from '../ui/deployment-review'
import { loadProcessHistory } from '../ui/process-catalog-helpers'
import type { Choice } from '../ui/deployment-selection'

const explanation = {
  incomplete:'History unavailable or incomplete. Check the saved attempts individually.',
  active:'A draft is queued or running. Wait for it to finish.',
  uncertain:'An attempt needs review. Check Studio before trying again.',
  detached:'A saved draft has no matching link. Inspect the existing workflow in Studio.',
  changed:'Revision changed. Review the current process and reselect it.',
  missing:'Design unavailable. Check the company filter and workspace.',
}

type Item={c:Choice;d?:Design}
type Result=Item & {reason:keyof typeof explanation}


export function AttemptReview({items,environment,disabled}:{
  items:Item[];environment?:string;disabled:boolean
}) {
  const active=useRef<AbortController|undefined>(undefined)
  const [count,report]=useState<number>()
  const [results,show]=useState<Result[]>()
  useEffect(()=>()=>active.current?.abort(),[])
  async function check() {
    if (active.current || disabled) return
    const controller=new AbortController()
    const {signal}=controller
    active.current=controller
    report(0)
    show(undefined)
    const findings:Result[]=[]
    try {
      for (const [i,item] of items.entries()) {
        if (signal.aborted) return
        const {d,c}=item
        if (!d?.blueprint) findings.push({...item,reason:'missing'})
        else {
          try {
            const history=await loadProcessHistory(c.id,11,signal)
            const reason=attemptReview(d.process,history,environment)
            if (reason!=='clear') findings.push({...item,reason})
            else if (revisionKey(d)!==c.pin) findings.push({...item,reason:'changed'})
          } catch {
            if (signal.aborted) return
            findings.push({...item,reason:'incomplete'})
          }
        }
        if (!signal.aborted) report(i+1)
      }
      if (!signal.aborted) show(findings)
    } finally {
      active.current=undefined
      report(undefined)
    }
  }
  return <section className="deploy-check" aria-label="Saved draft attempts">
    <button type="button" className="button button-secondary" disabled={disabled || count!==undefined}
      onClick={()=>void check()}>Check saved attempts</button>
    {count!==undefined && <button type="button" className="button button-secondary"
      onClick={()=>active.current?.abort()}>Stop local check</button>}
    <p role="status">{count!==undefined?'Checking local history · '+count+' of '+items.length:
      results?results.length+' of '+items.length+' need attention. Local snapshot only.':
      'Find unfinished drafts across this selection without contacting Studio.'}</p>
    {results && <>
      <p>Active and uncertain attempts count across all destinations. Missing links are checked {environment?'for the selected environment':'across environments'}. Always verify in Studio before retrying.</p>
      {results.length>0 && <ul>{results.map(({c,d,reason})=><li key={c.id}>
        <strong>{d?.company && d.company+' · '}{d?.process.name ?? c.name}</strong> · {explanation[reason]}{' '}
        {d?.blueprint && <a href={historyPath(d)}>View history for {d.process.name}</a>}
      </li>)}</ul>}
    </>}
  </section>
}
