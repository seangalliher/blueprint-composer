import { expect, it } from 'vitest'
import { changes, controlExample, examples, lookups, reconcileNote, type Lookup, type Change, type Example } from '../src/domain/invoice-controls.js'

it('requires one scoped receipt for the original run and keeps later changes separate',()=>{
  for(const lookup of Object.keys(lookups) as Lookup[]){
    const r=controlExample('uncertain','none',lookup)
    expect(r.dispatch).toBe(true)
    expect(r.confirmedOriginal).toBe(lookup==='matched')
    expect(r.receiptMatches).toBe(lookup==='matched')
    expect(r.result).toBe(lookup==='matched'?'Note confirmed in example':'Unknown result')
    expect(controlExample('denied','none',lookup).records).toEqual([])
    const changed=controlExample('uncertain','company',lookup)
    expect(changed.receiptMatches).toBe(false)
    expect(changed.result).toBe(lookup==='matched'?'Stale evidence':'Unknown result')
  }
  const matching=controlExample('uncertain','none','matched')
  expect(reconcileNote(matching.run,matching.reviewed,[{...matching.records[0],ref:' '}])).toContain('Missing')
  for(const change of Object.keys(changes) as Change[]){
    if(change==='none')continue
    const scope=controlExample('held',change).current
    expect(reconcileNote(matching.run,matching.reviewed,[{...matching.records[0],scope}])).toContain('differs')
  }
})

it('requires distinct people even under different role labels and rejects incomplete identity evidence',()=>{
  const match=controlExample('uncertain','none','matched')
  for (const example of ['denied','unidentified'] as const){
    const {reviewed,dispatch,decision}=controlExample(example,'none')
    expect(decision).toBe('Approval attempt blocked')
    expect(dispatch).toBe(false)
    expect(reconcileNote(match.run,reviewed,[{...match.records[0],scope:reviewed}])).toContain('independent review')
  }
  for (const key of ['requesterId','reviewerId','connectorId']){
    const scope={...match.reviewed,[key]:' '}
    expect(reconcileNote(match.run,scope,[{...match.records[0],scope}])).toContain('identity')
  }
})

const outcomes:Record<Example,string>={
  held:'Held', denied:'Denied', unidentified:'Control unavailable', rejected:'Rejected', changed:'Stale evidence',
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
