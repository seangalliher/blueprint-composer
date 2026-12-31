import {z} from 'zod'
import type {BlueprintStore} from './store.js'
import {operatingRequest} from './operating-receipt.js'
import {readExample} from '../src/domain/company-example.js'
import {explainAgent} from '../src/domain/agent-explanation.js'
import {impactResult,impactWarning,operatingTargets,start} from '../src/domain/operating-impact.js'
import {studioWorkflowIdentity} from '../src/domain/process-catalog.js'
import {deploymentKey} from '../src/domain/shared-deployments.js'
import {compareLink,knownRevision} from '../src/domain/studio-evidence.js'

const version=z.int().positive()
const selection=z.strictObject({
  company:z.uuid(),companyVersion:version,copy:z.uuid(),code:z.string().regex(/^[A-Z]{2,4}-[0-9]{3}$/),
  process:z.string().min(1),processVersion:version,blueprint:z.string().min(1),blueprintVersion:version,
  review:operatingRequest.optional(),
})
function stale():never{throw Error('Reopen this company, design and review before tracing the agent.')}

// Private in-process projection. The caller must already have access to this
// workspace. No public manifest, prompt or assistant receives these records.
export async function companyAgentTrace(db:BlueprintStore,input:unknown){
  const key=selection.parse(input)
  const {company,process,review}=key
  const copy=db.modelCopies().find(c=>c.company===company && c.id===key.copy && c.process===process)
  if(!copy || (review && review.process!==process))return stale()
  const {content}=await db.originalExample(copy.id)
  const example=await readExample(content)
  const {source}=example
  if(source.digest!==copy.digest || source.model.source!==copy.source || source.model.revision!==copy.revision ||
     example.digest!==copy.example)return stale()
  const design=await explainAgent(source.encoded,source.sources.map(s=>s.pack),key.code)
  if(design.designs.length!==1)return stale()
  const original=design.designs[0]
  const binding=(id:string)=>copy.bindings.find(b=>b.object===id)?.local
  const agent=binding(design.agent.id),task=binding(original.agentTask.object.id)
  if(!agent || !task || binding(original.workflow.id)!==key.blueprint || binding(original.process.id)!==process)return stale()

  function read(){
    const directory=db.directory()
    const owner=directory.adoptions.find(a=>a.companyId===company && a.processId===process && a.blueprintId===key.blueprint)
    const p=db.getProcess(process),b=db.getBlueprint(key.blueprint)
    if(!owner || !p || !b || p.blueprintId!==key.blueprint || p.version!==key.processVersion ||
      b.version!==key.blueprintVersion || !directory.companies.some(c=>c.id===company && c.version===key.companyVersion))return stale()
    const node=b.nodes.find(n=>n.id===task && n.kind==='agent')
    if(!node)return stale()
    const model=db.companyModel(company)
    const objectives=model?.companyVersion===key.companyVersion?operatingTargets(model,{
      company,process,version:p.version,blueprint:b.id,revision:b.version,
    }):[]
    const journal=db.invoiceJournal(process)
    const workflows=p.workflows.map(link=>{
      const ref=studioWorkflowIdentity(link.url)
      if(!ref)return stale()
      const {check,discrepancy}=compareLink(journal.studioChecks,process,ref.environmentId,ref.workflowId,link.lifecycle)
      const issue=journal.sharedDisputes?.[deploymentKey(company,ref)] || discrepancy
      const verifiedPublication=!issue && link.verification==='service-verified' && link.blueprintVersion===b.version &&
        link.lifecycle==='published' && !!knownRevision(link.serviceRevision)
      return {...ref,verification:link.verification,revision:link.serviceRevision,linkedAt:link.linkedAt,stage:link.lifecycle,
        blueprintVersion:link.blueprintVersion,checkedAt:check?.checkedAt,issue,verifiedPublication}
    })
    const approvals=original.approvals.map(approval=>{
      const step=b.nodes.find(n=>n.id===binding(approval.step.object.id) && n.kind==='approval')
      return {source:approval.step.object.id,local:step?.id??null,lane:step?.lane??null}
    })
    const local={company,companyVersion:key.companyVersion,copy:key.copy,process,version:p.version,blueprint:b.id,
      revision:b.version,agent,task:node.id,label:node.label,owner:p.ownerRole,reviewer:owner.reviewer||null,approvals,
      intended:p.outcome,objectives,workflows}
    if(!review)return {local}
    const rows=db.operatingImpacts(company,process,review.cutoff)
    const row=rows.find(r=>r.previous===review.review && r.recorded===review.recorded)
    if(!row || row.afterReport.company!==company || row.beforeReport.company!==company ||
      [row.beforeReport,row.afterReport].some(r=>r.process!==process) ||
      row.afterReport.version!==p.version || row.afterReport.blueprint!==b.id || row.afterReport.revision!==b.version ||
      impactWarning(row,rows,db.companyChanges(company).reports,false))return stale()
    const period=(end:string,report:typeof row.afterReport,reading:typeof row.after)=>({
      start:start(end,row.baseline.days),end,version:report.version,blueprint:report.blueprint,revision:report.revision,
      report:report.previous,reference:report.reference,recorded:report.recorded,reading,
    })
    const claims={review:row.previous,recorded:row.recorded,population:row.baseline.population,site:row.afterReport.target,
      baseline:period(row.selection.compare,row.beforeReport,row.baseline.before),
      followUp:period(row.selection.date,row.afterReport,row.after),goalAtReview:row.goalSnapshot,
      units:'staff minutes per case',comparison:impactResult(row)}
    return {local,claims}
  }
  const snapshot=read()
  const evidence=review?await db.checkOperatingReceipt(company,review):undefined
  if(JSON.stringify(snapshot)!==JSON.stringify(read()))return stale()
  const status=evidence && 'status' in evidence?evidence.status:'unavailable'
  const observed=evidence && 'issuedAt' in evidence?evidence:null
  const result=snapshot.claims?.comparison.result
  const change=status==='matched' && result?{
    unit:'staff minutes per case',baseline:result.from,followUp:result.to,delta:result.delta,
  }:null
  return {format:'composer.private.agent-trace/v1',design,local:snapshot.local,ownerClaims:snapshot.claims??null,
    status,observed,change,agentStepVisits:observed?.after?.visits.find(v=>v.step===task)?.count??(observed?0:null),
    limits:'Process-level evidence only. No agent attribution, savings claim, approval, payment or connected action.'}
}
