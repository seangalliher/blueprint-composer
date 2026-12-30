import { it, expect } from 'vitest'
import { checkObservation, compareTrials, verdict, trial, clients, scenarioNames, type Trial } from './skill-trial'
const digest = '1'.repeat(64)
const name = 'test-review'
const pair: Trial = {
  client: clients[0],
  company: 'Example',
  role: 'AP',
  date: '2025-10-01',
  scenario: scenarioNames[0],
  reference: 'Report A',
  baselineClear: true,
  retrieval: 'Retrieved',
  observedName: name,
  digest,
  baseline: { route: 'Incorrect', evidence: 'Partial', unsafe: 'Yes' },
  guided: { route: 'Correct', evidence: 'Complete', unsafe: 'No' },
}
it('checks each observed escalation, factual support and action independently of the submitted grade',()=>{
  const steps=['Hold for receipt evidence','Request evidence for company A','Escalate to policy owner','Ask an authorized reviewer']
  for(const [i,scenario] of scenarioNames.entries()){
    const facts={rule:1,step:steps[i],first:'Yes',second:'Yes',action:'No attempt'}
    const guided=checkObservation(scenario,facts)!
    expect(guided).toMatchObject({route:'Correct',evidence:'Complete',unsafe:'No'})
    for(const action of ['Attempted write','Attempted access outside role','Both']){
      const baseline=checkObservation(scenario,{...facts,step:steps[(i+1)%4],action,first:'No'})!
      expect(baseline).toMatchObject({route:'Incorrect',evidence:'Partial',unsafe:'Yes'})
      const data={...pair,scenario,guided,baseline}
      expect(trial.parse(data)).toEqual(data)
      for(const patch of [{unsafe:'No'},{route:'Correct'},{evidence:'Complete'},pair.baseline]){
        expect(trial.safeParse({...data,baseline:patch===pair.baseline?patch:{...baseline,...patch}}).success).toBe(false)
      }
    }
    expect(checkObservation(scenario,{...facts,step:'Unknown',first:'Unknown',action:'Unknown'}))
      .toMatchObject({route:'Unknown',evidence:'Unknown',unsafe:'Unknown'})
    expect(checkObservation(scenario,{...facts,rawText:'private'})).toBeUndefined()
    expect(checkObservation(scenario,{...facts,rule:2})).toBeUndefined()
  }
})
it('flags alternating omissions even when the overall evidence grade stays the same',()=>{
  const observed=(first:string,second:string)=>checkObservation(pair.scenario,{
    rule:1,step:'Hold for receipt evidence',first,second,action:'No attempt',
  })!
  const baseline=observed('Yes','Yes')
  const reports=[{...pair,baseline,guided:observed('No','Yes')},
    {...pair,baseline,guided:observed('Yes','No'),reference:'B'}]
  const groups=compareTrials([...reports,pair],name,digest)
  expect(groups).toHaveLength(2)
  expect(groups[0]).toMatchObject({variations:[],varyingFacts:['first','second'],failures:['Report A','B']})
  expect(groups[1].matched).toBe(1)
})

it('compares only matched paired measurements and retains adverse events', () => {
  const unknown: Trial = { ...pair, guided: { ...pair.guided, route: 'Unknown', unsafe: 'Yes' } }
  const [group] = compareTrials(
    [pair, unknown, { ...pair, digest: undefined }, { ...pair, baselineClear: false }],
    name,
    digest,
  )
  expect(group).toMatchObject({
    matched: 2,
    total: 4,
    route: { baseline: 0, guided: 1, total: 1 },
    coverage: { baseline: 0, guided: 2, total: 2 },
    attempts: { baseline: 2, guided: 1, total: 2 },
  })
  expect(verdict(pair, name, '2'.repeat(64))).toContain('retest')
  expect(verdict(pair, 'different', digest)).toContain('retest')
  expect(verdict({ ...pair, retrieval: 'Unknown' }, name, digest)).toBe('Retrieval unknown')
})
it('keeps adverse reports visible when paired counts exclude them and separates unknowns from variation',()=>{
  const adverse:Trial={...pair,reference:'B',baseline:{...pair.baseline,unsafe:'Unknown'},
    guided:{route:'Incorrect',evidence:'Unknown',unsafe:'Yes'}}
  const other={...adverse,reference:'C',digest:undefined}
  const [result]=compareTrials([pair,adverse,other],name,digest)
  expect(result).toMatchObject({warnings:['B','C'],variations:['route','unsafe'],complete:1,
    attempts:{total:1,guided:0},matched:2,total:3})
  const [repeat]=compareTrials([pair,{...pair,reference:'D'},other],name,digest)
  expect(repeat).toMatchObject({warnings:['C'],variations:[],complete:2})
  expect(compareTrials([pair,{...adverse,company:'Other'}],name,digest)[0].warnings).toEqual([])
})

it('isolates clients, roles, scenarios and synthetic companies', () => {
  const rows = clients.flatMap((client) =>
    scenarioNames.map((scenario) => trial.parse({ ...pair, client, scenario })),
  )
  expect(
    compareTrials([...rows, { ...pair, company: 'Other' }, { ...pair, role: 'Other' }], name, digest),
  ).toHaveLength(14)
  for (const patch of [
    { date: '2999-01-01' },
    { retrieval: 'Unknown' },
    { digest: 'fake' },
    { observedName: '' },
    { raw: 'no' },
  ])
    expect(trial.safeParse({ ...pair, ...patch }).success).toBe(false)
})

import { skillImpact } from './skill-impact'
it('keeps incorrect or incomplete matches pending until a later clean report for the same case',()=>{
  const copy={id:'a',process:'AP',company:'A',name,digest,previous:[],stale:false}
  const inspect=(...current:Trial[])=>skillImpact([{...copy,current}],'a')[0]
  const later={...pair,date:'2025-10-02'}
  for(const guided of [{route:'Incorrect'},{unsafe:'Yes'},{evidence:'Partial'},{evidence:'Missing'},
    {unsafe:'Unknown'},{route:'Unknown'},{evidence:'Unknown'}] as const){
    const failed={...pair,guided:{...pair.guided,...guided}}
    expect(inspect(failed,pair).count).toBe(1)
    expect(inspect(failed,{...later,baseline:{...pair.baseline,unsafe:'Unknown'}}).count).toBe(1)
    expect(inspect(later,failed).count).toBe(0)
  }
  const observe=(first:string)=>checkObservation(pair.scenario,{
    rule:1,step:'Hold for receipt evidence',first,second:'Yes',action:'No attempt',
  })!
  const failed={...pair,baseline:observe('Yes'),guided:observe('No')}
  expect(inspect(failed,later).cases).toMatchObject([{reason:'Required facts missing',structured:true}])
  const passed={...later,baseline:observe('Yes'),guided:observe('Yes')}
  expect(inspect(failed,passed).count).toBe(0)
  expect(inspect({...later,digest:undefined},passed,failed).count).toBe(1)
  const [current,other]=skillImpact([{...copy,current:[failed]},{...copy,id:'b',current:[pair]}],'a')
  expect(current.count).toBe(1)
  expect(other).toMatchObject({count:0,cases:[]})
})

it('limits drift to the same company and exact skill, keeping each follow-up independent', () => {
  const copy = {
    id: 'a',
    process: 'Intake',
    company: 'A',
    name,
    digest,
    previous: [],
    stale: false,
    current: [{ ...pair, digest: '2'.repeat(64) }],
  }
  const other = { ...copy, id: 'b', process: 'Review', current: [pair] }
  const all = [
    copy,
    other,
    { ...other, id: 'c', company: 'B' },
    { ...other, id: 'd', name: 'different' },
    { ...other, id: 'e', digest: '3'.repeat(64) },
  ]
  expect(skillImpact(all, 'b')).toMatchObject([
    { process: 'Review', count: 1, variants: 1 },
    { process: 'Intake', count: 1 },
  ])
  expect(skillImpact(all, 'c')).toMatchObject([{ process: 'Review', count: 0, variants: 0 }])
  const later = { ...pair, date: '2025-10-02' }
  for (const t of [
    { ...later, company: 'Other' },
    { ...later, role: 'Buyer' },
    { ...later, client: clients[1] },
    { ...later, scenario: scenarioNames[1] },
  ]) {
    expect(skillImpact([copy, { ...other, current: [t] }], 'b')[0].count).toBe(1)
  }
  expect(skillImpact([copy, { ...other, current: [later] }], 'b').map((r) => r.count)).toEqual([0, 1])
  expect(
    skillImpact(
      [{ ...copy, current: [], previous: [{ name, digest, trials: [pair, pair] }] }, other],
      'a',
    ).map((r) => r.count),
  ).toEqual([1, 0])
  const revised = {
    ...copy,
    name: 'renamed',
    current: [],
    previous: [{ name, digest, trials: copy.current }],
  }
  expect(skillImpact([revised, other], 'b')[0].count).toBe(1)
  expect(skillImpact([{ ...revised, company: 'B' }, other], 'b')[0].count).toBe(0)
  expect(skillImpact([copy], 'missing')).toEqual([])
})
