import { expect, it } from 'vitest'
import { assignmentReview, sequenceAssignments, type Assignment } from './number-sequences'
import { coreFoundation, emptyFoundation, scopedObservation } from './core-foundation'
import { financeValues } from './finance-template'
import type { Design } from './company-design'

const voucher:Assignment={module:'Accounts payable',reference:'Voucher',scope:'Company',code:'AP01'}
const shared:Assignment={...voucher,scope:'Shared',code:'GROUP'}
const unit:Assignment={...voucher,scope:'Operating unit',unit:'North'}

it('identifies a reference by module and scope independently of order and sequence code',()=>{
  expect(assignmentReview([voucher,shared],[shared,{...voucher,code:'AP02'},unit]).map(r=>r.status))
    .toEqual(['Different','Matches entry','Recorded only'])
  expect(assignmentReview([voucher],[{...voucher,reference:'voucher'}])[0].status).toBe('Review spelling')
  expect(assignmentReview([unit],[{...unit,unit:'South'}]).map(r=>r.status)).toEqual(['Not checked','Recorded only'])
  expect(assignmentReview([voucher],[{...voucher,scope:'Legal entity'}])[0].status).toBe('Not checked')
})

it('rejects duplicate assignments and unsupported or ambiguous scope values',()=>{
  expect(sequenceAssignments.parse([unit,{...unit,unit:'South'},voucher,shared])).toHaveLength(4)
  for(const row of [{...voucher,reference:' voucher ',code:'X'},{...voucher,unit:'West'},
    {...unit,unit:undefined},{...unit,unit:' '},{...voucher,period:'FY27'},{...voucher,code:''}]){
    expect(sequenceAssignments.safeParse([voucher,row]).success).toBe(false)
  }
})

it('keeps observations private to the existing company and leaves earlier revisions unchanged',()=>{
  const prior=emptyFoundation('AC01')
  expect(coreFoundation.parse(prior)).toEqual(prior)
  const environmentId=crypto.randomUUID()
  const core=coreFoundation.parse({...prior,environmentId,mode:'Existing company',sequences:[voucher],
    observation:{entity:'AC01',environmentId,source:'Controller',date:'2025-02-01',values:{},sequences:[shared]}})
  expect(scopedObservation('AC01',core)?.sequences).toEqual([shared])
  expect(scopedObservation('AC02',core)).toBeUndefined()
  expect(coreFoundation.safeParse({...core,environmentId:crypto.randomUUID()}).success).toBe(false)
  expect(coreFoundation.safeParse({...core,mode:'New company'}).success).toBe(false)
  expect(financeValues({ledger:'Shared',calendar:'Fiscal',core} as Design)).toEqual({
    ledger:'Shared',calendar:'Fiscal',dimensions:'',structures:'',
  })
})
