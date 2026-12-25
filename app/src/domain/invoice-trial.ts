import { z } from 'zod'
import { exampleLine, rehearseInvoice } from './invoice-rehearsal.js'

export const trialRoutes = ['Buyer - verify price','AP - routine review'] as const
export const trialActions = ['Request a revision','Investigate','Accept local result'] as const
export const trialCase = 'invoice-usd-100-10150/1'
export const suggestion = z.strictObject({
  scenario:z.literal(trialCase), expected:z.enum(trialRoutes),
})
export const trialInput = z.strictObject({
  company:z.uuid(), process:z.string().min(1).max(160), version:z.number().int().positive(),
  fingerprint:z.string().length(64), previous:z.uuid().nullable(), retry:z.uuid().nullable(),
  expected:z.enum(trialRoutes), action:z.enum(trialActions),
  owner:z.string().trim().min(1).max(100), feedback:z.string().trim().min(1).max(600),
})
export type Trial = z.infer<typeof trialInput> & {
  id:string; time:string; scenario:typeof trialCase; blueprint:string; revision:number
  processVersion:number; step:string; percent:number; companyPercent:number
  result:string; source:string; sourceVersion:number
}

// Histories are newest first. A new trial can only supersede the specific
// trial it retested. A sibling investigation stays open even if another passes.
export function openTrials(history: Trial[]) {
  const superseded = new Set<string>()
  return history.flatMap((trial,index) => {
    if (trial.retry) superseded.add(trial.retry)
    if (superseded.has(trial.id) ||
        (trial.action === 'Accept local result' && trial.expected === trial.result)) return []
    return [{number: history.length-index, trial}]
  })
}

export function trialSummary(history:Trial[]) {
  const {process,version,revision,fingerprint,percent,result,expected,action,time}=history[0]
  const followUps = openTrials(history).map(({number,trial})=>({
    number, revision:trial.revision, action:trial.action, expected:trial.expected, result:trial.result,
  }))
  return {process,version,revision,fingerprint,percent,result,expected,action,time,followUps}
}

export type TrialSummary = ReturnType<typeof trialSummary>

export function trialResult(percent:number) {
  const line = rehearseInvoice(exampleLine)
  if (!line.input || (percent!==1 && percent!==2)) throw Error('Unsupported invoice example')
  return percent===1 ? line.strict : line.standard
}

export function portableTrial(trial:Trial) {
  return JSON.stringify(suggestion.parse({scenario:trial.scenario,expected:trial.expected}),null,2)
}

export function readTrial(text:string) {
  if (text.length>1024) throw Error('Unexpected file size')
  return suggestion.parse(JSON.parse(text))
}
