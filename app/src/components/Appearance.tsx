import { useEffect, useState } from 'react'
import { Check, Monitor, Moon, Sun } from 'lucide-react'
import './Appearance.css'

const read = () => ({
  mode:document.documentElement.dataset.mode ?? 'system',
  palette:document.documentElement.dataset.palette ?? 'graphite',
  accents:document.documentElement.dataset.accents ?? 'match',
  temporary:!!document.documentElement.dataset.temporaryAppearance,
})
const modes = [['system','System',Monitor],['light','Light',Sun],['dark','Dark',Moon]] as const
const palettes = [['graphite','Graphite','Charcoal and jade'],['forest','Forest','Pine and gold'],['blueprint','Blueprint','Classic drafting blue']] as const

export function Appearance() {
  const [choice,set] = useState(read)
  useEffect(()=>{
    const watch = new MutationObserver(()=>set(read()))
    watch.observe(document.documentElement,{attributeFilter:['data-mode','data-palette','data-accents','data-temporary-appearance']})
    return ()=>watch.disconnect()
  },[])
  function choose(change:Partial<typeof choice>) {
    const url=new URL(location.href)
    url.searchParams.delete('theme')
    history.replaceState(history.state,'',url)
    window.dispatchEvent(new CustomEvent('composer-appearance',{detail:{...choice,...change}}))
    set(read())
  }
  return <article className="appearance">
    <h2>Appearance</h2>
    <p>Choose how Composer looks on this device. Your designs stay the same.</p>
    <fieldset><legend>Brightness</legend>
      <div>{modes.map(([mode,name,Icon])=><button type="button" key={mode} aria-pressed={choice.mode===mode}
        onClick={()=>choose({mode})}><Icon/>{name}{choice.mode===mode && <Check/>}</button>)}</div>
    </fieldset>
    <fieldset><legend>Diagram canvas</legend>
      <div>{palettes.map(([palette,name,info])=><button type="button" data-preview={palette} key={palette}
        aria-pressed={choice.palette===palette} onClick={()=>choose({palette})}>
        <span className="palette-sample" aria-hidden="true"><i/><i/></span>
        <span>{name} {choice.palette===palette && <Check/>}</span><small>{info}</small>
      </button>)}</div>
    </fieldset>
    <label className="appearance-interface">App colors
      <select value={choice.accents} onChange={e=>choose({accents:e.target.value})}>
        <option value="match">Match the canvas</option>
        {palettes.map(([key,name])=><option key={key} value={key}>{name}</option>)}
      </select>
    </label>
    <p role="status">{choice.temporary?'Changes apply for this visit. Browser storage is unavailable.':'Changes are saved automatically on this device.'}</p>
  </article>
}
