import {useState,useId,useRef,useEffect} from 'react'
import {ChevronRight,ChevronDown} from 'lucide-react'

import {findItem,type ModelItem} from '../ui/model-item'
export function ModelBranch({node,active,reveal,choose,depth=0,searching=false}:{
  node:ModelItem;active:string;reveal:number;choose:(node:ModelItem)=>void;depth?:number;searching?:boolean
}){
  const id=useId()
  const {icon:Icon,title,key,children}=node
  const contains=!!children && !!findItem(children,active)
  const label=useRef<HTMLButtonElement>(null)
  const selected=active===key
  useEffect(()=>{
    if(selected)label.current?.scrollIntoView({block:'nearest',inline:'nearest'})
  },[selected,reveal])
  // A manual fold lasts until a new selection, including a repeat click in the canvas.
  const [fold,setFold]=useState<{at:string;reveal:number;open:boolean}>()
  const owner=key.startsWith('peer:')
  const expanded=fold?.at===active && fold.reveal===reveal?fold.open:contains || searching || (fold?.open??(key==='company' || (owner && depth===1) || key.startsWith('area:') || key==='processes' || key==='enterprise'))
  const Arrow=expanded?ChevronDown:ChevronRight
  return <div className="model-branch">
    <div className="model-line" style={{paddingInlineStart:Math.min(depth,6)*10}}>
      {children?.length?<button type="button" className="model-arrow" aria-label={(expanded?'Collapse ':'Expand ')+title}
        aria-controls={id} aria-expanded={expanded} onClick={()=>setFold({at:active,reveal,open:!expanded})}><Arrow/></button>:<span/>}
      <button type="button" ref={label} data-model-item={key} aria-current={selected?'true':undefined}
        className={key==='company'?'desk-root':undefined} onClick={()=>choose(node)} onDoubleClick={node.open}
        onKeyDown={e=>{if(node.open && e.key==='Enter'){e.preventDefault();node.open()}}}>
        {Icon && <Icon/>}<span>{title}</span> {node.note && <small>{node.note}</small>}
      </button>
    </div>
    {!!children?.length && <div hidden={!expanded} id={id}>
      {children.map(child=><ModelBranch key={child.key} node={child} active={active} reveal={reveal} choose={choose} depth={depth+1} searching={searching}/>)}
    </div>}
  </div>
}
