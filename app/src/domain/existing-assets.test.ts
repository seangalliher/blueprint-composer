import { expect,it } from 'vitest'
import { reviewAsset, type AssetUse } from './existing-assets'

const use:AssetUse={
  id:'one',company:'north',companyVersion:1,process:'p',processVersion:2,
  blueprint:'b',blueprintVersion:1,owner:'Buyer',responsibility:'Handle exceptions',goal:'Fewer late orders',
}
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
