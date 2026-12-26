import { studioWorkflowIdentity, type ManagedProcess } from './process-catalog.js'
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
  collection?: Collection
  links: { type: string; asset: { name: string }; step: string }[]
}
type Usage = {
  entry: TreeEntry
  step?: string
  detail: string
  missing: boolean
  workflow?: boolean
  priorRevision?: boolean
}
export type CompanyObject = {
  id: string
  title: string
  kind: string
  uses: Usage[]
}

export const modelGroups = {
  People: ['Process owner', 'Responsibility', 'Agent owner'],
  Agents: ['Agent', 'Agent step'],
  Workflows: ['Workflow', 'Linked workflow'],
  Apps: ['App'],
  Skills: ['Skill', 'Business skill'],
} satisfies Record<string, string[]>

export type ModelGroup = keyof typeof modelGroups | 'All'

export function matchingObjects(objects: CompanyObject[], group: ModelGroup) {
  return group === 'All' ? objects : objects.filter(o => modelGroups[group].includes(o.kind))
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
      linked.push(object)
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
          a?.owner || node.label,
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
    for (const w of p.workflows) {
      const ref = studioWorkflowIdentity(w.url)
      if (ref)
        add(
          ['studio', ref.environmentId, ref.workflowId],
          'Linked workflow',
          w.name,
          {
            workflow: true,
            priorRevision: !b || b.version !== w.blueprintVersion,
            detail:
              w.name +
              ' · ' +
              w.lifecycle +
              ' · Blueprint v' +
              w.blueprintVersion,
          },
        )
    }
  }
  return { objects, processes }
}
