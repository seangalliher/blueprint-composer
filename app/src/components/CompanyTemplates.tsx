import { companyStart } from '../domain/workflow-start'
import type { readCompanyFile } from '../domain/company-file'
import { TemplateRequirements, SetupSummary } from './TemplateRequirements'
import { FinanceSummary, TemplateFinance } from './TemplateFinance'
import { TemplateExchange } from './TemplateExchange'
import { starterKeys, starters, type Starter } from '../domain/industry-starters'
import { foundationFor } from '../domain/company-design'
import { settingUsage } from '../domain/setup-plan'
import { SettingUsage } from './SettingUsage'
import { dependentLayers, layerLabels, templateLayers } from '../domain/template-layers'
import { useEffect, useState } from 'react'
import { companyLabel, type TemplateReview, type CompanyTemplate, type Directory } from '../domain/companies'
import type { ManagedProcess } from '../domain/process-catalog'
import type { Blueprint } from '../domain/contracts'
import { requestJson } from '../ui/workbench'

const endpoint = '/api/companies/templates'

type Bundle=ReturnType<typeof templateLayers>['groups'][number]
function LayerReview({collection,processes}:Bundle) {
  type Layer=keyof typeof layerLabels
  const [key,pick]=useState<Layer>('app')
  const assets=collection.assets
  const affected=dependentLayers(collection,key)
  const separate=(Object.keys(layerLabels) as Layer[]).filter(k=>k!==key && !affected.includes(k))
  return <details>
    <summary>What if a dependency is unavailable?</summary>
    <label>Unavailable item
      <select value={key} onChange={e=>pick(e.target.value as Layer)}>
        {(Object.keys(layerLabels) as Layer[]).filter(k=>k!=='process').map(k=>
          <option key={k} value={k}>{layerLabels[k]} · {assets[k].name}</option>)}
      </select>
    </label>
    <div role="status">
      <p><b>Processes to review</b> · {processes.join(', ')}</p>
      <p><b>Depends on this item</b> · {affected.filter(k=>k!=='process').map(k=>layerLabels[k]+' · '+assets[k].name).join(', ') || 'Only the process itself'}</p>
      {!!separate.length && <p><b>Can review separately</b> · {separate.map(k=>layerLabels[k]).join(', ')}</p>}
    </div>
    <small>Based on this collection’s requirements. No connection or deployment checks.</small>
  </details>
}

export function CompanyTemplates({ upload, example, refresh, origins, directory, shared, designs, initial, busy, lock, finish }: {
  upload?:ReturnType<typeof readCompanyFile>
  example?: Starter
  refresh: () => void
  origins?: import('../domain/contracts').BootstrapData['origins']
  directory: Directory
  shared: ManagedProcess[]
  designs: Blueprint[]
  initial: string
  busy: boolean
  lock: (busy: boolean) => void
  finish: (company: string) => void
}) {
  const [templates, list] = useState<CompanyTemplate[]>()
  const [initialUpload,clearUpload] = useState(upload)
  const [exchange, transfer] = useState<'import'|'export'|undefined>(upload?'import':undefined)
  const [revision, compare] = useState<TemplateReview>()
  const [revisionName, title] = useState('')
  const [choice, choose] = useState('')
  const [target, select] = useState(initial)
  const [name, rename] = useState('')
  const [reviewer, assign] = useState('')
  const [message, say] = useState('')
  const [items, set] = useState<CompanyTemplate['items']>([])
  const [industry,selectIndustry] = useState<Starter>(example ?? 'Manufacturing')
  const profile = starters[industry]
  const existing = templates?.find(t=>t.name.toLowerCase()===profile.template.toLowerCase())
  const [extras, include] = useState<string[]>([])
  useEffect(() => {
    const controller = new AbortController()
    void requestJson<CompanyTemplate[]>(endpoint, { signal: controller.signal }).then(data => {
      list(data)
      choose(example ? '' : data[0]?.id ?? '')
    }).catch(() => { if (!controller.signal.aborted) say('Could not load templates. Reopen to try again.') })
    return () => controller.abort()
  }, [example])
  if (!templates) return <p role="status">{message || 'Loading templates…'}</p>
  const template = templates.find(t => t.id === choice)
  const company = directory.companies.find(c => c.id === target)
  const rows = template?.items.map(item => {
    const p = shared.find(p => p.id === item.processId)
    const b = designs.find(b => b.id === item.blueprintId)
    const stale = !p || !b || p.version !== item.processVersion || p.blueprintId !== item.blueprintId || b.version !== item.blueprintVersion
    const problem = !p || !b ? 'Source unavailable'
      : stale
        ? 'Source changed. Review a new template.'
        : directory.adoptions.some(a => a.companyId === target && a.sourceId === p.id)
          ? 'Already adopted. Existing work is protected.'
          : reviewer.trim().toLowerCase() === p.ownerRole.trim().toLowerCase()
            ? 'Choose a reviewer other than the process owner.' : ''
    const start = !stale && b && companyStart(b.nodes.find(n=>n.kind==='trigger')?.startPlan,company?.entity ?? '')
    return { item, p, b, stale, problem, start, selected: item.required || extras.includes(item.processId) }
  }) ?? []
  const selected = rows.filter(r => r.selected)
  const layers = templateLayers(selected.flatMap(({ p, b, item }) =>
    p && b && p.version === item.processVersion && p.blueprintId === b.id && b.version === item.blueprintVersion
      ? [{ name: p.name, blueprint: b, collection: origins?.[b.id]?.collection }] : []))
  const usage=settingUsage(selected.flatMap(({p,b,stale})=>!stale && p && b ? [{
    id:p.id,name:p.name,owner:p.ownerRole,steps:b.nodes,blueprint:b.id,revision:b.version,
    foundation:foundationFor(b,origins?.[b.id]?.collection),
  }] : []),[],selected.flatMap(({item})=>item.requirements ? [{
    process:item.processId,template:template!.name,file:item.requirements,
  }] : []))
  function pick(id: string) {
    compare(undefined)
    title('')
    choose(id)
    include([])
    assign('')
    say('')
  }
  async function revise() {
    if (!template || busy) return
    lock(true)
    say('')
    try {
      if (!revision) {
        const result = await requestJson<TemplateReview>(endpoint + '/review', { method:'POST', body:JSON.stringify({id:template.id}) })
        if (!result.changes.length) return say('Refresh to see the current template.')
        compare(result)
        title(template.name.slice(0,150) + ' revised')
        return
      }
      const saved = await requestJson<CompanyTemplate>(endpoint + '/revise', { method:'POST', body:JSON.stringify({
        name:revisionName, basedOn:template.id, items:revision.items,
      }) })
      list(old => [saved, ...(old ?? [])])
      pick(saved.id)
      select('')
      refresh()
      say('Revised copy saved. Existing company drafts are unchanged.')
    } catch {
      compare(undefined)
      say(revision ? 'Refresh and review the latest versions again. Choose a unique name.'
        : 'Could not compare these versions. Check shared history. If a linked step changed, remove the affected requirements in a copy and review again.')
    } finally { lock(false) }
  }
  async function addExample() {
    lock(true)
    try {
      const saved = await requestJson<CompanyTemplate>(endpoint + '/manufacturing', { method:'POST', body:JSON.stringify({industry}) })
      list(old => [saved, ...(old ?? [])])
      pick(saved.id)
      refresh()
      say('Two shared designs saved. Review the steps and choose a company for local drafts.')
    } catch {
      say('Could not add the example. Reopen Company templates to check for an existing copy.')
    } finally { lock(false) }
  }
  async function save() {
    lock(true)
    try {
      if (template && company) {
        await requestJson(endpoint + '/apply', { method: 'POST', body: JSON.stringify({
          id: template.id, companyId: company.id, companyVersion: company.version,
          selected: selected.map(r => r.item.processId), reviewer,
        }) })
        finish(company.id)
      } else if (!template) {
        const saved = await requestJson<CompanyTemplate>(endpoint, { method:'POST', body: JSON.stringify({ name, items }) })
        list(previous => [saved, ...(previous ?? [])])
        pick(saved.id)
        rename('')
        set([])
        say('Template saved in this workspace. Review before adding drafts.')
      }
    } catch {
      say('Check the company and shared revisions before retrying. Template names must be unique. Refresh to check the saved state.')
    } finally { lock(false) }
  }
  function savedCopy(saved:CompanyTemplate) {
    list(old=>[saved,...(old??[])])
    pick(saved.id)
    select('')
    say('Template copy saved. No company settings changed.')
  }
  if (exchange) return <TemplateExchange initial={initialUpload} source={exchange==='export'?template:undefined} busy={busy} lock={lock}
    cancel={()=>{clearUpload(undefined);transfer(undefined)}} done={saved=>{
      clearUpload(undefined)
      transfer(undefined)
      list(old=>[saved,...(old??[])])
      pick(saved.id)
      select('')
      refresh()
      say('Imported shared designs. Choose a target company when you are ready to tailor them.')
    }}/>
  return <div className="pf-form" style={{overflowWrap:'anywhere'}}>
    <p>Reuse shared processes and their workflow designs. Each company gets editable local drafts. Studio links and ERP settings stay separate.</p>
    <label>Process template
      <select disabled={busy} value={choice} onChange={e => pick(e.target.value)}>
        <option value="">Create a template</option>
        {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    </label>
    {!revision && <div className="pf-tools">
      <button disabled={busy} onClick={()=>transfer('import')}>Import template</button>
      {template && !rows.some(r=>r.stale) && <button disabled={busy} onClick={()=>transfer('export')}>Share template</button>}
    </div>}
    {!template ? <>
      <details open={!!example} className="template-layers">
        <summary>Try an industry example</summary>
        <section>
          <label>Industry example<select disabled={busy} value={industry} onChange={e=>selectIndustry(e.target.value as Starter)}>
            {starterKeys.map(key=><option key={key} value={key}>{starters[key].label}</option>)}
          </select></label>
          <strong>{profile.reference} → Source to pay</strong>
          <p>{profile.context} An agent summarizes the evidence for a purchasing manager. Accounts payable later investigates an invoice mismatch.</p>
          <p>{profile.check}</p>
          <p>Add two shared designs and one template locally. No orders, ERP records or Studio workflows are created.</p>
          <button disabled={busy || !!name || !!items.length} onClick={() => existing ? pick(existing.id) : void addExample()}>{existing ? 'Open existing template' : 'Add industry example'}</button>
          {(!!name || !!items.length) && <p>Save or clear your current template first.</p>}
        </section>
      </details>
      <label>Template name<input maxLength={160} value={name} disabled={busy} onChange={e => rename(e.target.value)} /></label>
      <p>Choose up to 50 shared designs. Required processes travel together.</p>
      {!shared.length && <p>Save a shared process first.</p>}
      {shared.map(p => {
        const b = designs.find(b => b.id === p.blueprintId)
        const value = items.find(i => i.processId === p.id)
        return <label key={p.id}>
          {p.name} · {p.businessArea} · Process v{p.version} · {b ? 'Blueprint v' + b.version : 'Missing blueprint'}
          <select disabled={busy || !b} value={value ? value.required ? 'Required' : 'Optional' : 'Skip'}
            onChange={e => {
              if (!b) return
              const rest = items.filter(i => i.processId !== p.id)
              set(e.target.value === 'Skip' ? rest : [...rest, { processId:p.id, processVersion:p.version,
                blueprintId:b.id, blueprintVersion:b.version, required:e.target.value === 'Required' }])
            }}>
            <option>Skip</option><option>Required</option><option>Optional</option>
          </select>
        </label>
      })}
      <button className="pf-primary" disabled={busy || !name.trim() || !items.length || items.length > 50}
        onClick={() => void save()}>Save template</button>
    </> : revision ? <>
      <strong>Changes since {template.name}</strong>
      <p>The copy keeps all {revision.items.length} processes and their required or optional settings. Existing drafts stay as they are.</p>
      {revision.changes.map(change=><section key={change.processId}>
        <strong>{change.name} · {revision.items.find(i=>i.processId===change.processId)?.required ? 'Required' : 'Optional'}</strong>
        <ul>{change.details.map((line,index)=><li key={index}>{line}</li>)}</ul>
        {!!change.drafts.length && <details>
          <summary>Companies using this template for this process ({change.drafts.length})</summary>
          <p>Compare step edits since adoption. A step edited in both designs needs review before you carry a change over.</p>
          <ul>{change.drafts.map(({company,reviewer,comparison},index)=><li key={index}>
            <strong>{company}</strong> · Reviewer · {reviewer || 'Unassigned'}
            <p>{comparison ? 'Local blueprint v'+comparison.revision+' · Steps changed locally · '+comparison.changed+
              ' · Edited in both · '+comparison.overlap : 'Check the source revision before comparing.'}</p>
          </li>)}</ul>
          <p>Saving a revised template leaves these company drafts unchanged.</p>
        </details>}
      </section>)}
      <label>Revised template name<input maxLength={160} disabled={busy} value={revisionName} onChange={e=>title(e.target.value)}/></label>
      <button disabled={busy} onClick={()=>compare(undefined)}>Cancel review</button>
      <button className="pf-primary" disabled={busy || !revisionName.trim() || templates.some(t=>t.name.toLowerCase()===revisionName.trim().toLowerCase())}
        onClick={()=>void revise()}>Save revised copy</button>
    </> : <>
      {template.basedOn && <p>Based on {templates.find(t=>t.id===template.basedOn)?.name ?? 'an earlier template'}</p>}
      {rows.some(r=>r.stale) && <button disabled={busy} onClick={()=>void revise()}>Review shared changes</button>}
      {template.finance && <FinanceSummary values={template.finance}/>}
      {!rows.some(r=>r.stale) && <TemplateFinance key={template.id} template={template} busy={busy} lock={lock} done={savedCopy}/>}
      <TemplateRequirements key={'requirements-'+template.id} template={template} processes={rows} busy={busy} lock={lock} done={savedCopy}/>
      <label>Target company
        <select disabled={busy} value={company?.id ?? ''} onChange={e => { select(e.target.value); pick(choice) }}>
          <option value="">Choose a company</option>
          {directory.companies.map(c => <option key={c.id} value={c.id}>{companyLabel(c)}</option>)}
        </select>
      </label>
      {!directory.companies.length && <p>Add a company in Manage companies first.</p>}
      {rows.map(({item,p,problem,selected,stale,start}) => <div key={item.processId}>
        <label>
          <input type="checkbox" checked={selected} disabled={busy || item.required}
            onChange={e => include(e.target.checked ? [...extras,item.processId] : extras.filter(id => id !== item.processId))}/>
          {p?.name ?? item.processId} · {item.required ? 'Required' : 'Optional'}
        </label>
        <small>Process v{item.processVersion} · Blueprint v{item.blueprintVersion}{!stale && ' · ' + p?.ownerRole}</small>
        {selected && start && <small>{start.message}</small>}
        {item.requirements && <SetupSummary file={item.requirements}/>}
        {problem && <p>{problem}</p>}
      </div>)}
      {!!layers.designs.length && <details className="template-layers">
        <summary>Review what’s included · {layers.designs.length} {layers.designs.length === 1 ? 'process' : 'processes'}</summary>
        <p>Local designs only. Connections, company settings and deployed workflows stay separate.</p>
        {!layers.problems.length && !selected.some(r=>r.stale) && <SettingUsage report={usage}/>}
        {layers.designs.map((d, index) => <section key={index}>
          <strong>{d.name}</strong>
          <p>Roles and lanes · {d.roles.join(', ') || 'Unassigned'}</p>
          {!!d.reviews.length && <p>Approval steps · {d.reviews.join(', ')}</p>}
          {!!d.agents.length && <p>Agent steps · {d.agents.join(', ')}</p>}
          {!d.linked && <p>No linked collection. Review external dependencies manually.</p>}
        </section>)}
        {!layers.problems.length && layers.groups.map(({ collection: c, processes }) => <section key={c.id}>
          <strong>{c.name} · v{c.revision}</strong>
          <p>Required by {processes.join(', ')}</p>
          <ul>
            <li>Company inputs · {c.assets.company.source === 'manual' ? 'Manual' : 'Dynamics 365'} · {c.assets.company.inputs.join(', ')}</li>
            <li>Workflow · {c.assets.workflow.name}</li>
            <li>App · {c.assets.app.name}</li>
            <li>Agent · {c.assets.agent.name}</li>
            <li>Skill · {c.assets.skill.name}</li>
            <li>Business skill · {c.assets.businessSkill.name}</li>
          </ul>
          <LayerReview collection={c} processes={processes}/>
        </section>)}
      </details>}
      {layers.problems.map((problem, index) => <p role="alert" key={index}>{problem}</p>)}
      <label>Independent reviewer<input maxLength={160} disabled={busy} value={reviewer} onChange={e => assign(e.target.value)}/></label>
      <button className="pf-primary" disabled={busy || !company || !selected.length || !reviewer.trim() || !!layers.problems.length || selected.some(r => r.problem)}
        onClick={() => void save()}>Add {selected.length} local {selected.length === 1 ? 'draft' : 'drafts'}{company && ' to ' + companyLabel(company)}</button>
    </>}
    <p role="status">{message}</p>
  </div>
}
