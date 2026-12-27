import { collectionSchema, validateCollection, type Collection } from './collections'
import type { Blueprint } from './contracts'

type Source = { name: string; blueprint: Blueprint; collection?: Collection }

function normalized(c: Collection) {
  // Imported step IDs are local to each workflow. Check them on each blueprint,
  // then compare the shared definitions independently of their local IDs.
  const copy = structuredClone(c)
  // Dependencies are a set. Preserve the order of inputs, actions and other business data.
  for(const asset of Object.values(copy.assets))asset.requires.sort()
  const { workflow, app, agent, skill, businessSkill } = copy.assets
  workflow.reviewStep = app.reviewStep = agent.agentStep = skill.ruleStep = businessSkill.readStep = ''
  return copy
}

function definition(c: Collection) {
  return JSON.stringify(normalized(c))
}

type Layer=keyof Collection['assets']
export const layerLabels={
  company:'Company inputs',app:'App',businessSkill:'Business skill',skill:'Skill',
  agent:'Agent',workflow:'Workflow',process:'Process',
} satisfies Record<Layer,string>

// Follow reverse requirements inside one validated collection. A requirement
// can have several consumers, or lead to the same consumer along several paths.
export function dependentLayers({assets}:Collection,missing:Layer) {
  const reached=new Set<Layer>([missing])
  for(const key of reached){
    for(const child of Object.keys(assets) as Layer[]){
      if(assets[child].requires.includes(key))reached.add(child)
    }
  }
  return (Object.keys(layerLabels) as Layer[]).filter(key=>key!==missing && reached.has(key))
}

// Inputs have been validated against their own step graphs. Compare the collection
// specifications only. A match says nothing about the local workflow or its deployment.
export function compareDefinitions(incoming: Collection, local: Collection) {
  if (incoming.id !== local.id) return
  const a = normalized(incoming)
  const b = normalized(local)
  const keys = Object.keys(layerLabels) as Layer[]
  const changed = keys.filter(k=>JSON.stringify(a.assets[k])!==JSON.stringify(b.assets[k]))
  const affected = new Set(changed.flatMap(k=>[...dependentLayers(a,k), ...dependentLayers(b,k)]))
  return {
    identical: JSON.stringify(a)===JSON.stringify(b),
    changed,
    differences:changed.flatMap(layer=>{
      const before:Record<string,unknown>=b.assets[layer]
      const after:Record<string,unknown>=a.assets[layer]
      return [...new Set([...Object.keys(before),...Object.keys(after)])]
        .filter(field=>JSON.stringify(before[field])!==JSON.stringify(after[field]))
        .map(field=>({layer,field,local:before[field],incoming:after[field]}))
    }),
    review: keys.filter(k=>!changed.includes(k) && affected.has(k)),
    same: keys.filter(k=>!changed.includes(k) && !affected.has(k)),
    examplesChanged: JSON.stringify(a.cases)!==JSON.stringify(b.cases),
    titleChanged: a.name!==b.name,
  }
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
