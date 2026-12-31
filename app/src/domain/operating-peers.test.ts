import {expect,it} from 'vitest'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {RolloutCalendar} from '../components/OperatingImpact'
import {SiteMix} from '../components/SiteMix'
import {OperatingTrend} from '../components/OperatingTrend'
import {aligned,comparison,peer,timing,rolloutMarker} from './operating-peers'
import {reportedChanges,followUps,type SavedImpact,type PerformancePlan} from './operating-impact'
import type {Report} from './operating-history'

const report={company:'North',target:'West',process:'invoice',name:'Exceptions',previous:0,
  start:'2025-03-01',end:'2025-03-31'} as Report
const before={cases:1000,eligible:1000,minutes:20000,reopened:20,source:'Ledger'}
const row={previous:0,decision:'Keep',process:'invoice',comparable:true,beforeReport:report,afterReport:report,
  selection:{compare:'2025-03-02',date:'2025-03-15',before:0,after:0},
  baseline:{before,population:'All cases',days:2,minimumCases:100,minimumMinutes:1,ceilingPercent:3,targetMinutes:15},
  after:{...before,reopened:50,minutes:14000}} as SavedImpact
const main=peer(row,'North',[row],[report])!
const other={...report,company:'South'}
const ref=peer({...row,beforeReport:other,afterReport:other,after:{...before,minutes:17000}},'South',[],[other])!

it('keeps unreported sites visible and separates adoption from corrections and later evidence',()=>{
  const saved={...report,version:1,revision:2,recorded:'2025-03-01T12:00:00Z'}
  const plan={id:'p',process:'invoice',report:saved,selection:{date:'2025-03-02'},baseline:row.baseline,
    recorded:'2025-03-03T10:00:00Z',rollout:'2025-03-04',followUp:'2025-03-15',owner:'Controller'} as PerformancePlan
  const reading={...row,recorded:'2025-03-16T12:00:00Z',performancePlan:plan,beforeReport:saved,afterReport:saved,
    plan:{id:'p',adopted:'2025-03-05'}}
  const site={...plan,id:'q',report:{...saved,target:'East'}}
  const later={...site,id:'r',rollout:'2025-03-20',followUp:'2025-03-26',report:{...saved,target:'Central'}}
  const other={...plan,id:'s',report:{...saved,company:'South',target:'Restricted'}}
  const future={...plan,id:'t',recorded:'2025-03-30',owner:'Future owner'}
  const render=(cutoff:string,rows=[reading],reports=[saved])=>renderToStaticMarkup(createElement(RolloutCalendar,{
    cutoff,plans:[later,other,site,plan,future],report:saved,rows,reports,
  }))
  expect(render('2025-03-02')).toBe('')
  const prior=render('2025-03-15')
  expect(prior).toContain('0 of 2 with reported adoption')
  expect(prior).not.toContain('2025-03-05')
  const html=render('2025-03-17')
  expect(html).toContain('1 of 2 with reported adoption')
  expect(html.indexOf('Planned for 2025-03-04')).toBeLessThan(html.indexOf('Planned for 2025-03-20'))
  expect(html).toContain('East · Follow-up missing')
  expect(html).toContain('Central · Awaiting follow-up')
  expect(html).toContain('Mixed · Reopening ceiling exceeded')
  expect(html).toContain('1 day late')
  expect(html).not.toMatch(/Restricted|Future owner/)
  const corrected=render('2025-03-17',[reading],[saved,{...saved,previous:1}])
  expect(corrected).toContain('No eligible follow-up')
  expect(corrected).not.toContain('1 day late')
  const conflict=render('2025-03-17',[{...reading,afterReport:site.report}])
  expect(conflict).toContain('Check adoption evidence')
  expect(conflict).not.toContain('Mixed')
})

it('compares the difference of changes and keeps the reference outside the totals',()=>{
  expect(comparison([main],ref)).toMatchObject({offset:{minutes:-3,points:3},overall:{after:{cases:1000}}})
  expect(comparison([main,ref],ref).gap).toBeTruthy()
  expect(comparison([main,{...main,target:'WEST'}]).gap).toBeTruthy()
  expect(comparison([main],{...ref,stable:false}).gap).toBeTruthy()
  expect(comparison([main,{...ref,result:null}]).gap).toBeTruthy()
})
it('detects an apparent improvement caused by moving cases to the faster site',()=>{
  function site(name:string, volume:number, minutes:number, rate:number){
    const end=1000-volume
    const at={...report,target:name}
    return peer({...row,beforeReport:at,afterReport:at,
      baseline:{...row.baseline,before:{...before,eligible:volume,cases:volume,minutes:volume*minutes,reopened:volume*rate/100}},
      after:{...before,eligible:end,cases:end,minutes:end*(minutes+1),reopened:end*(rate+1)/100}},'North',[],[at])!
  }
  const slow=site('Slow',800,20,10),fast=site('Fast',200,5,0)
  const comparisonSites=comparison([slow,fast],ref)
  const mix=comparisonSites.overall?.mix
  expect(mix?.minutes).toMatchObject({baseline:17,actual:9,fixed:18,reversed:true})
  expect(mix?.reopened).toMatchObject({baseline:8,actual:3,fixed:9,reversed:true})
  expect(renderToStaticMarkup(createElement(SiteMix,{mix:mix!}))).toContain('reverse the trend for handling time and reopening rate')
  expect(comparison([slow,fast]).overall?.mix).toEqual(mix)
  expect(comparison([main,ref]).overall?.mix).toBeNull()
})

it('surfaces case mix concerns and reports version changes without copying component identities',()=>{
  const agent={name:'Private agent',kind:'Agent' as const,version:'v1'}
  const changed={...row,beforeReport:{...report,supportingVersions:[agent]},
    afterReport:{...report,previous:1,supportingVersions:[{...agent,version:'v2'}]}}
  expect(reportedChanges(changed)).toEqual({sameReport:false,versionsKnown:true,
    changes:['Reported agent or workflow versions changed']})
  for(const issue of ['mix','definition','timing','adoption','overlap'] as const){
    const site=peer({...row,issues:[issue],comparable:false},'North',[],[report])!
    expect(site.result).toBeNull()
    expect(site.gaps).toHaveLength(1)
    expect(comparison([site],ref).gap).toBeTruthy()
  }
  expect(main.signals.join(' ')).toContain('Days of the week differ')
})

it('keeps each owner reference and version on the matching period without inventing earlier versions',()=>{
  const supportingVersions=[{kind:'Agent' as const,name:'Review',version:'2025.2'}]
  const site=peer({...row,beforeReport:{...report,reference:'Log A'},
    afterReport:{...report,reference:'Log B',supportingVersions}},'North',[],[report])!
  expect(site.evidence).toMatchObject([{reference:'Log A'},{reference:'Log B',supportingVersions}])
  expect(site.evidence[0].supportingVersions).toBeUndefined()
})

it('weights by cases, preserving the smaller company regression',()=>{
  const small={...before,cases:100,eligible:100,minutes:2000,reopened:2}
  const local=peer({...row,beforeReport:other,afterReport:other,baseline:{...row.baseline,before:small},
    after:{...small,minutes:2500,reopened:5}},'South',[],[other])!
  const group=comparison([main,local])
  expect(group.overall?.after.mean).toBe(15)
  expect(group.companies?.[1]).toMatchObject({name:'South',change:5,points:3})
  expect(local.result?.breach).toBe(true)
})
it('excludes corrections, misaligned windows and different populations and checks intervening controls',()=>{
  expect(aligned(row,{...row,selection:{...row.selection,date:'2025-03-16'}})).toBe(false)
  expect(aligned(row,{...row,baseline:{...row.baseline,population:'Only completed'}})).toBe(false)
  expect(peer(row,'North',[{...row,previous:1}],[])).toBeUndefined()
  const change={...report,previous:1,start:'2025-03-03',end:'2025-03-12'}
  expect(peer(row,'North',[],[change])?.stable).toBe(false)
  expect(peer(row,'North',[],[{...change,end:'2025-03-14'}])).toBeUndefined()
  expect(peer({...row,plan:{id:'id',adopted:'2025-03-05'}},'North',[],[])?.stable).toBe(false)
})

it('aligns equal windows from full adoption and rules out exposed references',()=>{
  const a={...row,rolloutEvidence:{began:'2025-03-03',adopted:'2025-03-05',source:'Change log'}}
  const b={...a,selection:{...row.selection,compare:'2025-03-09',date:'2025-03-22'},
    rolloutEvidence:{...a.rolloutEvidence,began:'2025-03-10',adopted:'2025-03-12'}}
  expect(aligned(a,b)).toBe(false)
  expect(aligned(a,b,true)).toBe(true)
  expect(aligned(a,row,true)).toBe(false)
  expect(aligned(a,{...b,selection:{...b.selection,date:'2025-03-23'}},true)).toBe(false)
  expect(aligned(a,{...b,selection:{...b.selection,compare:'2025-03-08'}},true)).toBe(false)
  expect(timing({...a,rolloutEvidence:{...a.rolloutEvidence,adopted:'2025-03-14'}})).toBeUndefined()
  expect(peer(row,'North',[a],[report])?.stable).toBe(false)
  const fixed={id:'p',recorded:'2025-03-02T12:00:00Z',rollout:'2025-03-04'} as PerformancePlan
  const planned={...row,performancePlan:fixed,plan:{id:'p',adopted:'2025-03-05'}}
  expect(aligned(planned,b,true)).toBe(true)
  expect(timing(planned)?.afterEnd).toBe(10)
  expect(rolloutMarker(planned)).toEqual({adopted:'2025-03-05',planned:'2025-03-04',shift:1,daysAfter:10,began:null})
  expect(rolloutMarker({...planned,performancePlan:{...fixed,rollout:'2025-03-07'}})?.shift).toBe(-2)
  expect(rolloutMarker({...planned,performancePlan:{...fixed,rollout:'2025-03-05'}})?.shift).toBe(0)
  expect(rolloutMarker({...planned,plan:{id:'wrong',adopted:'2025-03-05'}})).toBeNull()
  expect(rolloutMarker(row)).toBeNull()
  expect(rolloutMarker(a)).toMatchObject({planned:null,shift:null,daysAfter:10})
  expect(rolloutMarker(a)).not.toHaveProperty('source')
})
it('shows the planned and reported transition once with an evidence link for every period including gaps',()=>{
  const performancePlan={id:'p',recorded:'2025-03-02T12:00:00Z',rollout:'2025-03-04'} as PerformancePlan
  const baselineReport={...report,version:1,revision:2}
  const first={...row,beforeReport:baselineReport,afterReport:baselineReport,revisit:'2025-04-01',performancePlan,plan:{id:'p',adopted:'2025-03-05'}}
  const next={...first,previous:1,selection:{...first.selection,date:'2025-03-22'},
    afterReport:{...report,version:3,revision:5},after:{...first.after,minutes:null}}
  const render=(rows:SavedImpact[])=>renderToStaticMarkup(createElement(OperatingTrend,{rows,prefix:'trend'}))
  const html=render([first,next])
  expect(html.match(/Reported full adoption/g)).toHaveLength(1)
  expect(html).toContain('Planned adoption 2025-03-04')
  expect(html).toContain('1 day late')
  expect(html).toContain('Day 17 after adoption')
  expect(html).toContain('Process v3 · Blueprint v5')
  expect(html).toContain('Mixed · Reopening ceiling exceeded')
  expect(html).toContain('Insufficient evidence')
  expect(html.match(/class="trend-values"/g)).toHaveLength(2)
  expect(html).not.toContain('undefined')
  expect(html.match(/Open evidence for/g)).toHaveLength(2)
  expect(html).toContain('id="trend-1-point"')
  expect(render([row])).toContain('Adoption date unknown')
  expect(render([])).toBe('')
})
it('holds back a stale day 60 reading between day 30 and day 90 until corrected',()=>{
  const observed={...report,end:'2025-06-30'}
  const periods=['2025-04-04','2025-05-04','2025-06-03']
  const rows=periods.map((date,i)=>({...row,previous:i,recorded:date+'T18:00:00Z',
    selection:{...row.selection,date,cutoff:date},afterReport:observed,beforeReport:observed,
    rolloutEvidence:{began:'2025-03-03',adopted:'2025-03-05',source:'Site'},
    after:{...row.after,through:i===1?'2025-05-03':date}}))
  expect(rows.map(r=>timing(r)?.afterEnd)).toEqual([30,60,90])
  const correction={...rows[1],previous:3,recorded:'2025-06-05T12:00:00Z',
    selection:{...rows[1].selection,cutoff:'2025-06-05'},after:{...row.after,through:periods[1]}}
  const at=(cutoff:string)=>followUps([correction,...rows],{...row.selection,cutoff},[])
  const initial=at('2025-06-04')
  expect(initial.included).toEqual(rows)
  expect(peer(rows[1],'North',rows,[])?.result).toBeNull()
  expect(renderToStaticMarkup(createElement(OperatingTrend,{rows:initial.included,prefix:'trend',excluded:[]})))
    .toContain('Follow-up source ends 1 day before the period closes')
  expect(at('2025-06-05')).toEqual({included:[rows[0],correction,rows[2]],
    excluded:[{row:rows[1],reason:'A newer review replaces this reading.'}]})
  expect(peer(correction,'North',[correction,...rows],[])?.result?.to).toBe(14)
})

it('traces a pinned plan across revisions with corrections visible only after recording',()=>{
  const fixed={id:'p'} as PerformancePlan
  const first={...row,recorded:'2025-03-16T00:00:00Z',plan:{id:'p',adopted:'2025-03-05'}}
  const second={...first,previous:1,recorded:'2025-03-23T00:00:00Z',
    selection:{...first.selection,date:'2025-03-22',after:1},
    afterReport:{...report,previous:1,start:'2025-03-20'}}
  const correction={...second,previous:2,recorded:'2025-03-25T00:00:00Z'}
  const rows=[correction,second,first]
  expect(followUps(rows,{...row.selection,cutoff:'2025-03-24'},[],fixed)).toEqual({included:[first,second],excluded:[]})
  expect(followUps(rows,{...row.selection,cutoff:'2025-03-26'},[],fixed)).toEqual({
    included:[first,correction],excluded:[{row:second,reason:'A newer review replaces this reading.'}],
  })
  const later={...report,previous:2,recorded:'2025-03-27T00:00:00Z',start:'2025-03-21'}
  const trend=followUps(rows,{...row.selection,cutoff:'2025-03-28'},[later],fixed)
  expect(trend.included).toEqual([first])
  expect(trend.excluded.map(item=>item.row)).toEqual([correction,second])
  const html=renderToStaticMarkup(createElement(OperatingTrend,{rows:[],prefix:'trend',excluded:trend.excluded}))
  expect(html).toContain('No eligible follow-up')
  expect(html).toContain('A later operating report changes coverage')
  expect(html).toContain('Open excluded review 3')
  expect(html).not.toMatch(/trend-values|14 min per case|Mixed/)
})
