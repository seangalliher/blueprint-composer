import { expect,it } from 'vitest'
import { initialProcessCatalog } from './process-catalog'
import { getSeedBlueprints } from './seeds'
import { reportedDesign } from './reported-design'

function setup(){
  const blueprint=structuredClone(getSeedBlueprints().find(b=>b.id==='invoice-exception-triage')!)
  const process=initialProcessCatalog([blueprint])[0]
  const stamp='2026-01-01T00:00:00Z'
  process.workflows=[{name:'Review',verification:'user-linked',lifecycle:'draft',linkedAt:stamp,blueprintVersion:1,
    url:'https://copilotstudio.microsoft.com/environments/'+crypto.randomUUID()+'/flows/'+crypto.randomUUID()}]
  return {process,blueprint,processSaved:stamp,blueprintSaved:stamp}
}

it('compares paths and step roles without exposing agent instructions or workflow addresses',()=>{
  const prior=setup(),next=structuredClone(prior)
  const b=next.blueprint
  b.version++
  b.nodes[0].lane='New reviewer'
  b.nodes[0].label='New label'
  b.nodes[1].instructions='Private prompt'
  b.edges[0].label='New path'
  next.process.workflows[0].url=setup().process.workflows[0].url
  const result=reportedDesign(prior,next)
  expect(result.rows[0].changes).toEqual(expect.arrayContaining(['Role changed','Renamed']))
  expect(result.rows[1].changes).toContain('Step details changed')
  expect(result.rows.flatMap(r=>r.changes)).toContain('Routing changed')
  expect(result.links).toEqual(['Removed link · Review','Added link · Review'])
  expect(JSON.stringify(result)).not.toMatch(/Private prompt|copilotstudio|environmentId/)
  b.id='replacement'
  expect(reportedDesign(prior,next).paired).toBe(false)
})
it('handles single-sided gaps, reordered steps, new steps and a broken endpoint',()=>{
  const prior=setup(),next=structuredClone(prior)
  expect(reportedDesign(prior).rows.every(r=>!r.after&&!r.changes.length)).toBe(true)
  next.blueprint.nodes.reverse()
  next.blueprint.edges.reverse()
  expect(reportedDesign(prior,next).rows.flatMap(r=>r.changes)).toEqual([])
  next.blueprint.nodes.push({...next.blueprint.nodes[0],id:'added'})
  expect(reportedDesign(prior,next).rows.at(-1)?.changes).toEqual(['Added'])
  expect(reportedDesign(next,prior).rows.at(-1)?.changes).toEqual(['Removed'])
  next.blueprint.edges[0].to='missing'
  expect(()=>reportedDesign(prior,next)).toThrow()
})
