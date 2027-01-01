import {
  AmbientLight, Box3, DirectionalLight, EdgesGeometry, Group, LineBasicMaterial,
  LineSegments, Mesh, OrthographicCamera, Raycaster, Vector2, Scene, Texture, TextureLoader, Vector3, WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

export function previewFinance(canvas: HTMLCanvasElement, count: number, project:(positions:string[])=>void, ready: (ok:boolean)=>void) {
  const renderer = new WebGLRenderer({canvas,alpha:true,antialias:true})
  const scene = new Scene()
  const camera = new OrthographicCamera(-1,1,1,-1,.1,100)
  const light = new DirectionalLight(undefined,2.25)
  light.position.set(4,9,6)
  scene.add(new AmbientLight(undefined,1.9),light)
  const pairs: { solid: Group; outline: Group }[] = []
  const ink = new LineBasicMaterial({transparent:true,opacity:.46})
  let released=false
  let asset: Group | undefined
  let selected: boolean[] = []
  const bounds: Box3[] = []
  const ray=new Raycaster()
  let frame=0
  const step = 3.55
  const center = (count-1)*step/2+1.45
  function draw() {
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(released || !pairs.length || !w || !h || renderer.getContext().isContextLost()) return
    ink.color.set(getComputedStyle(canvas).color)
    renderer.setPixelRatio(Math.min(devicePixelRatio,2))
    renderer.setSize(w,h,false)
    const half=Math.max(8.4*h/w,7.35)
    camera.top=half
    camera.bottom=-half
    camera.left=-half*w/h
    camera.right=-camera.left
    camera.position.set(-12,center+8,28)
    camera.lookAt(0,center,0)
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
    project(pairs.map((_,i)=>{
      const point=new Vector3(0,i*step+1.4,0).project(camera)
      return ((1-point.y)*50)+'%'
    }))
  }
  function hit(clientX:number,clientY:number){
    const rect=canvas.getBoundingClientRect()
    ray.setFromCamera(new Vector2((clientX-rect.left)/rect.width*2-1,1-(clientY-rect.top)/rect.height*2),camera)
    let nearest=Infinity,index=-1
    bounds.forEach((box,i)=>{
      const point=ray.ray.intersectBox(box,new Vector3())
      if(!point)return
      const distance=point.distanceTo(ray.ray.origin)
      if(distance<nearest){nearest=distance;index=i}
    })
    return index
  }
  function update(next:boolean[]) {
    const added=pairs.filter((_,i)=>next[i] && !selected[i])
    selected=next
    pairs.forEach(({solid,outline},i)=>{
      solid.visible=next[i]
      outline.visible=!next[i]
    })
    cancelAnimationFrame(frame)
    for(const pair of pairs)pair.solid.position.y=pair.outline.position.y
    if(added.length && !matchMedia('(prefers-reduced-motion: reduce)').matches){
      const start=performance.now()
      function settle(now:number){
        const remaining=Math.max(0,1-(now-start)/260)
        for(const pair of added)pair.solid.position.y=pair.outline.position.y+.36*remaining**2
        draw()
        if(remaining>0)frame=requestAnimationFrame(settle)
      }
      settle(start)
    }else draw()
  }
  function release(root:Group) {
    const textures=new Set<Texture>()
    root.traverse(node=>{
      if(!(node instanceof Mesh))return
      node.geometry.dispose()
      for(const material of [node.material].flat()){
        for(const value of Object.values(material))if(value instanceof Texture)textures.add(value)
        material.dispose()
      }
    })
    for(const texture of textures)texture.dispose()
  }
  const loader=new GLTFLoader()
  loader.register(parser=>{
    parser.textureLoader=new TextureLoader()
    return {name:'FinanceInteriors'}
  })
  loader.loadAsync(new URL('./summit.glb',import.meta.url).href).then(({scene:root})=>{
    if(released)return release(root)
    asset=root
    const office=root.getObjectByName('Storey1')
    const base=root.getObjectByName('Landscape')
    if(!office || !base)throw Error('Missing office')
    scene.add(base.clone())
    // Use the same office geometry for all planned areas. No factory or example agents.
    const model=new Group()
    for(const part of office.children){
      if(!/^(Mechanical|Digital)/.test(part.name))model.add(part.clone())
    }
    model.updateMatrixWorld(true)
    const wire=new Group()
    model.traverse(node=>{
      if(!(node instanceof Mesh))return
      const lines=new LineSegments(new EdgesGeometry(node.geometry,42),ink)
      lines.applyMatrix4(node.matrixWorld)
      wire.add(lines)
    })
    const offset=-new Box3().setFromObject(model).min.y
    for(let i=0;i<count;i++){
      const solid=model.clone(),outline=wire.clone()
      solid.position.y=outline.position.y=i*step+offset
      bounds.push(new Box3().setFromObject(solid))
      pairs.push({solid,outline})
      scene.add(solid,outline)
    }
    update(selected)
    ready(true)
  }).catch(()=>{if(!released)ready(false)})
  const resize=new ResizeObserver(draw)
  resize.observe(canvas)
  const theme=new MutationObserver(draw)
  theme.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']})
  return {update,hit,dispose(){
    released=true
    cancelAnimationFrame(frame)
    resize.disconnect()
    theme.disconnect()
    if(asset)release(asset)
    pairs[0]?.outline.traverse(n=>{if(n instanceof LineSegments)n.geometry.dispose()})
    ink.dispose()
    renderer.dispose()
  }}
}
