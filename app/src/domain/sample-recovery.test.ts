import { expect, it } from 'vitest'
import { generateExamples, standard } from './invoice-examples'
import { sampleRecords } from './company-examples'
import { interruptedDemo, recoveryPlan, type Snapshot } from './sample-recovery'

const pack = generateExamples(standard)
const rows = sampleRecords(pack)

it('requires positive readback and stops the pack on conflicts or unanswered requests',()=>{
  for(const finding of ['unknown','conflict'] as const) {
    const {first,current,receipt} = interruptedDemo(pack,finding,true)
    expect(first.canResume).toBe(false)
    expect(current).toEqual(first)
    expect(first.issues[0]).toContain(receipt)
    expect(first.blocked).toEqual([pack.rows[1].invoice.id+' needs '+receipt])
    expect(first.pending).not.toContain(receipt)
  }
  expect(recoveryPlan(rows,new Map()).issues).toHaveLength(19)
})

it('resumes only missing rows in dependency order and keeps a matched receipt and its parents',()=>{
  for(const finding of ['found','absent'] as const) {
    const {first,current,receipt} = interruptedDemo(pack,finding,true)
    const found = finding==='found'
    expect(first.pending).toHaveLength(found?13:14)
    expect(first.pending[0]).toBe(found?pack.rows[1].invoice.id:receipt)
    expect(current.unchanged).toHaveLength(19)
    expect(current.canResume).toBe(false)
    expect(current.pending).toEqual([])
    expect(current.retain.sort()).toEqual((found?[receipt,pack.rows[1].order.id,pack.vendor.id]:[pack.vendor.id]).sort())
    expect(current.cleanup).toHaveLength(found?16:18)
    for(const row of rows) for(const parent of row.requires) {
      if(current.cleanup.includes(parent))
        expect(current.cleanup.indexOf(row.id)).toBeLessThan(current.cleanup.indexOf(parent))
    }
  }
  expect(pack).toEqual(generateExamples(standard))
})

it('retains the entire chain of an externally referenced note',()=>{
  const snapshot:Snapshot = new Map()
  const duplicate = pack.rows[3]
  for(const row of rows) snapshot.set(row.id,{value:row.value,createdHere:true,referenced:row.id===duplicate.existingNote!.id})
  const plan = recoveryPlan(rows,snapshot)
  expect(plan.retain).toEqual([duplicate.existingNote!.id,duplicate.invoice.id,pack.vendor.id,duplicate.order.id,duplicate.receipt!.id])
  expect(plan.cleanup).toHaveLength(14)
})
