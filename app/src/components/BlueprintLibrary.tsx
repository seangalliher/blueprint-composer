import { useEffect, lazy, Suspense, Children, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { CatalogStarts } from './CatalogStarts'
import { LibraryProcessMap } from './LibraryProcessMap'
import { libraryTiles, libraryLocation } from '../domain/library-areas'
import { CatalogComparison } from './CatalogComparison'
import { BusinessCatalog } from './BusinessCatalog'
import type { CatalogItem } from '../domain/catalog-design'
import { coverage, mappings } from '../domain/catalog-coverage'
import { BookOpen, Plus } from 'lucide-react'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { getSeedBlueprints } from '../domain/seeds'
import { originFor, libraryUrl as hub, type Origin } from '../domain/lineage'
import { publicCollection, readReview, type ReviewSelection } from '../domain/review-selection'
import { portableHash, encodeProcessPack } from '../domain/process-packs'
import { ProcessDiagram } from './ProcessDiagram'
import { ReceiptOffer } from './ReceiptOffer'
import {CollectionComparison} from './CollectionComparison'
import { StarterOptions } from './StarterOptions'
import { CollectionPanel } from './CollectionPanel'
import { collectionKey, invoiceCollection, type Collection } from '../domain/collections'
import { adaptInvoiceStarter, libraryPack, creditExport, invoiceStarter, customizePack } from '../domain/library-pack'
import { companyFormat, readCompanyFile } from '../domain/company-file'
import { parseBoundedJson, decodeProcessPack, PACK_LIMITS, type ProcessPack } from '../domain/process-packs'
import { downloadText, requestJson } from '../ui/workbench'

import {CompanyCopies,type Destination} from './ModelAdoption'
import type { CaseSession } from './SummitRehearsal'
import {exampleFormat,layoutFormat,readExample,type CompanyExample} from '../domain/company-example'

const SummitPreview=lazy(()=>import('./SummitPreview'))

export function Attribution({origin}:{origin:Origin}) {
  if (origin.restricted) return <p>This import is restricted to local use in the library.</p>
  const first = origin.credits.at(-1)
  return <details className="pf-step">
    <summary>Attribution &amp; history · {first?.author} · {origin.credits.length} {origin.credits.length===1?'source':'sources'}</summary>
    <p>Credits supplied with the design, newest first. Contributor identities are unverified.</p>
    {origin.credits.map((c,i)=><section key={i}>
      <strong>{c.title} · v{c.version} · {c.author}</strong>
      <p>{c.changes}</p><p>{c.license}</p>
      {c.parent && <small>Parent pack · {c.parent}</small>}
    </section>)}
    {origin.hash && <small>Imported pack · {origin.hash}</small>}
  </details>
}
const invoice = invoiceCollection()
function linkedDesigns(collection:Collection) {
  return Object.entries(collection.assets).map(([kind,asset])=>
    (kind==='businessSkill'?'Business skill':kind[0].toUpperCase()+kind.slice(1))+' · '+asset.name)
}
const publicInvoice='sha256:5518c26f84c8f4a6f612440b6edb9a9f321ba6b0cb5dc5862ac33c533b4c2c99'

type Preview = { previous?:Preview; localId?:string; context?:string; selected?: ReviewSelection; starter?:ProcessPack; file?:{name:string;digest:string}; content:string; pack:ProcessPack; key:string; sharing:boolean; hash:string }
export function BlueprintLibrary({initialMap=false,initialQuery='',visit,destination,initialSummit,initialInvoice,openTemplate,companyDesigns,blueprints,processes,sample,start,saved,origins,guide}:{
  initialMap?:boolean
  initialQuery?:string
  visit: (process: ManagedProcess) => void
  destination:Destination
  initialSummit?: boolean
  initialInvoice?: boolean
  openTemplate: (file:ReturnType<typeof readCompanyFile>)=>void
  companyDesigns: (community:boolean, matches:(value:string)=>boolean, busy:boolean)=>ReactNode
  guide?: ReactNode
  origins?: Record<string,Origin>
  blueprints:Blueprint[]; processes:ManagedProcess[]; sample:boolean; start:(id:string)=>void; saved:(process:ManagedProcess)=>void
}) {
  const sampleCase = useRef<HTMLSelectElement>(null)
  const owner = useRef<HTMLInputElement>(null)
  function focusField(field: HTMLElement | null) {
    field?.focus({preventScroll:true})
    field?.scrollIntoView({block:'center'})
  }
  const [dirty,setDirty] = useState(false)
  const [author,credit] = useState('')
  const [changes,describe] = useState('')
  const [defaults] = useState(getSeedBlueprints)
  const personal = blueprints.filter(b=>sample || b.version>1 || !defaults.some(d=>d.id===b.id) || processes.some(p=>p.blueprintId===b.id))
  const [community, browse] = useState(!sample && (initialMap || !!initialInvoice || !!initialSummit || !personal.length))
  const [summit,explore]=useState<(CompanyExample & {fileHash?:string;tour?:boolean;session?:CaseSession})>()
  async function openSummit(tour=false){
    lock(true)
    say('')
    try{
      const {default:text}=await import('../../../samples/company-models/summit-pumps.blueprint.json?raw')
      explore({...await readExample(text),tour,session:tour?{
        path:['hold'],baseline:0,document:'procedure',open:true,evidence:false,
      }:undefined})
    }catch{say('Could not validate the Summit Pumps company example.')}
    finally{lock(false)}
  }
  const [preview, show] = useState<Preview>()
  const previewHeading = useRef<HTMLHeadingElement>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const listPanel = useRef<HTMLElement>(null)
  const returnKey = useRef('')
  const [catalog,setCatalog] = useState<CatalogItem[]>([])
  const [reference,selectReference] = useState<CatalogItem>()
  const [catalogState,setCatalogState] = useState<'reading'|'ready'|'error'>('reading')
  const [limit,setLimit] = useState(0)
  useEffect(()=>{
    if(sample) return
    const controller = new AbortController()
    void requestJson<CatalogItem[]>('/api/bpc/local',{signal:controller.signal}).then(rows=>{
      if(controller.signal.aborted) return
      setCatalog(rows)
      setCatalogState('ready')
    }).catch(()=>{if(!controller.signal.aborted) setCatalogState('error')})
    return ()=>controller.abort()
  },[sample])
  async function loadCatalog(){
    setCatalogState('reading')
    try{
      const rows=await requestJson<CatalogItem[]>('/api/bpc/load',{method:'POST',body:'{}'})
      setCatalog(rows)
      setCatalogState('ready')
      return rows
    }catch{setCatalogState('error')}
  }
  const reviewing = !!preview
  useLayoutEffect(() => {
    if (reference) {
      document.getElementById('library-reference')?.focus()
    } else if (reviewing) {
      previewHeading.current?.focus({preventScroll:true})
      previewHeading.current?.closest('article')?.scrollIntoView({block:'start'})
    } else if (!summit && returnKey.current) {
      const targets = listPanel.current?.querySelectorAll<HTMLElement>('[data-library-entry]')
      const target = Array.from(targets ?? []).find(item=>item.dataset.libraryEntry === returnKey.current)
      focusField(target ?? document.getElementById('library-heading'))
      returnKey.current = ''
    }
  }, [reviewing,summit,preview?.previous,reference])
  const [status,say] = useState('')
  const [busy, lock] = useState(false)
  const [query,search] = useState(initialQuery)
  const [map,setMap] = useState(initialMap)
  const [area,setArea] = useState('')
  const [group,setGroup] = useState('')
  const [application,selectApplication]=useState('')
  const [coverageFilter,setCoverage]=useState('')
  function chooseArea(next:string,sub='') {
    setArea(next)
    setGroup(sub)
    setLimit(0)
    requestAnimationFrame(()=>document.getElementById('map-level')?.focus())
  }
  function resetFilters(){
    filter('all')
    search('')
    setLimit(0)
    setCoverage('')
    selectApplication('')
  }
  async function openReference(id:string){
    const rows=catalog.length ? catalog : await loadCatalog()
    const item=rows?.find(row=>row.id===id)
    if(item) {
      returnKey.current='start:'+id
      selectReference(item)
    } else say('Process reference unavailable. Check the Microsoft workbook or use a local design.')
  }
  const [kind,filter]=useState('all')
  const includes=(type:string)=>kind==='all'||kind===type
  const normalize=(text:string)=>text.toLowerCase().replace(/[-–—]/g,' ')
  const terms=normalize(query).trim().split(/\s+/)
  const matches=(value:string)=>{
    const text=normalize(value)
    return terms.every(term=>text.includes(term))
  }
  function matchedAsset(collection:Collection) {
    if (!query.trim()) return null
    const hit=linkedDesigns(collection).find(asset=>matches(asset))
    return hit && <small>Matched {hit}</small>
  }
  const showCatalog = !sample && includes('process')
  const filtered=!!(query.trim()||application||coverageFilter)
  const results=!map||!!area||filtered
  const visibleLimit = limit || (map && results ? 8 : query.trim() ? 5 : 0)
  const inspect = coverage(blueprints,processes)
  const allReferences = showCatalog ? catalog.filter(row=>
    (!coverageFilter || inspect(row.id).status.toLowerCase().includes(coverageFilter)) &&
    (!application || (application==='ERP' ? /Finance|Supply Chain Management/.test(row.products) : row.products.includes(application))) &&
    matches([
    row.id,row.name,row.area,row.group,row.products,...row.scenarios,mappings.find(m=>m.id===row.id)?.title,
  ].join(' '))) : []
  const catalogTerms = (id:string) => {
    const mapping = mappings.find(m=>m.seed===id)
    if(!mapping) return ''
    const row = catalog.find(item=>item.id===mapping.id)
    return [mapping.id,mapping.title,row?.name,row?.group].join(' ')
  }
  const companyRows = map || sample || !includes('company') ? [] : Children.toArray(companyDesigns(community,matches,busy))
  const showSummit=!map && !sample && community && includes('company') && matches('Summit Pumps CO-101 Finance FL-102 Operations FL-101 Leadership FL-103 Accounts payable RM-104 Resolve invoice exceptions PR-104 AG-104 Discrepancy analyst')
  const collectionEntry=community && includes('collection') && matches([invoice.name,catalogTerms('invoice-exception-triage'),'supplier invoice','complete collection Finance Source to pay AP short receipt quantity mismatch 10 billed 8 received skills',...linkedDesigns(invoice)].join(' ')) && defaults.find(b=>b.id==='invoice-exception-triage')
  const allDesigns = (community ? defaults : personal).filter(b=>{
    const c=community ? undefined : origins?.[b.id]?.collection
    return includes(c?'collection':'process') && matches([b.name,b.domain,b.bpc?.bpcAreaTitle,b.bpc?.bpcSequenceId,community?catalogTerms(b.id):'',
      ...(c?[c.name,'collection skills',...linkedDesigns(c)]:['process only'])].join(' '))
  })
  const locations = allDesigns.map(b=>libraryLocation(b,catalog))
  const inScope=(x:{area:string;group?:string})=>(!area || area===x.area) && (!group || group===x.group)
  const entries=collectionEntry ? [...locations,libraryLocation(collectionEntry,catalog)] : locations
  const tiles=map ? libraryTiles(entries,allReferences,area,!filtered && kind==='all') : []
  const references=allReferences.filter(inScope)
  const list=allDesigns.filter((_,i)=>inScope(locations[i]))
  const starter=collectionEntry && inScope(libraryLocation(collectionEntry,catalog)) && collectionEntry
  const [expected,checkDigest]=useState('')
  async function review(source:Blueprint|File, sharing=false, complete=false, context?:string) {
    lock(true)
    say('')
    try {
      if (source instanceof File && source.size>PACK_LIMITS.bytes) throw Error()
      const make = async (b:Blueprint) => {
        const seed=defaults.find(d=>d.id===b.id)
        let origin=sharing ? origins?.[b.id] : undefined
        if (sharing && !origin && seed) {
          const base=await libraryPack(seed,true)
          origin=originFor(base,await portableHash(encodeProcessPack(base)))
        }
        const related = processes.filter(p=>p.blueprintId===b.id)
        const measure = sharing && related.length===1 ? related[0].outcome : undefined
        return JSON.stringify(complete ? await invoiceStarter(b) : await libraryPack(b,!sharing,origin,measure),null,2)
      }
      const bytes=source instanceof File?new Uint8Array(await source.arrayBuffer()):undefined
      let content = source instanceof File ? new TextDecoder('utf-8',{fatal:true}).decode(bytes) : await make(source)
      const file=source instanceof File && bytes ? {name:source.name,digest:await portableHash(bytes)}:undefined
      checkDigest('')
      setDirty(false)
      credit('')
      describe('')
      const document = file ? parseBoundedJson(content) : undefined
      const format = (document as {format?:string} | null)?.format
      let selected: ReviewSelection | undefined
      if (format === 'composer-review-v1') {
        try {
          const reviewFile = await readReview(document)
          content = reviewFile.collection
          selected = reviewFile.selected
        } catch {
          say('Could not verify this review selection. Download the complete collection from Blueprint Explorer instead.')
          return
        }
      }
      if(file && (format===exampleFormat||format===layoutFormat)){
        try{explore({...await readExample(content),fileHash:file.digest})}
        catch{say('Could not verify this company example. Check the revision and download a fresh copy.')}
        return
      }
      if (file && format===companyFormat) {
        openTemplate(readCompanyFile(content))
        return
      }
      const pack = decodeProcessPack(content)
      if (pack.blueprints.length!==1 || pack.processes.length!==1 || pack.sources.some(s=>s.classification!=='public') || Object.keys(pack.extensions).some(k=>k!==collectionKey)) throw Error()
      const starterPack=source instanceof File ? !!context || !!selected || file?.digest===publicCollection : complete
      returnKey.current = context ? 'summit' : source instanceof File ? 'file' : complete ? 'starter' : (sharing?'share:':'row:') + source.id
      show({localId:source instanceof File ? undefined : source.id,context,selected,starter:starterPack ? pack : undefined,file,content, pack, key:crypto.randomUUID(), sharing, hash:await portableHash(encodeProcessPack(pack))})
    } catch { say('Use a public blueprint, collection or company template under 2 MB. Check the design for private links, credentials and unsupported fields.') }
    finally { lock(false) }
  }
  // Consume the welcome shortcut once. Back to library must leave the
  // preview closed, even when React repeats an effect in development.
  const startTour=useRef(initialSummit && !sample)
  const requested = useRef(initialInvoice && !sample && !initialSummit)
  useLayoutEffect(() => {
    if(startTour.current){
      startTour.current=false
      void openSummit(true)
      return
    }
    if (!requested.current || !starter) return
    requested.current = false
    void review(starter,false,true)
  })
  const mismatch=!!preview?.file&&!!expected.trim()&&expected.trim().toLowerCase().replace(/^sha256:/,'')!==preview.file.digest.slice(7)
  async function add(p:Preview, localOwner:string) {
    if (sample || busy || dirty || !localOwner || p.sharing || mismatch) return
    lock(true)
    say('')
    try {
      const result = await requestJson<{pack:ProcessPack}>('/api/packs/import',{ method:'POST',body:JSON.stringify({
        content:p.content, localOwner, namespace:'bp-'+p.key, idempotencyKey:p.key, suppliedSanitized:true, workspaceId:'local',
      }) })
      saved(result.pack.processes[0].process)
    } catch { say('Could not confirm import. Check My library before retrying. Use the same owner to retry this request.') }
    finally { lock(false) }
  }
  if(reference) return <section>
    <h2 id="library-reference" tabIndex={-1}>Microsoft process reference</h2>
    <BusinessCatalog library={{items:catalog,item:reference,back:()=>selectReference(undefined)}}
      processes={processes} visit={visit} blueprints={blueprints}
      guide={guide} saved={saved}/>
  </section>
  if(summit && !preview)return <Suspense fallback={<p role="status">Opening Summit Pumps…</p>}>
    <SummitPreview key={destination.active??'shared'} destination={destination} example={summit} remember={session=>explore(old=>old && {...old,session})} pick={selected=>explore({...summit,selected,tour:false})}
      customize={(values,firstArea)=>explore({...summit,values,firstArea})} busy={busy} status={status}
      back={()=>{returnKey.current=summit.fileHash?'file':'summit';explore(undefined);say('')}}
      review={(file,context)=>void review(file,false,true,context)}/>
  </Suspense>
  if (preview) {
    const b=preview.pack.blueprints[0]
    const collection=preview.pack.extensions[collectionKey]
    const apply=async (edits:Parameters<typeof customizePack>[1])=>{
      lock(true)
      try {
        const pack=await customizePack(preview.pack,edits)
        show({...preview,pack,key:crypto.randomUUID()})
        setDirty(false)
        describe('Customized '+pack.extensions[collectionKey]!.name+' collection')
        say('Preview updated. Save a new copy or download the collection below.')
      } catch { say('Check the collection fields for missing values, credentials or private links.') }
      finally { lock(false) }
    }
    async function adapt(edits:Parameters<typeof adaptInvoiceStarter>[1]) {
      if (!preview?.starter || busy) return
      lock(true)
      try {
        const pack=await adaptInvoiceStarter(preview.starter,edits)
        const content=encodeProcessPack(pack)
        show({...preview,pack,content,hash:await portableHash(content),key:crypto.randomUUID()})
        setDirty(false)
        say('Preview updated. Review the steps, then add the draft to My library.')
      } catch {
        say('Check the process name, reviewer role and measure. Use sample values without private details.')
      } finally { lock(false) }
    }
    let current:ProcessPack|undefined
    try { current=preview.sharing ? creditExport(preview.pack,author,changes) : preview.pack }
    catch { current=undefined }
    const output=current && !dirty ? JSON.stringify(current,null,2) : ''
    return <article className="pf-form library-preview">
      <button disabled={busy} onClick={()=>{show(preview.previous);say('')}}>{preview.previous?'← Back to my edits':preview.context?'← Back to company preview':'← Back to library'}</button>
      {preview.context && <p>{preview.context}</p>}
      <h2 tabIndex={-1} ref={previewHeading}>{b.name}</h2><p>{b.summary}</p>
      {!preview.sharing&&<section className="library-context">
        <strong>{collection?'Full collection · Seven designs':'Process only · No companion app or skills included'}</strong>
        <small>Revision {preview.pack.revision} · {b.nodes.length} steps · {b.bpc?.bpcAreaTitle??'No catalog area'} · {preview.pack.processes[0].process.outcome?.metric}</small>
        <p>Save a local draft in My library. No Copilot calls or business connections.</p>
        {preview.file?<><p>Original file · <bdi>{preview.file.name}</bdi> · {preview.selected?'The enclosed collection matches the public invoice collection. Review priorities are supplied by the file.':preview.file.digest===publicCollection?'Exact match to the public invoice collection at 9dfc68c':preview.file.digest===publicInvoice?'Exact match to the public invoice process at eb9edf9':'Source unverified. Confirm the sender and review the contents.'}</p>
          {preview.starter&&preview.pack!==preview.starter&&<p>Customized local draft. The checksum verifies the original download only.</p>}
          <details><summary>Check the file checksum</summary>
          <p style={{overflowWrap:'anywhere'}}>{preview.file.digest}</p>
          <label>Expected SHA-256 (optional)<input value={expected} onChange={e=>checkDigest(e.target.value)} maxLength={80}/></label>
          </details>
          {mismatch&&<p role="alert">Checksum mismatch. Verify the file before importing.</p>}</>:<small>{preview.previous?'Separate local draft · Review the earlier trigger and retained settings. Your original stays unchanged.':'Included with Composer'}</small>}
      </section>}
      {preview.starter && collection && <>
        <StarterOptions collection={collection} name={b.name} busy={busy}
          edit={()=>{setDirty(true);say('Update the preview before adding this draft.')}} apply={adapt}/>
        <div className="pf-tools">
          <button type="button" disabled={busy} onClick={()=>focusField(sampleCase.current)}>Try a sample case</button>
          <button type="button" disabled={busy||dirty} onClick={()=>focusField(owner.current)}>Go to save options</button>
          <span role="status">{status}</span>
        </div>
      </>}
      <ProcessDiagram key={b.id} blueprint={b} collection={collection}/>
      {collection && <CollectionPanel selected={preview.selected} caseRef={sampleCase} blueprint={b} key={preview.key} collection={collection} apply={preview.sharing?apply:undefined} dirty={()=>{setDirty(true);say('Apply changes before saving or downloading.')}} busy={busy}/>}
      {collection&&preview.sharing&&!dirty&&preview.localId&&<ReceiptOffer key={'offer-'+preview.key}
        local={preview.pack} localId={preview.localId} busy={busy} preview={(pack,content,hash)=>{
          say('')
          show({pack,content,hash,sharing:false,key:crypto.randomUUID(),previous:preview})
        }}/>}
      {collection&&preview.sharing&&!dirty&&<CollectionComparison key={'compare-'+preview.key} local={preview.pack}/>}
      {collection && !preview.starter && <p role="status">{status}</p>}
      <details><summary>All step descriptions</summary>{b.nodes.map(n=><details key={n.id}><summary>{n.label} · {n.kind}</summary><p>{n.description}</p><p>{n.instructions}</p></details>)}</details>
      {preview.sharing && <>
        <label>Public credit or alias<input maxLength={120} placeholder="Anonymous contributor" value={author} onChange={e=>credit(e.target.value)}/></label>
        <label>What changed?<input maxLength={400} placeholder="Describe your edits or enter No other changes" value={changes} onChange={e=>describe(e.target.value)}/></label>
      </>}
      {current ? <Attribution origin={originFor(current,preview.sharing ? undefined : preview.hash)}/> : <p role="alert">Remove sensitive or invalid text from the credit and change note.</p>}
      <details><summary>Review the complete file</summary><textarea aria-label="Review the complete file" readOnly rows={7} value={output}/></details>
      {!collection && <p role="status">{status}</p>}
      {collection && preview.sharing && <form className="pf-form" onSubmit={e=>{
        e.preventDefault()
        if(output && changes.trim()) void add({...preview,sharing:false,content:output},String(new FormData(e.currentTarget).get('owner')).trim())
      }}>
        <label>Local owner role<input name="owner" required maxLength={160} placeholder="Accounts payable lead"/></label>
        <button disabled={busy||!output||!changes.trim()}>Save as new local collection</button>
      </form>}
      {preview.sharing ? <form className="pf-form" onSubmit={e=>{e.preventDefault();if(output && changes.trim()) downloadText('blueprint.json',output)}}>
        <p>Evidence and workflow links are removed. Public credits and change notes travel with the file. Check names, metrics, descriptions and agent instructions for private information. Nothing uploads automatically.</p>
        <label><input key={JSON.stringify([preview.key,author,changes])} type="checkbox" required/> I can share this design publicly and license my contribution under CC BY 4.0. Earlier terms still apply.</label>
        <button disabled={busy || !output || !changes.trim()} className="pf-primary">{collection?'Download collection':'Download for sharing'}</button>
        <a href={hub+'#contribute'} target="_blank" rel="noreferrer">How to contribute on GitHub ↗</a>
      </form> : <form className="pf-form" onSubmit={e=>{e.preventDefault();void add(preview,String(new FormData(e.currentTarget).get('owner')).trim())}}>
        <p>This creates an independent process and editable blueprint. No connections or workflows are activated.</p>
        <label>Local owner role<input ref={owner} name="owner" required pattern=".*\S.*" maxLength={160} placeholder="Accounts payable lead"/></label>
        <label><input key={preview.key} type="checkbox" disabled={dirty||busy} required/> I reviewed this draft and confirmed it is safe to import.</label>
        <button disabled={busy||mismatch||dirty} className="pf-primary">Add to my library</button>
      </form>}
    </article>
  }
  return <>
    {guide}
    {!sample && <div className="pf-tools library-sources">
      <button disabled={busy} aria-pressed={!community} onClick={()=>browse(false)}>My library</button>
      <button disabled={busy} aria-pressed={community} onClick={()=>browse(true)}>Community</button>
      <a href="https://composerblueprints.com/#explorer" target="_blank" rel="noreferrer">Blueprint Explorer ↗</a>
      <a href={hub} target="_blank" rel="noreferrer">Browse GitHub ↗</a>
    </div>}
    <article ref={listPanel} className="library-browser">
      <div className="pf-between">
        <h2>{sample?'Your saved designs':map?'Browse by process':'Find a design or process'}</h2>
        <div className="pf-tools" role="group" aria-label="Browse blueprints">
          <button aria-pressed={!map} onClick={()=>{setMap(false);chooseArea('');setCoverage('');selectApplication('')}}>List</button>
          <button aria-label="Blueprint process map" aria-pressed={map} onClick={()=>{setMap(true);if(kind==='company')filter('all');setLimit(0)}}>Process map</button>
        </div>
      </div>
      <div className="pf-tools"><input type="search" placeholder={map?'Process, scenario or ID':'Find a blueprint'} aria-label="Find a blueprint" value={query} onChange={e=>{search(e.target.value);setLimit(0)}}/>
        {!sample && <select aria-label="Design type" value={kind} onChange={e=>{filter(e.target.value);if(e.target.value==='company'){setMap(false);chooseArea('')}setCoverage('');selectApplication('')}}>
          <option value="all">All designs</option>
          <option value="company">{community?'Industry templates':'Company templates'}</option>
          <option value="collection">Collections</option>
          <option value="process">Processes only</option>
        </select>}
        {(kind!=='all'||query||filtered) && <button type="button" onClick={()=>{resetFilters();listPanel.current?.querySelector('input')?.focus()}}>Clear filters</button>}
        {!sample && <>
          <button type="button" data-library-entry="file" disabled={busy} onClick={()=>filePicker.current?.click()}
            title="Import a blueprint, collection or company template (.json)">Import JSON</button>
          <input hidden ref={filePicker} aria-label="Import a blueprint, collection or company template (.json)" disabled={busy} type="file" accept=".json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void review(f)}}/>
        </>}
      </div>
      {map && <LibraryProcessMap area={area} group={group} choose={chooseArea} tiles={tiles} loaded={showCatalog && !!catalog.length}/>}
      {map && !area && !filtered && !sample && includes('process') && <CatalogStarts saved={saved} pending={busy||catalogState==='reading'}
        work={async fn=>{lock(true);say('');try{await fn()}catch{say('Could not save your process. Check the fields and try again.')}finally{lock(false)}}}
        open={id=>void openReference(id)}/>}
      <p role="status">{status}</p>
      {results && <>
      {showCatalog && <h3>{community?'Community blueprints':'Saved blueprints'}</h3>}
      {map && !starter && !list.length && !!references.length && <p>No matching blueprints here. Review a Microsoft process below to design your own.</p>}
      {showSummit && <button data-library-entry="summit" className="pf-row" disabled={busy} onClick={()=>void openSummit()}>
        <BookOpen/><span>Summit Pumps<small>Explore Finance, Receiving and the people and agents behind an invoice hold.</small></span>Explore company
      </button>}
      {starter && <button data-library-entry="starter" className="pf-row" disabled={busy} onClick={()=>void review(starter,false,true)}><BookOpen/><span>Vendor invoice exceptions<small>10 billed, 8 received. Decide who should review the mismatch.</small><small>Complete collection · 7 designs including the Invoice Exception Workbench app</small>{matchedAsset(invoice)}</span>Preview</button>}
      {starter && <a href={hub+'/tree/main/vendor-invoice-exceptions'} target="_blank" rel="noreferrer">Open the invoice collection on GitHub ↗</a>}
      {!map&&!sample&&!community&&includes('company')&&!query&&<CompanyCopies {...destination}/>}
      {companyRows}
      {!showSummit && !companyRows.length && !starter && !list.length && !references.length && <p>{query||kind!=='all'?'No matching blueprints.':'Choose a Community starter or import a file to begin.'}</p>}
      {list.map(b=>{
        const collection = !community && origins?.[b.id]?.collection
        const existing = processes.find(p=>p.blueprintId===b.id)
        return <div key={b.id} className="pf-tools library-line">
        <button data-library-entry={'row:'+b.id} disabled={busy} className="pf-row" onClick={()=>community?void review(b):existing?saved(existing):start(b.id)}><BookOpen/><span>{b.name}<small>{community && 'Process only · '}{b.bpc?.bpcAreaTitle ?? b.domain} · v{b.version}{collection && ' · App · '+collection.assets.app.name}</small>{collection && matchedAsset(collection)}</span>{community?'Preview':existing?'Open':<Plus/>}</button>
        {!community && existing && <button disabled={busy} onClick={()=>start(b.id)}>New process</button>}
        {!community && !sample && <button data-library-entry={'share:'+b.id} disabled={busy || origins?.[b.id]?.restricted} title={origins?.[b.id]?.restricted?'Restricted import':undefined} aria-label={(origins?.[b.id]?.collection?'Customize & export ':'Share ')+b.name} onClick={()=>void review(b,true)}>{origins?.[b.id]?.collection?'Customize & export':'Share'}</button>}
      </div>})}
      </>}
      {showCatalog && <section aria-label="Dynamics 365 Business Process Catalog">
        <h3>Dynamics 365 Business Process Catalog</h3>
        {catalog.length ? <>
          <small>Microsoft · November 2026 · {references.length} of {catalog.length} process references</small>
          {map && <div className="pf-tools">
            <select aria-label="Coverage" value={coverageFilter} onChange={e=>{setCoverage(e.target.value);setLimit(0)}}>
              <option value="">Any coverage</option><option value="curated">Curated starters</option>
              <option value="reviewed">Reviewed designs</option><option value="draft">Drafts</option><option value="no coverage">No coverage</option>
            </select>
            <select aria-label="Application" value={application} onChange={e=>{selectApplication(e.target.value);setLimit(0)}}>
              <option value="">All applications</option><option value="ERP">Finance + Supply Chain</option><option>Finance</option><option>Supply Chain Management</option>
            </select>
            <select aria-label="Catalog area" value={area} onChange={e=>chooseArea(e.target.value)}>
              <option value="">All areas</option>
              {[...new Set([...catalog.map(x=>x.area),...entries.map(x=>x.area),area].filter(Boolean))].sort().map(a=><option key={a}>{a}</option>)}
            </select>
          </div>}
          <CatalogComparison key={community?'community':'personal'} baseline={catalog} designs={personal}/>
          {references.slice(0,visibleLimit).map(row=><button key={row.id} className="pf-row"
            data-library-entry={'catalog:'+row.id} disabled={busy}
            onClick={()=>{returnKey.current='catalog:'+row.id;selectReference(row)}}>
            <BookOpen/><span>{row.name}<small>{row.area} / {row.group} · {row.id} · {inspect(row.id).status}</small></span>
            Review process
          </button>)}
          <div className="pf-tools">
            {results && references.length>visibleLimit && <button onClick={()=>setLimit(visibleLimit+15)}>{visibleLimit?'More catalog processes':'Browse processes'}</button>}
            {limit>0 && <button onClick={()=>setLimit(0)}>Show fewer</button>}
          </div>
        </> : <div className="pf-tools">
          <button disabled={busy||catalogState==='reading'} onClick={()=>void loadCatalog()}>
            {catalogState==='reading'?'Reading catalog…':'Load Microsoft catalog'}
          </button>
          <small>November 2026 · 5.3 MB from Microsoft · Saved on this PC for offline search</small>
          {catalogState==='error' && <p role="alert">Catalog unavailable. Retry or use a local design.</p>}
        </div>}
      </section>}
    </article>
  </>
}
