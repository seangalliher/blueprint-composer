import { expect, it } from 'vitest'
import { openTrials, trialCase, trialSummary, type Trial } from './invoice-trial'

const initial:Trial={
  id:'first',company:'A',process:'p',version:1,processVersion:1,revision:1,blueprint:'design',
  source:'original',sourceVersion:1,scenario:trialCase,percent:1,companyPercent:1,step:'step-4',
  fingerprint:'abc',previous:null,retry:null,owner:'Controller',time:'today',feedback:'Private',
  expected:'AP - routine review',result:'Buyer - verify price',action:'Request a revision',
}
const pass:Trial={...initial,id:'second',action:'Accept local result',previous:initial.id,result:initial.expected}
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
