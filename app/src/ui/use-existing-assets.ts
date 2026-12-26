import { useEffect,useState } from 'react'
import { assetList,type AssetList } from '../domain/existing-assets'
import { requestJson } from './workbench'

const path='/api/existing-assets'
export function useExistingAssets(sample:boolean) {
  const [items,set]=useState<AssetList>()
  const [failed,fail]=useState(false)
  useEffect(()=>{
    if(sample)return
    const request=new AbortController()
    requestJson(path,{signal:request.signal}).then(result=>{
      const data=assetList.parse(result)
      if(!request.signal.aborted)set(old=>old && old.revision>data.revision?old:data)
    }).catch(()=>{if(!request.signal.aborted)fail(true)})
    return ()=>request.abort()
  },[sample])
  return {items:sample?undefined:items,failed:!sample && failed && !items,update:set}
}
