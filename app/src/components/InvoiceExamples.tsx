import { CompanyExamples } from './CompanyExamples'
import { ProductionRehearsal } from './ProductionRehearsal'
import { WarehouseRehearsal } from './WarehouseRehearsal'
import { starters, starterKeys, type Starter } from '../domain/industry-starters'
import { useState } from 'react'
import {
  generateExamples, route, industries, quantities, readExamples, regions,
  type Example, type Examples, type Settings,
} from '../domain/invoice-examples'
import { downloadBytes, downloadText } from '../ui/workbench'
import JSZip from 'jszip'
import skill from '../../skills/composer-invoice-samples/SKILL.md?raw'
import metadata from '../../skills/composer-invoice-samples/agents/openai.yaml?raw'
import generator from '../../skills/composer-invoice-samples/scripts/generate.mjs?raw'
import logic from '../../skills/composer-invoice-samples/scripts/examples.ts?raw'
import license from '../../../LICENSE?raw'
import notice from '../../../NOTICE?raw'

export function InvoiceExamples({examples, row, load, initial, target}: {
  target?: {company:string,process:string,processVersion:number,blueprint:string,revision:number}
  initial: Settings
  examples: Examples; row: Example; load: (next:Examples) => void
}) {
  const industry = examples.config.industry
  const profile = Object.hasOwn(starters,industry) ? starters[industry as Starter] : undefined
  const [draft, change] = useState(examples.config)
  const [seed, enter] = useState(String(draft.seed))
  const [status, say] = useState('')
  const [busy, wait] = useState(false)
  const { order, invoice, receipt, existingNote, review } = row
  const money = (minor:number) => examples.currency + ' ' + (minor/100).toFixed(2)
  function loadPack(next:Examples) {
    load(next)
    change(next.config)
    enter(String(next.config.seed))
    say('Six cases ready for replay in this lab only.')
  }
  async function open(file:File) {
    wait(true)
    try {
      if(file.size > 64000) throw Error()
      loadPack(readExamples(await file.text()))
    } catch {
      say('Could not verify this file. Choose an unchanged version 1 sample pack. Your current cases are unchanged.')
    } finally { wait(false) }
  }
  async function exportSkill() {
    wait(true)
    try {
      const zip = new JSZip()
      for (const [path,content] of Object.entries({
        'SKILL.md':skill, 'agents/openai.yaml':metadata, 'scripts/generate.mjs':generator,
        'scripts/examples.ts':logic, LICENSE:license, NOTICE:notice,
      })) zip.file('composer-invoice-samples/'+path,content.replaceAll('\r\n','\n'),{
        createFolders:false,date:new Date('2000-01-01T00:00:00Z'),
      })
      downloadBytes('composer-invoice-samples.zip',await zip.generateAsync({type:'uint8array'}),'application/zip')
    } catch {
      say('Could not prepare the generator skill.')
    } finally { wait(false) }
  }
  function choice(label:string, value:string, options:object, select:(s:string)=>void) {
    return <label>{label}<select value={value} onChange={e=>select(e.target.value)}>
      {options===industries ? <>
        <optgroup label="Dynamics 365 Finance and Supply Chain Management">
          {starterKeys.map(key=><option key={key} value={key}>{starters[key].label}</option>)}
        </optgroup>
        <optgroup label="Other sample items">
          {Object.keys(industries).filter(key=>!Object.hasOwn(starters,key)).map(key=><option key={key}>{key}</option>)}
        </optgroup>
      </> : Object.keys(options).map(o=><option key={o}>{o}</option>)}
    </select></label>
  }
  const valid = /^[1-9][0-9]{0,5}$/.test(seed)
  return <details className="lab-examples">
    <summary>Sample records · {order.item} · {receipt ? receipt.quantity + ' received' : 'No receipt'} · {invoice.quantity} billed</summary>
    {profile && <p><strong>{profile.reference}</strong> · {profile.check}</p>}
    <p><strong>{examples.vendor.name}</strong> · {examples.vendor.id} · {examples.config.region} · {money(order.unitMinor)} per unit</p>
    <div className="example-documents">
      <div><strong>Order · {order.quantity} units</strong><span>{order.id} · {order.date}</span>{money(order.totalMinor)}</div>
      <div><strong>Receipt · {receipt ? receipt.quantity + ' units' : 'Missing'}</strong>
        {receipt ? <><span>{receipt.id} · {receipt.date}</span>{money(receipt.quantity*order.unitMinor)}</> : 'Value unknown'}</div>
      <div><strong>Invoice · {invoice.quantity} units</strong><span>{invoice.id} · {invoice.date}</span>{money(invoice.totalMinor)}</div>
    </div>
    <p>{existingNote ? 'Existing note ' + existingNote.id + '. ' : review ? 'Reviewer response · ' + review + '. ' :
      receipt && receipt.quantity < invoice.quantity ? 'Billed above received value by ' + money(invoice.totalMinor-receipt.quantity*order.unitMinor) + '. ' : ''}
      Expected result · <strong>{row.expected}</strong></p>
    {(industry==='Manufacturing' || industry==='Process manufacturing') && (route(row)==='Matched' ?
      <ProductionRehearsal key={JSON.stringify(examples.config)} row={row} industry={industry}/> :
      <p>Choose Matched above to see why production could still be short of stock.</p>)}
    {industry==='Wholesale distribution' && route(row)!=='Short receipt' &&
      <p>Choose Short receipt above to test a customer commitment.</p>}
    {industry==='Wholesale distribution' && route(row)==='Short receipt' &&
      <WarehouseRehearsal key={JSON.stringify(examples.config)} row={row} money={money}/>}
    <p>Choose a case above. Play Assisted to see when the reviewer gets involved, then try Prevention to see what Receiving can catch earlier.</p>
    {target && <CompanyExamples key={JSON.stringify([target,examples.config])} target={target} examples={examples} load={loadPack}/>}
    <details>
      <summary>Make or open a sample pack</summary>
      <p>Choose a scenario for your audience. The same settings and seed produce the same records. Changing packs replaces all six examples until you close the lab.</p>
      <fieldset disabled={busy}>
        <legend>New pack</legend>
        {choice('Industry',draft.industry,industries,value=>{
          const industry = value as Settings['industry']
          change({...draft,industry,specialty:Object.keys(industries[industry])[0]})
        })}
        {choice('Specialty',draft.specialty,industries[draft.industry],specialty=>change({...draft,specialty}))}
        {choice('Region',draft.region,regions,region=>change({...draft,region:region as Settings['region']}))}
        {choice('Order size',draft.scale,quantities,scale=>change({...draft,scale:scale as Settings['scale']}))}
        <label>Seed (1–999999)<input inputMode="numeric" value={seed} aria-invalid={!valid} onChange={e=>enter(e.target.value)}/></label>
        <button className="button button-primary" disabled={!valid} onClick={()=>loadPack(generateExamples({...draft,seed:Number(seed)}))}>Generate cases</button>
        <button className="button button-secondary" onClick={()=>loadPack(generateExamples(initial))}>Restore example</button>
      </fieldset>
      <p>Current pack · {examples.config.specialty} · {examples.config.region} · {examples.config.scale} · Seed {examples.config.seed}. Only synthetic records and generator settings are shared. Replay costs use the separate lab assumptions.</p>
      <button className="button button-secondary" onClick={()=>downloadText('invoice-samples.json',JSON.stringify(examples,null,2))}>Download current pack</button>
      <label>Open sample pack<input type="file" accept=".json" disabled={busy} onChange={e=>{
        const file=e.target.files?.[0]
        e.target.value=''
        if(file) void open(file)
      }}/></label>
      <p role="status">{status}</p>
      <p>Preparing a demo outside Composer? The optional generator skill uses Node.js 24 and runs offline.</p>
      <button className="button button-secondary" disabled={busy} onClick={()=>void exportSkill()}>Download generator skill</button>
    </details>
  </details>
}
