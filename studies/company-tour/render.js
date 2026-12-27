import { daylight } from './daylight.js'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

export function mount(canvas, virtual, choose, map) {
  const stage = canvas.parentElement
  const scene = new T.Scene(),
    overview = new T.OrthographicCamera(-10, 10, 10, -10, 0.1, 120),
    detail = new T.PerspectiveCamera(43, 1, 0.06, 120)
  let cam = overview
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  renderer.shadowMap.enabled = true
  const controls = new OrbitControls(cam, canvas)
  controls.enablePan = false
  controls.minPolarAngle = 0.2
  controls.maxPolarAngle = 1.43
  controls.minZoom = 0.65
  controls.maxZoom = 2.8
  const materials = new Map(),
    groups = []
  const envelope = new T.Group()
  scene.add(envelope)
  let g, analyst, advisor, extraReceipt
  function zone() {
    g = new T.Group()
    scene.add(g)
    groups.push(g)
  }
  function part(geom, c, x, y, z, rot = 0) {
    if (!materials.has(c)) materials.set(c, new T.MeshStandardMaterial({ color: c, roughness: 0.78 }))
    const m = new T.Mesh(geom, materials.get(c))
    m.position.set(x, y, z)
    m.rotation.y = rot
    m.castShadow = true
    m.receiveShadow = true
    g.add(m)
    return m
  }
  const site = !map && !virtual
  const shading = site && renderer.capabilities.maxSamples >= 4 ? daylight(renderer) : null
  const box = (x, y, z, w, h, d, c, r) =>
      part(
        site && Math.min(w, h, d) > 0.08
          ? new RoundedBoxGeometry(w, h, d, 1, Math.min(0.016, w * 0.1, h * 0.15, d * 0.1))
          : new T.BoxGeometry(w, h, d),
        c,
        x,
        y,
        z,
        r,
      ),
    cyl = (x, y, z, r, h, c, top = r) => part(new T.CylinderGeometry(top, r, h, 16), c, x, y, z)
  const white = 0xfaf9f4,
    wall = 0xe6eae8,
    steel = 0x4f6977,
    ink = 0x243d4c,
    wood = 0xc99862,
    pine = 0x007a71,
    sky = 0x5190bb,
    orange = 0xf1a731

  if (map) {
    zone()
    for (const {
      kind,
      change,
      point: [x, , z],
    } of map.route) {
      zone()
      cyl(x, 0, z, 1.28, 0.16, change ? (change === 'Added' ? pine : orange) : steel)
      cyl(x, 0.1, z, 1.23, 0.07, white)
      if (kind === 'agent') part(new T.OctahedronGeometry(0.69), pine, x, 0.96, z)
      else if (kind === 'decision') box(x, 0.69, z, 1, 0.91, 1, orange, Math.PI / 4)
      else if (kind === 'approval') {
        for (const d of [-0.38, 0.38]) {
          cyl(x + d, 0.52, z, 0.28, 0.76, d < 0 ? ink : pine)
          part(new T.SphereGeometry(0.26), wood, x + d, 1.2, z)
        }
      } else if (kind === 'end' || kind === 'trigger') {
        cyl(x, 0.4, z, 0.68, 0.45, kind === 'end' ? ink : pine)
        cyl(x, 0.67, z, 0.48, 0.12, white)
      } else for (let j = 0; j < 3; j++) box(x, 0.31 + j * 0.24, z, 1.26, 0.19, 0.9, j === 2 ? sky : white)
    }
  } else if (virtual) {
    // Logical capabilities on independent platforms. No implied offices or sites.
    zone()
    for (const [i, [x, z]] of [
      [-6, 1.35],
      [-1.85, 0.4],
      [1.16, 1],
      [4.32, 3.91],
      [4.54, -3.43],
    ].entries()) {
      zone()
      cyl(x, 0, z, 1.35, 0.16, steel)
      cyl(x, 0.1, z, 1.29, 0.07, white)
      if (i === 0) {
        for (let j = 0; j < 3; j++) box(x, 0.22 + j * 0.16, z, 1.3, 0.12, 1, j === 2 ? sky : white)
      }
      if (i === 1) part(new T.OctahedronGeometry(0.75), pine, x, 1, z)
      if (i === 2) {
        for (let j = 0; j < 3; j++) cyl(x, 0.32 + j * 0.33, z, 0.65, 0.25, j === 2 ? sky : white)
      }
      if (i === 3) {
        for (const d of [-0.45, 0.45]) {
          cyl(x + d, 0.61, z, 0.33, 0.93, d < 0 ? ink : pine)
          part(new T.SphereGeometry(0.3), wood, x + d, 1.44, z)
        }
      }
      if (i === 4)
        for (let j = 0; j < 4; j++)
          box(x - 0.76 + j * 0.5, 0.39 + 0.2 * j, z, 0.39, 0.5 + j * 0.4, 0.45, j === 3 ? orange : pine)
    }
  } else {
    zone()
    // Procedural grain and window reflections keep the study self-contained.
    function finish(id, paint, roughness) {
      const tile = document.createElement('canvas')
      tile.width = tile.height = 256
      paint(tile.getContext('2d'))
      const texture = new T.CanvasTexture(tile)
      texture.colorSpace = T.SRGBColorSpace
      materials.set(id, new T.MeshStandardMaterial({ map: texture, roughness }))
    }
    // Seeded multi-scale grain keeps surfaces stable while orbiting.
    function surface(id, colour, strength, tiles, roughness) {
      finish(
        id,
        (ctx) => {
          ctx.fillStyle = colour
          ctx.fillRect(0, 0, 256, 256)
          let seed = id
          for (let size = 64; size >= 1; size /= 2) {
            for (let y = 0; y < 256; y += size)
              for (let x = 0; x < 256; x += size) {
                seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
                ctx.fillStyle = seed & 0x80000000 ? '#fff' : '#000'
                ctx.globalAlpha = (strength * ((seed / 2147483648) % 1)) / Math.sqrt(size)
                ctx.fillRect(x, y, size, size)
              }
          }
        },
        roughness,
      )
      const material = materials.get(id)
      const texture = material.map
      texture.wrapS = texture.wrapT = T.RepeatWrapping
      texture.repeat.set(...tiles)
      texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
      material.bumpMap = texture
      material.bumpScale = 0.002
    }
    surface(0xf5f6f2, '#a8aca9', 0.17, [5, 3], 0.55)
    surface(0xd3a26e, '#bb8550', 0.11, [1, 1], 0.93)
    surface(wall, '#dadad3', 0.08, [3, 2], 0.88)
    surface(0xb9c9d2, '#9aaab3', 0.06, [1, 3], 0.43)
    materials.set(steel, new T.MeshStandardMaterial({ color: 0x435765, metalness: 0.32, roughness: 0.39 }))
    finish(
      wood,
      (ctx) => {
        ctx.fillStyle = '#cf9b65'
        ctx.fillRect(0, 0, 256, 256)
        for (let i = 0; i < 320; i++) {
          ctx.fillStyle = i % 2 ? '#622d0d24' : '#ffe3b529'
          ctx.fillRect(135 * Math.sin(i * 43), (i * 53) % 256, 192, 1.6)
        }
      },
      0.48,
    )
    finish(
      0xa4c9d3,
      (ctx) => {
        const sky = ctx.createLinearGradient(0, 0, 74, 256)
        for (const [at, c] of [
          [0, '#5686a2'],
          [0.43, '#c6ebf4'],
          [0.44, '#efffff'],
          [0.65, '#bed9e5'],
          [1, '#779ba8'],
        ])
          sky.addColorStop(at, c)
        ctx.fillStyle = sky
        ctx.fillRect(0, 0, 256, 256)
      },
      0.23,
    )
    box(0, -0.34, 0, 17.3, 0.33, 10.3, ink)
    box(0, -0.09, 0, 17.5, 0.2, 10.5, 0xf5f6f2)
    for (let i = -8; i <= 8; i++) box(i, 0.011, 0, 0.006, 0.005, 10.45, 0x6b716d)
    for (let i = -5; i <= 5; i++) box(0, 0.011, i, 17.4, 0.005, 0.006, 0x6b716d)
    for (const x of [-8.55, 8.55]) {
      box(x, 0.62, -0.5, 0.19, 1.23, 9, wall)
      box(x, 1.25, -0.5, 0.21, 0.05, 9, steel)
    }
    box(0, 1.1, -5, 17.3, 2.2, 0.2, wall)
    for (let x = -8; x <= 8; x += 2) {
      box(x, 1.14, -4.86, 0.095, 2.3, 0.15, steel)
      if (x < 8) {
        box(x + 1, 1.36, -4.86, 1.88, 1.51, 0.04, 0xa4c9d3)
        box(x + 1, 1.36, -4.82, 0.034, 1.52, 0.042, steel)
        box(x + 1, 0.59, -4.8, 1.92, 0.06, 0.18, white)
        box(x + 1, 1.82, -4.82, 1.9, 0.034, 0.042, steel)
      }
    }
    function plant(x, z, y = 0) {
      cyl(x, y + 0.2, z, 0.19, 0.36, white, 0.25)
      cyl(x, y + 0.39, z, 0.215, 0.03, ink)
      for (let j = 0; j < 7; j++) {
        let a = j * 2.4
        let leaf = part(
          new T.IcosahedronGeometry(1, 0),
          j % 2 ? 0x408c67 : 0x86b869,
          x + 0.13 * Math.cos(a),
          y + 0.64 + j * 0.035,
          z + 0.13 * Math.sin(a),
        )
        leaf.scale.set(0.14, 0.36, 0.12)
        leaf.rotation.z = Math.cos(a) * 0.53
      }
    }
    function person(x, z, c, y = 0, r = 0) {
      const a = new T.Group()
      g.add(a)
      let old = g
      g = a
      a.position.set(x, y, z)
      a.rotation.y = r
      for (let s of [-1, 1]) {
        part(new T.CapsuleGeometry(0.087, 0.49), ink, s * 0.097, 0.36, 0).rotation.z = s * 0.045
        box(s * 0.113, 0.055, 0.045, 0.17, 0.1, 0.28, 0x172c36)
        part(new T.CapsuleGeometry(0.069, 0.35), c, s * 0.216, 0.84, 0.034).rotation.x = -0.25
        part(new T.SphereGeometry(0.063), 0xc78761, s * 0.216, 0.601, 0.098).scale.y = 1.28
      }
      part(new T.CapsuleGeometry(0.19, 0.29), c, 0, 0.83, 0).scale.z = 0.74
      cyl(0, 1.155, 0, 0.077, 0.15, 0xbc7953)
      part(new T.SphereGeometry(0.133), 0xd69771, 0, 1.34, 0).scale.set(0.9, 1.26, 1)
      part(new T.SphereGeometry(0.14), 0x3a302d, 0, 1.41, -0.035).scale.set(0.94, 0.88, 1)
      if (c === orange) {
        part(new T.SphereGeometry(0.166), orange, 0, 1.461, 0).scale.y = 0.79
        cyl(0, 1.46, 0.03, 0.204, 0.033, orange)
        cyl(0, 0.77, 0, 0.195, 0.056, white).scale.z = 0.77
      }
      for (const side of [-1, 1]) {
        part(new T.SphereGeometry(0.012), ink, side * 0.048, 1.351, 0.122)
        part(new T.SphereGeometry(0.027), 0xd69771, side * 0.117, 1.335, 0).scale.y = 1.4
        if (c === orange)
          box(side * 0.102, 0.934, 0.108, 0.045, 0.294, 0.033, white).rotation.z = -side * 0.08
      }
      part(new T.SphereGeometry(0.023), 0xcc875f, 0, 1.32, 0.129)
      g = old
    }
    // Fine detail is visible at walking height.
    finish(
      0xaccaca,
      (ctx) => {
        ctx.fillStyle = '#f7f5ec'
        ctx.fillRect(0, 0, 256, 256)
        ctx.fillStyle = '#233744'
        ctx.font = 'bold 32px sans-serif'
        ctx.fillText('INBOUND', 14, 48)
        for (let j = 16; j < 238; j += 6) ctx.fillRect(j, 73, 1 + ((j * 17) % 5), 108)
        ctx.font = '24px monospace'
        ctx.fillText('LOT  04832', 14, 223)
      },
      0.85,
    )
    function carton(x, y, z, w = 0.68) {
      box(x, y + 0.245, z, w, 0.49, 0.58, 0xd3a26e)
      box(x, y + 0.494, z, 0.11, 0.012, 0.59, 0xe6c496)
      box(x - 0.09, y + 0.27, z + 0.293, 0.21, 0.13, 0.01, 0xaccaca)
      box(x, y + 0.432, z + 0.293, 0.11, 0.112, 0.006, 0xdfba87)
      box(x, y + 0.501, z, 0.005, 0.003, 0.565, 0x98643b)
      box(x + w / 2 + 0.002, y + 0.24, z, 0.005, 0.108, 0.18, 0xaccaca)
      for (const dx of [0.14, 0.19]) {
        box(x + dx, y + 0.26, z + 0.292, 0.009, 0.079, 0.005, ink)
        box(x + dx, y + 0.299, z + 0.292, 0.029, 0.014, 0.005, ink)
      }
    }
    zone()
    for (const x of [-8.44, -6.75, -5.06, -3.48]) {
      for (const sign of [-1, 1]) box(x, 1.51, -3.27, 0.041, 2.87, 0.04, steel).rotation.x = sign * 0.31
      cyl(x, 0.25, -2.75, 0.081, 0.5, orange)
    }
    for (let x of [-7.65, -5.96, -4.27]) {
      for (let s of [-0.79, 0.79])
        for (let t of [-0.44, 0.44]) box(x + s, 1.53, -3.27 + t, 0.064, 3.06, 0.064, steel)
      for (let j = 0; j < 3; j++) {
        let y = j * 0.93 + 0.22
        box(x, y, -3.27, 1.64, 0.095, 1, orange)
        for (let k of [-0.37, 0.37]) if (j !== 2 || k < 0 || x < -6) carton(x + k, y + 0.06, -3.24)
      }
    }
    for (let x of [-7, -5.35]) {
      for (const dx of [-0.68, 0, 0.68]) {
        box(x + dx, 0.039, 0.75, 0.14, 0.04, 1.31, wood)
        for (const dz of [-0.58, 0, 0.58]) box(x + dx, 0.101, 0.75 + dz, 0.14, 0.087, 0.14, wood)
      }
      for (let i = 0; i < 7; i++) box(x, 0.16, 0.18 + i * 0.19, 1.53, 0.035, 0.166, wood)
      for (let i of [-0.355, 0.355]) for (let j of [0.42, 1.08]) carton(x + i, 0.18, j)
    }
    const receiving = g
    extraReceipt = new T.Group()
    receiving.add(extraReceipt)
    g = extraReceipt
    for (const dx of [-0.355, 0.355]) carton(-7 + dx, 0.682, 0.42)
    extraReceipt.visible = false
    g = receiving
    // Corrugated shutter with paired vision panels.
    box(-8.55, 2.35, 0, 0.18, 2.18, 8.05, wall)
    box(-8.41, 1.55, 0.5, 0.13, 3.1, 3.98, steel)
    for (let j = 0; j < 14; j++) box(-8.32, 0.14 + j * 0.21, 0.5, 0.065, 0.202, 3.68, 0xb9c9d2)
    for (const z of [-0.25, 1.25]) {
      box(-8.26, 1.8, z, 0.09, 0.41, 1.12, ink)
      box(-8.2, 1.8, z, 0.04, 0.33, 1.04, 0xa4c9d3)
    }
    for (const z of [-1.55, 2.55]) {
      box(-8.28, 1.65, z, 0.19, 3.3, 0.17, steel)
      cyl(-8.02, 0.46, z, 0.09, 0.92, orange)
      cyl(-8.02, 0.78, z, 0.093, 0.095, ink)
    }
    // A recessed lift handle, dock controls, and shelf location labels.
    box(-8.275, 0.33, 0.5, 0.038, 0.155, 0.48, ink)
    box(-8.246, 0.34, 0.5, 0.04, 0.032, 0.35, steel)
    box(-8.12, 1.25, -1.55, 0.15, 0.38, 0.2, orange)
    for (const [j, c] of [pine, ink, 0xbd3224].entries())
      cyl(-8.025, 1.35 - j * 0.1, -1.55, 0.032, 0.045, c).rotation.z = Math.PI / 2
    for (const x of [-7.65, -5.96, -4.27]) {
      for (let j = 0; j < 3; j++) {
        const y = 0.22 + j * 0.93
        box(x, y, -2.763, 0.19, 0.07, 0.009, 0xaccaca)
        for (const side of [-1, 1]) box(x + side * 0.72, y, -2.761, 0.065, 0.114, 0.012, steel)
      }
    }
    // Receiving bay sign and aisle guards.
    finish(
      0xaccacb,
      (ctx) => {
        ctx.canvas.width = 1024
        ctx.fillStyle = '#10384a'
        ctx.fillRect(0, 0, 1024, 256)
        ctx.fillStyle = '#f5b641'
        ctx.fillRect(0, 0, 204, 256)
        ctx.font = 'bold 122px sans-serif'
        ctx.fillStyle = '#112d3a'
        ctx.fillText('01', 36, 174)
        ctx.fillStyle = 'white'
        ctx.fillText('RECEIVING', 272, 174)
      },
      0.54,
    )
    box(-5.94, 3.14, -2.68, 2.44, 0.61, 0.068, 0xaccacb)
    for (const x of [-8.24, -3.31]) {
      cyl(x, 0.4, -2.39, 0.082, 0.8, orange)
      cyl(x, 0.65, -2.39, 0.084, 0.1, ink)
      cyl(x, 0.077, -2.39, 0.16, 0.12, steel)
    }
    person(-4.15, 1.1, orange, 0, -0.8)
    for (let i = 0; i < 9; i++) box(-7.8 + i * 0.52, 0.025, 2.22, 0.33, 0.018, 0.11, orange)
    const dock = g
    g = new T.Group()
    dock.add(g)
    g.position.set(-1.5, 0, 1.1)
    g.scale.set(0.89, 0.86, 0.83)
    box(-6.12, 0.52, 3.77, 2.9, 0.8, 1.29, 0x466378)
    box(-6.12, 1.28, 3.77, 2.92, 1.36, 1.32, white)
    box(-6.12, 1.15, 4.44, 2.91, 0.17, 0.035, pine)
    box(-4.19, 0.72, 3.77, 1.02, 0.84, 1.24, pine)
    box(-4.25, 1.31, 3.77, 0.84, 0.54, 1.17, ink)
    box(-4.24, 1.63, 3.77, 0.96, 0.11, 1.28, pine)
    for (let x of [-7.1, -5.01, -4.12])
      for (let z of [3.14, 4.4]) {
        cyl(x, 0.36, z, 0.34, 0.22, ink).rotation.x = Math.PI / 2
        cyl(x, 0.36, z, 0.17, 0.24, wall).rotation.x = Math.PI / 2
      }
    for (let z of [3.31, 4.22]) box(-3.666, 0.76, z, 0.04, 0.19, 0.23, 0xffe8aa)
    box(-3.666, 0.43, 3.77, 0.13, 0.15, 1.32, steel)
    for (let i = 0; i < 3; i++) box(-3.66, 0.65 + i * 0.088, 3.77, 0.05, 0.043, 0.57, ink)
    for (let i = 0; i < 8; i++) box(-7.42 + i * 0.34, 1.32, 4.437, 0.024, 1.17, 0.015, 0xd5dbd5)
    for (const s of [-1, 1]) {
      const z = 3.77 + s * 0.61
      box(-4.57, 1.31, z, 0.14, 0.52, 0.06, pine)
      box(-3.86, 1.31, z, 0.062, 0.52, 0.06, pine)
      box(-4.41, 0.96, z + s * 0.026, 0.155, 0.046, 0.043, steel)
      box(-3.92, 1.29, z + s * 0.1, 0.04, 0.042, 0.24, steel)
      box(-3.92, 1.35, z + s * 0.215, 0.126, 0.22, 0.063, ink)
      for (const x of [-7.1, -5.01, -4.12]) {
        cyl(x, 0.36, z + s * 0.148, 0.103, 0.038, steel).rotation.x = Math.PI / 2
        for (let j = 0; j < 6; j++)
          cyl(
            x + 0.125 * Math.sin(j * 1.047),
            0.36 + 0.125 * Math.cos(j * 1.047),
            z + s * 0.149,
            0.017,
            0.024,
            ink,
          ).rotation.x = Math.PI / 2
      }
    }
    g = dock
    for (let i = 0; i < 3; i++) {
      const z = -1.52 + i * 0.45
      box(-6.6, 0.028, z, 3.34, 0.01, 0.085, white)
    }
    zone()
    for (let i = 0; i < 3; i++) {
      let x = -2.38 + i * 0.95
      box(x, 0.9, -2.94, 0.81, 1.8, 0.96, steel)
      box(x, 0.93, -2.45, 0.7, 1.62, 0.03, ink)
      for (let j = 0; j < 7; j++) {
        box(x, 0.32 + j * 0.2, -2.424, 0.57, 0.098, 0.025, 0x5b7883)
        box(x + 0.18, 0.32 + j * 0.2, -2.399, 0.08, 0.04, 0.03, 0x87fff4)
      }
    }
    box(-1.85, 0.35, 0.4, 1.47, 0.68, 1.49, ink)
    box(-1.85, 0.72, 0.4, 1.57, 0.09, 1.6, sky)
    for (let j = 0; j < 3; j++) {
      cyl(-1.85, 0.88 + j * 0.22, 0.4, 0.48, 0.166, j === 2 ? sky : white)
    }
    zone()
    const reviewStation = g
    advisor = new T.Group()
    analyst = new T.Group()
    g.add(advisor, analyst)
    g = analyst
    analyst.visible = false
    person(1.16, 1, sky)
    g = advisor
    cyl(1.16, 0.15, 1, 0.96, 0.3, steel)
    cyl(1.16, 0.33, 1, 0.87, 0.07, pine)
    cyl(1.16, 0.43, 1, 0.72, 0.13, white)
    part(new T.OctahedronGeometry(0.56), pine, 1.16, 1.31, 1)
    for (let i of [-1, 1]) {
      let ring = part(new T.TorusGeometry(0.68, 0.025, 8, 48), 0x28bdb3, 1.16, 1.31, 1)
      ring.rotation.x = i * 1.13
      ring.rotation.y = 0.3
    }
    g = reviewStation
    finish(
      0x9fd7db,
      (ctx) => {
        ctx.canvas.width = 480
        ctx.fillStyle = '#edf5fa'
        ctx.fillRect(0, 0, 480, 256)
        ctx.fillStyle = '#10384a'
        ctx.fillRect(0, 0, 480, 56)
        ctx.fillStyle = 'white'
        ctx.font = 'bold 28px sans-serif'
        ctx.fillText('Accounts payable', 20, 38)
        ctx.fillStyle = '#20655f'
        ctx.font = 'bold 21px sans-serif'
        ctx.fillText('Invoice review', 20, 93)
        for (let i = 0; i < 5; i++) {
          ctx.fillStyle = '#bdcfd8'
          ctx.fillRect(20, 114 + i * 26, 193 + (i % 3) * 22, 11)
          ctx.fillStyle = i === 1 ? '#e3ae44' : '#449a92'
          ctx.fillRect(304, 114 + i * 26, 116 - (i % 3) * 26, 12)
        }
      },
      0.6,
    )
    function desk(x, z, y = 0) {
      for (let a of [-0.8, 0.8]) box(x + a, y + 0.45, z, 0.09, 0.88, 0.76, steel)
      box(x, y + 0.92, z, 1.96, 0.11, 0.9, wood)
      box(x, y + 1.13, z - 0.13, 0.09, 0.35, 0.08, ink)
      box(x, y + 1.45, z - 0.16, 0.98, 0.57, 0.07, ink)
      box(x, y + 1.45, z - 0.12, 0.87, 0.47, 0.03, 0x9fd7db)
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 13; j++)
          box(x - 0.267 + j * 0.044, 1.023 + y, z + 0.176 + i * 0.043, 0.036, 0.009, 0.034, ink)
      box(x, 1 + y, z + 0.24, 0.62, 0.04, 0.21, steel)
      box(x + 0.67, 1 + y, z + 0.17, 0.34, 0.04, 0.42, white)
      cyl(x, y + 0.33, z + 0.89, 0.064, 0.56, steel)
      cyl(x, y + 0.09, z + 0.89, 0.29, 0.066, steel)
      box(x, y + 0.6, z + 0.89, 0.57, 0.14, 0.52, ink)
      box(x, y + 0.92, z + 1.15, 0.57, 0.67, 0.12, ink)
    }
    zone()
    box(5.67, 0.04, 1.23, 5.48, 0.055, 5.23, 0xdce6e6)
    for (let z of [-0.6, 1.88]) for (let x of [4.32, 6.93]) desk(x, z, 0.08)
    box(5.64, 0.67, 1.18, 5.52, 1.28, 0.105, white)
    box(5.64, 1.35, 1.18, 5.52, 0.09, 0.13, pine)
    person(3.22, 2.92, pine, 0.08, 1.8)
    person(7.89, 0.48, steel, 0.08, -1.5)
    plant(7.95, 3.36, 0.09)
    zone()
    box(4.47, 0.45, -3.2, 7.83, 0.9, 3.26, 0xb1c2c5)
    box(4.47, 0.929, -3.2, 7.91, 0.098, 3.35, 0xe3c6a3)
    box(4.48, 1.46, -3.16, 3.95, 0.14, 1.18, wood)
    for (let x of [3.18, 5.83]) box(x, 1.2, -3.16, 0.21, 0.52, 1, ink)
    for (let x of [3.15, 4.5, 5.85])
      for (let z of [-4.13, -2.18]) {
        box(x, 1.27, z, 0.59, 0.58, 0.57, steel)
        box(x, 1.56, z + (z < -3 ? -0.23 : 0.23), 0.59, 0.62, 0.11, ink)
      }
    for (let i = 0; i < 5; i++)
      box(1.71, 0.097 * (i + 1), -0.23 - i * 0.31, 1.18, 0.191 * (i + 1), 0.33, wall)
    person(7.14, -3, 0x284c76, 1, -1.04)
    plant(1.37, -4.04, 1)
    for (const x of [3.14, 4.46, 5.76]) {
      box(x, 1.545, -3.31, 0.58, 0.03, 0.35, steel)
      box(x, 1.73, -3.145, 0.58, 0.36, 0.028, ink).rotation.x = 0.21
      cyl(x + 0.47, 1.63, -3.36, 0.069, 0.19, white)
    }
    box(4.44, 2.27, -4.735, 3.43, 1.39, 0.1, ink)
    for (let i = 0; i < 8; i++) {
      let h = 0.24 + 0.09 * i + 0.12 * Math.sin(i * 3)
      box(3.2 + i * 0.35, 1.74 + h / 2, -4.664, 0.21, h, 0.056, i === 7 ? orange : 0x64cabc)
    }
    for (let x of [2.52, 5.47, 8.34]) box(x, 1.36, -1.56, 0.043, 0.83, 0.042, steel)
    box(5.41, 1.79, -1.56, 5.89, 0.058, 0.05, steel)
  }
  if (site) {
    // In walking views, keep daylight coming through the cutaway.
    g = envelope
    box(0, 3.59, -5, 17.32, 2.78, 0.17, wall)
    for (let i = 0; i < 5; i++) {
      const z = -4 + i * 2
      box(8.55, 3.1, z, 0.16, 3.75, 2, wall)
      box(8.45, 2.95, z, 0.048, 2.93, 1.9, 0xa4c9d3)
      box(8.41, 2.95, z, 0.06, 0.065, 1.92, steel)
      box(8.41, 2.95, z - 0.945, 0.07, 2.96, 0.065, steel)
      box(8.4, 1.46, z, 0.18, 0.065, 2, white)
    }
    box(-8.55, 2.35, -4.5, 0.19, 2.2, 0.98, wall)
    box(-8.55, 4.16, 0, 0.19, 1.54, 10, wall)
    for (let i = -8; i <= 8; i += 2) {
      box(i, 3.59, -4.87, 0.096, 2.82, 0.15, steel)
      if (i < 8) {
        box(i + 1, 3.63, -4.89, 1.87, 1.84, 0.052, 0xa4c9d3)
        box(i + 1, 3.63, -4.84, 0.046, 1.84, 0.04, steel)
        box(i + 1, 3.88, -4.84, 1.88, 0.042, 0.04, steel)
      }
      box(i, 4.8, 0, 0.1, 0.24, 10, steel)
    }
    for (const y of [2.24, 2.66, 4.58]) box(0, y, -4.82, 17.2, 0.07, 0.12, white)
    for (const z of [-4, -1, 2, 5]) {
      box(0, 4.63, z, 17.2, 0.16, 0.14, steel)
      box(0, 4.49, z, 17.2, 0.037, 0.15, white)
    }
    box(0, 5, 0, 17.32, 0.08, 10, wall)
    envelope.traverse((m) => {
      m.castShadow = false
    })
  }
  const surfaces = []
  for (const root of groups.slice(1))
    root.traverse((m) => {
      if (m.isMesh) {
        surfaces.push(m)
        m.userData.station = groups.indexOf(root) - 1
      }
    })
  const shadeMap = document.createElement('canvas')
  shadeMap.width = shadeMap.height = 128
  const ctx = shadeMap.getContext('2d')
  let grad = ctx.createRadialGradient(64, 64, 1, 64, 64, 64)
  grad.addColorStop(0, 'rgba(18,30,46,.48)')
  grad.addColorStop(0.54, 'rgba(18,30,46,.23)')
  grad.addColorStop(1, 'rgba(18,30,46,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 128, 128)
  const mat = new T.MeshBasicMaterial({
    map: new T.CanvasTexture(shadeMap),
    transparent: true,
    depthWrite: false,
  })
  function shadow(x, z, w, d, y = 0.034) {
    const m = new T.Mesh(new T.PlaneGeometry(w, d), mat)
    m.position.set(x, y, z)
    m.rotation.x = -Math.PI / 2
    scene.add(m)
  }
  if (!virtual && !map) {
    shadow(-6.5, 4.18, 6, 2.6)
    shadow(-6, -3.26, 8, 2.5)
    shadow(-1.4, -2.8, 5, 2.6)
    shadow(1.16, 1, 3.38, 3.22)
    shadow(-1.85, 0.4, 3.34, 3.26)
    for (let x of [-7, -5.35]) shadow(x, 0.7, 2.95, 2.52)
    for (let x of [4.32, 6.93])
      for (let z of [-0.6, 1.88]) {
        shadow(x, z, 3.8, 2.51, 0.08)
        shadow(x, z + 0.97, 1.73, 1.75, 0.08)
      }
    shadow(4.5, -3.13, 6.82, 3.2, 0.99)
    shadow(3.22, 2.92, 1.26, 1.14, 0.08)
    shadow(-4.15, 1.1, 1.09, 1.16)
  }
  const sun = new T.DirectionalLight(0xfff1d6, site ? 3.05 : 1.95)
  sun.position.set(-6, site ? 10 : 16, site ? -4 : 9)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 13, bottom: -13, near: 0.5, far: 50 })
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.00025
  sun.shadow.normalBias = 0.025
  sun.shadow.radius = site ? 3.5 : 3
  if (site) {
    const rim = new T.DirectionalLight(0xd6ecff, 0.72)
    rim.position.set(1, 2, 5)
    scene.add(rim)
    const haze = new T.FogExp2(0xeef4f7, 0.031)
    scene.onBeforeRender = (_, __, camera) => {
      scene.fog = camera === detail ? haze : null
    }
  }
  scene.add(sun, new T.HemisphereLight(0xf6fbff, 0xdde2ec, site ? 1.05 : 1.47))
  const deck = new T.Mesh(new T.PlaneGeometry(160, 160), new T.ShadowMaterial({ opacity: 0.18 }))
  deck.rotation.x = -Math.PI / 2
  deck.position.y = -0.55
  deck.receiveShadow = true
  scene.add(deck)
  const grid = new T.GridHelper(100, 100, 0xcdd7db, 0xcdd7db)
  grid.position.y = -0.56
  grid.material.transparent = true
  grid.material.opacity = site ? 0.09 : 0.48
  scene.add(grid)

  const path = new T.CurvePath()
  const points = map
    ? []
    : virtual
      ? [
          [-6, 1.35],
          [-4, 1.35],
          [-1.85, 0.4],
          [1.16, 1],
          [4.32, 3.91],
          [4.54, -3.43],
        ]
      : [
          [-4.05, 1.35],
          [-4.05, 2.4],
          [-3, 2.4],
          [-3.01, 0.4],
          [-1.85, 0.4],
          [-1.85, 2.51],
          [1.16, 2.51],
          [1.16, 1],
          [2.77, 1],
          [2.77, 3.91],
          [4.32, 3.91],
        ]
  const vec = (x, z) => new T.Vector3(x, 0.109, z)
  for (let i = 1; i < points.length; i++) path.add(new T.LineCurve3(vec(...points[i - 1]), vec(...points[i])))
  const lines = new T.Group()
  scene.add(lines)
  for (const { v1, v2 } of path.curves) {
    const p = new T.Mesh(
      new T.CylinderGeometry(0.061, 0.061, v1.distanceTo(v2) + 0.05, 10),
      new T.MeshBasicMaterial({ color: 0x00938c }),
    )
    p.position.lerpVectors(v1, v2, 0.5)
    p.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v2.clone().sub(v1).normalize())
    lines.add(p)
  }
  const beads = Array.from({ length: map ? 0 : 6 }, () => {
    const b = new T.Mesh(new T.SphereGeometry(0.106, 16, 10), new T.MeshBasicMaterial({ color: 0x12d5c3 }))
    lines.add(b)
    return b
  })
  const focus = new T.Mesh(
    new T.TorusGeometry(0.72, 0.055, 10, 48),
    new T.MeshBasicMaterial({ color: 0xe8980b }),
  )
  focus.rotation.x = -Math.PI / 2
  scene.add(focus)

  const targets = map
    ? map.route.map((s) => s.point)
    : virtual
      ? [
          [-6, 0.2, 1.35],
          [-1.85, 0.2, 0.4],
          [1.16, 0.2, 1],
          [4.32, 0.2, 3.91],
          [4.54, 0.2, -3.43],
        ]
      : [
          [-5.29, 0.04, 0.75],
          [-1.85, 0.81, 0.4],
          [1.16, 0.54, 1],
          [4.32, 0.14, 2.68],
          [4.5, 1.62, -3.16],
        ]
  const anchors =
    virtual || map
      ? targets.map(([x, , z]) => [x, 2.12, z])
      : [
          [-6, 0.91, 0.7],
          [-1.85, 1.66, 0.4],
          [1.16, 2.25, 1],
          [5.64, 2.48, 1.88],
          [4.54, 2.81, -3.43],
        ]
  // A muted path shows the whole graph. Only the current step's branches
  // are emphasized and accompanied by labeled navigation buttons.
  const branches = new Map()
  if (map) {
    const lookup = new Map(map.route.map((s) => [s.id, s.point]))
    for (const step of map.route) {
      for (const link of step.links) {
        const a = new T.Vector3(...step.point),
          b = new T.Vector3(...lookup.get(link.to))
        const mid = a.clone().lerp(b, 0.5)
        mid.y += a.distanceTo(b) * 0.28
        const curve = a.equals(b)
          ? new T.CubicBezierCurve3(
              a,
              a.clone().add(new T.Vector3(-2, 3, 1)),
              b.clone().add(new T.Vector3(2, 3, 1)),
              b,
            )
          : new T.QuadraticBezierCurve3(a, mid, b)
        const material = new T.MeshBasicMaterial()
        const tube = new T.Mesh(new T.TubeGeometry(curve, 36, 0.046, 8, false), material)
        const head = new T.Mesh(new T.ConeGeometry(0.21, 0.53, 10), material)
        head.position.copy(curve.getPoint(0.59))
        head.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), curve.getTangent(0.59))
        scene.add(tube, head)
        branches.set(material, { step, link, head })
      }
    }
  }
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const ray = new T.Raycaster()
  let start,
    selected = 0,
    last = -100,
    frame,
    dirty = true,
    playing = false,
    paused = 0,
    elapsed = 0
  const pins = Array.from(stage.querySelectorAll('#pins button'))
  function down(e) {
    start = [e.clientX, e.clientY]
  }
  function up(e) {
    if (!start || Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 5) return
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new T.Vector2((2 * (e.clientX - r.left)) / r.width - 1, 1 - (2 * (e.clientY - r.top)) / r.height),
      cam,
    )
    const hit = ray.intersectObjects(surfaces, false)[0]
    if (hit) choose(hit.object.userData.station)
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointerup', up)
  function size() {
    const w = stage.clientWidth,
      h = stage.clientHeight,
      u = Math.max(
        1,
        Math.min(w / (map ? map.layout.width + 3 : 21), (h - 35) / (map ? map.layout.depth + 3 : 13)),
      )
    renderer.setSize(w, h, false)
    overview.left = -w / 2 / u
    overview.right = -overview.left
    overview.top = h / 2 / u
    overview.bottom = -overview.top
    overview.updateProjectionMatrix()
    detail.aspect = w / Math.max(1, h)
    detail.updateProjectionMatrix()
    dirty = true
  }
  // Stay inside the walls and look toward the work, away from the truck.
  function visit(active) {
    if (!site || !active) return reset()
    const [eye, aim] = [
      [
        [-2.47, 2.32, 4.58],
        [-5.42, 1.1, -0.05],
      ],
      [
        [1.14, 2.8, 3.7],
        [-1.8, 1, -0.23],
      ],
      [
        [-0.71, 2.05, 4.04],
        [1.16, 1.06, 1],
      ],
      [
        [1.98, 2.69, 5.04],
        [5.44, 1.08, 1.64],
      ],
      [
        [1.12, 3.48, -0.58],
        [5.3, 2.09, -3.3],
      ],
    ][selected]
    envelope.visible = true
    grid.visible = lines.visible = focus.visible = false
    controls.object = cam = detail
    controls.minDistance = 1.45
    controls.maxDistance = 12
    controls.target.set(...aim)
    cam.position.set(...eye)
    controls.update()
    dirty = true
  }
  function reset() {
    envelope.visible = false
    grid.visible = lines.visible = focus.visible = true
    controls.object = cam = overview
    cam.position.set(map ? 2 : 9, map ? 29 : 21, 26)
    cam.zoom = 1
    controls.target.set(0, 0.9, 0)
    controls.update()
    size()
  }
  const observer = new ResizeObserver(size)
  observer.observe(stage)
  controls.addEventListener('change', () => (dirty = true))
  reset()
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  function draw(t) {
    frame = requestAnimationFrame(draw)
    if (document.hidden || (!dirty && (!playing || motion.matches || t - last < 42))) return
    last = t
    cam.updateMatrixWorld()
    if (dirty) {
      const used = []
      for (const i of [selected, ...pins.map((_, i) => i).filter((i) => i !== selected)]) {
        const b = pins[i],
          v = new T.Vector3(...anchors[i]).project(cam)
        if (cam === detail) {
          b.hidden = true
          continue
        }
        b.hidden = false
        b.style.left = (v.x + 1) * 50 + '%'
        b.style.top = (1 - v.y) * 50 + '%'
        const r = b.getBoundingClientRect(),
          s = stage.getBoundingClientRect()
        b.hidden =
          r.left < s.left ||
          r.right > s.right ||
          r.top < s.top + 53 ||
          r.bottom > s.bottom ||
          used.some(
            (a) =>
              a.left < r.right + 2 && a.right > r.left - 2 && a.top < r.bottom + 3 && a.bottom > r.top - 3,
          )
        if (!b.hidden) used.push(r)
      }
    }
    const seconds = elapsed + (playing && !motion.matches ? t - paused : 0)
    beads.forEach((b, i) => b.position.copy(path.getPoint((seconds / 9500 + i / 6) % 1)))
    if (shading) shading.render(scene, cam)
    else renderer.render(scene, cam)
    dirty = false
  }
  frame = requestAnimationFrame(draw)
  return {
    pose() {
      return { position: cam.position.clone(), zoom: cam.zoom }
    },
    restore(pose) {
      if (!pose || !map) return
      cam.position.copy(pose.position)
      cam.zoom = pose.zoom
      controls.update()
      size()
    },
    scenario(manual, second) {
      if (!site || (analyst.visible === manual && extraReceipt.visible === second)) return
      analyst.visible = manual
      advisor.visible = !manual
      extraReceipt.visible = second
      renderer.shadowMap.needsUpdate = true
      dirty = true
    },
    select(i, play) {
      for (const [material, { step, link, head }] of branches) {
        const active = step === map.route[i]
        material.color.setHex(active ? (step.links.indexOf(link) === 1 ? 0xb36c0c : 0x007971) : 0x93a8af)
        head.scale.setScalar(active ? 1.2 : 0.68)
      }
      const moved = selected !== i
      selected = i
      if (moved && cam === detail) visit(true)
      dirty = true
      focus.position.set(...targets[i])
      if (playing !== play) {
        const now = performance.now()
        if (playing) elapsed += now - paused
        paused = now
        playing = play
      }
    },
    reset,
    visit,
    rotate() {
      cam.position
        .sub(controls.target)
        .applyAxisAngle(new T.Vector3(0, 1, 0), Math.PI / 6)
        .add(controls.target)
      controls.update()
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.dispose()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointerup', up)
      scene.traverse((m) => {
        m.geometry?.dispose()
        m.material?.dispose?.()
      })
      for (const material of materials.values()) material.map?.dispose()
      mat.map.dispose()
      shading?.dispose()
      sun.shadow.dispose()
      renderer.dispose()
    },
  }
}
