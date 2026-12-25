import { useState } from 'react'
import type { Adoption } from '../domain/companies'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { designDifferences } from '../domain/design-differences'

type Variant={name:string;p:ManagedProcess;b?:Blueprint;adoption?:Adoption}

function Compare({a,b}:{a:Variant;b:Variant}){
  const fields=[
    ['Owner',a.p.ownerRole,b.p.ownerRole],
    ['Reviewer',a.adoption?.reviewer,b.adoption?.reviewer],
    ['Goal',a.p.outcome.description,b.p.outcome.description],
    ['Measure',a.p.outcome.direction+' · '+a.p.outcome.metric,b.p.outcome.direction+' · '+b.p.outcome.metric],
    ['Current practice',a.adoption?.today,b.adoption?.today],
    ['Local changes',a.adoption?.changes,b.adoption?.changes],
  ].filter(([,x,y])=>(x||'')!==(y||'')).map(([title,left,right])=>({title,left:left||'Not specified',right:right||'Not specified'}))
  const sameSource=(a.adoption?.baseId??a.b?.id)===(b.adoption?.baseId??b.b?.id)
  const diff=a.b&&b.b&&sameSource?designDifferences(a.b,b.b):undefined
  const items=[...fields,...(diff?.changes??[])]
  function revision(v:Variant){
    const link=v.adoption
    return <div><small>{v.name}</small>Process v{v.p.version} · {v.b?'Blueprint v'+v.b.version:'Blueprint unavailable'}
      {link&&<p>From shared process v{link.sourceVersion} · blueprint v{link.baseVersion}</p>}</div>
  }
  return <>
    <div className="company-context">{revision(a)}{revision(b)}</div>
    <p role="status">{diff?diff.common+' matching steps':'Step comparison unavailable. Check the source designs.'} · {items.length} {items.length===1?'difference':'differences'}</p>
    {items.map((item,i)=><section key={i}>
      <strong>{item.title}</strong>
      <div className="company-context">
        <div><small>{a.name}</small><span>{item.left}</span></div>
        <div><small>{b.name}</small><span>{item.right}</span></div>
      </div>
    </section>)}
    <p>Compares saved process details, step definitions and routes. Check source evidence, ERP settings and deployed workflows separately.</p>
  </>
}

export function CompanyDifferences({variants,focus}:{variants:Variant[];focus:string}){
  const [open,show]=useState(false)
  const [first,left]=useState(focus)
  const [second,right]=useState(variants.find(v=>v.p.id!==focus)?.p.id)
  const a=variants.find(v=>v.p.id===first)
  const b=variants.find(v=>v.p.id===second)
  return <details className="company-differences" onToggle={e=>show(e.currentTarget.open)}>
    <summary>Compare designs side by side</summary>
    <div className="company-fields">
      <label>First design<select value={first} onChange={e=>{
        if(e.target.value===second)right(first)
        left(e.target.value)
      }}>{variants.map(v=><option key={v.p.id} value={v.p.id}>{v.name}</option>)}</select></label>
      <label>Second design<select value={second} onChange={e=>right(e.target.value)}>
        {variants.filter(v=>v.p.id!==first).map(v=><option key={v.p.id} value={v.p.id}>{v.name}</option>)}
      </select></label>
    </div>
    {open&&(a&&b&&a!==b?<Compare a={a} b={b}/>:<p>Choose two available designs.</p>)}
  </details>
}
