import { z } from 'zod'

const label = z.string().max(160).regex(/\S/)
const common = { caseKey: label }
const positiveCount = z.string().regex(/^[1-9][0-9]{0,5}$/)
export function validStartCount(value: unknown) { return positiveCount.safeParse(value).success }
const companyScope = z.enum(['One legal entity', 'Named legal entities'])
export function companyCodes(company:string, scope:string | undefined) {
  const entities = company.split(',').map(code => code.trim().toUpperCase())
  if (entities.some(code => !/^[A-Z0-9_-]+$/.test(code)) || new Set(entities).size !== entities.length) return
  if (scope === 'One legal entity' && entities.length === 1) return entities
  if (scope === 'Named legal entities' && entities.length > 1) return entities
}

const delivery = {
  duplicates: label.optional(),
  selfUpdates: label.optional(),
  lateEvents: label.optional(),
}
const schedule = {
  daylight: z.enum(['Keep local time', 'Keep UTC time', 'Skip missing times and run once on repeats']).optional(),
  empty: z.enum(['Stop quietly', 'Record a check', 'Notify the owner']).optional(),
  batch: positiveCount.optional(),
  catchUp: z.enum(['Resume after checkpoint', 'Replay missed windows', 'Require owner review']).optional(),
  overlap: z.enum(['Queue the next run', 'Skip while busy', 'Partition by case key']).optional(),
}
const caller = {
  executionRole: label.optional(),
  permissionRule: label.optional(),
  deadline: positiveCount.optional(),
  timeout: z.enum(['Return pending status', 'Return a failure', 'Escalate for review']).optional(),
}
export const workflowStart = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('event'), ...common, ...delivery, connector: label, event: label, filter: label }),
  z.strictObject({ kind: z.literal('finance'), ...common, ...delivery, instance: label.optional(), payloadVersion: label.optional(),
    scope: companyScope.optional(), filter:label.optional(), category: label, event: label, company: label }),
  z.strictObject({ kind: z.literal('schedule'), ...common, ...schedule, frequency: label, zone: label, checkpoint: label,
    instance:label.optional(), company:label.optional(), scope:companyScope.optional(), filter:label.optional(),
  }).refine(p => [p.instance,p.company,p.scope,p.filter].every(value=>value===undefined) ||
    !!(p.instance && p.company && p.filter && companyCodes(p.company,p.scope)), 'Complete the Finance scope and eligibility rule.'),
  z.strictObject({ kind: z.literal('agent'), ...common, ...caller, caller: label, inputs: label, response: label }),
])
export type WorkflowStart = z.infer<typeof workflowStart>
export const starts = {
  manual: 'Manual rehearsal',
  event: 'Connector event',
  finance: 'F&O business event',
  schedule: 'Schedule',
  agent: 'Agent call',
}

export function companyStart(plan:WorkflowStart|undefined, entity:string) {
  if (!plan || (plan.kind!=='finance' && (plan.kind!=='schedule' || !plan.company))) return
  const codes=companyCodes(plan.company ?? '',plan.scope)
  const target=entity.trim().toUpperCase()
  const prefix=starts[plan.kind]+' proposal · '
  const result=(status:string, message:string)=>({status,review:status!=='matches',message:prefix+message})
  if (!codes) return result('unconfirmed','Confirm the legal entity scope in the workflow design.')
  if (!target) return result('no-target','Select a company code to compare the legal entity scope.')
  if (!codes.includes(target)) return result('different','This start excludes '+target+'. Review the company codes before use.')
  if (codes.length>1) return result('wider','Includes '+target+' and '+(codes.length-1)+' more. Review cross-company access.')
  return result('matches','Code matches '+target+'. Verify the Finance instance and permissions in Studio.')
}

type Field = { key:string; label:string; options?:readonly string[]; hint?:string; numeric?:boolean }
const eventFields: Field[] = [
  { key:'duplicates', label:'Duplicate deliveries', hint:'Check the case key before starting work' },
  { key:'lateEvents', label:'Late or out-of-order events', hint:'Compare the record version with Finance' },
  { key:'selfUpdates', label:'Updates made by this workflow', hint:'Ignore updates written by this process' },
]
export const decisions: Record<WorkflowStart['kind'], Field[]> = {
  event: eventFields,
  finance: [
    { key:'instance', label:'Finance instance label', hint:'Training sandbox' },
    { key:'scope', label:'Company scope', options:companyScope.options },
    { key:'payloadVersion', label:'Event payload version' },
    { key:'filter', label:'Which records qualify?' },
    ...eventFields,
  ],
  schedule: [
    { key:'daylight', label:'Clock changes', options:schedule.daylight.unwrap().options },
    { key:'empty', label:'No eligible work', options:schedule.empty.unwrap().options },
    { key:'batch', label:'Cases per batch', numeric:true },
    { key:'catchUp', label:'Missed checks', options:schedule.catchUp.unwrap().options },
    { key:'overlap', label:'If a run is still active', options:schedule.overlap.unwrap().options },
  ],
  agent: [
    { key:'executionRole', label:'Execution role', hint:'Accounts payable reviewer' },
    { key:'permissionRule', label:'Permission check', hint:'Verify access to the requested company' },
    { key:'deadline', label:'Response deadline in seconds', numeric:true },
    { key:'timeout', label:'If the deadline passes', options:caller.timeout.unwrap().options },
  ],
}

export function startSummary(plan: WorkflowStart) {
  const fields = (() => {
    switch (plan.kind) {
      case 'event': return [plan.connector, plan.event, plan.filter]
      case 'finance': return [plan.category, plan.event, plan.company]
      case 'schedule': return [plan.frequency, plan.zone, plan.checkpoint,
        ...(plan.company ? ['Finance',plan.instance,plan.scope,plan.company,plan.filter] : [])]
      case 'agent': return [plan.caller, plan.inputs, plan.response]
    }
  })()
  const detail = decisions[plan.kind].flatMap(({key,label}) => {
    const value = Reflect.get(plan,key)
    return value ? [label + ' · ' + value] : []
  })
  return [starts[plan.kind], ...fields, 'Case key · ' + plan.caseKey, ...detail].join(' · ')
}

export const startBlock = 'This start is a design proposal. Studio delivery currently requires a manual rehearsal. Save a separate manual revision to rehearse.'
