import { useState } from 'react'
import { ArrowRight, BookOpen } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { requestJson } from '../ui/workbench'

import { recommend, defaultScenario, type CatalogItem as Item } from '../domain/catalog-design'
export function BusinessCatalog({ blueprints, sample, start, saved, guide }: {
  blueprints: Blueprint[]; sample: boolean; start: (id: string) => void; saved: (process: ManagedProcess) => void; guide: React.ReactNode
}) {
  const [items, list] = useState<Item[]>([])
  const [query, search] = useState('')
  const [area, filter] = useState('')
  const [product, select] = useState('ERP')
  const [item, choose] = useState<Item>()
  const [scenario, selectScenario] = useState(-1)
  const [edited, markEdited] = useState(false)
  const plan = item && recommend(item,scenario)
  const [pending, wait] = useState(false)
  const [error, warn] = useState('')
  const [limit, more] = useState(30)
  async function work(action: () => Promise<void>) {
    wait(true)
    warn('')
    try { await action() } catch { warn(item ? 'Check your owner and steps. Use up to 20 short lines. Refresh the portfolio before retrying.' : 'Could not load the verified workbook. Check access to download.microsoft.com or use a starter below.') }
    finally { wait(false) }
  }
  const match = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase())
  const rows = items.filter(x => (!area || x.area === area) && (!product || (product === 'ERP' ? /Finance|Supply Chain Management/.test(x.products) : x.products.includes(product))) &&
    match([x.id,x.name,x.group,x.area,...x.scenarios].join(' ')))
  const starters = blueprints.filter(b => b.generator === 'curated' && b.bpc && match(b.name + ' ' + b.bpc.bpcAreaTitle))
  return <>
    <p>Dynamics 365 Finance and Supply Chain Management · Start with a process, then design a Copilot Studio workflow.</p>
    {error && <p role="alert">{error}</p>}
    {item && plan ? <article>
      <button onClick={() => choose(undefined)} disabled={pending}>← Back to catalog</button>
      <p>{item.area} / {item.group} · {item.id}</p><h2>{item.name}</h2><p>{item.products}</p>
      {!!item.scenarios.length && <label className="pf-scenario">Microsoft scenario<select value={scenario} disabled={pending} onChange={e=>{
        if (edited && !confirm('Replace the edited steps with this scenario’s recommendations?')) return
        selectScenario(Number(e.target.value))
        markEdited(false)
      }}><option value={-1}>Across applications</option>{item.scenarios.map((x,i)=><option key={i} value={i}>{x}</option>)}</select></label>}
      <h3>Recommended workflow</h3>
      <div className="pf-grid pf-design">
        <section><small>01 · Evidence</small><strong>{plan.connectors.join(' or ') || 'Confirm the data source'}</strong>Gather {plan.evidence}.</section>
        <section><small>02 · Review agent</small><strong>{plan.agent}</strong>{plan.check}.</section>
        <section><small>03 · Human approval</small><strong>{plan.owner}</strong>Review {plan.approval}. Return incomplete cases for correction.</section>
      </div>
      <p>The Studio draft uses an advisory agent with supplied case details. Configure data connections and the Approvals action separately in Studio.</p>
      {!!plan.recipes.length && <section><h3>Prepare the evidence with Cowork</h3><p>These read-only recipes match this process. You can tailor a task under Agents after saving.</p>
        {plan.recipes.map(r=><a key={r.slug} href={'https://coworkcookbook.com/recipes/'+r.slug} target="_blank" rel="noreferrer">{r.title} ↗</a>)}</section>}
      {item.id === '75.50.020.000' && <section className="pf-welcome"><h3>Vendor invoice exceptions</h3><p>Use the reviewed invoice procedure for the guided sandbox check.</p>{guide}</section>}
      <form className="pf-form" onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        void work(async () => saved(await requestJson<ManagedProcess>('/api/bpc/start', { method:'POST', body: JSON.stringify({ id: item.id, scenario, separateEvidence: data.has('separateEvidence'), owner: data.get('owner'), steps: data.get('steps') }) })))
      }}>
        <h3>Adapt this process</h3><label>Owner role<input required name="owner" maxLength={160} defaultValue={plan.owner}/></label>
        <label>Review the suggested steps and adjust them to your procedure, one per line.
          <textarea required name="steps" key={scenario} rows={7} maxLength={12000} onChange={()=>markEdited(true)} defaultValue={plan.steps.join('\n')}/></label>
        <label style={{display:'block'}}><input type="checkbox" name="separateEvidence"/> Add a separate evidence intake agent before analysis</label>
        <small>Useful when records come from several sources. This adds one agent step and may increase runtime costs. Include at least two steps.</small>
        <button className="pf-primary" disabled={pending}>Create workflow blueprint <ArrowRight/></button>
        <small>Review the blueprint and select Create workflow to configure Studio. These suggested steps require your review.</small>
      </form></article> : <>
      <div className="pf-tools"><input type="search" aria-label="Find catalog process" value={query} onChange={e => search(e.target.value)} placeholder="Process, scenario or ID"/>
        {!sample && !items.length && <button className="pf-primary" disabled={pending} onClick={() => void work(async () => list(await requestJson<Item[]>('/api/bpc/load',{ method:'POST',body:'{}' })))}>{pending ? 'Reading Microsoft workbook…' : 'Load Microsoft catalog'}</button>}
      </div>
      {!sample && !items.length && <p>November 2026 · Downloads 5.3 MB from Microsoft once. The workbook stays on this PC.</p>}
      {!!items.length && <article><div className="pf-tools">
        <select aria-label="Application" value={product} onChange={e => select(e.target.value)}><option value="ERP">Finance + Supply Chain</option><option>Finance</option><option>Supply Chain Management</option><option value="">All applications</option></select>
        <select aria-label="Catalog area" value={area} onChange={e => filter(e.target.value)}><option value="">All areas</option>{[...new Set(items.map(x=>x.area))].sort().map(x=><option key={x}>{x}</option>)}</select></div>
        <p>{rows.length} of {items.length} processes · November 2026</p>
        {rows.slice(0,limit).map(x => <button key={x.id} className="pf-row" onClick={() => {choose(x);selectScenario(defaultScenario(x));markEdited(false)}}><span><strong>{x.name}</strong><small>{x.area} / {x.group} · {x.id}</small></span><ArrowRight/></button>)}
        {rows.length > limit && <button onClick={() => more(limit+30)}>Show more</button>}</article>}
      {!!starters.length && <h2>Workflow starters</h2>}
      {!sample && !items.length && !starters.length && <p>No matching starter. Load the Microsoft catalog to search all processes.</p>}
      {!items.length && match('Source to pay vendor invoice exceptions') && !sample && <section className="pf-welcome"><h3>Source to pay · Vendor invoice exceptions</h3>{guide}</section>}
      <div className="pf-grid">{starters.map(b => <button className="pf-tile" key={b.id} onClick={() => start(b.id)}><BookOpen/><small>{b.bpc?.bpcAreaTitle}</small><strong>{b.name}</strong>Use starter →</button>)}</div>
    </>}
  </>
}
