import * as T from 'three'

// Fixed orthographic view aligns each company with its accessible card.
// The graphic is optional. It contains no controls or unique information.
export function drawCampus(canvas, rows, selected) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  const scene = new T.Scene()
  const width = 7 * rows.length
  const camera = new T.OrthographicCamera(-width / 2, width / 2, width / 6.8, -width / 6.8, 0.1, 90)
  camera.position.set(0, 18, 24)
  camera.lookAt(0, 0.75, 0)
  const cube = new T.BoxGeometry(),
    round = new T.CylinderGeometry(0.5, 0.5, 1, 32)
  const materials = new Map()
  const ink = 0x334859,
    teal = 0x087971,
    glass = 0x77b1c4,
    white = 0xf4f5ef,
    amber = 0xf0ac52
  function part(x, y, z, w, h, d, color, geometry = cube) {
    if (!materials.has(color)) materials.set(color, new T.MeshStandardMaterial({ color }))
    const mesh = new T.Mesh(geometry, materials.get(color))
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    mesh.castShadow = mesh.receiveShadow = true
    scene.add(mesh)
    return mesh
  }
  function dispose() {
    cube.dispose()
    round.dispose()
    for (const m of materials.values()) m.dispose()
    sun.shadow.dispose()
    renderer.dispose()
  }
  const sun = new T.DirectionalLight(0xffedcf, 3.1)
  try {
    sun.position.set(-5, 12, 6)
    sun.castShadow = true
    Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 11, bottom: -11 })
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.normalBias = 0.018
    scene.add(sun, new T.HemisphereLight(0xf8fbff, 0xdce4ea, 1.55))
    renderer.shadowMap.enabled = true
    renderer.setSize(1904, 560, false)
    const peers = rows.filter((r) => r.review)
    if (peers.length > 1) {
      const a = peers[0].x,
        b = peers.at(-1).x
      part((a + b) / 2, 0, -3.52, b - a, 0.08, 0.12, teal)
      for (const { x } of peers) {
        part(x, 0, -2.54, 0.12, 0.08, 2, teal)
        part(x, 0.02, -3.52, 0.38, 0.09, 0.38, teal, round)
      }
      part((a + b) / 2, 0.09, -3.52, 1.35, 0.23, 1.35, ink, round)
      for (const dx of [-0.35, 0, 0.35]) {
        part((a + b) / 2 + dx, 0.39, -3.52, 0.27, 0.42, 0.27, teal, round)
        part((a + b) / 2 + dx, 0.74, -3.52, 0.23, 0.21, 0.23, amber, round)
      }
    }
    for (const { x, id, style } of rows) {
      part(x, -0.24, 0.56, 5.4, 0.31, 4.8, id === selected ? teal : ink)
      part(x, -0.065, 0.56, 5.35, 0.12, 4.76, 0xdce3e4)
      if (style === 'virtual') {
        for (const [dx, z] of [
          [-1.5, 1.5],
          [0, -0.85],
          [1.5, 1.5],
        ]) {
          part(x + dx, 0.14, z, 1.5, 0.28, 1.5, ink, round)
          part(x + dx, 0.32, z, 1.32, 0.1, 1.32, teal, round)
          part(x + dx, 0.7, z, 0.12, 0.74, 0.12, ink)
          part(x + dx, 1.28, z, 1.38, 0.88, 0.13, ink)
          part(x + dx, 1.28, z + 0.071, 1.24, 0.73, 0.02, glass)
          for (let i = 0; i < 3; i++)
            part(x + dx - 0.1, 1.5 - i * 0.18, z + 0.09, 0.77 - i * 0.13, 0.06, 0.025, white)
          if (dx) part(x + dx / 2, 0.06, 0.325, 0.09, 0.09, 2.8, teal).rotation.y = Math.atan2(dx, 2.35)
        }
        continue
      }
      const factory = style === 'factory'
      const group = new T.Group()
      group.position.set(x, 0, 0.3)
      group.rotation.y = factory ? -0.28 : 0.26
      scene.add(group)
      const block = (...args) => group.add(part(...args))
      block(0, 0.77, 0, 3.87, 1.54, 2.38, white)
      block(0, 1.58, 0, 4, 0.11, 2.52, ink)
      block(0, 1.24, 0, 3.91, 0.24, 2.42, teal)
      for (const dx of [-1.36, -0.46, 0.46, 1.36]) {
        block(dx, 0.5, 1.21, 0.72, 1, 0.08, ink)
        for (let i = 0; i < 5; i++)
          block(dx, 0.12 + i * 0.173, 1.26, 0.6, 0.14, 0.04, factory ? glass : 0xbfcbd0)
        block(dx, 0.02, 1.82, 0.05, 0.035, 0.93, white)
      }
      if (factory) {
        for (const dx of [-1.5, -0.8]) {
          block(dx, 1.25, -0.7, 0.43, 2.5, 0.43, ink, round)
          block(dx, 2.4, -0.7, 0.45, 0.18, 0.45, amber, round)
        }
        for (const dx of [0.12, 0.92]) block(dx, 1.71, 0, 0.68, 0.15, 1.72, glass)
      } else {
        for (let i = 0; i < 4; i++)
          for (let j = 0; j < 3; j++)
            block(-1.38 + 0.92 * i, 1.68, -0.78 + j * 0.77, 0.82, 0.09, 0.69, 0x386687)
        for (const dx of [-1.4, 1.4]) block(dx, 0.19, 1.86, 0.44, 0.38, 0.54, amber)
      }
    }
    renderer.render(scene, camera)
    return dispose
  } catch (error) {
    dispose()
    throw error
  }
}
