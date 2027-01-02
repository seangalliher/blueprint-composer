import { handoffDescription,validUse,type AssetList } from './existing-assets.js'
import { missingOwner } from './control-changes.js'
import { starts } from './workflow-start.js'
import { studioWorkflowIdentity, type WorkflowLink, type ManagedProcess } from './process-catalog.js'
import type { Blueprint } from './contracts'
import { current, type Strategy } from './strategy'
import type { Collection } from './collections'

export function assetLinks({ assets: a }: Collection) {
  return [
    { type: 'Workflow', asset: a.workflow, step: a.workflow.reviewStep },
    { type: 'App', asset: a.app, step: a.app.reviewStep },
    { type: 'Agent', asset: a.agent, step: a.agent.agentStep },
    { type: 'Skill', asset: a.skill, step: a.skill.ruleStep },
    {
      type: 'Business skill',
      asset: a.businessSkill,
      step: a.businessSkill.readStep,
    },
  ]
}

export type TreeEntry = {
  p: ManagedProcess
  b?: Blueprint
  s?: Strategy
  valid: boolean
  companyId: string
  name: string
  reviewer?: string
  existing?:LocalLink[]
  collection?: Collection
  links: { type: string; asset: { name: string }; step: string }[]
}
type LocalLink={id:string;assignmentId:string;title:string;kind:string;mode:string;step?:string;detail:string}
export function indexLocalAssets(list?:AssetList) {
  const index=new Map<string,{asset:AssetList['items'][number];use:AssetList['items'][number]['uses'][number]}[]>()
  for(const asset of list?.items ?? [])for(const use of asset.uses) {
    const rows=index.get(use.process) ?? []
    rows.push({asset,use})
    index.set(use.process,rows)
  }
  return (p:ManagedProcess,b?:Blueprint,company?:{id:string;version:number}):LocalLink[]=>{
    const rows:LocalLink[]=[]
    for(const {asset,use} of index.get(p.id) ?? []){
      if(!validUse(use,company,p,b))continue
      const mode=asset.kind==='Agent'?'AI agents':asset.kind==='App'?'Apps':asset.kind==='Cowork task'?'Workflows':'Skills'
      rows.push({id:asset.id,assignmentId:use.id,title:asset.name,kind:'Existing '+asset.kind.toLowerCase(),mode,step:use.step,
        detail:['Owner description',asset.provider,asset.environment,asset.id.slice(0,8),
          use.step?b?.nodes.find(n=>n.id===use.step)?.label:'Whole process',use.owner,use.responsibility,
          'Expected · '+use.goal,handoffDescription(use,p.workflows)].filter(Boolean).join(' · ')})
    }
    return rows
  }
}

export type WorkflowAlignment = 'Current target' | 'No target' | 'Review revision' | 'Missing step'

export function workflowAlignment(use: Usage, trace?: { paths: unknown[]; outdated: boolean }): WorkflowAlignment {
  if (use.priorRevision || use.entry.b?.id !== use.entry.p.blueprintId) return 'Review revision'
  if (use.missing) return 'Missing step'
  if (trace?.outdated) return 'Review revision'
  return trace?.paths.length ? 'Current target' : 'No target'
}

type Usage = {
  entry: TreeEntry
  step?: string
  detail: string
  missing: boolean
  workflow?: boolean
  assignmentId?:string
  source?:WorkflowLink
  priorRevision?: boolean
}
export function componentKey(company:string, object:string, assignment?:string) {
  const assetId=JSON.stringify([company,object])
  return assignment ? JSON.stringify([assetId,assignment]) : assetId
}

export type CompanyObject = {
  id: string
  title: string
  kind: string
  uses: Usage[]
}

export const modelGroups = {
  People: ['Process owner', 'Responsibility', 'Agent owner'],
  Agents: ['Agent', 'Agent step','Initiating agent','Referenced agent','Existing agent'],
  Workflows: ['Workflow', 'Linked workflow','Cowork task','Existing cowork task'],
  Apps: ['App','Referenced app','Existing app'],
  Skills: ['Skill', 'Business skill','Referenced skill','Existing skill','Existing business skill'],
} satisfies Record<string, string[]>

export type ModelGroup = keyof typeof modelGroups | 'All'

export function matchingObjects(objects: CompanyObject[], group: ModelGroup) {
  return group === 'All' ? objects : objects.filter(o => modelGroups[group].includes(o.kind))
}

// One badge per process. Repeated step assignments do not inflate the count.
export function roomObjects(objects:CompanyObject[],lens:ModelGroup,selected?:CompanyObject) {
  const result=new Map<string,CompanyObject[]>()
  if(!selected && lens==='All')return result
  for(const item of selected?[selected]:matchingObjects(objects,lens)){
    for(const id of new Set(item.uses.map(use=>use.entry.p.id))){
      const list=result.get(id)??[]
      list.push(item)
      result.set(id,list)
    }
  }
  return result
}

// A local name describes this process use. It cannot identify a shared agent or task.
export function workflowNotes(w: WorkflowLink, b?: Blueprint) {
  const c = w.context
  if (!c || w.verification !== 'user-linked' || w.blueprintVersion !== b?.version) return ''
  const step = c.stepId && b.nodes.find(n => n.id === c.stepId)
  if (c.stepId && !step) return ''
  const terms = [
    step && step.label,
    c.trigger && (c.trigger === 'manual' ? 'Manual' : starts[c.trigger]), c.startDetail,
    c.caller && 'Started by agent · '+c.caller, c.app && 'App · '+c.app,
    c.cowork && 'Cowork · ' + c.cowork, c.agent && 'Agent · ' + c.agent, c.skill && 'Skill · ' + c.skill,
  ].filter(Boolean)
  return terms.length ? ' · Owner description · ' + terms.join(' · ') : ''
}

export function ownerReferences(w:WorkflowLink,b?:Blueprint) {
  const c=w.context
  if(!c || !b || w.verification!=='user-linked' || w.blueprintVersion!==b.version ||
    (c.stepId && !b.nodes.some(n=>n.id===c.stepId)))return []
  const items=[
    ['Initiating agent',c.trigger==='agent'?c.caller:undefined,'Starts','AI agents'],
    ['Referenced agent',c.agent,'Called by','AI agents'],
    ['Referenced app',c.app,'Used by','Apps'],
    ['Referenced skill',c.skill,'Used by','Skills'],
    ['Cowork task',c.cowork,'Started by','Workflows'],
  ] as const
  return items.flatMap(([kind,title,relation,mode])=>title?[{
    title,kind,mode,step:c.stepId,detail:relation+' '+w.name+' · Owner description · Unverified',
  }]:[])
}

export function indexObjects(entries: TreeEntry[], company: string) {
  const objects = new Map<string, CompanyObject>()
  const processes = new Map<string, CompanyObject[]>()
  for (const entry of entries) {
    if (company && entry.companyId !== company) continue
    const { p, b, collection } = entry
    const nodes = new Map(b?.nodes.map((node) => [node.id, node]))
    const agentSteps = new Set(
      entry.links.filter((x) => x.type === 'Agent').map((x) => x.step),
    )
    const linked: CompanyObject[] = []
    processes.set(p.id, linked)
    function add(
      key: unknown[],
      kind: string,
      title: string,
      details: Partial<Usage> & { detail: string },
    ) {
      const id = JSON.stringify(key)
      const object = objects.get(id) ?? { id, title, kind, uses: [] as Usage[] }
      object.uses.push({
        ...details,
        missing: !!details.step && !nodes.has(details.step),
        entry,
      })
      if(!linked.includes(object))linked.push(object)
      objects.set(id, object)
    }
    add(['owner', p.id, p.version], 'Process owner', p.ownerRole, {
      detail: p.outcome.description,
    })
    const assignments = new Map(
      entry.valid && entry.s && b && current(entry.s, p, b)
        ? entry.s.assignments.map((a) => [a.stepId, a])
        : [],
    )
    // A process-level reviewer cannot identify different approvers on multiple steps.
    const soleApproval=b?.nodes.filter(n=>n.kind==='approval').length===1
    for (const node of b?.nodes ?? []) {
      const a = assignments.get(node.id)
      if (node.kind === 'agent') {
        if (!collection || !agentSteps.has(node.id))
          add(['agent', b?.id, b?.version, node.id], 'Agent step', node.label, {
            detail: a?.contribution || node.description || node.label,
            step: node.id,
          })
      }
      if (a?.owner || node.kind === 'approval') {
        const lane=node.lane.trim()
        const role=missingOwner(lane) || /^(human )?approval$/i.test(lane) || lane===node.label ? undefined : lane
        const reviewer=soleApproval && !missingOwner(entry.reviewer??'') ? entry.reviewer?.trim() : undefined
        const designed=collection?.assets.workflow.reviewStep===node.id ? collection.assets.workflow.reviewer : undefined
        add(
          [
            'role',
            p.id,
            p.version,
            b?.id,
            b?.version,
            node.id,
            entry.valid ? entry.s?.version : null,
          ],
          node.kind === 'agent' ? 'Agent owner' : 'Responsibility',
          a?.owner || role || reviewer || designed || 'Unassigned reviewer',
          { step: node.id, detail: node.kind === 'agent' ? node.label : a?.contribution || node.label },
        )
      }
    }
    if (collection && b)
      for (const link of entry.links) {
        add(
          [
            'asset',
            b.id,
            b.version,
            collection.id,
            collection.revision,
            link.type,
          ],
          link.type,
          link.asset.name,
          {
            step: link.step,
            detail: nodes.get(link.step)?.label ?? 'Step unavailable',
          },
        )
      }
    for(const ref of entry.existing ?? [])
      add(['existing',ref.id],ref.kind,ref.title,{detail:ref.detail,step:ref.step,assignmentId:ref.assignmentId})
    for (const w of p.workflows) {
      const ref = studioWorkflowIdentity(w.url)
      if(ref)for(const item of ownerReferences(w,b))
        add(['owner-reference',entry.companyId,p.id,p.version,ref.environmentId,ref.workflowId,item.kind],
          item.kind,item.title,{step:item.step,workflow:true,source:w,detail:item.detail})
      if (ref)
        add(
          ['studio', ref.environmentId, ref.workflowId],
          'Linked workflow',
          w.name,
          {
            workflow: true,
            source:w,
            step: b?.version === w.blueprintVersion && w.verification === 'user-linked' ? w.context?.stepId : undefined,
            priorRevision: !b || b.version !== w.blueprintVersion,
            detail:
              w.name +
              ' · ' +
              w.lifecycle +
              ' · Blueprint v' +
              w.blueprintVersion + workflowNotes(w, b),
          },
        )
    }
  }
  return { objects, processes }
}
