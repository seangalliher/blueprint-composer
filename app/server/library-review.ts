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
  requireCheck(collection.cases.every(row => row.expected === matchInvoice(row)) &&
    new Set(collection.cases.map(row => row.expected)).size === 2,
  'Include correct synthetic cases for both match and investigate.')
  verifyPath(full.blueprints[0], collection.assets.workflow.reviewStep)
  return full
}

export function reviewRevision(files: LibraryFiles, previous?: LibraryFiles) {
  const next = checkPair(files)
  if (!previous) return
  const prior = checkPair(previous)
  const oldGraph = prior.blueprints[0]
  const graph = next.blueprints[0]
  requireCheck(next.id === prior.id && graph.id === oldGraph.id &&
    next.processes[0].process.id === prior.processes[0].process.id &&
    (!previous.collection || next.extensions[collectionKey]?.id === prior.extensions[collectionKey]?.id),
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
