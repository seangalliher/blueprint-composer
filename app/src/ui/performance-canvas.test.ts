import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { PerformanceCanvas } from '../components/PerformanceCanvas'
import { useReports } from '../components/useReports'
import { measure, type Journal } from '../domain/improvements'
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

it('gives the selected room and its details the same scoped verdict after a later review',()=>{
  const company={id:crypto.randomUUID(),version:1,name:'Example company',entity:'EX01'}
  const b=getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!
  const p=initialProcessCatalog([b])[0]
  const url='https://copilotstudio.microsoft.com/environments/'+crypto.randomUUID()+'/flows/'+crypto.randomUUID()
  p.workflows=[{name:'Review',url,lifecycle:'published',verification:'service-verified',serviceRevision:'v5',
    blueprintVersion:b.version,linkedAt:'2025-12-01T00:00:00Z'}]
  const target={metric:'Correct cases (%)',period:'Q1',baseline:80,target:95}
  const link={processId:p.id,processVersion:p.version,blueprintId:b.id,blueprintVersion:b.version}
  const model={companyId:company.id,companyVersion:1,version:1,strategy:'Pay suppliers reliably',
    capabilities:[{id:'ap',name:'Payables',processes:[link]}],
    objectives:[{id:'goal',name:'Improve accuracy',owner:'Controller',results:[{id:'accuracy',...target,capabilities:['ap']}]}]}
  const rates=exampleRates()
  const reports=[false,true].map((after):Journal['history'][number]=>{
    const trace=traceExample(company.id,p,b)
    if(after)for(const record of trace.records){
      record.correct=true
      for(const event of record.events)event.at=event.at.replace('2026-01','2026-02')
    }
    trace.source='observed'
    trace.deployment=url
    trace.revision='v5'
    trace.population=trace.records.length
    const baseline=measure(trace,company.id,p,b,rates)
    const reference=crypto.randomUUID()
    return {company:company.id,process:p.id,blueprint:b.id,id:reference,revision:p.version,
      before:b.version,after:b.version+1,owner:'AP',recorded:baseline.recorded,
      action:{kind:'Optimize',consent:true,share:false,rates,trace},baseline,
      reviews:[{stage:'baseline',result:'accuracy',target,revision:1,reference,owner:'AP',previous:0,
        unit:'Correct cases (%)',population:'All',aligned:true,feedback:'',reason:'Reviewed',reasons:[],
        decision:after?'Keep current design':'Explore a change',recorded:baseline.recorded,reading:100*baseline.summary.correct!/trace.population,
        start:after?'2026-02-01':'2026-01-01',end:after?'2026-02-28':'2026-01-31'}]}
  })
  function render(count:number){
    vi.mocked(useReports).mockReturnValueOnce({patterns:[],history:reports.slice(0,count)})
    return renderToStaticMarkup(createElement(PerformanceCanvas,{
      company,local:[p],blueprints:[b],areas:[p.businessArea],select:vi.fn(),scope:{area:p.businessArea,process:p.id},
      goals:{model,failed:false,retry:vi.fn(),saved:vi.fn()},
      frame:(details,period,row,origin)=>createElement('div',{'data-origin':origin?.reference,'data-missed':period?.missed,'data-report':row?.reference},details),
    }))
  }
  expect(render(1)).toContain('data-missed="true"')
  expect(render(1)).toContain('data-origin="'+reports[0].id+'"')
  const html=render(2)
  expect(html).toContain('data-missed="false"')
  expect(html).not.toContain('data-origin')
  expect(html).toContain(reports[1].id)
  expect(html).not.toContain(reports[0].id)
  expect(html).toContain(p.name+' met its target')
  expect(html).toContain('100%')
  expect(html).toContain('Goal 95%')
  expect(html).toContain('Earlier reviews')
  expect(html.indexOf('2026-02-28')).toBeLessThan(html.indexOf('2026-01-31'))
  expect(html).toContain('Target missed')
  p.workflows[0].serviceRevision='v6'
  expect(render(2)).not.toContain('data-missed')
  expect(render(2)).not.toContain('data-report')
})
