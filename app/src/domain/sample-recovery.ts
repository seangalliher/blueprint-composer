import { sampleRecords } from './company-examples'
import type { Examples } from './invoice-examples'

type RecordPlan = ReturnType<typeof sampleRecords>
type Observation = { value:string, createdHere:boolean, referenced?:boolean } | 'unknown' | 'absent'
export type Snapshot = Map<string,Observation>

// Require a positive absence check. Silence after a request is never a reason to retry.
export function recoveryPlan(rows:RecordPlan, snapshot:Snapshot) {
  const pending:string[] = [], unchanged:string[] = [], blocked:string[] = []
  const issues:string[] = []
  const available = new Set<string>()
  const retain = new Set<string>()
  for (const {id, value, requires} of rows) {
    const seen = snapshot.get(id) ?? 'unknown'
    const missing = requires.find(key=>!available.has(key))
    if (seen === 'unknown') issues.push(id+' · Check again before retrying')
    else if (seen !== 'absent' && seen.value !== value) issues.push(id+' · Different record. Do not overwrite.')
    else if (missing) blocked.push(id+' needs '+missing)
    else {
      if (seen === 'absent') pending.push(id)
      else unchanged.push(id)
      available.add(id)
    }
    if (seen !== 'absent' && (missing || seen === 'unknown' || seen.value !== value || !seen.createdHere || seen.referenced))
      retain.add(id)
  }
  const cleanup:string[] = []
  for (const {id, requires} of rows.toReversed()) {
    if (retain.has(id)) {
      for (const parent of requires) retain.add(parent)
    } else if (unchanged.includes(id)) cleanup.push(id)
  }
  return {pending, unchanged, blocked, issues, cleanup, retain:[...retain], canResume:!issues.length && !blocked.length && !!pending.length}
}

export type Finding = 'unknown' | 'found' | 'absent' | 'conflict'

export function interruptedDemo(pack:Examples, finding:Finding, resumed:boolean) {
  const rows = sampleRecords(pack)
  const receipt = pack.rows[1].receipt!
  const snapshot:Snapshot = new Map()
  // A matching vendor predates the demo. The first case completed, then the
  // short receipt request lost its response. Simulate reading the target back.
  let reached = false
  for (const row of rows) {
    if (row.id === receipt.id) {
      reached = true
      if (finding === 'unknown' || finding === 'absent') snapshot.set(row.id,finding)
      else snapshot.set(row.id,{value:finding === 'found' ? row.value : 'different',createdHere:false})
    } else if (reached) snapshot.set(row.id,'absent')
    else snapshot.set(row.id,{value:row.value,createdHere:row.id !== pack.vendor.id})
  }
  const first = recoveryPlan(rows,snapshot)
  if (resumed && first.canResume) {
    for (const {id,value} of rows) {
      if (first.pending.includes(id)) snapshot.set(id,{value,createdHere:true})
    }
  }
  return { receipt:receipt.id, first, current:recoveryPlan(rows,snapshot) }
}
