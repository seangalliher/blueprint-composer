import { useState } from 'react'
import { recipesByProcess } from '../domain/cookbook-index'
import type { Blueprint } from '../domain/contracts'
import type { ManagedProcess } from '../domain/process-catalog'

export function CookbookTask({process,blueprint,sample}: {process:ManagedProcess; blueprint:Blueprint; sample:boolean}) {
  const version = blueprint.version
  const options = blueprint.sources.find(s=>s.id==='cookbook-options')?.text.split('\n')
  const matches = (recipesByProcess[process.bpc?.bpcSequenceId ?? ''] ?? []).filter(r=>options?.includes(r.slug))
  const agent = blueprint.nodes.find(n=>n.kind==='agent')
  const key = 'composer.task.' + process.id + '.' + version
  const [saved,note] = useState(() => {
    try { return sample ? '' : localStorage.getItem(key) ?? '' } catch { return '' }
  })
  const [message, say] = useState('')
  const [task, edit] = useState(saved)
  const [target, choose] = useState('Copilot Cowork')
  const [link, change] = useState('')
  const [brief, write] = useState('')
  return <details className="pf-step">
    <summary>Plan another Copilot or Cowork task {matches.length > 0 && '· Suggested recipes '}{saved && '· Saved locally'}</summary>
    <div className="pf-form">
      <p>Choose a recipe and tailor its instructions. This handoff is for manual setup in Studio. Composer will not execute the task or add an action automatically.</p>
      {matches.map(r=><div key={r.slug}>
        <a href={'https://coworkcookbook.com/recipes/'+r.slug} target="_blank" rel="noreferrer">{r.title} ↗</a>
        <button type="button" onClick={()=>{
          change('https://coworkcookbook.com/recipes/'+r.slug)
          write('Prepare ' + r.title + ' for [legal entity] and [case reference]. ' + (agent?.description ?? process.outcome.description) + ' Return an evidence table with record references, exceptions and open questions. Read only. Do not post, approve or send anything.')
          say('Replace the placeholders and review your instructions.')
        }}>Use recipe</button></div>)}
      <a href="https://coworkcookbook.com/" target="_blank" rel="noreferrer">Browse Cowork Cookbook ↗</a>
      <label>Run with<select value={target} onChange={e=>choose(e.target.value)}><option>Copilot Cowork</option><option>Copilot</option></select></label>
      <label>Recipe URL<input value={link} onChange={e=>change(e.target.value.trim())} placeholder="https://coworkcookbook.com/recipes/…"/></label>
      <label>Task instructions, input names and expected result<textarea rows={4} value={brief} onChange={e=>write(e.target.value)} placeholder="Use placeholders instead of sensitive records."/></label>
      <button type="button" onClick={()=>{
        if (!/^https:\/\/coworkcookbook\.com\/recipes\/[a-zA-Z0-9_-]+\/?$/.test(link) || !brief.trim()) return say('Add a Cookbook recipe link and task instructions.')
        edit([target + ' · ' + process.name, 'Recipe: ' + link,brief].join('\n'))
        say('Review the handoff below before copying it into Studio.')
      }}>Prepare handoff</button>
      {task && <><textarea aria-label="Studio handoff" rows={5} value={task} onChange={e=>edit(e.target.value)}/>
        <button type="button" onClick={()=>void navigator.clipboard.writeText(task).then(()=>say('Copied for Studio.'),()=>say('Select the text and copy it manually.'))}>Copy for Studio</button>
        {!sample && <button type="button" onClick={()=>{ try {localStorage.setItem(key,task); note(task); say('Saved to this blueprint version in this browser profile.')} catch {say('Local storage is unavailable.')} }}>Save on this device</button>}
        {saved && <button type="button" onClick={()=>{localStorage.removeItem(key);note('');edit('');say('Removed.')}}>Remove saved handoff</button>}</>}
      <p role="status">{message}</p>
    </div>
  </details>
}
