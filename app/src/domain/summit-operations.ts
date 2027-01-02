// A read-only teaching snapshot. These IDs never identify saved workspace records.
export const summitAreas = [
  {name:'Operations', rooms:['Receiving','Assembly']},
  {name:'Finance', rooms:['Purchasing','Accounts payable']},
  {name:'Leadership', rooms:['Capacity planning','Performance reviews']},
]
export const summitRooms = summitAreas.flatMap(area=>area.rooms.map(name=>({
  id:name, name, businessArea:area.name, blueprintId:'', workflows:[],
})))
export const invoiceRoom = 'Accounts payable'
export const reviewGoal = 95
export const reviewWeeks = [
  {date:'Nov 16',cases:55,approval:2,receipt:2},
  {date:'Nov 23',cases:58,approval:5,receipt:2},
  {date:'Nov 30',cases:57,approval:5,receipt:3},
  {date:'Dec 7',cases:58,approval:9,receipt:2},
]
export function reviewPeriod(week?:number) {
  const rows=week===undefined?reviewWeeks:reviewWeeks.slice(week,week+1)
  if(!rows.length)throw new RangeError('Unknown review week')
  const {cases,approval,receipt}=rows.reduce((a,w)=>({
    cases:a.cases+w.cases,approval:a.approval+w.approval,receipt:a.receipt+w.receipt,
  }),{cases:0,approval:0,receipt:0})
  const onTime=cases-approval-receipt
  return {cases,approval,receipt,onTime,percent:Math.round(100*onTime/cases),missed:100*onTime<reviewGoal*cases}
}

// Open cases at the end of the illustrative period are separate from closed reviews.
export const approvalQueue = [
  ['INV-10428','Cedar Bay Castings',27,10,'8 + 2',10,'Receiving confirmed the second delivery of two pump housings. Only the first eight were recorded.'],
  ['INV-10431','Harlan Fasteners',22,4,'4',4,'The price rose 3% after the order was sent. The supplier attached a notice.'],
  ['INV-10433','Pine Street Bearings',19,60,'40 + 20',60,'The second delivery was logged against another order.'],
  ['INV-10436','Lakeview Motors',15,8,'6',8,'Two motors have yet to arrive.'],
  ['INV-10437','Orchard Seals',9,1,'1',1,'The invoice includes the same freight charge twice.'],
  ['INV-10440','Northgate Coatings',6,5,'5',6,'The invoice includes one extra drum of coating.'],
  ['INV-10441','Bluff Packaging',3,200,'200',200,'The price differs from the current agreement.'],
] as const

// Fictional timing assumptions for replay. Each cohort starts at the hold.
// Late receipts do not reach approval soon enough for a backup to help.
export type BackupDelay=4|8|12
// Of the 21 late approvals, two reached the manager after 18 hours.
// Ten otherwise timely approvals also waited long enough to need backup.
const closedCases=reviewWeeks.flatMap((week,index)=>{
  const prior=reviewWeeks.slice(0,index).reduce((total,w)=>total+w.approval,0)
  return Array.from({length:week.cases},(_,i)=>{
    if(i<week.receipt)return {receipt:true,beforeApproval:25,managerHours:2}
    const approval=i-week.receipt
    if(approval<week.approval){
      const n=prior+approval
      return {receipt:false,beforeApproval:n<15?10:n<19?14:18,managerHours:25}
    }
    const wait=approval-week.approval<[2,2,3,3][index]?10:2
    return {receipt:false,beforeApproval:3,managerHours:wait}
  })
})

export function replayApprovals(delay:BackupDelay){
  let approval=0, receipt=0, reviews=0
  for(const row of closedCases){
    const backup=row.managerHours>delay
    if(backup)reviews++
    if(row.beforeApproval+(backup?delay+4:row.managerHours)>24){
      if(row.receipt)receipt++
      else approval++
    }
  }
  const cases=closedCases.length
  const onTime=cases-approval-receipt
  return {cases,onTime,approval,receipt,reviews,minutes:reviews*3,percent:Math.round(onTime*100/cases),missed:100*onTime<reviewGoal*cases}
}

// A distinct fictional reporting period, never a measurement or a projection
// of the seven open cases. The outcome varies with the sample policy.
export function sampleFollowUp(delay:BackupDelay){
  const approval=({4:3,8:8,12:13})[delay]
  const receipt=8
  const cases=240
  const onTime=cases-approval-receipt
  return {cases,onTime,approval,receipt,percent:Math.round(onTime*100/cases),missed:100*onTime<reviewGoal*cases}
}
