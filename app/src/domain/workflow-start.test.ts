import { it, expect } from 'vitest'
import { getSeedBlueprints } from './seeds'
import { libraryPack } from './library-pack'
import { encodeProcessPack, importProcessPack } from './process-packs'
import { buildStudioDraftPlan } from './studio-draft'
import { buildAuthoringPack } from './authoring'
import { buildCapabilityReport } from './capabilities'
import { validateBlueprint } from './blueprint'
import { initialLinks, inspectLinks } from './step-map'
import { updateStep } from '../ui/swimlanes'
import { startBlock, startSummary, workflowStart, type WorkflowStart } from './workflow-start'

const seed = getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!
const trigger = seed.nodes.find(n=>n.kind==='trigger')!
const plans: WorkflowStart[] = [
  {kind:'event', connector:'Inbox', event:'Received', filter:'AP folder', caseKey:'Message ID'},
  {kind:'finance', category:'Accounts payable', event:'Synthetic hold', company:'Demo', caseKey:'Company plus invoice'},
  {kind:'schedule', frequency:'Every weekday at 09:00', zone:'America/Denver', checkpoint:'Last completed batch', caseKey:'Batch number'},
  {kind:'agent', caller:'AP assistant', inputs:'Invoice reference', response:'Status', caseKey:'Request ID'},
]

const detailed: WorkflowStart[] = [
  {kind:'event', connector:'Inbox', event:'Received', filter:'AP', caseKey:'Message ID', duplicates:'Ignore same ID', lateEvents:'Compare version', selfUpdates:'Ignore self'},
  {kind:'finance', category:'AP', event:'Hold', company:'Example', caseKey:'Invoice ID', scope:'One legal entity', filter:'Only holds', payloadVersion:'v2', instance:'Demo'},
  {kind:'schedule', frequency:'09:00', zone:'America/Denver', checkpoint:'Last complete', caseKey:'Order ID', daylight:'Keep local time',
    empty:'Record a check', batch:'25', overlap:'Queue the next run', catchUp:'Resume after checkpoint'},
  {kind:'agent', caller:'AP assistant', inputs:'Invoice', response:'Status', caseKey:'Request ID', executionRole:'Reviewer',
    permissionRule:'Verify company', deadline:'30', timeout:'Return pending status'},
]

it('keeps unknown policies open and rejects invalid counts, unsupported scopes and cross-trigger settings',()=>{
  expect(workflowStart.parse(plans[2])).toEqual(plans[2])
  expect(workflowStart.safeParse({...plans[1],scope:'All companies'}).success).toBe(false)
  expect(workflowStart.safeParse({...plans[2],executionRole:'Other'}).success).toBe(false)
  for (const value of ['0','-1','1.2','1e6','1000000','']) {
    expect(workflowStart.safeParse({...plans[2],batch:value}).success).toBe(false)
    expect(workflowStart.safeParse({...plans[3],deadline:value}).success).toBe(false)
  }
  const changed=updateStep(seed, trigger.id,{startPlan:detailed[2]})
  const other=updateStep(changed,trigger.id,{startPlan:{...detailed[2],kind:'schedule',frequency:'09:00',zone:'America/Denver',checkpoint:'Last complete',batch:'26'}})
  expect(inspectLinks(changed,other,initialLinks(changed,other)).forward.find(r=>r.step.id===trigger.id)?.concerns).toContain('Workflow start changed')
  expect(startSummary(detailed[2])).toContain('Cases per batch · 25')
  expect(startSummary(detailed[3])).toContain('Execution role · Reviewer')
})

for (const startPlan of [...plans,...detailed]) {
  it('keeps the '+(detailed.includes(startPlan)?'detailed ':'')+startPlan.kind+' proposal through reimport and blocks silent manual fallback', async () => {
    const b = updateStep(seed, trigger.id, { startPlan })
    expect(validateBlueprint(b).valid).toBe(true)
    const changes = inspectLinks(seed, b, initialLinks(seed, b))
    expect(changes.forward.find(r=>r.step.id===trigger.id)?.concerns).toContain('Workflow start changed')
    const same = inspectLinks(b, structuredClone(b), initialLinks(b, b))
    expect(same.forward.find(r=>r.step.id===trigger.id)?.concerns).not.toContain('Workflow start changed')
    expect(JSON.stringify(buildAuthoringPack(b))).toContain(startSummary(startPlan))
    const {pack} = await importProcessPack(encodeProcessPack(await libraryPack(b)), {
      namespace:'personal', localOwner:'Owner', existingIds:[], importedAt:b.createdAt,
    })
    const copy = pack.blueprints[0]
    const process = pack.processes[0].process
    const node = copy.nodes.find(n=>n.kind==='trigger')!
    expect(node.startPlan).toEqual(startPlan)
    expect(buildCapabilityReport(process, copy).review.canGenerate).toBe(false)
    expect(() => buildStudioDraftPlan(process, copy)).toThrow(startBlock)
    const manual = updateStep(copy, node.id, {startPlan:undefined})
    expect(buildStudioDraftPlan(process, manual)).toMatchObject({publish:false, execute:false})
    expect(node.startPlan).toEqual(startPlan)
  })
}

it('rejects incomplete or misplaced starts and extra connection properties', () => {
  expect(workflowStart.safeParse({...plans[0],caseKey:' '}).success).toBe(false)
  expect(workflowStart.safeParse({...plans[1],connection:'external'}).success).toBe(false)
  expect(validateBlueprint(updateStep(seed, seed.nodes.find(n=>n.kind==='read')!.id, {startPlan:plans[0]})).valid).toBe(false)
})
