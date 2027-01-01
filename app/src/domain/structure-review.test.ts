import { expect, it } from 'vitest'
import { compareSetup, emptyFoundation } from './core-foundation.js'
import { structureReview } from './structure-review.js'

it('preserves legacy names with punctuation and compares complete sets in any order',()=>{
  const plan=' North, East & West \r\n  General ledger'
  expect(structureReview(plan,'General ledger\nNorth, East & West')).toEqual({
    matches:true,rows:[
      {name:'North, East & West',status:'Recorded as planned'},
      {name:'General ledger',status:'Recorded as planned'},
    ],
  })
  expect(structureReview('','').matches).toBe(false)
})

it('separates missing evidence, reported absence, drift and duplicate references',()=>{
  expect(structureReview('Main').rows[0].status).toBe('Not checked')
  expect(structureReview('Main',null).rows[0].status).toBe('Reported absent')
  expect(structureReview('Main','Local').rows.map(r=>r.status)).toEqual(['Not in recorded list','Recorded only'])
  for(const recorded of ['Main\nMain','main','Main\nMAIN']){
    const check=structureReview('Main',recorded)
    expect(check.matches).toBe(false)
    expect(check.rows.every(row=>row.status==='Review name')).toBe(true)
  }
})

it('only reports a manual match for the scoped company and environment',()=>{
  const core=emptyFoundation('AB01')
  core.mode='Existing company'
  core.structures='Main\nLocal'
  core.environmentId=crypto.randomUUID()
  core.observation={date:'2025-01-01',source:'Manual',environmentId:core.environmentId,entity:'AB01',values:{structures:'Local\nMain'}}
  const status=(entity='AB01')=>compareSetup(entity,{country:'US',currency:'USD',calendar:'Annual',ledger:'Base'},core)
    .find(r=>r.key==='structures')?.status
  expect(status()).toBe('Matches entry')
  expect(status('AB02')).toBe('Unknown')
  core.environmentId=crypto.randomUUID()
  expect(status()).toBe('Unknown')
})
