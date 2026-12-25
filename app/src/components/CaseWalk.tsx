import { useState } from 'react'
import type { Blueprint } from '../domain/contracts'
import type { Assumptions } from '../domain/process-comparison'
import { canAssist, caseRoute, estimateRoute, routeInsight, routeMix, type Timing } from '../domain/case-route'
import { LaneBoard } from './LaneBoard'
import { LayerContext } from './MapLayers'

const minutes=(n:number)=>n.toLocaleString('en-US',{maximumFractionDigits:2})+' min'

export function CaseWalk({b,a}:{b:Blueprint;a:Assumptions}) {
  const [choices,choose]=useState(new Map<string,string>())
  const [times,record]=useState(new Map<string,Timing>())
  const [target,test]=useState('')
  const [reduction,reduce]=useState(0)
  const [focus,select]=useState('')
  const {steps,stop,branch}=caseRoute(b,choices)
  const selected=b.nodes.find(n=>n.id===focus)??branch??steps[0]
  const work=steps.filter(n=>n.kind!=='trigger'&&n.kind!=='end')
  const run=estimateRoute(steps,times,target,a,reduction)
  const [pinned,pin]=useState<Map<string,string>>()
  const [share,weight]=useState(50)
  const mix=pinned?routeMix(b,pinned,choices,times,target,a,reduction,share):undefined
  const tags=new Map(b.nodes.map(n=>[n.id,'Other route']))
  steps.forEach((n,i)=>tags.set(n.id,(i+1)+' · '+(n.kind==='approval'?'Human review':target===n.id?'AI brief':'On route')))
  const compare=work.some(n=>n.id===target&&canAssist(n))
  return <div className="wi-case">
    <p>Trace one case. Choose each branch and enter your own estimates in minutes. Nothing runs or changes in Studio.</p>
    {selected&&<LayerContext.Provider value={null}>
      <LaneBoard blueprint={b} selected={selected.id} select={select} prices={tags}/>
    </LayerContext.Provider>}
    {selected&&<p><strong>{selected.label}</strong> · {selected.lane} · {selected.description}</p>}
    {stop&&<p className="wi-note">{stop}</p>}
    {work.map(n=>{
      const routes=b.edges.filter(e=>e.from===n.id)
      const values=times.get(n.id)??{work:NaN,wait:NaN}
      return <div key={n.id} className="wi-task">
        <div><button className="wi-reset" aria-pressed={selected?.id===n.id} onClick={()=>select(n.id)}>{n.label}</button>
          <small>{n.lane}{n.kind==='approval'?' · Human approval retained':''}</small>
        </div>
        {(['work','wait'] as const).map(key=><label key={key}>{key==='work'?'Work':'Wait'}
          <input type="number" min={0} max={100000} step="any" aria-label={(key==='work'?'Work at ':'Wait at ')+n.label}
            value={Number.isFinite(values[key])?values[key]:''} placeholder="min"
            onFocus={()=>select(n.id)}
            onChange={e=>{if(key==='wait')reduce(0);record(new Map(times).set(n.id,{...values,[key]:e.target.valueAsNumber}))}}/>
        </label>)}
        {routes.length>1&&<label>Route
          <select aria-label={'Route after '+n.label} value={choices.get(n.id)??''}
            onChange={e=>{
              const next=new Map<string,string>()
              for(const step of steps){
                if(step.id===n.id)break
                if(choices.has(step.id))next.set(step.id,choices.get(step.id)!)
              }
              if(e.target.value)next.set(n.id,e.target.value)
              reduce(0)
              choose(next)
              select(n.id)
              test('')
            }}>
            <option value="">Choose a route</option>
            {routes.map(edge=><option key={edge.id} value={edge.id}>{edge.label||'Continue'} → {b.nodes.find(item=>item.id===edge.to)?.label??'Missing destination'}</option>)}
          </select>
        </label>}
      </div>
    })}
    {!stop&&<div className="wi-note">
      <strong>Outcome · {steps.at(-1)?.label}</strong>
      <label>Test an AI brief for one investigation
        <select value={compare?target:''} onChange={e=>{test(e.target.value);select(e.target.value)}}>
          <option value="">Keep current work</option>
          {work.filter(canAssist).map(n=><option key={n.id} value={n.id}>{n.label}</option>)}
        </select>
      </label>
      {!run.rows?<p>{work.length?'Enter work and wait times between 0 and 100,000 minutes for each step. Use 0 only for known zero time.':'No timed steps on this route.'}</p>:
        <div>
          {run.longest.wait>0&&<div className="wi-slider">
            <p>{routeInsight(run.rows,target)}</p>
            <label>Reduce the longest wait by {reduction}%
              <input type="range" aria-label="Reduce longest wait" min="0" max="100" step="5" value={reduction}
                aria-valuetext={reduction+' percent'} onChange={e=>reduce(e.target.valueAsNumber)}/>
            </label>
            <small>Only the wait changes. Staff time and responsibilities stay the same.</small>
          </div>}
          <div role="status">
          <p>Current · {minutes(run.work+run.wait)} total · {minutes(run.work)} work · {minutes(run.wait)} waiting</p>
          {run.longest.wait>0&&<p>Longest wait · {run.longest.n.label} · {minutes(run.longest.wait)}</p>}
          {run.savedWait>0&&<p>Faster routing · {minutes(run.quicker)} total · {minutes(run.savedWait)} less waiting</p>}
          {compare&&<>
            <p>With AI · {minutes(run.assisted+run.wait)} expected total · {minutes(Math.abs(run.work-run.assisted))} {run.work>=run.assisted?'saved':'added'}</p>
            {run.savedWait>0&&<p>Both changes · {minutes(run.combined)} expected total</p>}
            <small>One eligible case. Every brief takes {a.review} minutes to verify. {a.success}% replace the selected work. Other cases still require the full task. Adjust these assumptions under Monthly comparison. The AI estimate alone keeps all waits unchanged.</small>
          </>}
          </div>
        </div>}
    </div>}
    {pinned?<div className="wi-mix">
      <div className="wi-view">
        <strong>Compare two routes</strong>
        <button onClick={()=>pin(undefined)}>Clear comparison</button>
      </div>
      {mix?<div>
        <p>{mix.split.label}</p>
        <label>Share of cases on the first route
          <input type="range" min="0" max="100" value={share} aria-valuetext={share+' percent first route'}
            onChange={e=>weight(e.target.valueAsNumber)}/>
        </label>
        <div role="status">
          <p>First · {mix.first} · {share}% · {minutes(mix.pinned)}</p>
          <p>Current · {mix.second} · {100-share}% · {minutes(mix.current)}</p>
          <strong>Average per case · {minutes(mix.before)}</strong>
          {compare||reduction>0?<div>
            <p>With changes · {minutes(mix.after)} per case</p>
            <p>Work · {minutes(mix.work)} → {minutes(mix.revisedWork)}<br/>
              Waiting · {minutes(mix.wait)} → {minutes(mix.revisedWait)}</p>
            {compare&&<small>AI brief only at {work.find(n=>n.id===target)?.label}</small>}
            {reduction>0&&<small>Wait reduced by {reduction}% only at {mix.queue.label}</small>}
          </div>:<p>Try a change above to see its effect across both routes.</p>}
        </div>
        <small>Shared steps use the same times. The split starts at an example 50%. Only these two routes count.</small>
      </div>:<p role="status">First route pinned. Choose a different branch above and complete its times. Then try a change on that route.</p>}
    </div>:!stop&&run.rows&&choices.size>0?<div className="wi-view">
      <button onClick={()=>{pin(new Map(choices));weight(50)}}>Pin route to compare</button>
    </div>:null}
    <small>Routes follow sequential steps. Closing this window clears case times and comparisons. Monthly estimates stay separate.</small>
  </div>
}
