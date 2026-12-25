import { expect, it } from 'vitest'
import { checkApprovals } from './approval-regression'
import { getSeedBlueprints } from './seeds'
import type { Blueprint, NodeKind } from './contracts'

function node(id:string,kind:NodeKind) {
  return {id,kind,label:id,description:id,lane:'Manager',evidenceIds:[]}
}
function edge(from:string,to:string) {
  return {id:from+'-'+to,from,to}
}
const shared:Blueprint = {
  ...getSeedBlueprints()[0],
  nodes:[node('start','trigger'),node('review','approval'),node('save','action'),node('finish','end'),node('stop','end')],
  edges:[edge('start','review'),edge('review','save'),edge('review','stop'),edge('save','finish'),edge('save','review')],
}

it('retains a reviewed retry cycle and refuses ambiguous graphs',()=>{
  expect(checkApprovals(shared,structuredClone(shared))).toMatchObject([{issues:[],review:[]}])
  expect(checkApprovals(shared,{...shared,nodes:[...shared.nodes,node('second','trigger')]})).toBeUndefined()
  expect(checkApprovals(shared,{...shared,edges:[...shared.edges,edge('start','other')]})).toBeUndefined()
})

it('catches both deleted approvals and indirect paths around an existing decision',()=>{
  const local = structuredClone(shared)
  local.nodes.push(node('shortcut','rule'))
  local.edges.push(edge('start','shortcut'),edge('shortcut','save'))
  expect(checkApprovals(shared,local)?.[0].issues).toContain('Can bypass approval to reach save.')
  local.nodes = local.nodes.filter(n=>n.id!=='review')
  local.edges = local.edges.filter(e=>e.from!=='review' && e.to!=='review')
  expect(checkApprovals(shared,local)?.[0].issues).toContain('No approval at this step.')
  expect(checkApprovals(shared,shared)?.[0].issues).toEqual([])
})

it('calls out new unreviewed outcomes and changed responsibilities without treating them as proof of bypass',()=>{
  const local = structuredClone(shared)
  local.nodes[1].lane='Controller'
  local.nodes.push(node('alternate','end'))
  local.edges.push(edge('start','alternate'))
  expect(checkApprovals(shared,local)).toMatchObject([{issues:[],review:['Role changed to Controller.','New path without this approval · alternate']}])
  local.nodes[1].lane=' '
  expect(checkApprovals(shared,local)?.[0].issues).toContain('No role assigned.')
})

it('does not require a shared approval on an existing alternate branch',()=>{
  const original = {...shared,edges:[...shared.edges,edge('start','stop')]}
  expect(checkApprovals(original,original)).toMatchObject([{issues:[],review:[]}])
})
