import { validStartCount,type WorkflowStart } from './workflow-start'

export const intervals = ['Every 15 minutes','Every 30 minutes','Every hour','Every 4 hours','Every 24 hours'] as const
const minutes = [15,30,60,240,1440]

export function reconciliation(plan: Extract<WorkflowStart,{kind:'finance'}>): Extract<WorkflowStart,{kind:'schedule'}> {
  return {
    kind:'schedule', caseKey:plan.caseKey, company:plan.company, instance:plan.instance ?? '',
    scope:plan.scope, filter:plan.filter ?? '', frequency:'Every hour', zone:'UTC', daylight:'Keep UTC time',
    checkpoint:'For each company, resume from the last completed change and case key. Recheck open cases before advancing.',
    catchUp:'Resume after checkpoint', overlap:'Queue the next run', empty:'Record a check',
  }
}

export function fixedInterval(plan:WorkflowStart | undefined) {
  if (plan?.kind !== 'schedule' || plan.zone !== 'UTC' || plan.daylight !== 'Keep UTC time') return
  return intervals.find(f=>f===plan.frequency)
}

export function recurrence(frequency:typeof intervals[number]) {
  const count = minutes[intervals.indexOf(frequency)]
  if (!count) throw Error('Choose a supported interval.')
  return count < 60 ? {frequency:'Minute',interval:count} : {frequency:'Hour',interval:count / 60}
}

export function scheduledChecks(plan:WorkflowStart | undefined, month:string) {
  const frequency = fixedInterval(plan)
  if (!frequency) return
  const i = intervals.indexOf(frequency)
  if (i < 0 || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return
  const [year, monthIndex] = month.split('-').map(Number)
  const days = new Date(Date.UTC(year,monthIndex,0)).getUTCDate()
  const daily = 1440 / minutes[i]
  return {daily,days,checks:daily*days}
}

export function busySchedule(plan:WorkflowStart,incoming:string,duration:string,batch:string) {
  const frequency=fixedInterval(plan)
  if(!frequency || ![incoming,duration,batch].every(validStartCount))return
  const interval=minutes[intervals.indexOf(frequency)]
  const arrivals=Number(incoming)
  return (['Queue the next run','Skip while busy'] as const).map(policy=>{
    let ready=0,picked=0,empty=0,skipped=0,delay=0
    for(let i=0;i<4;i++){
      const due=i*interval
      if(due<ready && policy==='Skip while busy'){skipped++;continue}
      const start=Math.max(ready,due)
      const arrived=Math.min(3,1+Math.floor(start/interval))*arrivals
      const count=Math.min(Number(batch),arrived-picked)
      if(!count)empty++
      picked+=count
      delay=Math.max(delay,start-due)
      ready=start+(count?Number(duration):0)
    }
    return {policy,picked,incoming:3*arrivals,remaining:3*arrivals-picked,delay,empty,skipped}
  })
}
