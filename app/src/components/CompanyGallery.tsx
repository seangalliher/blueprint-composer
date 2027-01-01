import {useState,type ReactNode} from 'react'
import {starterKeys,starters,type Starter} from '../domain/industry-starters'
import {suggestCompany,type CompanyChoice} from '../domain/company-match'
import type {Company} from '../domain/companies'
import {FinanceStarter} from './FinanceStarter'
import './CompanyGallery.css'

const choices:readonly CompanyChoice[]=['Core Finance',...starterKeys]
const activity:Record<CompanyChoice,string>={
  'Core Finance':'Set up a ledger and choose finance processes.',
  Manufacturing:'Buy components to assemble products.',
  'Process manufacturing':'Buy ingredients for batches and formulas.',
  'Wholesale distribution':'Replenish warehouses to resell goods.'
}
function label(key:CompanyChoice){return key==='Core Finance'?key:starters[key].label}

const previews:Record<CompanyChoice,string>={
  'Core Finance':new URL('../ui/starter-finance.webp',import.meta.url).href,
  Manufacturing:new URL('../ui/starter-factory.webp',import.meta.url).href,
  'Process manufacturing':new URL('../ui/starter-batch.webp',import.meta.url).href,
  'Wholesale distribution':new URL('../ui/starter-warehouse.webp',import.meta.url).href,
}

export function CompanyGallery({preview,created,disabled,blank,home=false}:{home?:boolean;preview:(key:Starter)=>void;created:(c:Company)=>void;disabled:boolean;blank:ReactNode}){
  const [text,describe]=useState('')
  const [manual,choose]=useState<CompanyChoice>()
  const matches=suggestCompany(text)
  const match=matches.length===1?matches[0]:undefined
  const selected=manual??match??(!text.trim()?'Core Finance':undefined)
  return <section className="company-gallery" aria-label="Company blueprints">
    {home?<h1>What kind of company are you designing?</h1>:<h2>Choose a company blueprint</h2>}
    <label htmlFor="company-activities">What does your company do?</label>
    <input id="company-activities" maxLength={360} autoComplete="off" placeholder="For example, we buy parts and assemble pumps" value={text} onChange={e=>describe(e.target.value)}/>
    <div className="gallery-note" role="status">{match?'Suggested · '+label(match)+' — '+activity[match]:matches.length?'Compare '+matches.map(label).join(' or ')+'.':text.trim()?'No clear match. Choose a starting point below.':'Optional · Suggestions stay on this device.'}
      {manual && <button onClick={()=>choose(undefined)}>Reset selection</button>}
    </div>
    <div className="gallery-options">
      {choices.map(key=><button key={key} type="button" aria-pressed={selected===key} onClick={()=>choose(key)}>
        <img src={previews[key]} width="720" height="520" alt=""/>
        <strong>{label(key)}</strong><small>{key==='Core Finance'?'Company blueprint':'Process example'}</small><span>{activity[key]}</span>
      </button>)}
    </div>
    <div className="gallery-actions">
    {selected && <div className="gallery-next">
      {selected==='Core Finance'?<><p>Company model with Dynamics 365 Finance settings. Review before saving locally.</p><FinanceStarter created={created} disabled={disabled}/></>:
        <><p>{starters[selected].reference} → Source to pay. Two local process designs for a company. No ERP setup.</p><button className="pf-primary" disabled={disabled} onClick={()=>preview(selected)}>Preview {label(selected)}</button></>}
    </div>}
    <div className="gallery-blank">{blank}<span>Without a blueprint</span></div>
    </div>
  </section>
}
