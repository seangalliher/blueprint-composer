import { z } from 'zod'
import type { WorkflowRunsReport } from './studio-mcp/observe.js'

function instant(value?:string) {
  if(!value || !z.iso.datetime({offset:true}).safeParse(value).success) return NaN
  return Date.parse(value)
}

export function compareCaseRun(report:Pick<WorkflowRunsReport,'runs'|'checkedAt'>,id:string,events:string[]) {
  const matches=report.runs.filter(r=>r.runId===id)
  if(matches.length!==1) return {checkedAt:report.checkedAt,status:null}
  const run=matches[0]
  const start=instant(run.startedAt)
  const end=instant(run.completedAt)
  const times=events.map(instant)
  const timed=end>=start && times.every(Number.isFinite) && run.status!=='running'
  return {
    checkedAt:report.checkedAt,status:run.status,
    window:timed?{start:new Date(start).toISOString(),end:new Date(end).toISOString(),
      within:times.filter(t=>t>=start&&t<=end).length,total:times.length}:null,
  }
}
