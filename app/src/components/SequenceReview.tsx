import { scopedObservation, type CoreFoundation } from '../domain/core-foundation'
import { assignmentReview, sequenceAssignments, sequenceScopes, type Assignment } from '../domain/number-sequences'

function Entries({ title, rows, update }: {
  title: string
  rows: Assignment[]
  update: (rows: Assignment[]) => void
}) {
  return <section aria-label={title + ' number sequences'}>
    <h4>{title} assignments</h4>
    {rows.map((row,index)=>{
      const replace = (patch:Partial<Assignment>) => update(rows.map((r,i)=>i===index ? {...r,...patch} : r))
      const field = (key:'module'|'reference'|'unit'|'code', label:string) =>
        <label>{label}<input maxLength={100} value={row[key] ?? ''}
          onChange={e=>replace({[key]:e.target.value})}/></label>
      return <section key={index} aria-label={title+' assignment '+(index+1)} className="core-setting">
        {field('module','Module')}
        {field('reference','Reference')}
        <label>Scope<select value={row.scope} onChange={e=>replace({
          scope:e.target.value as Assignment['scope'],unit:undefined,
        })}>{sequenceScopes.map(scope=><option key={scope}>{scope}</option>)}</select></label>
        {row.scope==='Operating unit' && field('unit','Operating unit ID')}
        {field('code','Sequence code')}
        <button type="button" aria-label={'Remove '+title.toLowerCase()+' assignment '+(index+1)}
          onClick={()=>update(rows.filter((_,i)=>i!==index))}>Remove</button>
      </section>
    })}
    {!sequenceAssignments.safeParse(rows).success && <p role="alert">Complete each field and use each module, reference and scope combination only once.</p>}
    <button type="button" disabled={rows.length>=100}
      onClick={()=>update([...rows,{module:'',reference:'',scope:'Company',code:''}])}>
      Add {title.toLowerCase()} assignment
    </button>
  </section>
}

export function SequenceReview({core,entity,change}:{
  core:CoreFoundation
  entity:string
  change?:(next:CoreFoundation)=>void
}) {
  const recorded=scopedObservation(entity,core)
  const plan=sequenceAssignments.safeParse(core.sequences ?? [])
  const entries=sequenceAssignments.safeParse(recorded?.sequences ?? [])
  const rows=plan.success && entries.success ? assignmentReview(plan.data,entries.data) : []
  return <details className="setup-changes">
    <summary>Number sequences · {core.sequences?.length ?? 0} planned</summary>
    <p>Company and legal entity use {core.entity}. Shared sequences can affect other companies. Fiscal period variants need separate review.</p>
    {change && <>
      <Entries title="Planned" rows={core.sequences ?? []}
        update={sequences=>change({...core,sequences:sequences.length ? sequences : undefined})}/>
      {recorded && <Entries title="Recorded" rows={recorded.sequences ?? []}
        update={sequences=>change({...core,observation:{...recorded,sequences:sequences.length ? sequences : undefined}})}/>}
    </>}
    {recorded?.sequences?.length ? <p>Manual entry · {recorded.source} · {recorded.date}</p> : null}
    {rows.map(({row,actual,status},i)=><section key={i}>
      <strong>{row.module} / {row.reference}</strong>
      <p>{row.scope} {row.unit} · {status}</p>
      <small>{status!=='Recorded only' && 'Planned '+row.code}{actual && (status==='Recorded only'?'':' · ')+'Recorded '+actual}</small>
    </section>)}
    <p>Composer has not assigned or verified these sequences in Finance.</p>
  </details>
}
