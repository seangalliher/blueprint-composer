import {useEffect,useEffectEvent,useRef,useState,type RefObject} from 'react'
import {SummitRooms,type Tour} from './SummitRooms'
import {advance,guidedInvoice,capacity,caseEvidence,compareMoments,snapshot,stages,type Example,type Stage} from '../domain/summit-scenario'

const duration=7000
type Walk={spatial?:boolean;room?:string;path:Stage[];baseline:number;document:string;open:boolean;evidence:boolean}
type Playback={original:Walk;frames:Stage[];elapsed:number;guided:boolean}
export type CaseSession=Walk & {playback?:Playback}
type Props={spatial?:Tour;title:RefObject<HTMLHeadingElement|null>;session?:CaseSession;remember:(value:CaseSession)=>void;tour?:boolean;data:Example;select:(key:string)=>void;name:(key:string)=>string}

export default function SummitRehearsal({spatial,title,session,remember,tour,data,select,name}:Props){
  const state:CaseSession=session??{path:['hold'],baseline:0,document:'procedure',open:!!tour,evidence:false}
  const {path,baseline}=state
  const stage=path[path.length-1]
  const {playback}=state
  const [since,run]=useState<number>()
  const transport=useRef<HTMLButtonElement>(null)
  const playingCase=!!playback
  useEffect(()=>{if(playingCase)transport.current?.focus()},[playingCase])
  const last=path.length===playback?.frames.length
  const seek=(movie:Playback,length:number,play:boolean)=>{
    run(play && length<movie.frames.length?performance.now():undefined)
    remember({...state,room:undefined,path:movie.frames.slice(0,length),baseline:Math.max(0,length-2),
      document:length===1?'procedure':'second',playback:{...movie,elapsed:0}})
  }
  const pause=()=>{
    if(!playback || since===undefined)return
    run(undefined)
    remember({...state,playback:{...playback,elapsed:Math.min(duration,playback.elapsed+performance.now()-since)}})
  }
  const tick=useEffectEvent(()=>{
    if(playback && since!==undefined && !last)seek(playback,path.length+1,true)
  })
  const suspend=useEffectEvent(pause)
  useEffect(()=>{
    if(since===undefined || !playback)return
    const timer=setTimeout(tick,Math.max(0,duration-playback.elapsed-performance.now()+since))
    const hide=()=>{if(document.hidden)suspend()}
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      clearTimeout(timer)
      document.removeEventListener('visibilitychange',hide)
    }
  },[since,playback])
  const finish=(takeOver:boolean)=>{
    run(undefined)
    remember(takeOver?{...state,playback:undefined}:playback!.original)
    title.current?.focus()
  }
  const history=path.slice(0,-1).map((_,i)=>compareMoments(data,path,i))
  const diff=history[baseline]
  const [demand,setDemand]=useState(100)
  const [outage,setOutage]=useState(false)
  const walk=useRef<HTMLDetailsElement>(null)
  useEffect(()=>{
    if(tour && walk.current){
      walk.current.querySelector('summary')?.focus()
    }
  },[tour])
  const documents=caseEvidence(data,stage)
  const active=documents.find(d=>d.id===state.document)??documents[0]
  const earlier=diff && caseEvidence(data,path[baseline]).find(d=>d.id===active.id)
  const now=snapshot(data,stage)
  const change=(next:Stage)=>{
    remember({...state,room:undefined,path:next==='hold'?['hold']:[...path,next],open:true,
      baseline:next==='hold'?0:path.length-1,document:next==='slip'?'second':next==='hold'?'procedure':state.document})
    title.current?.focus()
  }
  const projection=capacity(data,demand,outage)
  return <div className="summit-lab">
    <details ref={walk} open={state.open} onToggle={e=>{
      if(e.currentTarget.open!==state.open){
        run(undefined)
        remember({...state,open:e.currentTarget.open})
      }
    }}>
      <summary>Walk through the invoice hold</summary>
      {spatial?<button className="summit-view" aria-pressed={!!state.spatial}
        onClick={()=>remember({...state,spatial:!state.spatial})}>3D Explorer</button>:
        <p role="status">The 3D walkthrough is unavailable for this model revision.</p>}
      <div className="summit-trail summit-player" role="group" aria-label="Invoice walkthrough playback">
        {playback?<>
          <strong role="status">{playback.guided?'Example':'Your replay'} · {path.length} of {playback.frames.length}</strong>
          <button ref={transport} onClick={()=>last?seek(playback,1,true):since===undefined?run(performance.now()):pause()}>
            {last?'Play again':since===undefined?'Resume walkthrough':'Pause walkthrough'}
          </button>
          <button disabled={path.length===1} onClick={()=>seek(playback,path.length-1,false)}>Previous stop</button>
          <button disabled={last} onClick={()=>seek(playback,path.length+1,false)}>Next stop</button>
          {last && playback.guided && <button onClick={()=>finish(true)}>Continue as AP owner</button>}
          <button onClick={()=>finish(false)}>Return to my case</button>
        </>:<button onClick={()=>seek({original:state,frames:path.length===1?guidedInvoice():path,
          elapsed:0,guided:path.length===1},1,true)}>{path.length===1?'Watch example':'Replay my steps'}</button>}
      </div>
      <div className="summit-walk" onFocusCapture={pause} onPointerDownCapture={pause} data-spatial={!!(spatial && state.spatial)}>
      {spatial && state.spatial && <SummitRooms tour={spatial} stage={stage} room={state.room}
        leg={playback && (stage==='hold'||stage==='recorded')?{id:stage,duration,elapsed:playback.elapsed,since}:undefined}
        choose={room=>remember({...state,room})} locate={select}/>}
      <div className="summit-case">
        <small>Simulation · {data.asOf} · No ERP changes or payments</small>
        <h3 tabIndex={-1} ref={title}>{name(now.step)}</h3>
        <div role="status">
          <dl>
            <div><dt>Ordered · {data.order}</dt><dd>{data.ordered}</dd></div>
            <div><dt>Billed · {data.invoice}</dt><dd>{data.billed}</dd></div>
            <div><dt>Recorded</dt><dd>{now.received}</dd></div>
            <div><dt>Gap in pumps</dt><dd>{now.gap}</dd></div>
          </dl>
          <p>{now.explanation}</p>
        </div>
        <div className="summit-trail">
          {!playback && Object.entries(stages[stage].actions).map(([action,label])=>
            <button key={action} onClick={()=>change(advance(stage,action))}>{label}</button>)}
          <button onClick={()=>select(now.step)}>Locate in model</button>
          {!playback && stage!=='hold' && <button onClick={()=>change('hold')}>Restart example</button>}
        </div>
        <details className="case-files" open={state.evidence} onToggle={e=>{
          if(e.currentTarget.open!==state.evidence)remember({...state,evidence:e.currentTarget.open})
        }}>
          <summary>Inspect case documents</summary>
          <div className="summit-trail" role="group" aria-label="Case documents">
            {documents.map(d=><button key={d.id} aria-pressed={active.id===d.id}
              onClick={()=>remember({...state,document:d.id})}>{d.name}</button>)}
          </div>
          <article aria-label="Selected document" aria-live="polite" aria-atomic="true">
            <small>Illustrative · Scenario v{data.revision} · {data.asOf}</small>
            <h4>{active.title}</h4>
            {active.lines.map(line=><p key={line}>{line}</p>)}
          </article>
        </details>
        {!playback && diff && <details>
          <summary>Compare snapshots</summary>
          <label>Earlier moment<select value={baseline} onChange={e=>remember({...state,baseline:Number(e.target.value)})}>
            {history.map(({before},i)=><option key={i} value={i}>{i+1} · {before.label}</option>)}
          </select></label>
          <div role="status">
            <strong>{diff.impact} · Payment on hold</strong>
            <p>{diff.before.received} → {diff.after.received} pumps recorded against {data.billed} billed.</p>
            <p>{diff.before.label} · {diff.before.explanation}</p>
            <p>{diff.after.label} · {diff.reason}</p>
          </div>
          {state.evidence && <div className="case-history">
            <strong>{active.name} · {diff.before.label}</strong>
            <p>{earlier?.lines.join(' ')??'This document was unavailable at that point.'}</p>
            <strong>{active.name} · {diff.after.label}</strong>
            <p>{active.lines.join(' ')}</p>
          </div>}
          <button onClick={()=>select(diff.before.step)}>Locate earlier step</button>
        </details>}
      </div>
      </div>
    </details>
    <details>
      <summary>What if Receiving checked slips earlier?</summary>
      <div className="summit-case">
        <small>Illustrative monthly capacity · {data.asOf} · No observed results</small>
        <p>At normal demand, assume {data.monthly.current} monthly exceptions today and {data.monthly.earlierCheck} with earlier checks.
          The team can review {data.monthly.assisted} with the analyst or {data.monthly.manual} manually.</p>
        <label>Demand · {demand}% <input type="range" min="50" max="200" step="5" value={demand}
          aria-label="Monthly demand" aria-valuetext={demand+' percent'} onChange={e=>setDemand(e.target.valueAsNumber)}/></label>
        <label><input type="checkbox" checked={outage} onChange={e=>setOutage(e.target.checked)}/> Simulate analyst outage</label>
        <div aria-live="polite">
          <p>Monthly review limit · {projection.limit}</p>
          {[projection.current,projection.earlier].map((row,i)=><div key={i}>
            <strong>{i?'Earlier dock check':'Current process'}</strong>
            <progress aria-label={i?'Earlier checks completed':'Current reviews completed'} value={row.handled} max={row.cases}/>
            <span>{row.handled} of {row.cases} reviewed · {row.queued} queued{row.minutes!==null?' · '+(row.minutes/60).toFixed(1)+' staff hours':''}</span>
          </div>)}
        </div>
        <p>{outage?'Manual work assumes '+data.monthly.manualMinutes+' minutes per case. ':''}The estimate excludes extra time at the dock. Human review still applies.</p>
      </div>
    </details>
  </div>
}
