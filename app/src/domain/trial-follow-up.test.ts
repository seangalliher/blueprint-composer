import { expect, it } from 'vitest'
import { reconcileFeedback, compareRetest, firstReviewTimes, inspectSuggestion, portableTrial, readTrial, shareQuestions, shareRequest, trialInput, openTrials, trialCase, trialSummary, trialPolicy, type Trial, type Topic } from './invoice-trial'

const initial:Trial={
  id:'first',company:'A',process:'p',version:1,processVersion:1,revision:1,blueprint:'design',
  source:'original',sourceVersion:1,scenario:trialCase,percent:1,companyPercent:1,step:'step-4',
  fingerprint:'abc',previous:null,retry:null,owner:'Controller',time:'today',feedback:'Private',
  expected:'AP - routine review',result:'Buyer - verify price',action:'Request a revision',
}
const pass:Trial={...initial,id:'second',action:'Accept local result',previous:initial.id,result:initial.expected}
it('recovers only a matching trial appended after the original history',()=>{
  const company='16b53cb6-5754-4a4f-8403-451b981b8371'
  const before={...initial,company,id:'36b53cb6-5754-4a4f-8403-451b981b8371'}
  const input={company,process:'p',version:2,fingerprint:'a'.repeat(64),previous:before.id,retry:before.id,
    expected:initial.expected,action:pass.action,owner:' Controller ',feedback:' Same case ',topics:['evidence'] as Topic[]}
  const row={...pass,...input,owner:'Controller',feedback:'Same case'}
  const check=(...history:Trial[])=>reconcileFeedback(input,[before],history)
  expect(check(row,before)).toBe('found')
  expect(check(before)).toBe('missing')
  expect(check(row)).toBe('changed')
  expect(check(row,row,before)).toBe('changed')
  for(const change of [{previous:null},{retry:null},{topics:undefined},{feedback:'Other'},{owner:'Buyer'},
    {action:'Investigate' as const},{fingerprint:'b'.repeat(64)},{company:before.id},{version:3},{process:'other'},{id:before.id}])
    expect(check({...row,...change},before)).toBe('changed')
  expect(check({...before,feedback:'Edited'})).toBe('changed')
})

it('compares against the selected rehearsal and separates policy from expectations',()=>{
  const revised={...pass,version:4,processVersion:3,percent:2,revision:2}
  expect(compareRetest(initial,revised)).toEqual({
    verdict:'Now meets expectation',policy:'Aligned → Different',target:'1% (unchanged)',
    rule:'1% → 2%',route:'Buyer - verify price → AP - routine review',
    design:'v1 → v4',process:'v1 → v3',blueprint:'v1 → v2',
  })
  expect(compareRetest(revised,initial)).toMatchObject({
    verdict:'No longer meets expectation',policy:'Different → Aligned',
  })
  expect(compareRetest(initial,initial).verdict).toBe('Still misses expectation')
  expect(compareRetest(revised,{...revised,blueprint:'replacement',companyPercent:2})).toMatchObject({
    verdict:'Still meets expectation',policy:'Different → Aligned',blueprint:'v2 → different blueprint v2',
    target:'1% → 2%',route:'AP - routine review (unchanged)',
  })
})

it('counts only the first recorded review per saved design in this process journal',()=>{
  const baseline={company:'A',version:1,fingerprint:'abc',date:'2026-01-01T00:00:00Z'}
  const trial={...initial,time:'2026-01-01T01:12:30Z'}
  const history=[{...pass,time:'2026-01-01T00:05:00Z'},trial]
  expect([...firstReviewTimes(history,[baseline])]).toEqual([['first','1 h 12 min']])
  for(const change of [{company:'B'},{version:2},{fingerprint:'different'}])
    expect(firstReviewTimes(history,[{...baseline,...change}]).size).toBe(0)
  for(const date of ['invalid','2026-01-02T00:00:00Z'])
    expect(firstReviewTimes(history,[{...baseline,date}]).get('first')).toBe('Time unavailable')
})

it('shares a closed set of simulated feedback fields without notes or authority',()=>{
  const trial:Trial={...initial,topics:['evidence']}
  for (const request of ['Investigate','Request a revision'] as const) {
    const text=shareRequest({...trial,action:request})
    const allowed={format:'composer.invoice-feedback/1',scenario:trialCase,expected:initial.expected,
      simulated:initial.result,topics:trial.topics,request}
    expect(JSON.parse(text)).toEqual(allowed)
    expect(inspectSuggestion(text)).toEqual(allowed)
    expect(()=>readTrial(text)).toThrow()
    for(const patch of [{owner:'Private'},{feedback:'Secret'},{company:'A'},{reference:allowed},
      {topics:['tolerance','tolerance']},{simulated:'Unknown'},{request:'Accept local result'}]) {
      expect(()=>inspectSuggestion(JSON.stringify({...allowed,...patch}))).toThrow()
    }
  }
  expect(()=>shareRequest({...pass,topics:['handoff']})).toThrow()
  expect(()=>shareRequest(initial)).toThrow()
})

it('shares only reviewed topics and the fixed route with old expectation compatibility',()=>{
  const trial:Trial={...initial,topics:['evidence','handoff']}
  const text=shareQuestions(trial)
  const allowed={format:'composer.invoice-review/1',scenario:trialCase,expected:initial.expected,topics:trial.topics}
  expect(JSON.parse(text)).toEqual(allowed)
  expect(inspectSuggestion(text)).toEqual(allowed)
  const original=portableTrial(trial)
  expect(inspectSuggestion(original)).toEqual(readTrial(original))
  expect(()=>readTrial(text)).toThrow()
  expect(()=>shareQuestions(initial)).toThrow()
  for(const patch of [{feedback:'Private'},{target:'secret'},{owner:'Controller'},{action:'Accept local result'},
    {format:'other'},{topics:[]},{topics:['handoff','handoff']},{topics:['customer text']},{topics:['__proto__']},
    {scenario:'other'},{result:trial.result}]) {
    expect(()=>inspectSuggestion(JSON.stringify({...allowed,...patch}))).toThrow()
  }
  expect(()=>inspectSuggestion(text.padEnd(1025))).toThrow()
  expect(()=>trialInput.shape.topics.parse(['notes'])).toThrow()
  expect(trialInput.shape.topics.parse(undefined)).toBeUndefined()
})

it('distinguishes a matching expectation from alignment with the company rule',()=>{
  const reviewed={...initial,companyPercent:2,expected:'Buyer - verify price' as const,action:'Accept local result' as const}
  const summary=trialSummary([reviewed])
  expect(summary.followUps).toEqual([])
  expect(trialPolicy(summary)).toEqual({target:'AP - routine review',matches:false})
  expect(trialPolicy({...reviewed,companyPercent:1})).toEqual({target:'Buyer - verify price',matches:true})
  expect(trialPolicy({...reviewed,companyPercent:1,result:'AP - routine review'}).matches).toBe(false)
  expect(trialPolicy({...reviewed,percent:2,result:'AP - routine review'}).matches).toBe(true)
  expect(summary.result).toBe('Buyer - verify price')
  expect(JSON.stringify(summary)).not.toMatch(/Private|Controller/)
})

it('keeps independent failures visible without sending comments or owner names',()=>{
  const summary=trialSummary([pass,initial])
  expect(summary.followUps).toEqual([{number:1,revision:1,expected:initial.expected,result:initial.result,action:initial.action}])
  expect(JSON.stringify(summary)).not.toMatch(/Private|Controller/)
})
it('tracks the latest request in each branch across repeated retests',()=>{
  const repeated={...initial,id:'next',retry:initial.id}
  const sibling:Trial={...pass,id:'other',retry:initial.id,action:'Investigate'}
  const history=[{...pass,retry:repeated.id},sibling,repeated,initial]
  expect(openTrials(history)).toEqual([{number:3,trial:sibling}])
  expect(openTrials([{...pass,id:'last',retry:sibling.id},...history])).toEqual([])
})
