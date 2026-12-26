import { collectionKey, rebaseCollection, invoiceCollection } from './collections'
import type { ManagedProcess } from './process-catalog'
import type { Blueprint } from './contracts'
import { encodeProcessPack, canonicalJson, portableHash, validateProcessPack, PACK_SCHEMA_VERSION, type ProcessPack } from './process-packs'
import { requireValidBlueprint } from './blueprint'
import { cc, invoiceBasis, originFor, type Origin } from './lineage'

export async function libraryPack(original: Blueprint, bundled = false, origin?:Origin, measure?:Pick<ManagedProcess['outcome'],'direction'|'metric'>) {
  if (origin?.restricted) throw Error('Restricted source')
  const invoice = bundled && original.id==='invoice-exception-triage'
  const now = bundled ? original.createdAt : new Date().toISOString()
  const owner = invoice ? 'Sean Galliher' : bundled ? 'Process Blueprint Composer contributors' : 'Anonymous contributor'
  const id = bundled ? original.id : 'shared-design'
  const ids = new Map(original.nodes.map((n, i) => [n.id, 'step-' + (i + 1)]))
  // Project personal designs onto a small, reviewable set of fields. Never
  // carry original evidence, workflow bindings, custom models or local IDs.
  const b: Blueprint = bundled ? structuredClone(original) : {
    id, ...(original.bpc ? {bpc:original.bpc} : {}), name: original.name, summary: original.summary, domain: original.domain,
    generator: original.generator, createdAt: now, version: 1, reviewStatus: 'draft',
    assumptions: ['Review all instructions and replace missing evidence before use.'],
    sources: [{ id:'review', title:'Evidence required', kind:'policy', provenance:'synthetic',
      text:'Source material was removed for sharing. Revalidate each step against local policies.' }],
    nodes: original.nodes.map(n => ({
      id: ids.get(n.id)!, kind:n.kind, label:n.label, description:n.description, lane:n.lane,
      ...(n.startPlan ? { startPlan: { ...n.startPlan } } : {}),
      ...(n.instructions ? { instructions:n.instructions } : {}), evidenceIds:['review'],
    })),
    edges: original.edges.map((e,i) => ({ id:'route-' + i, from:ids.get(e.from)!, to:ids.get(e.to)!, ...(e.label ? {label:e.label} : {}) })),
  }
  requireValidBlueprint(b)
  const process = { id:'process-' + id, name:b.name, version:1, businessArea:b.bpc?.bpcAreaTitle ?? b.domain,
    ...(b.bpc ? { bpc:b.bpc } : {}), ownerRole:'Process owner', blueprintId:id, workflows:[],
    outcome:{ description:b.summary.slice(0,480), metric:measure?.metric ?? 'Minutes per review', direction:measure?.direction ?? 'reduce' } }
  const collection=origin?.collection ? rebaseCollection(origin.collection,ids) : undefined
  if (collection) collection.assets.process.metric=process.outcome.metric
  const history = origin?.credits ?? []
  const revision = invoice ? 2 : 1
  const references = [origin?.hash, ...history.map(c=>c.parent)].map((hash,i)=>({
    id:'change-'+i, sourceId:i ? 'ancestor-'+i : 'design', kind:'revision', authority:'reference-only',
    revision:i ? history[i-1].changes : invoice ? 'Updated licensing and attribution' : bundled ? 'Original starter' : 'Removed evidence and local bindings for sharing',
    locator:hash ? 'parents/'+hash.slice(7) : 'blueprint.json',
  }))
  return validateProcessPack({
    schemaVersion:PACK_SCHEMA_VERSION, id:'pack-' + id, revision, createdAt:now, mode:'standalone',
    processes:[{ process, sourceIds:['design'], sourceOwnership:'local', sourceOwner:owner, overlayOwner:owner }],
    blueprints:[b], sources:[{ id:'design', system:'local', artifactId:b.name, revision:String(invoice ? revision : original.version),
      contentHash:await portableHash(canonicalJson(b)), locator:'blueprint.json#/blueprints/0', owner,
      rights:{ read:true, reuse:true, redistribute:true, basis:invoice ? invoiceBasis : bundled ? 'Apache-2.0 · https://github.com/seangalliher/blueprint-composer' : cc },
      classification:'public', freshness:{ state:'unknown', observedAt:now, expiresAt:now } }, ...history.map((c,i)=>({
        id:'ancestor-'+(i+1),system:'local',artifactId:c.title,revision:c.version,contentHash:c.contentHash,
        locator:'blueprint.json#/sources/'+(i+1),owner:c.author,
        rights:{read:true,reuse:true,redistribute:true,basis:c.license},
        classification:'public',freshness:{state:'unknown',observedAt:now,expiresAt:now},
      }))],
    parameters:[], references, extensions:collection ? { [collectionKey]:collection } : {},
  })
}

export async function invoiceStarter(b:Blueprint){
  const pack=await libraryPack(b,true)
  pack.extensions[collectionKey]=invoiceCollection()
  pack.references[0].revision='Added the vendor invoice collection and app design'
  return validateProcessPack(pack)
}

export function creditExport(pack:ProcessPack, name:string, changes:string) {
  const result=structuredClone(pack)
  const author=name.trim() || 'Anonymous contributor'
  result.sources[0].owner=author
  result.processes[0].sourceOwner=author
  result.processes[0].overlayOwner=author
  if (changes.trim()) result.references[0].revision+=' · '+changes.trim()
  return validateProcessPack(result)
}

export async function customizePack(input:ProcessPack, edits:{
  title:string,app:string,appOwnerRole?:string,reviewer:string,source:'manual'|'dynamics365',prompt:string
}){
  const pack=validateProcessPack(input)
  const c=pack.extensions[collectionKey]
  if(!c) throw Error('Collection required')
  const {app,company,workflow,skill}=c.assets
  c.name=edits.title.trim()
  c.revision++
  app.name=edits.app.trim()
  if (edits.appOwnerRole !== undefined) {
    const role = edits.appOwnerRole.trim()
    if (role) app.ownerRole = role
    else delete app.ownerRole
  }
  workflow.reviewer=edits.reviewer.trim()
  company.source=edits.source
  skill.prompt=edits.prompt.trim()
  const b=pack.blueprints[0]
  b.name=c.name
  b.nodes.find(n=>n.id===workflow.reviewStep)!.label=workflow.reviewer+' reviews proposed resolution'
  pack.processes[0].process.name=b.name
  pack.sources[0].artifactId=b.name
  pack.sources[0].contentHash=await portableHash(canonicalJson(b))
  pack.sources[0].revision=String(c.revision)
  pack.revision=c.revision
  return validateProcessPack(pack)
}

// Build each preview from the same reviewed starter. Editing a preview twice
// must not invent an extra saved revision or remove the original evidence.
export async function adaptInvoiceStarter(source: Blueprint | ProcessPack, edits: {title:string; reviewer:string; metric:string}) {
  const original = 'schemaVersion' in source ? validateProcessPack(structuredClone(source)) : await invoiceStarter(source)
  const seed = original.blueprints[0]
  if(seed.id!=='invoice-exception-triage'||original.blueprints.length!==1||!original.extensions[collectionKey])
    throw Error('Invoice starter required')
  const parent = originFor(original, await portableHash(encodeProcessPack(original)))
  const collection = original.extensions[collectionKey]!
  const next = await libraryPack(seed, true, {...parent, collection:undefined},
    {metric:edits.metric.trim(),direction:'reduce'})
  collection.assets.process.metric = edits.metric.trim()
  next.extensions[collectionKey] = collection
  next.references[0].revision = 'Adapted invoice starter'
  const draft = await customizePack(next, {
    title:edits.title,reviewer:edits.reviewer,source:collection.assets.company.source,
    app:collection.assets.app.name,prompt:collection.assets.skill.prompt,
  })
  return creditExport(draft, 'Local designer', 'Local process name, reviewer and measure')
}
