import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { intervals, recurrence } from '../../src/domain/reconciliation.js'
import { manualCheck } from './invoice-note.js'

export const fixedFrequency = z.enum(intervals)

export async function validateSchedule(frequency:unknown,validate:(payload:object)=>Promise<unknown>) {
  const value = fixedFrequency.parse(frequency)
  const base = manualCheck('Composer schedule shape check',{},{
    Sample:{type:'Compose',metadata:{nodeId:'Sample'},inputs:'SYNTHETIC',runAfter:{}},
  })
  const definition = {...base.definition,triggers:{Recurrence:{type:'Recurrence',recurrence:recurrence(value)}}}
  const echo = z.object({
    valid:z.literal(true), validationScope:z.literal('definition'), persisted:z.literal(false),
    findings:z.array(z.unknown()).max(0), findingsTruncated:z.literal(false).optional(),
    definition:z.unknown(),connections:z.unknown(),
  }).parse(await validate(structuredClone({...base,definition})))
  const source = z.string().regex(/^[A-Za-z0-9 ._-]{1,64}$/)
  const {metadata:_metadata,...executable} = z.object({
    metadata:z.strictObject({telemetryMetadata:z.strictObject({creationSource:source,modifiedSources:source})}).optional(),
  }).passthrough().parse(echo.definition)
  if (!isDeepStrictEqual(executable,definition) || !isDeepStrictEqual(echo.connections,{})) throw Error()
  return {frequency:value,checkedAt:new Date().toISOString(),validated:'definition'}
}
