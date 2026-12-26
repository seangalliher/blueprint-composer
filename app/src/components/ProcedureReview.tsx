import { PdfLineEvidence } from './PdfLineEvidence'
import { useMemo, useRef, useState } from 'react'
import { wrappedActions } from '../domain/blueprint'
import { incompleteStep, procedureCues, candidatePassages, categories, listSuggestion, suggestedRoles, type Passage } from '../domain/procedure-review'
function ActionBoundary({ row, selectAction }: { row: Passage; selectAction: (action: string) => void }) {
  const choices = wrappedActions(row.quote)
  if (!choices.length) return null
  const selected = choices.indexOf(row.action)
  return (
    <label>
      Where does the action end?
      <select value={selected} onChange={event => selectAction(choices[Number(event.target.value)])}>
        {selected < 0 && <option value={-1} disabled>Custom wording</option>}
        {choices.map((action, index) => (
          <option key={index} value={index}>
            {index === choices.length - 1 ? 'Keep all lines' : 'After line ' + (index + 1) + ' · ' + action.slice(-36)}
          </option>
        ))}
      </select>
      <small>The full excerpt stays with the step. Check that the action includes any conditions.</small>
    </label>
  )
}

export function ProcedureReview({
  source,
  rows,
  change,
}: {
  source: string
  rows: Passage[]
  change: (r: Passage[]) => void
}) {
  const original=useRef<HTMLTextAreaElement>(null)
  const add=useRef<HTMLButtonElement>(null)
  const normalized=useMemo(()=>source.replace(/\r\n?/g,'\n'),[source])
  const {approvals,restrictions}=useMemo(()=>procedureCues(normalized,rows),[normalized,rows])
  const [ruleLimit,showRules]=useState(5)
  const [shown,reveal]=useState(5)
  const actions=useRef<Array<HTMLInputElement | null>>([])
  const fields=useRef<Array<HTMLInputElement | null>>([])
  const categoriesByStep=useRef<Array<HTMLSelectElement | null>>([])
  const [quote, select] = useState('')
  const update = (i: number, d: Partial<Passage>) =>
    change(rows.map((r, j) => (i === j ? { ...r, ...d } : r)))
  function focusStep(index:number,role=false){
    requestAnimationFrame(()=>{
      const target=index<0?original.current:role?fields.current[index]:actions.current[index]
      target?.focus()
    })
  }
  function move(i: number, offset: number) {
    const next = rows.slice()
    next.splice(i + offset, 0, ...next.splice(i, 1))
    change(next)
    focusStep(i+offset)
  }
  const [limit, more] = useState(10)
  const parts = source
    .split(/(?:\r?\n|(?<=[.!?])\s+)/)
    .map((t) => t.trim())
    .filter((t) => t && t.length <= 1200)
  const capture = (t: HTMLTextAreaElement) => {
    if (t.selectionEnd > t.selectionStart) select(t.value.slice(t.selectionStart, t.selectionEnd).trim())
  }
  const roles = suggestedRoles(rows)
  const suggestions = rows.length ? [] : candidatePassages(source)
  const incomplete=rows.findIndex(incompleteStep)
  const usable = quote.length > 0 && quote.length <= 1200
  return (
    <section className="procedure-review">
      <div className="procedure-source">
      <label>
        Original procedure
        <textarea
          ref={original}
          rows={source.length>300 ? 9 : 4}
          readOnly
          value={source}
          onSelect={(e) => capture(e.currentTarget)}
          onMouseUp={(e) => capture(e.currentTarget)}
          onKeyUp={(e) => capture(e.currentTarget)}
        />
      </label>
      <p>Highlight a passage or choose a line to add it as a step.</p>
      {[
        {title:'Check approval wording', cues:approvals, count:shown, more:reveal, type:'approval wording',
          help:'These English phrases may need a human decision. Check the surrounding text, especially exceptions and repeated wording. No steps change automatically.'},
        {title:'Check restrictions', cues:restrictions, count:ruleLimit, more:showRules, type:'restrictions',
          help:'Check for exceptions or actions the procedure forbids. Add any missing passage or review its step. Choosing Rule documents a limit without enforcing it.'},
      ].map(group=>group.cues.length>0 && <details key={group.type}>
        <summary>{group.title} ({group.cues.length})</summary>
        <p>{group.help}</p>
        {group.cues.slice(0,group.count).map(({start,end,index})=>{
          const phrase=normalized.slice(start,end)
          return <div key={start}>
            <blockquote className="procedure-quote">{phrase.slice(0,300)}{phrase.length>300?'…':''}</blockquote>
            {index!==undefined?<button type="button" onClick={()=>categoriesByStep.current[index]?.focus()}>
              Review classification for step {index+1}
            </button>:<button type="button" onClick={()=>{
              select(phrase)
              if(phrase.length<=1200 && rows.length<200)requestAnimationFrame(()=>add.current?.focus())
              else {
                original.current?.focus()
                original.current?.setSelectionRange(start,end)
              }
            }}>Select source passage</button>}
          </div>
        })}
        {group.cues.length>group.count && <button type="button" onClick={()=>group.more(group.count+5)}>Show more {group.type}</button>}
      </details>)}
      {parts.length > 0 && (
        <details open={!rows.length && (!suggestions.length || parts.length<=4)}>
          <summary>Choose a sentence or line</summary>
          <p>Check the boundaries before adding a step.</p>
          {parts.slice(0, limit).map((part, i) => (
            <button
              key={i}
              type="button"
              className="button button-secondary"
              aria-pressed={quote === part}
              onClick={() => select(part)}
            >
              {part}
            </button>
          ))}
          {parts.length > limit && (
            <button type="button" onClick={() => more(limit + 10)}>
              Show more lines
            </button>
          )}
        </details>
      )}
      {usable && <blockquote>Selection · {quote}</blockquote>}
      {quote.length > 1200 && <p>Choose up to 1,200 characters.</p>}
      <button
        type="button"
        className="button button-secondary"
        ref={add}
        disabled={!usable || rows.length >= 200}
        onClick={() => {
          change([...rows, { action: quote.length <= 120 ? quote : '', role: '', quote, kind: 'Task' }])
          focusStep(rows.length,quote.length<=120)
          select('')
        }}
      >
        Add selected passage
      </button>
      </div>
      <div className="procedure-actions">
      <strong>Process steps</strong>
      {roles.length>0 && <details>
        <summary>Review suggested roles ({roles.length})</summary>
        <p>These names come from the procedure. Applying them fills empty roles only. Check approvals separately.</p>
        <ol>
          {roles.map(({index,role})=><li key={index} value={index+1}>
            <strong>{role}</strong> · {rows[index].action}
          </li>)}
        </ol>
        <button type="button" onClick={()=>{
          const next=rows.slice()
          for (const {index,role} of roles) next[index]={...rows[index],role}
          change(next)
          const first=roles[0].index
          requestAnimationFrame(()=>fields.current[first]?.focus())
        }}>Fill suggested roles</button>
      </details>}
      {suggestions.length > 0 && (
        <details className="procedure-suggestions">
          <summary>Preview {suggestions.length} suggested steps</summary>
          <p>
            Check the original for missing steps, especially exceptions and sentences containing “not” or
            “never”. Add those passages manually. Give long excerpts a short action name before saving.
          </p>
          {suggestions.map((s, i) => (
            <blockquote key={i}>
              <b>
                {s.role} · {s.kind}
              </b>
              <br />
              {s.quote}
            </blockquote>
          ))}
          <button
            type="button"
            onClick={() => {
              select('')
              change(suggestions)
              requestAnimationFrame(()=>fields.current[0]?.focus())
            }}
          >
            Use suggestions for review
          </button>
        </details>
      )}
      {!rows.length && <p>{suggestions.length?'Review the suggestions or add a passage from the original procedure.':'Add a passage from the procedure to begin.'}</p>}
      {!!rows.length && <p role="status">
        {rows.length} {rows.length===1?'step':'steps'} · {rows.filter(incompleteStep).length} incomplete
      </p>}
      {incomplete>=0 && <button type="button" onClick={()=>focusStep(incomplete,incompleteStep(rows[incomplete])==='role')}>
        Complete {incompleteStep(rows[incomplete])} for step {incomplete+1}
      </button>}
      {rows.map((r, i) => {
        const hint=listSuggestion(r)
        return (
        <fieldset key={i}>
          <legend>Step {i + 1}</legend>
          <blockquote className="procedure-quote">{r.quote}</blockquote>
          {r.observation && <PdfLineEvidence observation={r.observation} />}
          <ActionBoundary row={r} selectAction={action => update(i, { action })} />
          <label>
            Action
            <input data-procedure-action="" ref={el=>{actions.current[i]=el}} maxLength={150} value={r.action} onChange={(e) => update(i, { action: e.target.value })} />
          </label>
          <div className="procedure-pair">
          <label>
            Responsible role
            <input data-procedure-role="" ref={el=>{fields.current[i]=el}} maxLength={120} value={r.role} onChange={(e) => update(i, { role: e.target.value })} />
          </label>
          <label>
            Classification
            <select ref={el=>{categoriesByStep.current[i]=el}} value={r.kind} onChange={(e) => update(i, { kind: e.target.value as Passage['kind'] })}>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          </div>
          <div className="pf-tools">
            {hint?.role && !r.role.trim() && <button type="button" onClick={()=>{
              update(i,{role:hint.role})
              requestAnimationFrame(()=>fields.current[i]?.focus())
            }}>
              Use role · {hint.role}
            </button>}
            {hint && hint.kind!=='Task' && r.kind==='Task' &&
              <button type="button" onClick={()=>{
                update(i,{kind:hint.kind})
                requestAnimationFrame(()=>categoriesByStep.current[i]?.focus())
              }}>
                {hint.kind==='Approval'?'Mark as human approval':'Mark as rule'}
              </button>}
            <button
              type="button"
              disabled={!usable}
              onClick={() => {
                update(i, { quote,observation:quote===r.quote?r.observation:undefined })
                focusStep(i)
                select('')
              }}
            >
              Replace excerpt
            </button>
            <button type="button" disabled={!i} onClick={() => move(i, -1)}>
              Move up
            </button>
            <button type="button" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
              Move down
            </button>
            <button type="button" onClick={() => {
              change(rows.filter((_, j) => i !== j))
              focusStep(Math.min(i,rows.length-2))
            }}>
              Remove
            </button>
          </div>
        </fieldset>
        )
      })}
      </div>
    </section>
  )
}
