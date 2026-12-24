import { expect, it } from 'vitest'
import { changes, controlExample, examples, type Change, type Example } from '../src/domain/invoice-controls.js'

const outcomes:Record<Example,string>={
  held:'Held', denied:'Denied', rejected:'Rejected', changed:'Stale evidence',
  duplicate:'Duplicate', uncertain:'Unknown result', unavailable:'Control unavailable',
  revoked:'Denied', recorded:'Note confirmed in example',
}

for (const id of Object.keys(examples) as Example[]) {
  it('traces the synthetic note case '+id,()=>{
    const record=controlExample(id,'none')
    expect(record.result).toBe(outcomes[id])
    expect(record.receiptMatches).toBe(['recorded','duplicate'].includes(id))
    expect(record.dispatch).toBe(['recorded','uncertain'].includes(id))
    if(id==='changed') expect(record.drift[0].field).toBe('Note')
    for (const change of Object.keys(changes) as Change[]) {
      if(change==='none') continue
      const next=controlExample(id,change)
      expect(next.drift.length).toBeGreaterThan(0)
      expect(next.receiptMatches).toBe(false)
      expect(next.result).toBe(id==='uncertain'?'Unknown result':'Stale evidence')
      expect(next.reviewed).toEqual(record.reviewed)
      expect(next.dispatch).toBe(record.dispatch)
    }
  })
}
