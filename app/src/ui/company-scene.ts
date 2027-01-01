import {
  AmbientLight, BoxGeometry, Color, EdgesGeometry, LineBasicMaterial, LineSegments, DirectionalLight, InstancedMesh, Matrix4, MeshStandardMaterial,
  OrthographicCamera, Raycaster, Scene, SphereGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three'
import { Box3, DoubleSide, Group, Mesh, Texture, TextureLoader, type Material } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { roomCenters, type Floor } from './company-floors'

export type Anchor={id:string;x:number;y:number}
type Part = { position:Vector3; size:Vector3; color:Color; id?:string }
export function createScene(canvas:HTMLCanvasElement, choose:(id:string)=>void, hint:(text:string)=>void, showFloors:(ready:boolean)=>void, project:(points:Anchor[])=>void,
  initialAngle:number|undefined,turned:(angle:number)=>void) {
  const renderer=new WebGLRenderer({canvas,antialias:true,alpha:true})
  const scene=new Scene()
  const camera=new OrthographicCamera(-1,1,1,-1,.1,150)
  const sun=new DirectionalLight(undefined,2.3)
  sun.position.set(3,8,5)
  scene.add(new AmbientLight(undefined,1.65),sun)
  const material=new MeshStandardMaterial({roughness:.78})
  const cube=new BoxGeometry(),ball=new SphereGeometry(.5,18,12)
  const ray=new Raycaster()
  const batches=new Map<InstancedMesh,Part[]>()
  const anchors=new Map<string,Vector3>()
  const names=new Map<string,string>()
  let angle=initialAngle??-.39, span=1, height=1, elevation=14
  const outline=new Group()
  const wireMaterial=new LineBasicMaterial({transparent:true,opacity:.42})
  const garden=new Group()
  function draw(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w || !h || renderer.getContext().isContextLost()) return
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,2))
    renderer.setSize(w,h,false)
    const half=Math.max(span*h/w,height)*.54
    camera.top=half
    camera.bottom=-half
    camera.right=half*w/h
    camera.left=-camera.right
    camera.position.set(Math.sin(angle)*32,elevation,Math.cos(angle)*32)
    camera.lookAt(0,0,0)
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
    project(Array.from(anchors,([id,pos])=>{
      const p=pos.clone().project(camera)
      return {id,x:(1+p.x)*w/2,y:(1-p.y)*h/2}
    }))
  }
  const building=new Group()
  scene.add(building)
  const interiors:Group[]=[]
  let asset:Group|undefined, requested=false, disposed=false
  let latest:{floors:Floor[];separate:boolean;selected?:string}|undefined
  function release(root:Group){
    const materials=new Set<Material>()
    const textures=new Set<Texture>()
    root.traverse(node=>{
      if(!(node instanceof Mesh))return
      node.geometry.dispose()
      for(const m of [node.material].flat())materials.add(m)
    })
    for(const m of materials){
      for(const v of Object.values(m))if(v instanceof Texture)textures.add(v)
      m.dispose()
    }
    for(const t of textures){t.dispose();if(t.image instanceof ImageBitmap)t.image.close()}
  }
  function load(){
    requested=true
    // Load embedded textures as images under the desktop app's existing img-src policy.
    const loader=new GLTFLoader()
    loader.register(parser=>{
      parser.textureLoader=new TextureLoader()
      return {name:'CompanyInteriors'}
    })
    loader.loadAsync(new URL('./summit.glb',import.meta.url).href).then(({scene:root})=>{
      if(disposed || ![0,1,2].every(i=>root.getObjectByName('Storey'+i)))return release(root)
      asset=root
      root.traverse(node=>{
        if(!(node instanceof Mesh))return
        // Cut away the ceiling in the bundled storeys, including its hit surface.
        const geometry=node.geometry
        const index=geometry.index, pos=geometry.attributes.position
        if(index && geometry.boundingBox?.max.y>2.9){
          const faces=[]
          for(let i=0;i<index.count;i+=3){
            const a=index.getX(i), b=index.getX(i+1), c=index.getX(i+2)
            if(Math.min(pos.getY(a),pos.getY(b),pos.getY(c))<2.9)faces.push(a,b,c)
          }
          geometry.setIndex(faces)
        }
        if(node.material.transparent)node.material.depthWrite=false
        if(node.name.startsWith('Glass'))node.material.side=DoubleSide
      })
      const landscape=root.getObjectByName('Landscape')
      if(landscape){
        garden.add(landscape.clone())
        garden.scale.setScalar(.325)
      }
      for(const kind of [0,1,2]){
        const interior=new Group()
        const source=root.getObjectByName('Storey'+kind)!.clone()
        source.children.filter(n=>/^(Mechanical|Digital)/.test(n.name)).forEach(n=>source.remove(n))
        const bounds=new Box3().setFromObject(source)
        const center=bounds.getCenter(new Vector3())
        source.position.sub(center.setY(bounds.min.y))
        interior.add(source)
        interior.scale.setScalar(.314)
        if(kind===1){
          interior.updateMatrixWorld(true)
          interior.traverse(node=>{
            if(!(node instanceof Mesh))return
            const lines=new LineSegments(new EdgesGeometry(node.geometry,42),wireMaterial)
            lines.applyMatrix4(node.matrixWorld)
            outline.add(lines)
          })
        }
        interiors.push(interior)
      }
      if(latest)update(latest.floors,latest.selected,latest.separate)
    }).catch(()=>{ /* The interactive room model remains usable offline. */ })
  }
  function clear(){
    building.clear()
    if(!disposed)hint('')
    for(const mesh of batches.keys()){scene.remove(mesh);mesh.dispose()}
    batches.clear()
    names.clear()
    anchors.clear()
  }
  function update(floors:Floor[],selected:string|undefined,separate:boolean) {
    clear()
    latest={floors,selected,separate}
    if(!requested)load()
    const furnished=interiors.length===3
    showFloors(furnished)
    canvas.dataset.interiors=furnished?'summit':'rooms'
    const css=getComputedStyle(canvas)
    const token=(name:string)=>new Color(css.getPropertyValue('--pbc-'+name).trim())
    const shell=token('border'),paper=token('surface'),steel=token('border-strong'),ink=token('text')
    const teal=token('link'),gold=token('mark'),glass=token('wire'),green=token('mint')
    const dark=token('drawing'),leaf=token('success'),frame=token('rail-ink')
    const boxes:Part[]=[],spheres:Part[]=[]
    const columns=Math.min(3,Math.max(1,...floors.map(f=>f.rooms.length)))
    const rows=floors.some(f=>f.rooms.length>3)?2:1
    const width=columns*3.8,depth=rows*3
    span=Math.hypot(width,depth)+.9
    // Keep the plan legible from above when inspecting a second row of rooms.
    const assembled=furnished && !separate && rows===1
    canvas.dataset.layout=assembled?'assembled':'separated'
    const pitch=assembled?1.29:span*.405+1.75
    elevation=assembled?7:14
    height=assembled?pitch*floors.length+span*.22+.35:pitch*floors.length
    if(assembled){
      wireMaterial.color.copy(teal)
      if(columns===1){
        garden.position.y=-(floors.length-1)*pitch/2-.79
        building.add(garden)
      }
    }
    for(const [i,floor] of floors.entries()){
      const y=(i-(floors.length-1)/2)*pitch-.6
      function put(x:number,dy:number,z:number,w:number,h:number,d:number,color:Color,id?:string,round=false) {
        const list=round?spheres:boxes
        list.push({position:new Vector3(x,y+dy,z),size:new Vector3(w,h,d),color,id})
      }
      if(assembled){
        put(0,-.115,0,width+.12,.15,2.54,steel)
        put(0,-.026,0,width+.14,.03,2.56,paper)
        put(0,-.1,1.28,width+.1,.035,.04,green)
        if(!floor.rooms.length){
          // An unoccupied plan must never intercept a process selection.
          const floorPlan=outline.clone()
          floorPlan.position.y=y
          floorPlan.traverse(node=>{node.raycast=()=>{}})
          building.add(floorPlan)
        }
      }else{
        put(0,-.19,0,width+.38,.26,depth+.38,steel)
        put(0,-.055,0,width+.4,.08,depth+.4,paper)
        put(0,-.15,depth/2+.2,width+.28,.05,.05,green)
        for(const x of [-1,1])for(const z of [-1,1]){
          put(x*(width/2+.1),.64,z*(depth/2+.1),.12,1.4,.12,steel)
        }
      }
      const kind=/manufactur|production|warehouse|^operations$|inventory|plan to produce|source to stock/i.test(floor.name)?0:
        /leadership|strategy|governance/i.test(floor.name)?2:1
      roomCenters(floor).forEach(({room,x,z})=>{
        const id=room.matched?room.id:undefined
        const selectedRoom=id!==undefined && id===selected
        if(id)anchors.set(id,new Vector3(x,y+(assembled?.58:1.39),z))
        if(id) names.set(id,'Floor '+floor.level+' · '+floor.name+' / Room '+room.number+' · '+room.name)
        const base=selectedRoom?teal:id?paper:shell
        const detail=selectedRoom?gold:teal
        const part=(dx:number,dy:number,dz:number,w:number,h:number,d:number,c:Color,round=false)=>
          put(x+dx,dy,z+dz,w,h,d,c,id,round)
        part(0,.03,0,3.76,.08,assembled?2.49:2.96,base)
        if(!id) return
        if(furnished){
          const interior=interiors[kind].clone()
          interior.position.set(x,y+.08,z)
          interior.traverse(n=>{n.userData.roomId=id})
          building.add(interior)
          part(0,.11,assembled?1.23:1.42,3.7,selectedRoom?.13:.07,.08,detail)
          return
        }
        // Glazed perimeter, partitions and an open aisle at the front.
        part(0,.28,-1.43,3.74,.42,.08,shell)
        part(0,1.4,-1.43,3.74,.1,.08,steel)
        for(const post of [-1.79,-.59,.59,1.79])part(post,.91,-1.43,.055,.99,.07,steel)
        for(let k=-1;k<=1;k++) part(k*1.18,.91,-1.43,1.12,.87,.04,glass)
        part(-1.83,.54,-.45,.09,1,2,shell)
        part(0,.1,1.42,3.7,.08,.08,detail)
        for(const leg of [-1.32,.28])part(leg,.38,-.34,.095,.64,.65,steel)
        part(-.52,.72,-.34,1.86,.09,.83,gold)
        part(-.52,.93,-.55,.08,.32,.08,dark)
        part(-.52,1.16,-.55,.8,.42,.08,dark)
        part(-.52,1.16,-.5,.71,.33,.04,glass)
        for(let k=0;k<5;k++){
          const line=[.1,.06,.18,.12,.24][k]
          part(-.77+k*.12,1.02+line/2,-.47,.075,line,.02,dark)
        }
        part(-.52,.78,-.12,.52,.035,.16,steel)
        part(-.52,.34,.47,.12,.5,.12,steel)
        part(-.52,.46,.47,.56,.09,.5,dark)
        part(-.52,.7,.73,.56,.48,.1,dark)
        part(-.52,.82,.4,.47,.64,.38,steel,true)
        part(-.52,1.28,.4,.36,.43,.37,gold,true)
        part(-.52,1.4,.42,.39,.26,.4,dark,true)
        for(const sign of [-1,1]){
          part(-.52+sign*.26,.89,.18,.14,.14,.47,steel)
          part(-.52+sign*.26,.89,-.05,.12,.12,.14,gold,true)
        }
        part(-1.49,.27,.96,.36,.38,.36,frame)
        for(const sign of [-1,0,1]){
          part(-1.49+sign*.12,.63,.96,.13,.58-Math.abs(sign)*.16,.17,leaf,true)
        }
        if(room.links){
          part(1.19,.69,-.87,.74,1.24,.65,ink)
          for(let k=0;k<4;k++)part(1.19,.31+k*.26,-.53,.56,.065,.04,green)
        }
        if(room.agents){
          part(1,.18,.39,.84,.2,.84,steel)
          part(1,.32,.39,.72,.08,.72,green)
          part(1,.66,.39,.46,.46,.46,frame,true)
          part(1,1.04,.39,.63,.45,.44,frame)
          part(1,1.04,.63,.55,.33,.06,dark)
          part(1,1.34,.39,.035,.18,.035,dark)
          part(1,1.45,.39,.1,.1,.1,green,true)
          for(const sign of [-1,1]){
            part(1+sign*.11,1.04,.67,.065,.13,.03,green)
            part(1+sign*.29,.69,.4,.12,.24,.15,frame,true)
          }
        }
      })
    }
    for(const parts of [boxes,spheres]){
      if(!parts.length) continue
      const mesh=new InstancedMesh(parts===boxes?cube:ball,material,parts.length)
      parts.forEach(({position,size,color},i)=>{
        mesh.setMatrixAt(i,new Matrix4().makeScale(size.x,size.y,size.z).setPosition(position))
        mesh.setColorAt(i,color)
      })
      batches.set(mesh,parts)
      scene.add(mesh)
    }
    draw()
  }
  function pick(e:PointerEvent){
    const rect=canvas.getBoundingClientRect()
    ray.setFromCamera(new Vector2((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height),camera)
    const hit=ray.intersectObjects([building,...batches.keys()],true)[0]
    if(!hit)return
    if(hit.object instanceof InstancedMesh)return batches.get(hit.object)?.[hit.instanceId!]?.id
    return hit.object.userData.roomId as string|undefined
  }
  let drag:{x:number;y:number;angle:number;pointer:number;moved:boolean}|undefined
  canvas.onpointerdown=e=>{
    if(e.button!==0 || drag)return
    drag={x:e.clientX,y:e.clientY,angle,pointer:e.pointerId,moved:false}
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove=e=>{
    if(!drag){
      const id=pick(e)
      hint(id?names.get(id)??'':'')
      canvas.style.cursor=id?'pointer':'grab'
    }else if(e.pointerId===drag.pointer && (drag.moved || Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>5)){
      drag.moved=true
      angle=drag.angle-(e.clientX-drag.x)*.012
      turned(angle)
      draw()
    }
  }
  canvas.onpointerup=e=>{
    if(drag?.pointer!==e.pointerId)return
    const hit=!drag.moved && pick(e)
    drag=undefined
    if(hit)choose(hit)
  }
  canvas.onlostpointercapture=()=>{drag=undefined}
  canvas.onpointerleave=()=>hint('')
  const observer=new ResizeObserver(draw)
  observer.observe(canvas)
  return {update,rotate(){angle+=Math.PI/2;turned(angle);draw()},dispose(){
    disposed=true
    if(asset)release(asset)
    outline.traverse(n=>{if(n instanceof LineSegments)n.geometry.dispose()})
    wireMaterial.dispose()
    observer.disconnect()
    canvas.onpointerdown=canvas.onpointermove=canvas.onpointerup=canvas.onlostpointercapture=canvas.onpointerleave=null
    clear()
    material.dispose()
    cube.dispose()
    ball.dispose()
    renderer.dispose()
  }}
}
