import {useEffect, useRef, useState} from 'react'
import {ArrowRight, ArrowLeft, Building2, ChartNoAxesCombined, Clock, House, Layers, Network, PanelLeftClose, PanelLeftOpen, Search, Target, Workflow} from 'lucide-react'
import {invoiceRoom, summitAreas, summitRooms, approvalQueue, reviewPeriod, reviewWeeks, reviewGoal} from '../domain/summit-operations'
import type {ModelItem} from '../ui/model-item'
import {ModelBranch} from './ModelBranch'
import {CompanyCutaway} from './CompanyCutaway'
import {roomLayer} from '../ui/room-layer'

const company='Summit Pumps'
const areas=summitAreas.map(a=>a.name)
const goals=[
  ['Keep delivery promises','Receiving'],
  ['Control purchasing costs','Purchasing'],
  ['Protect supplier relationships',invoiceRoom],
]
const queue={key:'queue',title:'Invoice exceptions',icon:Workflow,note:String(approvalQueue.length)}
const tree:ModelItem[]=[
  {key:company,title:company,icon:Building2},
  {key:'goals',title:'Objectives and OKRs',icon:Target,children:[
    {key:'deadline',title:'Resolve invoices in 24 hours',area:invoiceRoom},
    ...goals.map(([title,area])=>({key:title,title,area})),
  ]},
  {key:'processes',title:'Business processes',note:String(summitRooms.length),icon:Network,
    children:summitAreas.toReversed().map(({name,rooms})=>({key:'area:'+name,title:name,icon:Layers,note:String(rooms.length),
      children:rooms.map(title=>({key:title,title}))}))},
  queue,
  {key:'performance',title:'Performance and outcomes',icon:ChartNoAxesCombined},
]
function filterTree(nodes:ModelItem[],query:string):ModelItem[]{
  return nodes.flatMap(item=>{
    if(item.title.toLowerCase().includes(query))return [item]
    const children=filterTree(item.children??[],query)
    return children.length?[{...item,children}]:[]
  })
}

function Review({week,select,choose}:{week?:number;select:(index?:number)=>void;choose:(item:ModelItem)=>void}){
  const result=reviewPeriod(week)
  const late=result.cases-result.onTime
  const points=reviewWeeks.map((_,i)=>reviewPeriod(i).percent)
  const y=(n:number)=>12+(100-n)*2.65
  return <>
    <h2>Accounts payable is {result.missed?'missing':'meeting'} its goal</h2>
    <div className="op-rate"><strong>{result.percent}%</strong> resolved in 24 hours</div>
    <figure className="op-chart">
      <svg viewBox="0 0 280 86" role="img" aria-label={'Weekly performance '+points.join('%, ')+'%. Goal '+reviewGoal+'%.'}>
        <path d={'M0 '+y(reviewGoal)+'H246'} strokeDasharray="4 3" stroke="currentColor"/>
        <text x="250" y={y(reviewGoal)+4}>{reviewGoal}%</text>
        <polyline points={points.map((v,i)=>[21+i*68,y(v)].join(',')).join(' ')} fill="none" stroke="var(--pbc-operate-trend)" strokeWidth="2"/>
        {points.map((value,i)=><g key={i} transform={'translate('+(21+i*68)+' '+y(value)+')'}>
          <circle r={week===i?6:4} fill={week===i?'var(--pbc-operate-focus)':'var(--pbc-operate-trend)'}/>
          <text y={i===3?-9:18} textAnchor="middle">{value}%</text>
        </g>)}
      </svg>
      <div>{reviewWeeks.map((row,i)=><button key={row.date} aria-pressed={week===i} onClick={()=>select(week===i?undefined:i)}>{row.date}</button>)}</div>
      <figcaption>{result.onTime} of {result.cases} cases · {week===undefined?'Nov 16 – Dec 13':<button onClick={()=>select()}>All four weeks</button>}</figcaption>
    </figure>
    <h3>Why {late} cases ran late</h3>
    {([['Waiting for the AP manager',result.approval],['Receipt not recorded',result.receipt]] as const).map(([name,count])=>
      <div key={name} className="op-bar"><span>{name}</span><b>{count}</b><i style={{width:count/late*100+'%'}}/></div>)}
    {week===undefined && <div className="op-note"><strong>The workflow freed 34 hours</strong>
      <p>Over four weeks, against an estimate of 36 hours. Cash savings weren’t measured.</p></div>}
    <h3>Other objectives</h3>
    {goals.map(([title,area])=><button key={title} className="op-objective" onClick={()=>choose({key:title,title,area})}>{title}<span>On track</span></button>)}
  </>
}

// Only draw steps in the selected case history. The other six holds have no
// confirmed second delivery in this sample.
function CaseRoute({index}:{index:number}){
  const split=index===0
  const lanes=[['Copilot Studio','Workflow'],['AI agent','Discrepancy analyst'],['Person','AP manager']]
  if(split)lanes.push(['Person','Receiving lead'])
  function step(x:number,y:number,line1:string,line2:string,state='done'){
    return <g transform={'translate('+x+' '+y+')'} className={'op-step '+state}>
      <rect x="-64" y="-35" width="128" height="70" rx={x===205?35:9}/>
      <text y="-4">{line1}</text><text y="15">{line2}</text>
      {state==='waiting' && <><circle cx="57" cy="-35" r="13"/><text className="op-count" x="57" y="-30">{approvalQueue.length}</text></>}
    </g>
  }
  return <div className="op-route" tabIndex={0} role="region" aria-label="Case workflow">
    <svg viewBox={'0 0 910 '+lanes.length*148} role="img" aria-label="Invoice workflow. The history lists the steps in order. Seven cases await approval.">
      <defs><marker id="op-arrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
        <path d="M0 0L6 3L0 6Z" fill="var(--pbc-operate-mint)"/>
      </marker></defs>
      {lanes.map(([kind,role],i)=><g key={role} transform={'translate(0 '+i*148+')'}>
        <rect width="126" height="148"/>
        <path d="M0 147.5 H910" stroke="var(--pbc-line)"/>
        <text className={i===1?'op-agent':i>1?'op-human':''} x="12" y="55">{kind}</text>
        {role.split(' ').map((word,j)=><text key={word} x="12" y={77+j*19} fontWeight="600">{word}</text>)}
      </g>)}
      {['M269 74H291','M355 109V222H445',...(split?['M510 257V518H589','M654 483V222H755']:['M574 222H755']),'M820 257V334'].map(d=>
        <path key={d} d={d} stroke="var(--pbc-operate-mint)" strokeWidth="2.5" fill="none" markerEnd="url(#op-arrow)"/>)}
      {step(205,74,'Invoice goes','on hold')}
      {step(355,74,'Gather order,','receipt, invoice')}
      {step(510,222,'Explain the','mismatch')}
      {split && step(654,518,'Check for a','second delivery')}
      {step(820,222,'Draft a','resolution note')}
      {step(820,370,'Approve the','resolution','waiting')}
    </svg>
  </div>
}
function CaseDetails({index,change}:{index:number;change:(index:number)=>void}){
  const [id,supplier,hours,ordered,received,billed,reason]=approvalQueue[index]
  return <>
    <label>Waiting for approval<select aria-label="Open invoice" value={index} onChange={e=>change(Number(e.target.value))}>
      {approvalQueue.map(([key,name],i)=><option key={key} value={i}>{key} · {name}</option>)}
    </select></label>
    <h2>{supplier} has waited {hours} hours</h2>
    <div className="op-quantities"><span><b>{ordered}</b>Ordered</span><span><b>{received}</b>Received</span><span><b>{billed}</b>Billed</span></div>
    <div className="op-note"><strong>What the agent found</strong><p>{reason}</p></div>
    <h3>{id} · History</h3>
    <ol className="op-history">
      <li>Invoice placed on hold</li>
      <li>Agent explained the mismatch</li>
      {index===0 && <li>Receiving confirmed the second slip</li>}
      <li>Agent drafted a resolution</li>
      <li>Waiting for the AP manager</li>
    </ol>
  </>
}

// The tour is an in-memory projection. It never registers a company or writes to the journal.
export default function SummitOperate({leave}:{leave:()=>void}){
  const [selection,select]=useState<ModelItem>(tree[0])
  const [week,selectWeek]=useState<number>()
  const [invoice,setInvoice]=useState<number>()
  const [collapsed,collapse]=useState(()=>window.innerWidth<901)
  const [query,filter]=useState('')
  const [revealCount,reveal]=useState(0)
  const input=useRef<HTMLInputElement>(null)
  const angles=useRef(new Map<string,number>())
  const details=useRef<HTMLElement>(null)
  const rooms=filterTree(tree,query.trim().toLowerCase())
  const active=selection.key==='queue' && invoice===undefined ? {key:invoiceRoom,title:invoiceRoom,area:invoiceRoom} : selection
  const current=active.area??active.title
  const room=summitRooms.find(r=>r.name===current)
  const floor=room?.businessArea??areas.find(name=>current===name)
  const focused=room?.id??(floor && floor!=='Finance'?undefined:invoiceRoom)
  const following=invoice!==undefined
  const invoiceView=focused===invoiceRoom && !goals.some(([goal])=>selection.key===goal)
  function choose(node:ModelItem){
    select(node)
    filter('')
    reveal(n=>n+1)
    setInvoice(node.key==='queue'?0:undefined)
    details.current?.scrollTo(0,0)
  }
  const jump=(name:string)=>choose({key:areas.includes(name)?'area:'+name:name,title:name})
  const follow=()=>choose(queue)
  function backToRoom(){
    setInvoice(undefined)
    reveal(n=>n+1)
    details.current?.scrollTo(0,0)
  }
  useEffect(()=>{
    function keyboard(e:KeyboardEvent){
      if((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='k'){
        e.preventDefault()
        collapse(false)
        requestAnimationFrame(()=>input.current?.focus())
      }
      if(e.key==='Escape')backToRoom()
    }
    window.addEventListener('keydown',keyboard)
    return ()=>window.removeEventListener('keydown',keyboard)
  },[])
  return <div className="studio-home model-desk operate-desk">
    <div className="desk-bar">
      <nav aria-label="Workspace">
        <button aria-label={collapsed?'Show model explorer':'Hide model explorer'} aria-expanded={!collapsed} onClick={()=>collapse(!collapsed)}>
          {collapsed?<PanelLeftOpen/>:<PanelLeftClose/>}
        </button>
        <button onClick={leave} aria-label="Home"><House/></button>
        <h1>{company}</h1><small className="op-revision">Version 2</small>
      </nav>
      <div className="op-stage">Operate</div>
      <div className="desk-actions"><small>Sample data</small>
        {following?<button className="desk-add" onClick={backToRoom}><ArrowLeft/>Back to building</button>:
          invoiceView?<button className="desk-add" onClick={follow}>Follow a case<ArrowRight/></button>:
          <button className="desk-add" onClick={()=>jump(invoiceRoom)}>Review late cases<ArrowRight/></button>}
      </div>
    </div>
    <div className="studio-split desk-body">
      <section className="desk-tree" aria-label="Model explorer" hidden={collapsed}>
        <div className="explorer-search"><Search/><input type="search" ref={input} aria-label="Find in this company" placeholder="Find in this company" value={query} onChange={e=>filter(e.target.value)}/><kbd>Ctrl K</kbd></div>
        <div className="explorer-scroll"><div className="desk-layers explorer-model">
          {rooms.map(node=><ModelBranch key={node.key} node={node} active={active.key} reveal={revealCount} choose={choose} searching={!!query}/>)}
          {!rooms.length && <p>No matches</p>}
        </div></div>
        <footer><button onClick={leave}><House/>Exit sample</button></footer>
      </section>
      <div className="desk-canvas" data-case={following} data-focus-item={active.key}>
        <div className="desk-path"><button onClick={()=>choose(tree[0])}>{company}</button>
          {following?' / Finance / '+invoiceRoom+' / '+approvalQueue[invoice][0]:active.key!==company?' / '+active.title:''}
        </div>
        {!following && <h2 className="sr-only">Business areas and processes</h2>}
        {following?<CaseRoute index={invoice}/>:<CompanyCutaway compact company="summit-operating" areas={areas}
          angles={angles} operating={{summit:true,waiting:approvalQueue.length,room:invoiceRoom,follow}}
          overlay={roomLayer('All')} counts={new Map()} routes={[]} shared={false} area="" highlight={floor??'Finance'}
          local={summitRooms} visible={summitRooms} designs={[]} selected={focused} inspect={jump} select={jump}/>}
      </div>
      <section className="op-insight" ref={details} aria-label="Selected design">
        {following?<CaseDetails index={invoice} change={setInvoice}/>:invoiceView?
          <Review week={week} select={selectWeek} choose={choose}/>:<>
            <h2>{selection.title} is on track</h2>
            <p>{floor} · {room?.name??summitRooms.filter(r=>r.businessArea===floor).map(r=>r.name).join(' and ')}</p>
            <div className="op-note"><Clock/> Approvals need attention in Finance.</div>
          </>}
      </section>
    </div>
  </div>
}
