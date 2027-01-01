import {useState,useId} from 'react'
import {ChevronRight,ChevronDown} from 'lucide-react'

import {findItem,type ModelItem} from '../ui/model-item'
export function ModelBranch({node,active,choose,depth=0,searching=false}:{
  node:ModelItem;active:string;choose:(node:ModelItem)=>void;depth?:number;searching?:boolean
}){
  const id=useId()
  const {icon:Icon,title,key,children}=node
  const contains=!!children && !!findItem(children,active)
  const [fold,setFold]=useState<{at:string;open:boolean}>()
  const expanded=fold?.at===active?fold.open:contains || searching || (fold?.open??(key.startsWith('area:') || key==='processes' || key==='enterprise'))
  const Arrow=expanded?ChevronDown:ChevronRight
  return <div className="model-branch">
    <div className="model-line" style={{paddingInlineStart:depth*10}}>
      {children?.length?<button type="button" className="model-arrow" aria-label={(expanded?'Collapse ':'Expand ')+title}
        aria-controls={id} aria-expanded={expanded} onClick={()=>setFold({at:active,open:!expanded})}><Arrow/></button>:<span/>}
      <button type="button" data-model-item={key} aria-current={active===key?'true':undefined}
        className={key==='company'?'desk-root':undefined} onClick={()=>choose(node)}>
        {Icon && <Icon/>}<span>{title}</span> {node.note && <small>{node.note}</small>}
      </button>
    </div>
    {!!children?.length && <div hidden={!expanded} id={id}>
      {children.map(child=><ModelBranch key={child.key} node={child} active={active} choose={choose} depth={depth+1} searching={searching}/>)}
    </div>}
  </div>
}
