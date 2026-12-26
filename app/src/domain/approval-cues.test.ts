import { expect,it } from 'vitest'
import {approvalCues,procedureCues,candidatePassages,reconcileProcedure,type Passage} from './procedure-review'

const line='The controller must approve amounts over 2,500.50 USD.'
const row:Passage={quote:line,role:'Controller',kind:'Task',action:'Review amounts'}
it('finds unquoted approval sentences between list items and points to unclassified steps',()=>{
  const source='1. Review.\r\n'+line+'\r\n2. Record result.'
  const hit={start:11,end:11+line.length}
  expect(approvalCues(source,[])).toEqual([hit])
  expect(approvalCues(source,[row])).toEqual([{...hit,index:0}])
  expect(approvalCues(source,[{...row,kind:'Approval'}])).toEqual([])
})
it('surfaces a skipped prohibition until a reviewer documents its rule',()=>{
  const limit='Never release payment without a receipt.'
  const original='The clerk checks the invoice. '+limit
  const suggestions=candidatePassages(original)
  expect(suggestions).toHaveLength(1)
  const cue=procedureCues(original,suggestions).restrictions[0]
  expect(original.slice(cue.start,cue.end)).toBe(limit)
  const added:Passage={kind:'Task',role:'AP lead',action:'Hold payment',quote:limit}
  expect(procedureCues(original,[...suggestions,added]).restrictions[0].index).toBe(1)
  const reviewed:Passage[]=[...suggestions,{...added,kind:'Rule'}]
  expect(procedureCues(original,reviewed).restrictions).toEqual([])
  expect(reconcileProcedure('Invoice',original,reviewed)).toContain('| Rule | Hold payment | AP lead | '+limit+' |')
  expect(procedureCues(original+' '+limit,reviewed).restrictions).toHaveLength(2)
})
it('keeps restrictions distinct from approval language and ignores routine actions',()=>{
  const quote='Do not approve unless the receipt is present.'
  const {restrictions,approvals}=procedureCues(quote,[{...row,quote,kind:'Approval'}])
  expect(restrictions).toHaveLength(1)
  expect(approvals).toHaveLength(0)
  expect(procedureCues('Read the invoice. Note the receipt.',[]).restrictions).toEqual([])
})
it('flags passive and conditional restrictions before the first step exists',()=>{
  for(const phrase of ['No payments are allowed.', 'Approval is not permitted without a receipt.',
    'The clerk should not release a credit.', 'Post only after clearing the hold.', 'Invoice approval is not allowed.']){
    const hit=procedureCues(phrase,[]).restrictions
    expect(hit).toEqual([{start:0,end:phrase.length,index:undefined}])
  }
  expect(procedureCues('Review the approval history. Open the customer account.',[]).restrictions).toEqual([])
})
it('keeps ambiguous, partial, negative and conditional cues for human review',()=>{
  for(const phrase of [line,'Do not authorize this.', 'No sign-off unless reviewed.']){
    const approval={...row,kind:'Approval' as const,quote:phrase}
    expect(approvalCues(phrase+' '+phrase,[approval])).toHaveLength(2)
    expect(approvalCues('Except on weekends, '+phrase,[approval])).toHaveLength(1)
  }
  expect(approvalCues('Store approvals. Check authorisation. Read accounting records.',[])).toHaveLength(2)
  expect(approvalCues('1. Read summaries.\n2. Close records.',[])).toHaveLength(0)
})
