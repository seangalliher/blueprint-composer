import {expect,it} from 'vitest'
import {routeCurve,visiblePins} from './room-projection'

const a={id:'a',x:80,y:80}
it('keeps directional curves for short transfers at any rotation',()=>{
  for(let degrees=0;degrees<360;degrees+=5){
    const r=degrees*Math.PI/180
    for(const length of [17,30,44,45,70,350]){
      const b={id:'b',x:a.x+length*Math.cos(r),y:a.y+length*Math.sin(r)}
      const curve=routeCurve(a,b)!
      const reverse=routeCurve(b,a)!
      expect(curve.d.startsWith('M 80 80 Q ')).toBe(true)
      expect(curve.d.endsWith(b.x+' '+b.y)).toBe(true)
      expect(curve.scale).toBeGreaterThan(0)
      expect(curve.scale).toBeLessThanOrEqual(1)
      expect(Math.cos((curve.angle-reverse.angle)*Math.PI/180)).toBeCloseTo(-1)
      expect(curve.d.split(' Q ')[1].split(' ').slice(0,2)).not.toEqual(reverse.d.split(' Q ')[1].split(' ').slice(0,2))
    }
  }
  expect(routeCurve(a,{...a,id:'b',y:90})).toBeUndefined()
  expect(routeCurve(a,a)).toBeUndefined()
})
it('prioritizes a selected marker and never lets a hidden marker block a third',()=>{
  const b={...a,id:'b',x:135}
  const c={...a,id:'c',x:190}
  const pins=[a,b,c]
  expect(visiblePins(pins)).toEqual([a,c])
  expect(visiblePins(pins,'b')).toEqual([b])
  expect(visiblePins(pins,'c')).toEqual([a,c])
  expect(visiblePins(pins,'missing')).toEqual([a,c])
})
