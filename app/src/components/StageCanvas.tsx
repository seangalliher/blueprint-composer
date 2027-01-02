import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'
import { opportunities } from '../domain/process-comparison'
import type { Stage } from './ProcessLifecycle'

const titles={
  Simulate:'Choose a process to compare',
  Build:'Deployment scope',
  Improve:'Where could this process improve?',
}

export function StageCanvas({stage,processes,blueprints,select,current}:{
  stage:Exclude<Stage,'Design'|'Operate'>
  processes:ManagedProcess[]
  blueprints:Blueprint[]
  select:(id:string)=>void
  current?:ManagedProcess
}){
  const deploy=stage==='Build'
  const title=!current && stage==='Improve'?'Choose a process to review':titles[stage]
  return <section className="canvas-results" aria-label={title}>
    <header>
      <small>{deploy?'Deploy':stage}</small>
      <h2>{title}</h2>
      <p>{!processes.length?'No processes yet. Add a process to '+(deploy?'review its workflow design.':stage==='Simulate'?'estimate its impact.':'review its goals and steps.')
        :deploy?'Local designs and workflow links for each revision. Confirm live status separately.'
        :current?'Review these possibilities against '+current.outcome.metric+'. These suggestions come from the design.'
        :stage==='Simulate'?'Compare time and cost for one process at a time.':'Review the outcome and look for steps to improve.'}</p>
    </header>
    {processes.map(p=>{
      const b=blueprints.find(b=>b.id===p.blueprintId)
      const ideas=stage==='Improve' && current && b ? opportunities(b) : []
      const links=p.workflows.filter(w=>w.blueprintVersion===b?.version)
      return <section key={p.id}>
        {current ? <h3>{p.name}</h3> : <button onClick={()=>select(p.id)}>{p.name}</button>}
        {!b ? <p>Blueprint unavailable</p> : deploy ? <>
          <p>Blueprint v{b.version} · {b.nodes.length} steps · {links.length} workflow links</p>
          {links.map(link=><p key={link.url}>{link.name} · {link.lifecycle}</p>)}
          {!b.nodes.length && <p>Add steps before preparing a workflow.</p>}
        </> : <>
          <p>{p.businessArea} · {p.outcome.metric}</p>
          {current && !ideas.length && <p>No suggested steps. Review the outcome against its baseline.</p>}
          {ideas.map(({n,kind,reason})=><article className="room-result" key={n.id}>
            <small>{n.lane} · {n.label}</small>
            <h3>{kind}</h3>
            <p>{reason}</p>
          </article>)}
        </>}
      </section>
    })}
  </section>
}
