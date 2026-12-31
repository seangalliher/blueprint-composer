import type {Anchor} from './company-scene'

// Project in CSS pixels. When endpoints nearly coincide a directed line
// would imply a direction the viewer cannot resolve. Keep the textual path.
export function routeCurve(a:Anchor,b:Anchor){
  const dx=b.x-a.x,dy=b.y-a.y
  const length=Math.hypot(dx,dy)
  if(length<16)return
  const bend=Math.max(.18,28/length)
  const x=a.x+dx/2-dy*bend,y=a.y+dy/2+dx*bend
  return {
    d:['M',a.x,a.y,'Q',x,y,b.x,b.y].join(' '),
    angle:Math.atan2(b.y-y,b.x-x)*180/Math.PI,
    scale:Math.min(1,length/35),
  }
}

export function visiblePins(pins:Anchor[],selected?:string){
  const chosen=pins.find(p=>p.id===selected)
  const kept:Anchor[]=chosen?[chosen]:[]
  for(const pin of pins){
    if(!kept.some(p=>Math.abs(p.x-pin.x)<68 && Math.abs(p.y-pin.y)<40))kept.push(pin)
  }
  // Keep tab order stable when selection changes.
  return pins.filter(p=>kept.includes(p))
}
