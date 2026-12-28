import { createHash } from 'node:crypto'
import { isDeepStrictEqual as equal } from 'node:util'
import { collectionKey, matchInvoice } from '../src/domain/collections.js'
import { cc, originFor } from '../src/domain/lineage.js'
import { decodeProcessPack, type ProcessPack } from '../src/domain/process-packs.js'

export class ReviewError extends Error {}

function requireCheck(ok: unknown, message: string): asserts ok {
  if (!ok) throw new ReviewError(message)
}

function read(text: string) {
  let pack: ProcessPack
  try {
    pack = decodeProcessPack(text)
  } catch {
    throw new ReviewError('Import failed. Check schema, portability, references and private values.')
  }
  const origin = originFor(pack)
  requireCheck(pack.mode === 'standalone' && pack.processes.length === 1 &&
    pack.blueprints.length === 1 && !origin.restricted && origin.credits.length,
  'Publish one standalone public design per folder.')
  requireCheck(origin.credits.every(item => item.author.trim() && item.author !== 'Uncredited' &&
    item.license.startsWith(cc)), 'Provide public author credits and the CC BY 4.0 notice.')
  return pack
}

type Graph = ProcessPack['blueprints'][number]

function approvalRoutes(graph: Graph, step: string) {
  return graph.edges.filter(edge => edge.from === step)
    .map(edge => JSON.stringify([edge.label, edge.to])).sort()
}

// Compute reachability with a single approval removed. This catches
// bypasses even when both original approval edges remain intact.
function paths(graph: Graph, step: string) {
  const outgoing = new Map<string, string[]>()
  for (const edge of graph.edges) {
    const targets = outgoing.get(edge.from) ?? []
    targets.push(edge.to)
    outgoing.set(edge.from, targets)
  }
  function reachable(starts: string[]) {
    const visited = new Set(starts)
    for (const key of visited) {
      if (key !== step) for (const next of outgoing.get(key) ?? []) visited.add(next)
    }
    return visited
  }
  const starts = graph.nodes.filter(node => node.kind === 'trigger').map(node => node.id)
  const before = reachable(starts)
  return { before, reachable }
}

function verifyPath(graph: Graph, step: string) {
  const {before, reachable} = paths(graph, step)
  const routes = graph.edges.filter(edge => edge.from === step)
  const approved = routes.filter(edge => edge.label === 'Approved')
  const rejected = routes.filter(edge => edge.label === 'Rejected or timed out')
  requireCheck(before.has(step) && routes.length === 2 && approved.length === 1 && rejected.length === 1,
    'Keep a reachable review with separate approval and rejection routes.')
  const accepted = reachable([approved[0].to])
  const held = reachable([rejected[0].to])
  const actions = graph.nodes.filter(node => node.kind === 'action')
  requireCheck(actions.length && actions.every(node =>
    accepted.has(node.id) && !before.has(node.id) && !held.has(node.id)),
  'Invoice actions must require an approved review, including after rejection or timeout.')
}

export type LibraryFiles = { blueprint: string; collection?: string }

function checkPair(files: LibraryFiles) {
  const base = read(files.blueprint)
  requireCheck(!Object.keys(base.extensions).length, 'Keep the process file separate from the collection.')
  if (files.collection === undefined) return base
  const full = read(files.collection)
  const collection = full.extensions[collectionKey]
  const refs = (pack: ProcessPack) => pack.references.map(item => ({...item, revision:''}))
  requireCheck(collection && collection.revision === base.revision &&
    equal({...full, extensions:base.extensions, references:base.references}, base) &&
    equal(refs(full), refs(base)), 'Keep the process, collection revision and sources aligned.')
  if(lineage(full))requireCheck(equal(inheritedCredits(full),inheritedCredits(base)),
    'Keep inherited credits aligned across both files.')
  requireCheck(collection.cases.every(row => row.expected === matchInvoice(row)) &&
    new Set(collection.cases.map(row => row.expected)).size === 2,
  'Include correct synthetic cases for both match and investigate.')
  verifyPath(full.blueprints[0], collection.assets.workflow.reviewStep)
  return full
}

export function reviewRevision(files: LibraryFiles, previous?: LibraryFiles) {
  const next = checkPair(files)
  if (previous) compareRevision(next, checkPair(previous), false)
}

function lineage(pack:ProcessPack) {
  const primary=pack.processes[0].sourceIds[0]
  const links=pack.references.filter(r=>r.kind==='revision' && r.sourceId===primary)
  requireCheck(links.length<=1,'Keep one revision reference per source.')
  return links[0]?.locator.startsWith('parents/') ? links[0].locator : undefined
}

// Index the trusted base once. Hash the published bytes, never a reserialized
// document. A process-only parent cannot establish collection provenance.
export function libraryReviewer(previous:ReadonlyMap<string,LibraryFiles>) {
  const parents=new Map<string,ProcessPack>()
  const published=new Map<string,ProcessPack>()
  const ids=new Set<string>()
  const graphs=new Set<string>()
  const processes=new Set<string>()
  for (const [slug,files] of previous) {
    const pack=checkPair(files)
    published.set(slug,pack)
    graphs.add(pack.blueprints[0].id)
    processes.add(pack.processes[0].process.id)
    const index=(text:string, source:ProcessPack)=>{
      parents.set('parents/'+createHash('sha256').update(text).digest('hex'),source)
    }
    index(files.blueprint,files.collection ? read(files.blueprint) : pack)
    if(files.collection)index(files.collection,pack)
  }

  return (slug:string,files:LibraryFiles)=>{
    const next=checkPair(files)
    const prior=published.get(slug)
    requireCheck(!ids.has(next.id),'Use a distinct pack identity for each design folder.')
    ids.add(next.id)
    if(prior)return compareRevision(next,prior,false)
    const parent=lineage(next)
    if(!parent){
      requireCheck(!graphs.has(next.blueprints[0].id) && !processes.has(next.processes[0].process.id) &&
        !next.references.some(r=>r.locator.startsWith('parents/')),
      'Identify the published parent of this variant.')
      return
    }
    const original=parents.get(parent)
    requireCheck(original,'Use the exact parent file from the base commit.')
    compareRevision(next,original,true)
  }
}

function inheritedCredits(pack:ProcessPack) {
  const credits=originFor(pack).credits
  const revisions=pack.references.filter(ref=>ref.kind==='revision')
  requireCheck(credits[0]?.parent && pack.sources[0].id===pack.processes[0].sourceIds[0] &&
    new Set(revisions.map(ref=>ref.sourceId)).size===revisions.length,
  'Keep one unambiguous parent and credit history.')
  return credits.slice(1)
}

function compareRevision(next:ProcessPack,prior:ProcessPack,variant:boolean) {
  const oldGraph = prior.blueprints[0]
  const graph = next.blueprints[0]
  if(variant){
    requireCheck(!next.extensions[collectionKey] || prior.extensions[collectionKey],
      'Use the full collection as the parent of this variant.')
    requireCheck(equal(inheritedCredits(next),originFor(prior).credits),
      'Retain the complete parent credits and source history.')
  }else if(lineage(prior) || lineage(next)){
    requireCheck(lineage(next)===lineage(prior) &&
      equal(inheritedCredits(next),inheritedCredits(prior)),
    'Keep the published parent and inherited credits.')
  }
  requireCheck((variant ? next.id !== prior.id : next.id === prior.id) && graph.id === oldGraph.id &&
    next.processes[0].process.id === prior.processes[0].process.id &&
    (!prior.extensions[collectionKey] || next.extensions[collectionKey]?.id === prior.extensions[collectionKey]?.id),
  'Preserve the design identity and any linked collection.')
  requireCheck(equal(next, prior) || next.revision > prior.revision,
    'Increase the revision when changing a published design.')
  for (const source of prior.sources) {
    requireCheck(next.sources.some(s => s.owner === source.owner && s.rights.basis === source.rights.basis &&
      s.artifactId === source.artifactId), 'Preserve existing sources and credit.')
  }
  for (const node of oldGraph.nodes.filter(n => n.kind === 'approval')) {
    const before = paths(oldGraph,node.id).before
    const after = paths(graph,node.id).before
    requireCheck(!before.has(node.id) || after.has(node.id), 'Keep existing approvals reachable.')
    for (const action of oldGraph.nodes.filter(n => n.kind === 'action' && !before.has(n.id))) {
      requireCheck(!after.has(action.id), 'Preserve approval gates for existing actions.')
    }
    requireCheck(graph.nodes.some(n => n.id === node.id && n.kind === 'approval') &&
      equal(approvalRoutes(graph, node.id), approvalRoutes(oldGraph, node.id)),
    'Preserve human approvals and their decision routes.')
  }
}
