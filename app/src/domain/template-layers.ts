import { collectionSchema, validateCollection, type Collection } from './collections'
import type { Blueprint } from './contracts'

type Source = { name: string; blueprint: Blueprint; collection?: Collection }

function definition(c: Collection) {
  // Imported step IDs are local to each workflow. Check them on each blueprint,
  // then compare the shared definitions independently of their local IDs.
  const copy = structuredClone(c)
  const { workflow, app, agent, skill, businessSkill } = copy.assets
  workflow.reviewStep = app.reviewStep = agent.agentStep = skill.ruleStep = businessSkill.readStep = ''
  return JSON.stringify(copy)
}

export function templateLayers(sources: Source[]) {
  const groups = new Map<string, { collection: Collection; processes: string[] }>()
  const problems: string[] = []
  const designs = sources.map(({ name, blueprint, collection }) => {
    const roles = [...new Set(blueprint.nodes.map(n => n.lane.trim()).filter(Boolean))]
    const agents = blueprint.nodes.filter(n => n.kind === 'agent').map(n => n.label)
    const reviews = blueprint.nodes.filter(n => n.kind === 'approval').map(n => n.label)
    if (collection) {
      try {
        const parsed = collectionSchema.parse(collection)
        validateCollection(parsed, blueprint)
        const group = groups.get(parsed.id)
        if (!group) groups.set(parsed.id, { collection: parsed, processes: [name] })
        else if (definition(group.collection) === definition(parsed)) group.processes.push(name)
        else problems.push(name + ' and ' + group.processes[0] + ' require different versions or definitions of ' + parsed.name + '. Review the shared sources together.')
      } catch {
        problems.push(name + ' has an incomplete, circular or incompatible collection. Check the source and its step links.')
      }
    }
    return { name, roles, agents, reviews, linked: !!collection }
  })
  return { designs, groups: [...groups.values()], problems }
}
