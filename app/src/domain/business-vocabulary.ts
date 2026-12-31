import {modelRules,openManifest,readInstance,type OpenModel,type CompanyManifest} from './company-manifest.js'
import {canonicalJson,type ProcessPack} from './process-packs.js'

type Kind=CompanyManifest['objects'][number]['kind']
type Relation=CompanyManifest['relations'][number]['type']
const meanings:Record<Kind,string>={
  company:'Organization described by the model',
  area:'Business area within that organization',
  room:'Functional grouping within an area',
  process:'Business activity with a pinned design',
  step:'One node in the process blueprint',
  workflow:'Orchestration design',
  agent:'AI participant with an assigned task',
  app:'Application supporting a task',
  skill:'Reusable instructions or calculation',
  businessSkill:'Business application procedure',
  role:'Human responsibility, not a user account',
  core:'System of record or core setup requirement',
  connector:'Integration requirement without credentials',
  control:'Policy or constraint on work',
  outcome:'Intended business result',
}
const relationships:Record<Relation,string>={
  uses:'Performs work with',
  requires:'Depends on',
  optional:'Can also work with',
  approves:'Has a human decision at',
  guards:'Constrains',
  measures:'Defines a result for',
}

export async function businessVocabulary(text:string,inputs:ProcessPack[]){
  return vocabularyFor(await openManifest(text,inputs))
}

export function vocabularyFor(source:OpenModel){
  const {model,digest}=source
  const origin={source:model.source,revision:model.revision,digest}
  const rules=modelRules()
  const packs=new Map(source.sources.map(s=>[s.hash,s.pack]))
  // Manifest order is digest-bound. The order of supplied files is not.
  const designs=model.collections.map(pin=>{
    const blueprint=packs.get(pin.digest)!.blueprints[0]
    const nodes=new Map(blueprint.nodes.map(node=>[node.id,node.kind]))
    return {...pin,blueprint:{id:blueprint.id,version:blueprint.version},
      steps:pin.steps.map(step=>({...step,kind:nodes.get(step.node)!}))}
  })
  return {
    format:'composer.vocabulary/v1' as const,origin,
    author:model.author,license:model.license,evidence:model.evidence,
    kinds:rules.kinds.map(rule=>({...rule,meaning:meanings[rule.kind]})),
    predicates:rules.relations.map(rule=>({...rule,meaning:relationships[rule.type]})),
    objects:model.objects.map(({id,name,kind})=>({id,name,kind})),
    containment:model.objects.flatMap(o=>o.parent?[{parent:o.parent,child:o.id}]:[]),
    aliases:model.routes,relations:model.relations,designs,
  }
}

export type Vocabulary=Awaited<ReturnType<typeof businessVocabulary>>
type Reference=Vocabulary['origin'] & ({object:string}|{code:string})

// Never resolve an old alias against the latest model, even if the label agrees.
export function resolveTerm(view:Vocabulary,key:Reference){
  if(key.source!==view.origin.source)return {status:'different source' as const}
  if(key.revision!==view.origin.revision)return {status:'stale revision' as const}
  if(key.digest!==view.origin.digest)return {status:'digest mismatch' as const}
  const id='object' in key?key.object:view.aliases.find(a=>a.code===key.code)?.object
  if(id===null)return {status:'retired' as const}
  const term=view.objects.find(o=>o.id===id)
  if(!term)return {status:'missing' as const}
  return {status:'found' as const,identity:{...view.origin,object:term.id},term}
}

// Local bindings are a private lookup result, never part of the vocabulary.
export function localTerm(source:OpenModel,local:ReturnType<typeof readInstance>,
  scope:{workspace:string;company:string;revision:number},key:Vocabulary['origin'] & {object:string}){
  if(scope.workspace!==local.workspace || scope.company!==local.company || scope.revision!==local.revision ||
    key.source!==source.model.source || key.revision!==source.model.revision || key.digest!==source.digest)return
  const snapshot=readInstance(source,canonicalJson(local))
  return snapshot.bindings.find(binding=>binding.object===key.object)
}
