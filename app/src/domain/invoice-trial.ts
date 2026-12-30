import { z } from 'zod'
import { exampleLine, rehearseInvoice } from './invoice-rehearsal.js'

export const trialRoutes = ['Buyer - verify price','AP - routine review'] as const
export const trialActions = ['Request a revision','Investigate','Accept local result'] as const
export const trialCase = 'invoice-usd-100-10150/1'
export const suggestion = z.strictObject({
  scenario:z.literal(trialCase), expected:z.enum(trialRoutes),
})
export const topics = ['tolerance','handoff','evidence','independence','escalation'] as const
export type Topic = typeof topics[number]
export const questions:Record<Topic,string> = {
  tolerance:'Should this price difference exceed the company limit?',
  handoff:'Should the buyer or Accounts payable investigate?',
  evidence:'What order and receipt evidence should the reviewer see?',
  independence:'Who can review independently of the preparer?',
  escalation:'Who takes over if the reviewer is unavailable?',
}
const checklist=z.array(z.enum(topics)).min(1).max(topics.length)
  .refine(items=>new Set(items).size===items.length)
const shareable=suggestion.extend({format:z.literal('composer.invoice-review/1'),topics:checklist})
const reviewRequest = suggestion.extend({
  format:z.literal('composer.invoice-feedback/1'),
  topics:checklist,
  simulated:z.enum(trialRoutes),
  request:z.enum(['Investigate','Request a revision']),
})
export type ReviewRequest = z.infer<typeof reviewRequest>
export type TrialSuggestion=z.infer<typeof suggestion> | z.infer<typeof shareable> | ReviewRequest
export function shareRequest(trial:Trial) {
  return JSON.stringify(reviewRequest.parse({
    format:'composer.invoice-feedback/1',scenario:trial.scenario,expected:trial.expected,
    topics:trial.topics,simulated:trial.result,request:trial.action,
  }),null,2)
}
export function shareQuestions(trial:Trial) {
  return JSON.stringify(shareable.parse({format:'composer.invoice-review/1',
    scenario:trial.scenario,expected:trial.expected,topics:trial.topics}),null,2)
}
export function inspectSuggestion(text:string):TrialSuggestion {
  if(text.length>1024) throw Error('Unexpected file size')
  return z.union([suggestion,shareable,reviewRequest]).parse(JSON.parse(text))
}

export const trialInput = z.strictObject({
  company:z.uuid(), process:z.string().min(1).max(160), version:z.number().int().positive(),
  fingerprint:z.string().length(64), previous:z.uuid().nullable(), retry:z.uuid().nullable(),
  expected:z.enum(trialRoutes), action:z.enum(trialActions),
  topics:checklist.optional(),
  reference:reviewRequest.optional(),
  owner:z.string().trim().min(1).max(100), feedback:z.string().trim().min(1).max(600),
}).refine(({reference,expected,retry})=>!reference || (retry===null && reference.expected===expected))
export type Trial = z.infer<typeof trialInput> & {
  id:string; time:string; scenario:typeof trialCase; blueprint:string; revision:number
  processVersion:number; step:string; percent:number; companyPercent:number
  result:string; source:string; sourceVersion:number
}

// A lost response is not permission to submit another review. Only accept a
// single matching append to the journal the reviewer actually saw.
export function reconcileFeedback(input:unknown,before:Trial[],after:Trial[]) {
  const attempted=trialInput.safeParse(input)
  if(!attempted.success || attempted.data.previous!==(before[0]?.id ?? null)) return 'changed'
  const offset=after.length-before.length
  if((offset!==0 && offset!==1) || before.some((row,i)=>JSON.stringify(row)!==JSON.stringify(after[i+offset]))) return 'changed'
  if(!offset) return 'missing'
  const row=after[0]
  if(!row?.id || row.scenario!==trialCase || before.some(item=>item.id===row.id)) return 'changed'
  const recorded=trialInput.safeParse(Object.fromEntries(Object.keys(trialInput.shape).map(key=>[key,row[key as keyof Trial]])))
  return recorded.success && JSON.stringify(recorded.data)===JSON.stringify(attempted.data) ? 'found' : 'changed'
}

// Both lists come from the same local journal. A clock correction must
// never turn a later review into the first one.
export function firstReviewTimes(history:Trial[], designs:Pick<import('./company-design').Proposal,'company'|'version'|'fingerprint'|'date'>[]) {
  const times=new Map<string,string>()
  for(const design of designs) {
    const first=history.findLast(t=>t.company===design.company && t.version===design.version &&
      t.fingerprint===design.fingerprint && t.scenario===trialCase)
    if(!first) continue
    const elapsed=Date.parse(first.time)-Date.parse(design.date)
    const minutes=Math.floor(elapsed/60000)
    times.set(first.id, !Number.isFinite(elapsed) || elapsed<0 ? 'Time unavailable' :
      minutes===0 ? 'Under a minute' : minutes<60 ? minutes+' min' : Math.floor(minutes/60)+' h '+minutes%60+' min')
  }
  return times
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
  const {process,version,revision,fingerprint,percent,companyPercent,result,expected,action,time}=history[0]
  const followUps = openTrials(history).map(({number,trial})=>({
    number, revision:trial.revision, action:trial.action, expected:trial.expected, result:trial.result,
  }))
  return {process,version,revision,fingerprint,percent,companyPercent,result,expected,action,time,followUps}
}

export type TrialSummary = ReturnType<typeof trialSummary>

export function trialResult(percent:number) {
  const line = rehearseInvoice(exampleLine)
  if (!line.input || (percent!==1 && percent!==2)) throw Error('Unsupported invoice example')
  return percent===1 ? line.strict : line.standard
}

// Never replace the recorded simulation with a rerun of the current workflow.
// Only the hypothetical company route is calculated from the versioned example.
export function trialPolicy({companyPercent,percent,result}:Pick<Trial,'companyPercent'|'percent'|'result'>) {
  const target = trialResult(companyPercent).route
  const matches = companyPercent===percent && result===target
  return {target,matches}
}

type ReviewPoint = Pick<Trial,'companyPercent'|'percent'|'result'|'revision'|'version'|'blueprint'|'processVersion'>

export function compareRetest(original:ReviewPoint & Pick<Trial,'expected'>, next:ReviewPoint) {
  const wasMatch=original.expected===original.result
  const nowMatch=original.expected===next.result
  const alignment=(point:ReviewPoint)=>trialPolicy(point).matches?'Aligned':'Different'
  const change=(from:string,to:string)=>from===to ? from+' (unchanged)' : from+' → '+to
  return {
    verdict:nowMatch ? wasMatch?'Still meets expectation':'Now meets expectation'
      :wasMatch?'No longer meets expectation':'Still misses expectation',
    policy:change(alignment(original),alignment(next)),
    target:change(original.companyPercent+'%',next.companyPercent+'%'),
    rule:change(original.percent+'%',next.percent+'%'),
    route:change(original.result,next.result),
    design:change('v'+original.version,'v'+next.version),
    process:change('v'+original.processVersion,'v'+next.processVersion),
    blueprint:original.blueprint===next.blueprint ? change('v'+original.revision,'v'+next.revision)
      :'v'+original.revision+' → different blueprint v'+next.revision,
  }
}

export function portableTrial(trial:Trial) {
  return JSON.stringify(suggestion.parse({scenario:trial.scenario,expected:trial.expected}),null,2)
}

export function readTrial(text:string) {
  if (text.length>1024) throw Error('Unexpected file size')
  return suggestion.parse(JSON.parse(text))
}
