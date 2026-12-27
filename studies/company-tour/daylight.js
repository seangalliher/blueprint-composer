import * as T from 'three'

// Screen-space contact shading. Reconstruct positions in view space so a
// metre stays a metre in both the orthographic plan and perspective tour.
export function daylight(renderer) {
  const target = new T.WebGLRenderTarget(1, 1, { samples: 4, depthTexture: new T.DepthTexture(1, 1) })
  const size = new T.Vector2()
  const uniforms = {
    colorMap: { value: target.texture },
    depths: { value: target.depthTexture },
    inverseProjection: { value: new T.Matrix4() },
    scale: { value: 1 },
    perspective: { value: false },
  }
  const material = new T.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `varying vec2 coord;
    void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `varying vec2 coord;
    uniform sampler2D colorMap,depths;
    uniform mat4 inverseProjection;
    uniform float scale;
    uniform bool perspective;
    vec3 point(vec2 uv){
      vec4 h=inverseProjection*vec4(uv*2.-1.,texture2D(depths,uv).r*2.-1.,1.);
      return h.xyz/h.w;
    }
    void main(){
      vec4 color=texture2D(colorMap,coord);
      vec3 p=point(coord);
      vec3 n=normalize(cross(dFdx(p),dFdy(p)));
      if(color.a>.99 && p.z > -110.){
        float angle=6.283*fract(dot(gl_FragCoord.xy,vec2(.75487767,.56984029)));
        vec2 dir=vec2(cos(angle),sin(angle));
        float occlusion=0.;
        vec2 radius=vec2(scale)/vec2(textureSize(depths,0))/(perspective?-p.z:1.);
        for(int i=0;i<32;i++){
          dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
          float t=(float(i)+1.)/32.;
          vec3 delta=point(coord+dir*radius*(.035+.85*t*t))-p;
          float d=max(length(delta),.001);
          occlusion+=max(0.,(dot(n,delta)-.009)/d)*(1.-smoothstep(.05,1.1,d));
        }
        color.rgb*=max(.34,1.-occlusion*.102);
      }
      gl_FragColor=vec4(color.rgb/max(.001,color.a),color.a);
      #include <colorspace_fragment>
      gl_FragColor.rgb*=color.a;
    }`,
  })
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material)
  quad.frustumCulled = false
  const lens = new T.Camera()
  return {
    render(scene, camera) {
      renderer.getDrawingBufferSize(size)
      target.setSize(size.x, size.y)
      uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse)
      uniforms.scale.value = camera.projectionMatrix.elements[5] * size.y * 0.5
      uniforms.perspective.value = !!camera.isPerspectiveCamera
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      renderer.render(quad, lens)
    },
    dispose() {
      quad.geometry.dispose()
      material.dispose()
      target.dispose()
    },
  }
}
