import { it, expect } from 'vitest'
import { design, issues, packs } from './company-design'

const { policy, application, technology, foundation } = packs['Core Finance']
const value = { pack:'Core Finance', policy, application, technology, foundation,
  environment:'Dynamics 365', owner:'Controller', country:'US', currency:'USD',
  calendar:'Fiscal', ledger:'Shared', financeAreas:['Record to report'] }

it('requires a nonempty unique catalog subset within Core Finance',()=>{
  expect(design.parse(value)).toEqual(value)
  for (const financeAreas of [undefined,[],['Other'],['Source to pay','Source to pay']])
    expect(design.safeParse({...value,financeAreas}).success).toBe(false)
  expect(design.safeParse({...value,environment:'Independent'}).success).toBe(false)
  expect(design.safeParse({...value,pack:'Acquisition'}).success).toBe(false)
})
it('only requests adoption for the selected paths',()=>{
  const current = {company:{id:'a',name:'A',entity:'ABC',version:1},processes:[],issues:[]}
  const draft = design.parse(value)
  expect(issues(current,draft,false).filter(g=>g.startsWith('Adopt'))).toEqual(['Adopt a process in Record to report.'])
  expect(issues({...current,processes:[{area:'Record to report'}]},draft,false).filter(g=>g.startsWith('Adopt'))).toEqual([])
})
