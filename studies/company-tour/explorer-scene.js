import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

export function createScene(canvas, pins, pick) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-10, 10, 10, -10, 0.1, 800)
  const controls = new OrbitControls(camera, canvas)
  controls.minPolarAngle = 0.52
  controls.maxPolarAngle = 1.51
  controls.enablePan = false
  controls.minZoom = 0.6
  controls.maxZoom = 3
  const css = getComputedStyle(document.body)
  const ink = (name) => css.getPropertyValue('--pbc-' + name).trim()
  const paint = (name) => new T.MeshStandardMaterial({ color: ink(name), roughness: 0.72 })
  const lit = new T.DirectionalLight(ink('rail-ink'), 2.3)
  lit.position.set(-5, 10, 7)
  scene.add(lit, new T.HemisphereLight(ink('rail-ink'), ink('wire'), 1.65))
  const geometry = new T.Group()
  scene.add(geometry)
  const cube = new T.BoxGeometry(),
    orb = new T.SphereGeometry(0.14, 16, 12)
  const paints = new Map()
  function part(x, y, z, w, h, d, tone, shape = cube) {
    if (!paints.has(tone)) paints.set(tone, paint(tone))
    const mesh = new T.Mesh(shape, paints.get(tone))
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    geometry.add(mesh)
    return mesh
  }
  let model,
    selected,
    height,
    width,
    labels = [],
    markers = [],
    routes = []
  const pointer = new T.Vector2(),
    ray = new T.Raycaster()
  let down
  canvas.addEventListener('pointerdown', (e) => {
    down = [e.clientX, e.clientY]
  })
  const tip = pins.nextElementSibling
  function hitTest(e) {
    const rect = canvas.getBoundingClientRect()
    pointer.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((e.clientY - rect.top) / rect.height) * 2,
    )
    ray.setFromCamera(pointer, camera)
    return ray.intersectObjects(markers, false)[0]?.object.userData.id
  }
  canvas.addEventListener('pointermove', (e) => {
    const key = !e.buttons && hitTest(e)
    tip.textContent = key ? model.rows.find((row) => row.id === key)?.name || '' : ''
    canvas.style.cursor = key ? 'pointer' : 'grab'
  })
  canvas.addEventListener('pointerleave', () => {
    tip.textContent = ''
  })
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return
    const key = hitTest(e)
    if (key) pick(key)
  })
  const handoff = canvas.nextElementSibling
  let endpoints
  function trace() {
    if (!endpoints) {
      handoff.setAttribute('hidden', '')
      return
    }
    const points = endpoints.map((v) => {
      const p = v.clone().project(camera)
      return [((1 + p.x) * canvas.clientWidth) / 2, ((1 - p.y) * canvas.clientHeight) / 2]
    })
    const [[x, y], [u, v]] = points
    if (
      points.some(
        ([cx, cy]) => cx < 9 || cy < 9 || cx > canvas.clientWidth - 9 || cy > canvas.clientHeight - 9,
      ) ||
      Math.hypot(x - u, y - v) < 17
    ) {
      handoff.setAttribute('hidden', '')
      return
    }
    handoff.removeAttribute('hidden')
    handoff.firstElementChild.setAttribute(
      'd',
      'M' + x + ' ' + y + ' Q' + (x + u) / 2 + ' ' + Math.max(6, Math.min(y, v) - 24) + ' ' + u + ' ' + v,
    )
    points.forEach(([cx, cy], i) => {
      handoff.children[i + 1].setAttribute('cx', cx)
      handoff.children[i + 1].setAttribute('cy', cy)
    })
    return {
      left: Math.min(x, u) - 10,
      right: Math.max(x, u) + 10,
      top: Math.min(y, v) - 26,
      bottom: Math.max(y, v) + 10,
    }
  }
  function render() {
    if (!model || !canvas.clientWidth) return
    renderer.render(scene, camera)
    const route = trace()
    // Keep floor labels in vertical order even when the camera looks down or zooms in.
    const placed = labels
      .map(({ at, node }) => ({ node, p: at.clone().project(camera), height: node.offsetHeight }))
      .sort((a, b) => b.p.y - a.p.y)
    let top = 4
    let remaining = placed.reduce((total, item) => total + item.height + 4, 0)
    for (const { node, p, height: h } of placed) {
      node.style.left =
        Math.max(
          node.offsetWidth / 2 + 3,
          Math.min(canvas.clientWidth - node.offsetWidth / 2 - 3, ((1 + p.x) * canvas.clientWidth) / 2),
        ) + 'px'
      const y = Math.max(
        top,
        Math.min(canvas.clientHeight - remaining, ((1 - p.y) * canvas.clientHeight) / 2 - h / 2),
      )
      if (route && y < route.bottom && y + h > route.top) {
        const w = node.offsetWidth / 2
        const current = parseFloat(node.style.left)
        if (current + w > route.left && current - w < route.right) {
          if (route.left >= 2 * w + 4) node.style.left = route.left - w + 'px'
          else if (canvas.clientWidth - route.right >= 2 * w + 4) node.style.left = route.right + w + 'px'
          else handoff.setAttribute('hidden', '')
        }
      }
      node.style.top = y + h / 2 + 'px'
      top = y + h + 4
      remaining -= h + 4
    }
  }
  controls.addEventListener('change', render)
  function resize() {
    if (!model || !canvas.clientWidth) return
    const aspect = canvas.clientWidth / canvas.clientHeight
    const scale = Math.max(height + 4, (width + 5) / aspect) / 2
    Object.assign(camera, { left: -scale * aspect, right: scale * aspect, top: scale, bottom: -scale })
    camera.updateProjectionMatrix()
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false)
    render()
  }
  new ResizeObserver(resize).observe(canvas)
  function fit() {
    camera.zoom = 1
    camera.position.set(11, 11, 34)
    controls.target.set(0, 0, 0)
    controls.update()
    resize()
  }
  function draw(data, active, work) {
    const changed = model !== data
    model = data
    selected = active
    geometry.clear()
    for (const mesh of routes) mesh.geometry.dispose()
    labels = []
    routes = []
    markers = []
    pins.replaceChildren()
    tip.textContent = ''
    const positions = new Map()
    const floors = model.plan ?? model.floors
    const rows = new Map(model.rows.map((o) => [o.id, o]))
    const links = model.links.filter((l) => l.from === active || l.to === active)
    const linked = new Set(links.flatMap((l) => [l.from, l.to]))
    height = Math.max(0, floors.length - 1) * 3.35 + 1.6
    width = Math.max(
      10,
      ...floors.map((f) =>
        Math.max(
          f.spaces.length * 3,
          f.spaces.reduce((n, s) => n + Math.ceil(s.items.length / 3) * 1.25, 0),
        ),
      ),
    )
    // A glazed edge and repeating structural bays tie different room layouts together.
    const lowest = -height / 2 + 0.12
    for (const x of [-width / 2, width / 2])
      for (const z of [-2.25, 2.25]) {
        part(x, lowest + (height - 1) / 2, z, 0.07, height - 1, 0.07, 'rail-active')
      }
    part(0, lowest - 0.08, 0, width + 1, 0.24, 5.5, 'rail-active')
    for (const [i, planned] of floors.entries()) {
      const floor = model.floors.find((f) => f.id === planned.id)
      const y = (i - (floors.length - 1) / 2) * 3.35 - 0.5
      if (!floor) {
        for (const z of [-2.25, 2.25]) part(0, y, z, width, 0.045, 0.045, 'wire')
        for (const x of [-width / 2, width / 2]) part(x, y, 0, 0.045, 0.045, 4.5, 'wire')
        continue
      }
      const area = rows.get(active).floor === floor.id
      part(0, y, 0, width, 0.15, 4.7, area ? 'wire' : 'border-strong')
      part(0, y - 0.12, 0, width - 0.15, 0.12, 4.55, 'paper')
      part(0, y + 0.51, -2.28, width, 0.9, 0.08, 'rail-active')
      for (let j = 0; j < 4; j++) part(width / 2 - 0.2, y + 0.1, -1.6 + j * 0.35, 0.25, 0.05, 0.25, 'link')
      const items = floor.spaces.flatMap((s) => s.items.map((id) => rows.get(id)))
      if (items.length && items.length <= 4) {
        const analytics = items.some((o) => o.kind === 'outcome')
        const dock = items.some((o) => o.kind === 'room') && !items.some((o) => o.kind === 'process')
        if (analytics) {
          part(-1.9, y + 0.83, -1.94, 3.2, 1.42, 0.12, 'drawing')
          for (let j = 0; j < 8; j++) {
            const h = 0.24 + ((j * 5) % 8) * 0.115
            part(-3.2 + j * 0.36, y + 0.2 + h / 2, -1.85, 0.21, h, 0.06, j === 7 ? 'mark' : 'wire')
          }
          part(0, y + 0.58, 0.78, 3.4, 0.12, 1.12, 'paper')
          for (const x of [-1, 0, 1])
            for (const z of [0.01, 1.6]) {
              part(x, y + 0.32, z, 0.52, 0.46, 0.46, 'rail-active')
              part(x, y + 0.68, z + (z > 0.7 ? 0.19 : -0.19), 0.52, 0.52, 0.1, 'wire')
            }
        } else if (dock) {
          for (const x of [-3.6, -2.3, -1, 0.3]) {
            part(x, y + 0.19, 1, 1.05, 0.13, 0.96, 'paper')
            for (let j = 0; j < (x < 0 ? 2 : 1); j++) {
              part(x, y + 0.49 + j * 0.46, 1, 0.86, 0.43, 0.82, 'warning')
              part(x, y + 0.49 + j * 0.46, 1.42, 0.16, 0.41, 0.02, 'mark')
            }
          }
          part(2.2, y + 0.48, 1, 1.4, 0.54, 0.85, 'mark')
          part(2.5, y + 1, 1, 0.6, 0.5, 0.75, 'paper')
          part(1.47, y + 0.87, 1, 0.09, 1.5, 0.9, 'drawing')
          for (const x of [1.8, 2.62])
            for (const z of [0.56, 1.44]) part(x, y + 0.34, z, 1.65, 1.65, 0.63, 'drawing', orb)
        } else {
          for (let j = 0; j < 6; j++) {
            const x = j * 1.25 - 3.15
            part(x, y + 0.74, 1, 0.99, 1.3, 0.88, 'drawing')
            for (let k = 0; k < 5; k++) {
              part(x, y + 0.27 + k * 0.22, 1.46, 0.82, 0.12, 0.05, 'rail-active')
              part(x + 0.27, y + 0.27 + k * 0.22, 1.5, 0.12, 0.065, 0.03, k === 2 ? 'mark' : 'wire')
            }
          }
        }
      }
      for (let x = -width / 2; x <= width / 2; x += 1.25) part(x, y + 0.54, -2.22, 0.08, 1, 0.1, 'wire')
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = floor.name
      button.setAttribute('aria-pressed', String(area))
      button.onclick = () => pick(floor.id)
      pins.append(button)
      labels.push({ node: button, at: new T.Vector3(-width / 2 - 0.4, y + 0.5, 1.7) })
      const total = floor.spaces.reduce((a, s) => a + Math.max(2, Math.ceil(s.items.length / 3)), 0)
      let x0 = -width / 2
      for (const space of floor.spaces) {
        const columns = Math.max(2, Math.ceil(space.items.length / 3))
        const span = (columns / total) * width
        part(x0, y + 0.36, 0, 0.07, 0.6, 4.5, 'border')
        for (const [j, id] of space.items.entries()) {
          const x = x0 + (((j % columns) + 0.5) * span) / columns,
            z = -1.3 + Math.floor(j / columns) * 1.36
          const row = rows.get(id)
          const tone = selected === id ? 'mark' : linked.has(id) ? 'lilac' : 'wire'
          const base = part(
            x,
            y + 0.13,
            z,
            Math.min(1.4, (span / columns) * 0.85),
            0.09,
            1.12,
            selected === id ? 'mark' : 'drawing',
          )
          const pieces = [base]
          if (row.kind === 'outcome') {
            pieces.push(part(x, y + 0.72, z, 0.9, 1, 0.12, tone))
          } else if (row.kind === 'role') {
            pieces.push(
              part(x, y + 0.46, z, 0.29, 0.54, 0.3, tone),
              part(x, y + 0.88, z, 1.25, 1.25, 1.25, 'mark', orb),
            )
          } else if (row.kind === 'agent') {
            pieces.push(
              part(x, y + 0.65, z, 2, 2, 2, tone, orb),
              part(x, y + 0.29, z, 0.58, 0.16, 0.58, 'accent'),
            )
          } else if (['core', 'businessSkill', 'skill', 'control', 'outcome'].includes(row.kind)) {
            for (let k = 0; k < 3; k++)
              pieces.push(part(x, y + 0.28 + k * 0.2, z, 0.68, 0.16, 0.58, k === 1 ? 'rail-active' : tone))
          } else {
            pieces.push(
              part(x, y + 0.39, z, 0.75, 0.1, 0.52, tone),
              part(x, y + 0.62, z - 0.14, 0.54, 0.37, 0.08, 'rail-active'),
              part(x, y + 0.65, z - 0.09, 0.45, 0.23, 0.03, tone),
            )
            for (const dx of [-0.28, 0.28]) pieces.push(part(x + dx, y + 0.26, z, 0.05, 0.22, 0.44, 'border'))
          }
          for (const piece of pieces) {
            piece.userData.id = id
            markers.push(piece)
          }
          positions.set(id, new T.Vector3(x, y + 1, z))
        }
        x0 += span
      }
      positions.set(floor.id, new T.Vector3(0, y + 0.55, 1.9))
    }
    endpoints = work ? [positions.get(work.actor), positions.get(work.step)] : null
    for (const edge of links) {
      if (work && [edge.from, edge.to].every((id) => id === work.actor || id === work.step)) continue
      const a = positions.get(edge.from),
        b = positions.get(edge.to)
      if (!a || !b || a.equals(b)) continue
      const middle = a.clone().lerp(b, 0.5)
      if (edge.cross) middle.z += 4
      else middle.y += 0.52
      const path = new T.QuadraticBezierCurve3(a, middle, b)
      const tube = part(0, 0, 0, 1, 1, 1, 'mark', new T.TubeGeometry(path, 32, 0.035, 6, false))
      routes.push(tube)
    }
    const point = positions.get(selected)
    if (point) {
      const beacon = part(point.x, point.y + 0.25, point.z, 1.22, 1.22, 1.22, 'mark', orb)
      beacon.userData.id = selected
      markers.push(beacon)
    }
    if (changed) fit()
    else resize()
  }
  return { draw, fit }
}
