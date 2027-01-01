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

function Illustration({kind}:{kind:CompanyChoice}){
  const finance=kind==='Core Finance'
  return <svg aria-hidden="true" viewBox="0 0 216 116" fill="var(--pbc-paper)" stroke="var(--pbc-wire)" strokeLinejoin="round">
    <path d="M8 77 126 46 207 66 88 104Z" strokeWidth="6" opacity=".2"/>
    <path d="M8 71 126 40 207 60 88 98Z" fill="var(--pbc-rail)"/>
    <path d="M8 71V29L126 5V40Z" fill="var(--pbc-paper)"/>
    <path d="M126 5 207 24V60L126 40Z" fill="var(--pbc-rail-active)"/>
    {[23,46,69,92,115].map(x=><path key={x} d={`M${x} ${32-x*.21}v29l14 -4v-28z`} fill="var(--pbc-wire)" opacity=".4"/>)}
    <path d="M8 71 88 98 207 60" stroke="var(--pbc-mint)" strokeWidth="3" fill="none"/>
    {finance?[52,104,156].map((x,i)=><g key={x} transform={`translate(${x} ${64-i*6})`}>
      <path d="M-20 0V11M9 8V19M25 2V13M-20 0 -3 -6 25 2 9 8Z" fill="var(--pbc-mark)"/>
      <path d="M-9 -5V-21L11 -16V0Z" stroke="var(--pbc-mint)"/><path d="M-6 -10l4 -3 4 4 6 -4" fill="none"/>
    </g>):kind==='Manufacturing'?<>
      <path d="M49 65 63 33 99 49 96 60M133 48 146 24 175 36V45" stroke="var(--pbc-mark)" strokeWidth="8" fill="none"/>
      <circle cx="63" cy="33" r="5"/><circle cx="146" cy="24" r="5"/>
      <path d="M62 79 176 45 192 51 78 86Z" fill="var(--pbc-rail-active)"/>
      {[90,126,162].map((x,i)=><path key={x} d={`M${x} ${74-i*11}v-12l15 4v12z`} fill="var(--pbc-mint)"/>)}
    </>:kind==='Process manufacturing'?[53,106,159].map((x,i)=><g key={x} transform={`translate(${x} ${66-i*5})`}>
      <path d="M-18 -33V0Q0 14 18 0V-33Z" fill="var(--pbc-rail-active)"/>
      <ellipse cy="-33" rx="18" ry="6" fill="var(--pbc-mint)"/>
      <path d="M-18 -17Q0 -4 18 -17" fill="none" stroke="var(--pbc-mark)" strokeWidth="4"/>
    </g>):[48,85,122,159].map((x,i)=><g key={x} transform={`translate(${x} ${72-i*5})`}>
      {[0,-18,-36].slice(0,i%2+2).map(y=><path key={y} transform={`translate(0 ${y})`} d="M0 0v-18l16 -5 15 5v18L16 5ZM0 -18l16 5 15 -5M16 -13V5" fill="var(--pbc-mark)" stroke="var(--pbc-paper)"/>)}
    </g>)}
  </svg>
}

export function CompanyGallery({preview,created,disabled,blank}:{preview:(key:Starter)=>void;created:(c:Company)=>void;disabled:boolean;blank:ReactNode}){
  const [text,describe]=useState('')
  const [manual,choose]=useState<CompanyChoice>()
  const matches=suggestCompany(text)
  const match=matches.length===1?matches[0]:undefined
  const selected=manual??match??(!text.trim()?'Core Finance':undefined)
  return <section className="company-gallery" aria-label="Company blueprints">
    <h2><label htmlFor="company-activities">What does your company do?</label></h2>
    <input id="company-activities" maxLength={360} autoComplete="off" placeholder="For example, we buy parts and assemble pumps" value={text} onChange={e=>describe(e.target.value)}/>
    <div className="gallery-note" role="status">{match?'Suggested · '+label(match)+' — '+activity[match]:matches.length?'Compare '+matches.map(label).join(' or ')+'.':text.trim()?'No clear match. Choose a starting point below.':'Optional · Suggestions stay on this device.'}
      {manual && <button onClick={()=>choose(undefined)}>Reset selection</button>}
    </div>
    <div className="gallery-options">
      {choices.map(key=><button key={key} type="button" aria-pressed={selected===key} onClick={()=>choose(key)}>
        <Illustration kind={key}/>
        <strong>{selected===key?'✓ ':''}{label(key)}</strong><span>{activity[key]}</span>
      </button>)}
    </div>
    {selected && <div className="gallery-next">
      {selected==='Core Finance'?<><p>Company model with Dynamics 365 Finance settings. Review before saving locally.</p><FinanceStarter created={created} disabled={disabled}/></>:
        <><p>{starters[selected].reference} → Source to pay. Two local process designs for a company. No ERP setup.</p><button className="pf-primary" disabled={disabled} onClick={()=>preview(selected)}>Preview {label(selected)}</button></>}
    </div>}
    <div className="gallery-blank">Prefer to start without a blueprint? {blank}</div>
  </section>
}
