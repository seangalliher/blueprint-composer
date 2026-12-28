import {useRef,useState} from 'react'
import {advance,capacity,snapshot,stages,type Example,type Stage} from '../domain/summit-scenario'

type Props={data:Example;select:(key:string)=>void;name:(key:string)=>string}

export default function SummitRehearsal({data,select,name}:Props){
  const [stage,setStage]=useState<Stage>('hold')
  const [demand,setDemand]=useState(100)
  const [outage,setOutage]=useState(false)
  const title=useRef<HTMLHeadingElement>(null)
  const now=snapshot(data,stage)
  const change=(next:Stage)=>{
    setStage(next)
    title.current?.focus()
  }
  const projection=capacity(data,demand,outage)
  return <div className="summit-lab">
    <details>
      <summary>Walk through the invoice hold</summary>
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
          {Object.entries(stages[stage].actions).map(([action,label])=>
            <button key={action} onClick={()=>change(advance(stage,action))}>{label}</button>)}
          <button onClick={()=>select(now.step)}>Locate in model</button>
          {stage!=='hold' && <button onClick={()=>change('hold')}>Restart example</button>}
        </div>
      </div>
    </details>
    <details>
      <summary>What if Receiving checked slips earlier?</summary>
      <div className="summit-case">
        <small>Illustrative monthly capacity · {data.asOf} · No observed results</small>
        <p>Assume earlier checks reduce monthly exceptions from {data.monthly.current} to {data.monthly.earlierCheck} at normal demand.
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
