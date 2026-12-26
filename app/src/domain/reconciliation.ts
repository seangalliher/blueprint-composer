import type { WorkflowStart } from './workflow-start'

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

export function scheduledChecks(plan:WorkflowStart | undefined, month:string) {
  if (plan?.kind !== 'schedule' || plan.zone !== 'UTC' || plan.daylight !== 'Keep UTC time') return
  const i = intervals.findIndex(f=>f===plan.frequency)
  if (i < 0 || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) return
  const [year, monthIndex] = month.split('-').map(Number)
  const days = new Date(Date.UTC(year,monthIndex,0)).getUTCDate()
  const daily = 1440 / minutes[i]
  return {daily,days,checks:daily*days}
}
