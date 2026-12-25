import { expect,it } from 'vitest'
import { designDifferences } from './design-differences'
import { getSeedBlueprints } from './seeds'

const b=getSeedBlueprints().find(x=>x.id==='invoice-exception-triage')!
it('compares actual routes even when a decision keeps the same wording',()=>{
  const copy=structuredClone(b)
  copy.edges.reverse().forEach((e,i)=>e.id='local-'+i)
  expect(designDifferences(b,copy)).toEqual({common:b.nodes.length,changes:[]})
  const approval=b.nodes.find(n=>n.kind==='approval')!
  const [a,c]=copy.edges.filter(e=>e.from===approval.id)
  const dest=a.to
  a.to=c.to
  c.to=dest
  const result=designDifferences(b,copy)
  expect(result.common).toBe(b.nodes.length-1)
  expect(result.changes).toHaveLength(1)
  expect(result.changes[0].step).toBe(approval.id)
  expect(result.changes[0].title).toBe('Routing · '+approval.label)
  expect(result.changes[0].left).not.toEqual(result.changes[0].right)
})
it('keeps separate responsibilities and missing steps visible',()=>{
  const copy=structuredClone(b)
  copy.nodes[0].lane='Local finance'
  copy.nodes[0].description='Check the local receipt'
  copy.nodes.pop()
  const result=designDifferences(b,copy)
  expect(result.changes.map(d=>d.step)).toEqual([b.nodes[0].id,b.nodes[0].id,b.nodes.at(-1)!.id])
  expect(result.changes.map(d=>d.right)).toEqual(['Local finance','Check the local receipt','Step absent'])
})
