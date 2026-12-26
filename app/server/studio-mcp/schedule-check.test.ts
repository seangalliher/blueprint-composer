import { expect,it } from 'vitest'
import { intervals } from '../../src/domain/reconciliation.js'
import { validateSchedule } from './schedule-check.js'

const success = { valid:true,validationScope:'definition',persisted:false,findings:[] }
it.each(intervals)('requires only a fixed synthetic trigger and Compose action for %s',async frequency=>{
  const result = await validateSchedule(frequency,async payload=>{
    const item = payload as {definition:{triggers:object;actions:object}}
    expect(item.definition.triggers).toEqual({Recurrence:{type:'Recurrence',recurrence:[
      {frequency:'Minute',interval:15},{frequency:'Minute',interval:30},{frequency:'Hour',interval:1},
      {frequency:'Hour',interval:4},{frequency:'Hour',interval:24},
    ][intervals.indexOf(frequency)]}})
    expect(item.definition.actions).toEqual({Sample:{type:'Compose',inputs:'SYNTHETIC',metadata:{nodeId:'Sample'},runAfter:{}}})
    return {...item,...success}
  })
  expect(result).toMatchObject({frequency,validated:'definition'})
})
it('accepts the Studio source stamp but rejects extra metadata or changed triggers',async()=>{
  const metadata = {telemetryMetadata:{creationSource:'Studio',modifiedSources:'Studio'}}
  const run = (patch:object)=>validateSchedule('Every hour',async payload=>({
    ...payload,...success,definition:{...(payload as {definition:object}).definition,metadata,...patch},
  }))
  await expect(run({})).resolves.toMatchObject({validated:'definition'})
  await expect(run({metadata:{...metadata,extra:true}})).rejects.toThrow()
  await expect(run({triggers:{manual:{}}})).rejects.toThrow()
})
it('rejects custom text without contacting Studio',async()=>{
  let called=false
  await expect(validateSchedule('From document',async()=>{called=true})).rejects.toThrow()
  expect(called).toBe(false)
})
it.each([{valid:false},{persisted:true},{persisted:undefined},{findings:['changed']},{findingsTruncated:true},
  {validationScope:'other'},{connections:{other:{}}},{definition:{triggers:{manual:{}}}}])('rejects changed evidence %j',async change=>{
  await expect(validateSchedule('Every hour',async payload=>({...payload,...success,...change}))).rejects.toThrow()
})
