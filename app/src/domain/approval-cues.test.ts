import { expect,it } from 'vitest'
import { approvalCues,type Passage } from './procedure-review'

const line='The controller must approve amounts over 2,500.50 USD.'
const row:Passage={quote:line,role:'Controller',kind:'Task',action:'Review amounts'}
it('finds unquoted approval sentences between list items and points to unclassified steps',()=>{
  const source='1. Review.\r\n'+line+'\r\n2. Record result.'
  const hit={start:11,end:11+line.length}
  expect(approvalCues(source,[])).toEqual([hit])
  expect(approvalCues(source,[row])).toEqual([{...hit,index:0}])
  expect(approvalCues(source,[{...row,kind:'Approval'}])).toEqual([])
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
