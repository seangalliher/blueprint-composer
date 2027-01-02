import { type ReactNode, useEffect, useRef, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { financePaths } from '../domain/company-design'
import type { previewFinance } from '../ui/finance-preview'
import './FinancePreview.css'

export function FinancePreview({paths,toggle,disabled,saved=false,reviewLedger=false,children}:{reviewLedger?:boolean;children?:ReactNode;saved?:boolean;paths:readonly string[];toggle:(path:string)=>void;disabled:boolean}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  const scene=useRef<ReturnType<typeof previewFinance> | null>(null)
  const [view,setView]=useState<'loading'|'building'|'list'>('loading')
  const [positions,project]=useState<string[]>([])
  const [list,setList]=useState(false)
  const miniature=saved && disabled
  const enabled=!list && view!=='list'
  useEffect(()=>{
    const node=canvas.current
    if(!node || !enabled)return
    let closed=false
    function fail(){if(!closed)setView('list')}
    node.addEventListener('webglcontextlost',fail)
    import('../ui/finance-preview').then(({previewFinance})=>{
      if(!closed)scene.current=previewFinance(node,financePaths.length,project,ok=>ok?setView('building'):fail())
    }).catch(fail)
    return ()=>{
      closed=true
      node.removeEventListener('webglcontextlost',fail)
      scene.current?.dispose()
      scene.current=null
    }
  },[enabled])
  useEffect(()=>{
    scene.current?.update(financePaths.map(p=>paths.includes(p)))
  },[paths,view])
  const selectable=(i:number)=>!disabled && i>=0 && (!saved || paths.includes(financePaths[i]))
  if(miniature)return <div className="finance-miniature">
    {enabled && <div className="finance-plot"><canvas ref={canvas} aria-hidden="true"/></div>}
    <ul>{paths.map(path=><li key={path}>{path}</li>)}</ul>
  </div>
  return <section className="finance-preview" aria-label="Company design preview">
    <div><strong aria-live="polite">{paths.length} of {financePaths.length} areas included</strong>
      {view!=='list' && <button type="button" onClick={()=>{setList(!list);setView('loading')}}>{list?'Show building':'Show list'}</button>}
    </div>
    <div className="finance-plot" data-preview={enabled?view:'list'}>
      {enabled && <canvas ref={canvas} aria-hidden="true"
        onPointerMove={e=>{e.currentTarget.style.cursor=selectable(scene.current?.hit(e.clientX,e.clientY)??-1)?'pointer':'default'}}
        onClick={e=>{
          const i=scene.current?.hit(e.clientX,e.clientY)??-1
          if(selectable(i))toggle(financePaths[i])
        }}/>}
      {financePaths.map((path,i)=>selectable(i) || !saved ? <button type="button" key={path} disabled={disabled} aria-pressed={saved?undefined:paths.includes(path)}
        style={{top:positions[i]}} onClick={()=>toggle(path)}>{saved?'':paths.includes(path)?'✓ ':'+ '}{path}
        {saved && reviewLedger && path==='Record to report'?<span className="finance-ledger-notice"><TriangleAlert aria-hidden="true" size={15}/>Ledger review</span>:saved?' →':''}</button>:null)}
    </div>
    {saved?<p>{enabled && view==='building'?'Solid floors are in your model. Outlines are optional. ':''}Select an area to review its settings.</p>:<p>{enabled && view==='building'?'Select an outline to add a floor. Solid floors are in your draft. ':'Select the areas to include. '}Nothing is deployed.</p> }
    {children}
  </section>
}
