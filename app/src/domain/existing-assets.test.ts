import { expect,it } from 'vitest'
import { directions, relatedHandoffs, handoffDescription, validUse, reviewAsset, type AssetList, type AssetUse } from './existing-assets'

const use:AssetUse={
  id:'one',company:'north',companyVersion:1,process:'p',processVersion:2,
  blueprint:'b',blueprintVersion:1,owner:'Buyer',responsibility:'Handle exceptions',goal:'Fewer late orders',
}
it('keeps like-named linked workflows and companies separate across owner descriptions',()=>{
  const linkedAt='2026-01-01T00:00:00Z'
  const workflows=[1,2].map(i=>({linkedAt,name:'Review',blueprintVersion:1,lifecycle:'draft' as const,
    verification:'user-linked' as const,url:'https://copilotstudio.microsoft.com/environments/00000000-0000-4000-8000-000000000001/flows/00000000-0000-4000-8000-00000000000'+i}))
  const caller={...use,handoff:{index:1,linkedAt,direction:'agent-starts' as const}}
  const task={...use,id:'task',handoff:{index:1,linkedAt,direction:'starts-task' as const}}
  const list:AssetList={revision:2,items:[{kind:'Cowork task',id:'ref',technicalOwner:'AP',provider:'Owner',name:'Brief',environment:'Demo',
    uses:[task,{...task,id:'elsewhere',company:'South'},{...task,id:'previous',processVersion:1},
      {...task,id:'similar',handoff:{...task.handoff,index:0}}]}]}
  expect(relatedHandoffs(list,caller,()=>true)).toEqual([{id:'ref',use:'task',name:'Brief',role:'Workflow starts Cowork task',
    direction:'starts-task',owner:'Buyer',step:undefined}])
  expect(relatedHandoffs(list,caller,()=>false)).toEqual([])
  const additional={...task,id:'second',step:'explain',owner:'Controller'}
  list.items[0].uses.push(additional)
  expect(relatedHandoffs(list,caller,u=>u.step==='explain')).toMatchObject([{use:'second',owner:'Controller'}])
  expect(handoffDescription(caller,workflows)).toBe('Agent starts workflow · Review · Link 2')
  const company={id:'north',version:1},blueprint={id:'b',version:1,nodes:[]}
  const process={id:'p',version:2,blueprintId:'b',workflows}
  expect(validUse(caller,company,process,blueprint)).toBe(true)
  expect(validUse(caller,company,{...process,version:3},blueprint)).toBe(false)
  const scheduled={...workflows[1],context:{trigger:'schedule' as const}}
  expect(directions('Agent',scheduled)).toEqual(['calls-agent'])
  expect(validUse(caller,company,{...process,workflows:[workflows[0],scheduled]},blueprint)).toBe(false)
  expect(directions('Skill',scheduled)).toEqual([])
})

it('counts an asset once by current company and keeps stale links out of coverage',()=>{
  const item={technicalOwner:'Operations',uses:[use,{...use,id:'two',step:'receive'},
    {...use,id:'three',company:'south',owner:'TBD'}]}
  expect(reviewAsset(item,u=>u.company==='south'?'outdated':'missing')).toEqual(['Missing process target','Outdated link'])
  expect(reviewAsset(item,()=>'target')).toEqual(['Check responsibility','Used across companies'])
})
it('separates absent links and explicit gaps from confirmed ownership',()=>{
  expect(reviewAsset({technicalOwner:' Unassigned ',uses:[]},()=>'target')).toEqual(['Unassigned','Check responsibility'])
  expect(reviewAsset({technicalOwner:'Pending orders team',uses:[use]},()=>'target')).toEqual([])
  expect(reviewAsset({technicalOwner:'IT',uses:[{...use,responsibility:'?'}]},()=>'target')).toEqual(['Check responsibility'])
})
