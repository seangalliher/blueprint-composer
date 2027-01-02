import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PerformanceCanvas } from '../components/PerformanceCanvas'
import { useReports } from '../components/useReports'
import { measure } from '../domain/improvements'
import { exampleRates } from '../domain/invoice-cost'
import { traceExample } from '../domain/invoice-trace'
import { initialProcessCatalog } from '../domain/process-catalog'
import { getSeedBlueprints } from '../domain/seeds'

vi.mock('../components/useReports',()=>({useReports:vi.fn()}))

function operate(count:number,scope:'current'|'other company'|'old revision'='current'){
  const company={id:crypto.randomUUID(),version:1,name:'Example company',entity:'EX01'}
  const b=getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!
  const p=initialProcessCatalog([b])[0]
  const source=scope==='other company'?crypto.randomUUID():company.id
  const trace=traceExample(source,p,b)
  trace.records=trace.records.filter(r=>r.scenario==='Short receipt'||r.scenario==='Missing evidence').slice(0,count)
  trace.population=count
  const rates=exampleRates()
  const baseline=measure(trace,source,p,b,rates)
  vi.mocked(useReports).mockReturnValueOnce({patterns:[],history:[{
    company:source,process:p.id,blueprint:b.id,id:'sample',revision:p.version,
    before:b.version,after:b.version+1,owner:'AP',recorded:baseline.recorded,
    action:{kind:'Optimize',consent:true,share:false,rates,trace},baseline,
  }]})
  return renderToStaticMarkup(createElement(PerformanceCanvas,{
    company,local:[scope==='old revision'?{...p,version:p.version+1}:p],blueprints:[b],
    areas:[p.businessArea],select:vi.fn(),scope:{area:p.businessArea},
    goals:{model:null,failed:false,retry:vi.fn(),saved:vi.fn()},
  }))
}

it.each([[1,'case'],[2,'cases']] as const)('labels %i simulated %s without claiming a measured outcome',(count,noun)=>{
  const html=operate(count)
  expect(html).toContain('Sample · '+count+' simulated '+noun+' · Excluded from goal reviews')
  expect(html).toContain('No results yet')
  expect(html).not.toContain('Operator report')
})

it('leaves out samples from other companies and earlier process revisions',()=>{
  expect(operate(1,'other company')).not.toContain('Sample ·')
  expect(operate(1,'old revision')).not.toContain('Sample ·')
})
